import { test, describe, before, after } from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import fs from 'node:fs';
import path from 'path';
import os from 'os';
import { createDatabase, setDbForTesting } from '../src/db/database.js';
import { createApp } from '../src/app.js';
import { createRecruitmentMcpServer } from '../src/mcp/mcpServer.js';
import { env } from '../src/config/env.js';

/**
 * Generates a valid minimal PDF buffer containing extractable ASCII text lines.
 */
function buildSamplePdfBuffer(lines) {
  const escaped = lines.map((l) =>
    l.replace(/\\/g, '\\\\').replace(/\(/g, '\\(').replace(/\)/g, '\\)')
  );
  const textCommands = escaped
    .map((line, idx) => `BT /F1 12 Tf 50 ${750 - idx * 18} Td (${line}) Tj ET`)
    .join('\n');
  const streamContent = `${textCommands}\n`;

  const objects = [
    '1 0 obj\n<< /Type /Catalog /Pages 2 0 R >>\nendobj\n',
    '2 0 obj\n<< /Type /Pages /Kids [3 0 R] /Count 1 >>\nendobj\n',
    '3 0 obj\n<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Contents 4 0 R /Resources << /Font << /F1 5 0 R >> >> >>\nendobj\n',
    `4 0 obj\n<< /Length ${Buffer.byteLength(streamContent)} >>\nstream\n${streamContent}endstream\nendobj\n`,
    '5 0 obj\n<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>\nendobj\n',
  ];

  let pdf = '%PDF-1.4\n';
  const offsets = [0];
  for (const obj of objects) {
    offsets.push(Buffer.byteLength(pdf));
    pdf += obj;
  }
  const xrefOffset = Buffer.byteLength(pdf);
  pdf += `xref\n0 ${objects.length + 1}\n`;
  pdf += '0000000000 65535 f \n';
  for (let i = 1; i <= objects.length; i++) {
    pdf += `${String(offsets[i]).padStart(10, '0')} 00000 n \n`;
  }
  pdf += `trailer\n<< /Size ${objects.length + 1} /Root 1 0 R >>\nstartxref\n${xrefOffset}\n%%EOF\n`;
  return Buffer.from(pdf, 'utf8');
}

describe('AI Recruitment Copilot — End-to-End Integration Tests (Cases 1–10)', () => {
  let server;
  let baseUrl;
  let tempUploadDir;
  let authToken;
  let createdJobId;
  let createdCandidateId;
  let createdApplicationId;

  const authHeaders = (extra = {}) => ({
    Authorization: `Bearer ${authToken}`,
    ...extra,
  });

  before(async () => {
    // Keep integration tests deterministic and offline without external/local LLM latency
    env.aiProvider = 'demo';
    env.anthropicApiKey = '';
    const testDb = createDatabase(':memory:');
    setDbForTesting(testDb);
    tempUploadDir = fs.mkdtempSync(path.join(os.tmpdir(), 'ats-test-uploads-'));
    env.uploadDir = tempUploadDir;

    const app = createApp();
    server = http.createServer(app);
    await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
    const addr = server.address();
    baseUrl = `http://127.0.0.1:${addr.port}`;

    // Register an authenticated recruiter for the workflow test suite
    const regRes = await fetch(`${baseUrl}/api/auth/register`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        name: 'Workflow Test Recruiter',
        email: 'workflow.recruiter@example.com',
        password: 'Password123',
        company: 'TalentPilot QA',
      }),
    });
    assert.equal(regRes.status, 201);
    const regBody = await regRes.json();
    authToken = regBody.token;
  });

  after(async () => {
    await new Promise((resolve) => server.close(resolve));
    fs.rmSync(tempUploadDir, { recursive: true, force: true });
  });

  test('Test Case 1: Create a new Job Description', async () => {
    const res = await fetch(`${baseUrl}/api/jobs`, {
      method: 'POST',
      headers: authHeaders({ 'Content-Type': 'application/json' }),
      body: JSON.stringify({
        title: 'Staff Backend AI Engineer',
        description:
          'Build scalable Node.js and PostgreSQL services with React admin dashboards and LLM Integration. Preferred: Docker and Redis. 5+ years of experience required. Bachelor degree in Computer Science.',
        location: 'Remote',
        min_experience: 5,
      }),
    });
    assert.equal(res.status, 201);
    const body = await res.json();
    assert.ok(body.job.id);
    assert.equal(body.job.title, 'Staff Backend AI Engineer');
    createdJobId = body.job.id;
  });

  test('Test Case 2: Analyze the JD using AI Agent 1', async () => {
    const res = await fetch(`${baseUrl}/api/jobs/${createdJobId}/analyze`, {
      method: 'POST',
      headers: authHeaders(),
    });
    const body = await res.json();
    assert.equal(res.status, 200, `Analyze failed: ${JSON.stringify(body)}`);
    assert.ok(Array.isArray(body.job.required_skills));
    assert.ok(body.job.required_skills.length > 0, 'Should extract mandatory skills');
    assert.ok(body.aiMeta.aiMode === 'claude' || body.aiMeta.aiMode === 'demo_fallback');
  });

  test('Test Case 3 & 4: Upload multiple PDF resumes, extract details, and detect duplicates', async () => {
    const resume1 = buildSamplePdfBuffer([
      'Jordan Patel',
      'jordan.patel@example.com',
      '+1 415 555 0199',
      '6 years of experience building distributed Node.js, PostgreSQL, React, Docker, and LLM Integration systems.',
      'Education: B.S. in Computer Science, Stanford University 2018',
      'Experience',
      'Senior Backend Engineer at VectorScale',
      'Built high-throughput REST APIs with Redis caching and TypeScript.',
      'Projects',
      'Agentic ATS Pipeline using Claude API and SQLite',
    ]);

    const resume2 = buildSamplePdfBuffer([
      'Taylor Brooks',
      'taylor.brooks@example.com',
      '2 years of experience in frontend React and Tailwind CSS.',
      'Projects',
      'Marketing Component Library',
    ]);

    const form = new FormData();
    form.append('jobId', String(createdJobId));
    form.append('autoScreen', 'false');
    form.append('resumes', new Blob([resume1], { type: 'application/pdf' }), 'jordan_patel.pdf');
    form.append('resumes', new Blob([resume2], { type: 'application/pdf' }), 'taylor_brooks.pdf');

    const res = await fetch(`${baseUrl}/api/resumes/upload`, {
      method: 'POST',
      headers: authHeaders(),
      body: form,
    });
    const body = await res.json();
    assert.equal(res.status, 200, `Upload failed: ${JSON.stringify(body)}`);
    assert.equal(body.summary.uploadedCount, 2);
    assert.equal(body.results[0].candidate.email, 'jordan.patel@example.com');
    assert.ok(body.results[0].candidate.skills.includes('Node.js'));

    createdCandidateId = body.results[0].candidateId;
    createdApplicationId = body.results[0].applicationId;

    // Upload duplicate of resume1 -> must be detected via SHA-256
    const dupForm = new FormData();
    dupForm.append('jobId', String(createdJobId));
    dupForm.append('resumes', new Blob([resume1], { type: 'application/pdf' }), 'jordan_copy.pdf');
    const dupRes = await fetch(`${baseUrl}/api/resumes/upload`, {
      method: 'POST',
      headers: authHeaders(),
      body: dupForm,
    });
    const dupBody = await dupRes.json();
    assert.equal(dupBody.summary.duplicateCount, 1);
    assert.equal(dupBody.results[0].duplicate, true);
  });

  test('Test Case 5 & 6: Compare candidate profiles against JD and verify scores + evidence', async () => {
    const res = await fetch(`${baseUrl}/api/screening/${createdJobId}/run`, {
      method: 'POST',
      headers: authHeaders({ 'Content-Type': 'application/json' }),
      body: JSON.stringify({}),
    });
    const body = await res.json();
    assert.equal(res.status, 200, `Screening failed: ${JSON.stringify(body)}`);
    assert.equal(body.screenedCount, 2);

    const first = body.results[0];
    assert.ok(typeof first.application.match_score === 'number');
    assert.ok(first.screening.evaluation_breakdown.requiredSkills);
    assert.ok(Array.isArray(first.screening.supporting_evidence));
    assert.ok(first.screening.supporting_evidence.length > 0);

    // Check unknown_fields flagged on resume2 (no education / phone)
    const second = body.results[1];
    assert.ok(second.screening.unknown_fields.includes('education'));
  });

  test('Test Case 7: Generate candidate-specific interview questions', async () => {
    const res = await fetch(`${baseUrl}/api/interviews/${createdApplicationId}/generate`, {
      method: 'POST',
      headers: authHeaders({ 'Content-Type': 'application/json' }),
      body: JSON.stringify({ difficulty: 'Advanced', count: 5 }),
    });
    const body = await res.json();
    assert.equal(res.status, 200, `Questions failed: ${JSON.stringify(body)}`);
    assert.ok(body.questions.length >= 4);
    assert.ok(body.questions[0].evaluation_points.length > 0);
  });

  test('Test Case 8: Update candidate status (human recruiter decision)', async () => {
    const res = await fetch(`${baseUrl}/api/candidates/${createdCandidateId}/status`, {
      method: 'PUT',
      headers: authHeaders({ 'Content-Type': 'application/json' }),
      body: JSON.stringify({ status: 'Shortlisted', applicationId: createdApplicationId }),
    });
    const body = await res.json();
    assert.equal(res.status, 200, `Status update failed: ${JSON.stringify(body)}`);
    assert.equal(body.application.status, 'Shortlisted');
  });

  test('Test Case 9: Verify dashboard statistics reflect actual SQLite records', async () => {
    const res = await fetch(`${baseUrl}/api/dashboard/stats`, {
      headers: authHeaders(),
    });
    const body = await res.json();
    assert.equal(res.status, 200, `Dashboard failed: ${JSON.stringify(body)}`);
    assert.equal(body.metrics.totalCandidates, 2);
    assert.equal(body.metrics.totalActiveJobs, 1);
    assert.equal(body.metrics.totalShortlisted, 1);
    assert.ok(body.metrics.averageMatchScore > 0);
  });

  test('Test Case 10: Invalid PDF and missing record error handling', async () => {
    const badForm = new FormData();
    badForm.append('resumes', new Blob(['NOT_A_PDF_CONTENT'], { type: 'application/pdf' }), 'malicious.pdf');
    const res = await fetch(`${baseUrl}/api/resumes/upload`, {
      method: 'POST',
      headers: authHeaders(),
      body: badForm,
    });
    assert.equal(res.status, 400);
    const body = await res.json();
    assert.equal(body.results[0].status, 'error');
    assert.match(body.results[0].error, /Invalid PDF signature/i);

    const missingRes = await fetch(`${baseUrl}/api/jobs/999999`, {
      headers: authHeaders(),
    });
    assert.equal(missingRes.status, 404);
  });

  test('Bonus Verification: CSV Export & MCP Server instantiation', async () => {
    const csvRes = await fetch(`${baseUrl}/api/candidates/export/csv`, {
      headers: authHeaders(),
    });
    assert.equal(csvRes.status, 200);
    const csvText = await csvRes.text();
    assert.match(csvText, /Jordan Patel/);

    const mcp = createRecruitmentMcpServer();
    assert.ok(mcp);
  });
});
