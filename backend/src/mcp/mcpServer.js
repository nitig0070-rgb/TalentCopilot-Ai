import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { StdioServerTransport } from '@modelcontextprotocol/sdk/server/stdio.js';
import { z } from 'zod';
import { env } from '../config/env.js';
import { getDb, logAudit } from '../db/database.js';
import {
  hydrateCandidateRow,
  hydrateJobRow,
  hydrateScreeningRow,
  orchestrateInterviewQuestions,
} from '../agents/orchestrator.js';

function assertAuthorized(authToken) {
  if (!authToken || authToken !== env.recruiterApiToken) {
    throw new Error('Unauthorized: Valid recruiter authToken is required to modify candidate records.');
  }
}

export function createRecruitmentMcpServer() {
  const server = new McpServer({
    name: 'ai-recruitment-copilot-mcp',
    version: '1.0.0',
  });

  server.tool(
    'get_job_details',
    'Fetch job description details, requirements, and scoring weights by jobId.',
    { jobId: z.number().int().positive() },
    async ({ jobId }) => {
      const db = getDb();
      const row = db.prepare('SELECT * FROM jobs WHERE id = ?').get(jobId);
      if (!row) {
        return { content: [{ type: 'text', text: JSON.stringify({ error: 'Job not found' }) }], isError: true };
      }
      return { content: [{ type: 'text', text: JSON.stringify(hydrateJobRow(row), null, 2) }] };
    }
  );

  server.tool(
    'get_candidate_details',
    'Fetch structured candidate profile and application statuses by candidateId (excludes raw resume dump for privacy).',
    { candidateId: z.number().int().positive() },
    async ({ candidateId }) => {
      const db = getDb();
      const row = db.prepare('SELECT * FROM candidates WHERE id = ?').get(candidateId);
      if (!row) {
        return { content: [{ type: 'text', text: JSON.stringify({ error: 'Candidate not found' }) }], isError: true };
      }
      const hydrated = hydrateCandidateRow(row);
      delete hydrated.raw_text;
      const apps = db.prepare('SELECT id, job_id, status, match_score, screening_summary FROM applications WHERE candidate_id = ?').all(candidateId);
      return { content: [{ type: 'text', text: JSON.stringify({ candidate: hydrated, applications: apps }, null, 2) }] };
    }
  );

  server.tool(
    'search_candidates',
    'Search candidates by skill, name, status, or jobId.',
    {
      query: z.string().optional(),
      jobId: z.number().int().positive().optional(),
      status: z.string().optional(),
    },
    async ({ query, jobId, status }) => {
      const db = getDb();
      let sql = `
        SELECT c.id, c.name, c.email, c.total_experience_years, c.skills,
               a.id AS application_id, a.status, a.match_score, j.title AS job_title
        FROM candidates c
        LEFT JOIN applications a ON a.candidate_id = c.id
        LEFT JOIN jobs j ON j.id = a.job_id
        WHERE 1=1
      `;
      const params = [];
      if (jobId) {
        sql += ' AND a.job_id = ?';
        params.push(jobId);
      }
      if (status) {
        sql += ' AND a.status = ?';
        params.push(status);
      }
      if (query) {
        sql += ' AND (c.name LIKE ? OR c.skills LIKE ? OR j.title LIKE ?)';
        const t = `%${query}%`;
        params.push(t, t, t);
      }
      sql += ' ORDER BY COALESCE(a.match_score, -1) DESC LIMIT 25';
      const rows = db.prepare(sql).all(...params).map((r) => ({ ...r, skills: JSON.parse(r.skills || '[]') }));
      return { content: [{ type: 'text', text: JSON.stringify({ candidates: rows }, null, 2) }] };
    }
  );

  server.tool(
    'get_candidate_screening_results',
    'Retrieve explainable screening breakdown and evidence for an applicationId.',
    { applicationId: z.number().int().positive() },
    async ({ applicationId }) => {
      const db = getDb();
      const row = db.prepare('SELECT * FROM screening_results WHERE application_id = ?').get(applicationId);
      if (!row) {
        return { content: [{ type: 'text', text: JSON.stringify({ error: 'Screening result not found' }) }], isError: true };
      }
      return { content: [{ type: 'text', text: JSON.stringify(hydrateScreeningRow(row), null, 2) }] };
    }
  );

  server.tool(
    'update_candidate_status',
    'Update application pipeline status (requires valid recruiter authToken).',
    {
      applicationId: z.number().int().positive(),
      status: z.enum(['Applied', 'Screening', 'Shortlisted', 'Interview', 'Selected', 'Rejected', 'Withdrawn']),
      authToken: z.string(),
    },
    async ({ applicationId, status, authToken }) => {
      try {
        assertAuthorized(authToken);
        const db = getDb();
        const app = db.prepare('SELECT * FROM applications WHERE id = ?').get(applicationId);
        if (!app) {
          return { content: [{ type: 'text', text: JSON.stringify({ error: 'Application not found' }) }], isError: true };
        }
        db.prepare('UPDATE applications SET status = ?, updated_at = CURRENT_TIMESTAMP WHERE id = ?').run(status, applicationId);
        logAudit(db, {
          actor: 'MCP Authorized Recruiter',
          action: 'MCP_UPDATE_CANDIDATE_STATUS',
          entityType: 'application',
          entityId: applicationId,
          details: { previousStatus: app.status, newStatus: status },
        });
        return { content: [{ type: 'text', text: JSON.stringify({ updated: true, applicationId, status }) }] };
      } catch (err) {
        return { content: [{ type: 'text', text: JSON.stringify({ error: err.message }) }], isError: true };
      }
    }
  );

  server.tool(
    'generate_interview_questions',
    'Generate tailored interview questions for an applicationId (requires valid recruiter authToken).',
    {
      applicationId: z.number().int().positive(),
      difficulty: z.enum(['Beginner', 'Intermediate', 'Advanced']).default('Intermediate'),
      authToken: z.string(),
    },
    async ({ applicationId, difficulty, authToken }) => {
      try {
        assertAuthorized(authToken);
        const db = getDb();
        const out = await orchestrateInterviewQuestions(db, applicationId, {
          difficulty,
          actor: 'MCP Authorized Recruiter',
        });
        return { content: [{ type: 'text', text: JSON.stringify(out, null, 2) }] };
      } catch (err) {
        return { content: [{ type: 'text', text: JSON.stringify({ error: err.message }) }], isError: true };
      }
    }
  );

  return server;
}

// Run standalone over stdio when executed directly
if (process.argv[1] && process.argv[1].endsWith('mcpServer.js')) {
  const server = createRecruitmentMcpServer();
  const transport = new StdioServerTransport();
  await server.connect(transport);
}
