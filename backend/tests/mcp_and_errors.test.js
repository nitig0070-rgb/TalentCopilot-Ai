import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import path from 'path';
import { fileURLToPath } from 'url';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { StdioClientTransport } from '@modelcontextprotocol/sdk/client/stdio.js';
import { analyzeJobDescription } from '../src/agents/jdAnalyzerAgent.js';
import { parseResumeText } from '../src/agents/resumeParserAgent.js';
import { runStructuredAgent } from '../src/agents/claudeClient.js';
import { z } from 'zod';
import { env } from '../src/config/env.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const backendRoot = path.resolve(__dirname, '..');

describe('MCP Server Stdio Protocol & Agent Edge-Case Verification', () => {
  test('MCP stdio server lists all 6 tools and enforces authToken on write tools', async () => {
    env.aiProvider = 'demo';
    env.anthropicApiKey = '';
    const transport = new StdioClientTransport({
      command: 'node',
      args: [path.join(backendRoot, 'src/mcp/mcpServer.js')],
      cwd: backendRoot,
      env: { ...process.env, AI_PROVIDER: 'demo', ANTHROPIC_API_KEY: '' },
    });

    const client = new Client({ name: 'ats-test-client', version: '1.0.0' }, { capabilities: {} });
    await client.connect(transport);

    try {
      const toolsResp = await client.listTools();
      const toolNames = toolsResp.tools.map((t) => t.name).sort();
      assert.deepEqual(toolNames, [
        'generate_interview_questions',
        'get_candidate_details',
        'get_candidate_screening_results',
        'get_job_details',
        'search_candidates',
        'update_candidate_status',
      ]);

      // Call read tool
      const searchRes = await client.callTool({ name: 'search_candidates', arguments: { query: 'Elena' } });
      assert.ok(!searchRes.isError);
      const parsedSearch = JSON.parse(searchRes.content[0].text);
      assert.ok(Array.isArray(parsedSearch.candidates));

      // Call write tool with invalid authToken -> must be rejected
      const unauthRes = await client.callTool({
        name: 'update_candidate_status',
        arguments: { applicationId: 1, status: 'Shortlisted', authToken: 'wrong-token' },
      });
      assert.equal(unauthRes.isError, true);
      assert.match(unauthRes.content[0].text, /Unauthorized/i);
    } finally {
      await client.close();
    }
  });

  test('JD Analyzer & Resume Parser boundary fixes (no "ms" inside "systems", section boundaries respected)', async () => {
    const jdRes = await analyzeJobDescription({
      title: 'Principal AI Systems Engineer',
      description:
        "Architect full-stack AI workflows using React, Node.js, and PostgreSQL. Preferred: Docker. Requires 5+ years of experience and Bachelor's degree in Computer Science.",
    });
    assert.match(jdRes.data.education_requirements || '', /Bachelor/i);
    assert.doesNotMatch(jdRes.data.education_requirements || '', /^ms$/i);

    const parsed = await parseResumeText({
      rawText: [
        'Alice Chen',
        'alice.chen@example.com',
        '7 years of experience building React and LLM Integration systems.',
        'Education: M.S. in Computer Science, Stanford University 2019',
        'Experience',
        'Principal Engineer at NexusAI',
        'Led Node.js microservices.',
        'Projects',
        'Explainable ATS Engine',
      ].join('\n'),
      originalFilename: 'alice_chen.pdf',
    });
    assert.equal(parsed.data.education.length, 1);
    assert.match(parsed.data.education[0].degree, /M\.S\. in Computer Science/);
    assert.ok(!parsed.data.experience[0].highlights.includes('Projects'));
    assert.equal(parsed.data.projects[0].name, 'Explainable ATS Engine');
  });

  test('Ollama graceful error handling for unreachable server (503) and missing model (404)', async () => {
    const prevProvider = env.aiProvider;
    const prevUrl = env.ollamaBaseUrl;
    const prevModel = env.ollamaModel;

    try {
      env.aiProvider = 'ollama';
      // 1. Unreachable port -> 503
      env.ollamaBaseUrl = 'http://127.0.0.1:19999';
      await assert.rejects(
        () =>
          runStructuredAgent({
            agentName: 'Test Agent',
            systemPrompt: 'Return JSON',
            userPrompt: 'Hello',
            schema: z.object({ ok: z.boolean() }),
          }),
        (err) => err.statusCode === 503 && /unavailable/i.test(err.message)
      );

      // 2. Missing model on live local Ollama (if reachable)
      env.ollamaBaseUrl = prevUrl;
      env.ollamaModel = 'nonexistent-model-xyz:latest';
      await assert.rejects(
        () =>
          runStructuredAgent({
            agentName: 'Test Agent',
            systemPrompt: 'Return JSON',
            userPrompt: 'Hello',
            schema: z.object({ ok: z.boolean() }),
          }),
        (err) => (err.statusCode === 404 && /not installed/i.test(err.message)) || err.statusCode === 503
      );
    } finally {
      env.aiProvider = prevProvider;
      env.ollamaBaseUrl = prevUrl;
      env.ollamaModel = prevModel;
    }
  });

  test('GroqCloud provider: missing key (401), rate limit (429), and valid structured JSON without silent mock fallback', async () => {
    const prevProvider = env.aiProvider;
    const prevKey = env.groqApiKey;
    const prevBase = env.groqBaseUrl;
    const prevModel = env.groqModel;
    const originalFetch = globalThis.fetch;

    try {
      env.aiProvider = 'groq';
      env.groqModel = 'openai/gpt-oss-20b';

      // 1. Missing GROQ_API_KEY -> 401, never falls back to demoFallback
      env.groqApiKey = '';
      await assert.rejects(
        () =>
          runStructuredAgent({
            agentName: 'Test Groq Agent',
            systemPrompt: 'Return JSON',
            userPrompt: 'Hello',
            schema: z.object({ ok: z.boolean() }),
            demoFallback: () => ({ ok: true }),
          }),
        (err) => err.statusCode === 401 && /GROQ_API_KEY/i.test(err.message)
      );

      // 2. Mocked HTTP 429 rate limit -> retries once (maxRetries=1) then throws 429
      env.groqApiKey = 'gsk_test_dummy_key_12345';
      let calls = 0;
      globalThis.fetch = async () => {
        calls++;
        return new Response(JSON.stringify({ error: { message: 'Rate limit reached' } }), {
          status: 429,
          headers: { 'content-type': 'application/json', 'retry-after': '0' },
        });
      };
      await assert.rejects(
        () =>
          runStructuredAgent({
            agentName: 'Test Groq Agent',
            systemPrompt: 'Return JSON',
            userPrompt: 'Hello',
            schema: z.object({ ok: z.boolean() }),
            maxRetries: 1,
            demoFallback: () => ({ ok: true }),
          }),
        (err) => err.statusCode === 429 && /rate limit/i.test(err.message)
      );
      assert.equal(calls, 2);

      // 3. Valid Groq completion -> isMockAi: false
      globalThis.fetch = async () =>
        new Response(
          JSON.stringify({
            choices: [{ message: { content: JSON.stringify({ ok: true }) } }],
            usage: { total_tokens: 42 },
          }),
          { status: 200, headers: { 'content-type': 'application/json' } }
        );
      const out = await runStructuredAgent({
        agentName: 'Test Groq Agent',
        systemPrompt: 'Return JSON',
        userPrompt: 'Hello',
        schema: z.object({ ok: z.boolean() }),
        demoFallback: () => ({ ok: false }),
      });
      assert.equal(out.aiMode, 'groq');
      assert.equal(out.provider, 'GroqCloud');
      assert.equal(out.isMockAi, false);
      assert.equal(out.modelUsed, 'openai/gpt-oss-20b');
      assert.equal(out.data.ok, true);
    } finally {
      globalThis.fetch = originalFetch;
      env.aiProvider = prevProvider;
      env.groqApiKey = prevKey;
      env.groqBaseUrl = prevBase;
      env.groqModel = prevModel;
    }
  });
});
