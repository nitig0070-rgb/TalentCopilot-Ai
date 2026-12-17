import Anthropic from '@anthropic-ai/sdk';
import { env, isClaudeConfigured, isGroqConfigured, resolveActiveProvider } from '../config/env.js';

let anthropicClient = null;

function getAnthropicClient() {
  if (!isClaudeConfigured()) return null;
  if (!anthropicClient) {
    anthropicClient = new Anthropic({ apiKey: env.anthropicApiKey });
  }
  return anthropicClient;
}

/**
 * Extracts JSON safely from LLM text response, handling markdown fences or surrounding prose.
 */
export function extractJsonFromText(rawText) {
  if (!rawText || typeof rawText !== 'string') {
    throw new Error('AI response is empty.');
  }
  const trimmed = rawText.trim();

  try {
    return JSON.parse(trimmed);
  } catch {
    const fenced = trimmed.match(/```(?:json)?\s*([\s\S]*?)\s*```/i);
    if (fenced && fenced[1]) {
      return JSON.parse(fenced[1].trim());
    }
    const firstBrace = trimmed.indexOf('{');
    const lastBrace = trimmed.lastIndexOf('}');
    if (firstBrace !== -1 && lastBrace > firstBrace) {
      return JSON.parse(trimmed.slice(firstBrace, lastBrace + 1));
    }
    throw new Error('Unable to extract valid JSON from AI response.');
  }
}

export async function checkOllamaHealth() {
  try {
    const res = await fetch(`${env.ollamaBaseUrl}/api/tags`, {
      signal: AbortSignal.timeout(2500),
    });
    if (!res.ok) {
      return { reachable: false, modelInstalled: false, models: [], error: `HTTP ${res.status}` };
    }
    const data = await res.json();
    const models = (data.models || []).map((m) => m.name);
    const targetBase = env.ollamaModel.split(':')[0];
    const modelInstalled = models.some((m) => m === env.ollamaModel || m.startsWith(`${targetBase}:`));
    return { reachable: true, modelInstalled, models };
  } catch (err) {
    return { reachable: false, modelInstalled: false, models: [], error: err.message };
  }
}

async function callGroq({ systemPrompt, userPrompt, maxTokens }) {
  if (!isGroqConfigured()) {
    const err = new Error('GROQ_API_KEY is not configured in backend/.env.');
    err.statusCode = 401;
    throw err;
  }

  const bodyPayload = {
    model: env.groqModel,
    temperature: 0.1,
    max_completion_tokens: Math.max(maxTokens, 3072),
    response_format: { type: 'json_object' },
    messages: [
      {
        role: 'system',
        content: `${systemPrompt}\n\nCRITICAL OUTPUT REQUIREMENT: Respond with ONLY a valid JSON object matching the exact schema requested. Do not include markdown fences, commentary, or extra text.`,
      },
      {
        role: 'user',
        content: userPrompt,
      },
    ],
  };

  if (/gpt-oss/i.test(env.groqModel)) {
    bodyPayload.reasoning_effort = 'low';
  }

  let res;
  try {
    res = await fetch(`${env.groqBaseUrl}/chat/completions`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${env.groqApiKey}`,
      },
      body: JSON.stringify(bodyPayload),
      signal: AbortSignal.timeout(env.groqTimeoutMs),
    });
  } catch (err) {
    if (err?.name === 'TimeoutError' || err?.name === 'AbortError') {
      const timeoutErr = new Error(`GroqCloud request timed out after ${Math.round(env.groqTimeoutMs / 1000)}s.`);
      timeoutErr.statusCode = 504;
      throw timeoutErr;
    }
    const netErr = new Error(`Unable to reach GroqCloud API at ${env.groqBaseUrl}: ${err.message}`);
    netErr.statusCode = 503;
    throw netErr;
  }

  if (!res.ok) {
    let detail = '';
    try {
      const errBody = await res.json();
      detail = errBody?.error?.message || JSON.stringify(errBody);
    } catch {
      detail = await res.text().catch(() => '');
    }

    if (res.status === 429) {
      const retryAfterSec = Number(res.headers.get('retry-after') || 0);
      const rateErr = new Error(`GroqCloud rate limit exceeded (429): ${detail || 'Too many requests.'}`);
      rateErr.statusCode = 429;
      rateErr.status = 429;
      if (retryAfterSec > 0 && Number.isFinite(retryAfterSec)) {
        rateErr.retryAfterMs = Math.min(retryAfterSec * 1000, 10000);
      }
      throw rateErr;
    }

    if (res.status === 401 || res.status === 403) {
      const authErr = new Error(`GroqCloud authentication failed (${res.status}): verify GROQ_API_KEY in backend/.env.`);
      authErr.statusCode = res.status;
      throw authErr;
    }

    if (res.status === 404) {
      const modelErr = new Error(`GroqCloud model "${env.groqModel}" not found: ${detail}`);
      modelErr.statusCode = 404;
      throw modelErr;
    }

    const apiErr = new Error(`GroqCloud API error (${res.status}): ${detail || 'Unknown error'}`);
    apiErr.statusCode = res.status >= 500 ? 502 : res.status;
    apiErr.status = res.status;
    throw apiErr;
  }

  const data = await res.json();
  const rawText = data?.choices?.[0]?.message?.content || '';
  if (!rawText) {
    throw new Error('GroqCloud returned an empty completion.');
  }

  return {
    rawText,
    usage: data?.usage || null,
  };
}

async function callAnthropic({ systemPrompt, userPrompt, maxTokens }) {
  const client = getAnthropicClient();
  if (!client) {
    const err = new Error('ANTHROPIC_API_KEY is not configured.');
    err.statusCode = 400;
    throw err;
  }

  const response = await client.messages.create({
    model: env.claudeModel,
    max_tokens: maxTokens,
    temperature: 0.1,
    system: `${systemPrompt}\n\nCRITICAL OUTPUT REQUIREMENT: Respond with ONLY valid JSON matching the requested schema. Do not include commentary, markdown prose, or explanations outside JSON.`,
    messages: [{ role: 'user', content: userPrompt }],
  });

  const textBlock = response.content?.find((b) => b.type === 'text');
  return {
    rawText: textBlock?.text || '',
    usage: response.usage || null,
  };
}

async function callOllama({ systemPrompt, userPrompt, maxTokens }) {
  let res;
  try {
    res = await fetch(`${env.ollamaBaseUrl}/api/chat`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        model: env.ollamaModel,
        stream: true,
        format: 'json',
        keep_alive: '15m',
        options: {
          temperature: 0.1,
          num_ctx: 4096,
          num_predict: Math.min(maxTokens, 900),
        },
        messages: [
          {
            role: 'system',
            content: `${systemPrompt}\n\nCRITICAL OUTPUT REQUIREMENT: Respond with ONLY a valid JSON object matching the exact schema requested. Do not include markdown fences, commentary, or extra text.`,
          },
          {
            role: 'user',
            content: userPrompt,
          },
        ],
      }),
      signal: AbortSignal.timeout(env.ollamaTimeoutMs),
    });
  } catch (err) {
    if (err?.name === 'TimeoutError' || err?.name === 'AbortError') {
      const timeoutErr = new Error(`Ollama request timed out after ${Math.round(env.ollamaTimeoutMs / 1000)}s.`);
      timeoutErr.statusCode = 504;
      throw timeoutErr;
    }
    const connErr = new Error(
      `Ollama server is unavailable at ${env.ollamaBaseUrl}. Ensure Ollama is installed and running ("ollama serve").`
    );
    connErr.statusCode = 503;
    throw connErr;
  }

  if (!res.ok) {
    let detail = '';
    try {
      const body = await res.json();
      detail = body?.error || JSON.stringify(body);
    } catch {
      detail = await res.text().catch(() => '');
    }

    if (res.status === 404 || /not found/i.test(detail)) {
      const modelErr = new Error(
        `Ollama model "${env.ollamaModel}" is not installed. Run "ollama pull ${env.ollamaModel}" first.`
      );
      modelErr.statusCode = 404;
      throw modelErr;
    }
    const apiErr = new Error(`Ollama API error (${res.status}): ${detail || 'Unknown error'}`);
    apiErr.statusCode = 502;
    throw apiErr;
  }

  const reader = res.body?.getReader();
  if (!reader) {
    throw new Error('Ollama response stream unavailable.');
  }

  const decoder = new TextDecoder();
  let buffer = '';
  let rawText = '';
  let finalMeta = {};

  while (true) {
    const { done, value } = await reader.read();
    if (done) break;
    buffer += decoder.decode(value, { stream: true });
    const lines = buffer.split('\n');
    buffer = lines.pop() || '';
    for (const line of lines) {
      const trimmed = line.trim();
      if (!trimmed) continue;
      try {
        const chunk = JSON.parse(trimmed);
        if (chunk?.message?.content) rawText += chunk.message.content;
        if (chunk?.done) finalMeta = chunk;
      } catch {
        // Ignore partial line until next chunk
      }
    }
  }
  if (buffer.trim()) {
    try {
      const chunk = JSON.parse(buffer.trim());
      if (chunk?.message?.content) rawText += chunk.message.content;
      if (chunk?.done) finalMeta = chunk;
    } catch {
      // Ignore trailing non-JSON
    }
  }

  return {
    rawText,
    usage: {
      prompt_eval_count: finalMeta?.prompt_eval_count ?? null,
      eval_count: finalMeta?.eval_count ?? null,
    },
  };
}

/**
 * Multi-provider structured agent runner supporting GroqCloud, Ollama (local), Anthropic Claude, and Demo Fallback.
 * Validates all LLM outputs against the provided Zod schema with automatic retries on transient errors or invalid JSON.
 */
export async function runStructuredAgent({
  agentName,
  systemPrompt,
  userPrompt,
  schema,
  maxTokens = 2500,
  demoFallback,
  maxRetries = 2,
}) {
  const activeProvider = resolveActiveProvider();

  if (activeProvider === 'demo') {
    if (typeof demoFallback !== 'function') {
      throw new Error(`No AI provider configured and no demo fallback provided for ${agentName}.`);
    }
    const fallbackData = await demoFallback();
    const validated = schema.parse(fallbackData);
    return {
      data: validated,
      aiMode: 'demo_fallback',
      provider: 'Demo Fallback',
      isMockAi: true,
      modelUsed: 'demo-heuristic-fallback',
      notice: 'DEMO MODE: Deterministic local fallback active (no live LLM invoked).',
    };
  }

  let lastError = null;
  let currentPrompt = userPrompt;

  for (let attempt = 0; attempt <= maxRetries; attempt++) {
    try {
      const { rawText, usage } =
        activeProvider === 'groq'
          ? await callGroq({ systemPrompt, userPrompt: currentPrompt, maxTokens })
          : activeProvider === 'ollama'
            ? await callOllama({ systemPrompt, userPrompt: currentPrompt, maxTokens })
            : await callAnthropic({ systemPrompt, userPrompt: currentPrompt, maxTokens });

      const parsedJson = extractJsonFromText(rawText);
      const validated = schema.parse(parsedJson);

      const metaByProvider = {
        groq: { aiMode: 'groq', provider: 'GroqCloud', modelUsed: env.groqModel },
        ollama: { aiMode: 'ollama', provider: 'Ollama (Local)', modelUsed: env.ollamaModel },
        anthropic: { aiMode: 'claude', provider: 'Anthropic Claude', modelUsed: env.claudeModel },
      };

      return {
        data: validated,
        ...metaByProvider[activeProvider],
        isMockAi: false,
        usage,
      };
    } catch (err) {
      lastError = err;
      const status = err?.statusCode || err?.status;
      const isValidationErr = err?.name === 'ZodError' || err?.message?.includes('JSON');
      const isTransient = status === 429 || (status >= 500 && status !== 503 && status !== 504);

      if ((!isValidationErr && !isTransient) || attempt === maxRetries) {
        break;
      }

      if (isValidationErr) {
        currentPrompt = `${userPrompt}\n\nPREVIOUS OUTPUT FAILED VALIDATION (${err.message}). Fix all missing or mistyped fields and return strictly valid JSON conforming to the exact schema.`;
      } else {
        const delayMs = err?.retryAfterMs || 600 * Math.pow(2, attempt);
        await new Promise((r) => setTimeout(r, delayMs));
      }
    }
  }

  const wrapped = new Error(`${agentName} failed (${activeProvider}): ${lastError?.message || 'Unknown AI error'}`);
  if (/credit balance is too low/i.test(lastError?.message || '')) {
    wrapped.statusCode = 402;
  } else if (lastError?.statusCode) {
    wrapped.statusCode = lastError.statusCode;
  } else if (lastError?.status && lastError.status >= 400 && lastError.status < 500) {
    wrapped.statusCode = lastError.status;
  } else {
    wrapped.statusCode = 502;
  }
  throw wrapped;
}
