import { test, describe, before, after } from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import fs from 'node:fs';
import path from 'path';
import os from 'os';
import bcrypt from 'bcryptjs';
import { createDatabase, setDbForTesting } from '../src/db/database.js';
import { createApp } from '../src/app.js';
import { env } from '../src/config/env.js';

function makeMinimalPdf(lines) {
  const tc = lines.map((l, i) => `BT /F1 12 Tf 50 ${750 - i * 18} Td (${l}) Tj ET`).join('\n') + '\n';
  const objs = [
    '1 0 obj\n<< /Type /Catalog /Pages 2 0 R >>\nendobj\n',
    '2 0 obj\n<< /Type /Pages /Kids [3 0 R] /Count 1 >>\nendobj\n',
    '3 0 obj\n<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Contents 4 0 R /Resources << /Font << /F1 5 0 R >> >> >>\nendobj\n',
    `4 0 obj\n<< /Length ${Buffer.byteLength(tc)} >>\nstream\n${tc}endstream\nendobj\n`,
    '5 0 obj\n<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>\nendobj\n',
  ];
  let pdf = '%PDF-1.4\n';
  const offsets = [0];
  for (const obj of objs) {
    offsets.push(Buffer.byteLength(pdf));
    pdf += obj;
  }
  const xrefOffset = Buffer.byteLength(pdf);
  pdf += `xref\n0 ${objectsCount(objs)}\n0000000000 65535 f \n`;
  for (let i = 1; i <= objs.length; i++) {
    pdf += `${String(offsets[i]).padStart(10, '0')} 00000 n \n`;
  }
  pdf += `trailer\n<< /Size ${objectsCount(objs)} /Root 1 0 R >>\nstartxref\n${xrefOffset}\n%%EOF\n`;
  return Buffer.from(pdf, 'utf8');
}

function objectsCount(objs) {
  return objs.length + 1;
}

describe('Recruiter Authentication, Authorization & Ownership Isolation', () => {
  let server;
  let baseUrl;
  let db;
  let tempUploadDir;
  let tokenA;
  let tokenB;
  let jobIdA;
  let candIdA;

  before(async () => {
    env.aiProvider = 'demo';
    env.anthropicApiKey = '';
    db = createDatabase(':memory:');
    setDbForTesting(db);
    tempUploadDir = fs.mkdtempSync(path.join(os.tmpdir(), 'ats-auth-uploads-'));
    env.uploadDir = tempUploadDir;

    const app = createApp();
    server = http.createServer(app);
    await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
    baseUrl = `http://127.0.0.1:${server.address().port}`;
  });

  after(async () => {
    await new Promise((resolve) => server.close(resolve));
    fs.rmSync(tempUploadDir, { recursive: true, force: true });
  });

  test('Blocks unauthenticated and invalid-token access to all recruiter endpoints (401)', async () => {
    const protectedEndpoints = [
      ['GET', '/api/auth/me'],
      ['GET', '/api/jobs'],
      ['GET', '/api/candidates'],
      ['GET', '/api/resumes'],
      ['GET', '/api/dashboard/stats'],
      ['GET', '/api/connectors/status'],
    ];

    for (const [method, endpoint] of protectedEndpoints) {
      const res = await fetch(`${baseUrl}${endpoint}`, { method });
      assert.equal(res.status, 401, `${endpoint} should require auth`);

      const badRes = await fetch(`${baseUrl}${endpoint}`, {
        method,
        headers: { Authorization: 'Bearer invalid.jwt.token' },
      });
      assert.equal(badRes.status, 401, `${endpoint} should reject tampered token`);
    }

    // Health endpoint stays public without exposing secrets
    const healthRes = await fetch(`${baseUrl}/api/health`);
    assert.equal(healthRes.status, 200);
  });

  test('Rejects candidate registration and weak credentials (403 / 400)', async () => {
    const candReg = await fetch(`${baseUrl}/api/auth/register`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        name: 'Candidate User',
        email: 'candidate@example.com',
        password: 'Password123',
        role: 'candidate',
      }),
    });
    assert.equal(candReg.status, 403);

    const weakPw = await fetch(`${baseUrl}/api/auth/register`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        name: 'Recruiter One',
        email: 'rec1@example.com',
        password: 'short',
      }),
    });
    assert.equal(weakPw.status, 400);
  });

  test('Registers recruiter with bcrypt password hash, enforces duplicate check (409), and signs JWT', async () => {
    const res = await fetch(`${baseUrl}/api/auth/register`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        name: 'Recruiter Alpha',
        email: 'alpha@company.com',
        password: 'StrongPass123',
        company: 'Alpha Corp',
      }),
    });
    assert.equal(res.status, 201);
    const body = await res.json();
    assert.ok(body.token);
    assert.equal(body.recruiter.email, 'alpha@company.com');
    assert.equal(body.recruiter.role, 'recruiter');
    assert.equal(body.recruiter.password_hash, undefined);
    tokenA = body.token;

    // Verify password stored in SQLite is hashed with bcrypt (not plaintext)
    const row = db.prepare('SELECT password_hash FROM recruiters WHERE email = ?').get('alpha@company.com');
    assert.notEqual(row.password_hash, 'StrongPass123');
    assert.equal(await bcrypt.compare('StrongPass123', row.password_hash), true);

    // Duplicate email rejected with 409
    const dup = await fetch(`${baseUrl}/api/auth/register`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        name: 'Alpha Clone',
        email: 'ALPHA@company.com',
        password: 'StrongPass123',
      }),
    });
    assert.equal(dup.status, 409);
  });

  test('Login validates password, returns JWT, and /api/auth/me returns recruiter profile', async () => {
    const badLogin = await fetch(`${baseUrl}/api/auth/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email: 'alpha@company.com', password: 'WrongPassword1' }),
    });
    assert.equal(badLogin.status, 401);

    const okLogin = await fetch(`${baseUrl}/api/auth/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email: 'alpha@company.com', password: 'StrongPass123' }),
    });
    assert.equal(okLogin.status, 200);
    const loginBody = await okLogin.json();
    assert.ok(loginBody.token);
    tokenA = loginBody.token;

    const meRes = await fetch(`${baseUrl}/api/auth/me`, {
      headers: { Authorization: `Bearer ${tokenA}` },
    });
    assert.equal(meRes.status, 200);
    const meBody = await meRes.json();
    assert.equal(meBody.recruiter.email, 'alpha@company.com');
  });

  test('Enforces strict recruiter account ownership across jobs, resumes, and candidates (403)', async () => {
    // Recruiter A creates Job A and uploads Candidate A
    const jobRes = await fetch(`${baseUrl}/api/jobs`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${tokenA}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({
        title: 'Confidential AI Role (Alpha)',
        description: 'Private role belonging exclusively to Recruiter Alpha.',
      }),
    });
    assert.equal(jobRes.status, 201);
    jobIdA = (await jobRes.json()).job.id;

    const pdfBuf = makeMinimalPdf([
      'Private Candidate Alpha',
      'private.cand@example.com',
      '5 years of experience in Node.js, React, and PostgreSQL.',
    ]);
    const form = new FormData();
    form.append('jobId', String(jobIdA));
    form.append('resumes', new Blob([pdfBuf], { type: 'application/pdf' }), 'private_alpha.pdf');
    const upRes = await fetch(`${baseUrl}/api/resumes/upload`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${tokenA}` },
      body: form,
    });
    assert.equal(upRes.status, 200);
    candIdA = (await upRes.json()).results[0].candidateId;

    // Register Recruiter B
    const regB = await fetch(`${baseUrl}/api/auth/register`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        name: 'Recruiter Beta',
        email: 'beta@othercompany.com',
        password: 'BetaPass123',
        company: 'Beta Inc',
      }),
    });
    assert.equal(regB.status, 201);
    tokenB = (await regB.json()).token;

    // Recruiter B listings must NOT contain Alpha's private job or candidate
    const listJobsB = await (await fetch(`${baseUrl}/api/jobs`, { headers: { Authorization: `Bearer ${tokenB}` } })).json();
    assert.equal(listJobsB.jobs.some((j) => j.id === jobIdA), false);

    const listCandsB = await (await fetch(`${baseUrl}/api/candidates`, { headers: { Authorization: `Bearer ${tokenB}` } })).json();
    assert.equal(listCandsB.candidates.some((c) => c.id === candIdA), false);

    // Direct access by Recruiter B to Alpha's job, candidate, or PDF stream -> 403 Forbidden
    const getJobB = await fetch(`${baseUrl}/api/jobs/${jobIdA}`, { headers: { Authorization: `Bearer ${tokenB}` } });
    assert.equal(getJobB.status, 403);

    const delJobB = await fetch(`${baseUrl}/api/jobs/${jobIdA}`, { method: 'DELETE', headers: { Authorization: `Bearer ${tokenB}` } });
    assert.equal(delJobB.status, 403);

    const getCandB = await fetch(`${baseUrl}/api/candidates/${candIdA}`, { headers: { Authorization: `Bearer ${tokenB}` } });
    assert.equal(getCandB.status, 403);

    const getFileB = await fetch(`${baseUrl}/api/resumes/${candIdA}/file`, { headers: { Authorization: `Bearer ${tokenB}` } });
    assert.equal(getFileB.status, 403);
  });

  test('Logout revokes JWT server-side so subsequent requests are rejected (401)', async () => {
    const logoutRes = await fetch(`${baseUrl}/api/auth/logout`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${tokenB}` },
    });
    assert.equal(logoutRes.status, 200);

    const afterLogout = await fetch(`${baseUrl}/api/auth/me`, {
      headers: { Authorization: `Bearer ${tokenB}` },
    });
    assert.equal(afterLogout.status, 401);
  });
});
