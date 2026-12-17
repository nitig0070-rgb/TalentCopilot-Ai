import { Router } from 'express';
import { z } from 'zod';
import { getDb } from '../db/database.js';
import { hydrateJobRow, hydrateScreeningRow, orchestrateCandidateScreening } from '../agents/orchestrator.js';
import { aiAndUploadLimiter } from '../middleware/rateLimiter.js';
import { canAccessOwnedRecord } from '../middleware/auth.js';

const router = Router();

const runScreeningBodySchema = z.object({
  applicationIds: z.array(z.number()).optional(),
  customWeights: z.object({
    requiredSkills: z.number().min(0).max(100),
    relevantExperience: z.number().min(0).max(100),
    projectRelevance: z.number().min(0).max(100),
    preferredSkills: z.number().min(0).max(100),
    education: z.number().min(0).max(100),
  }).optional(),
}).optional();

router.post('/:jobId/run', aiAndUploadLimiter, async (req, res, next) => {
  try {
    const db = getDb();
    const jobId = Number(req.params.jobId);
    const jobRow = db.prepare('SELECT * FROM jobs WHERE id = ?').get(jobId);
    if (!jobRow) {
      return res.status(404).json({ error: 'Job not found.' });
    }
    if (!canAccessOwnedRecord(jobRow, req.recruiter.id)) {
      return res.status(403).json({ error: 'Access denied: you do not own this job.' });
    }

    const body = runScreeningBodySchema.parse(req.body || {});
    let apps;

    if (body?.applicationIds?.length) {
      const placeholders = body.applicationIds.map(() => '?').join(',');
      apps = db.prepare(`SELECT * FROM applications WHERE job_id = ? AND id IN (${placeholders})`).all(jobId, ...body.applicationIds);
    } else {
      apps = db.prepare('SELECT * FROM applications WHERE job_id = ?').all(jobId);
    }

    if (apps.length === 0) {
      return res.status(400).json({ error: 'No applications found for this job to screen.' });
    }

    const results = [];
    for (const app of apps) {
      const out = await orchestrateCandidateScreening(db, app.id, body?.customWeights || null, req.recruiterActor);
      results.push(out);
    }

    res.json({
      job: hydrateJobRow(jobRow),
      screenedCount: results.length,
      results,
    });
  } catch (err) {
    next(err);
  }
});

router.post('/application/:applicationId/run', aiAndUploadLimiter, async (req, res, next) => {
  try {
    const db = getDb();
    const appMeta = db.prepare(`
      SELECT a.id, c.recruiter_id, c.is_demo
      FROM applications a
      JOIN candidates c ON c.id = a.candidate_id
      WHERE a.id = ?
    `).get(Number(req.params.applicationId));
    if (!appMeta) {
      return res.status(404).json({ error: 'Application not found.' });
    }
    if (!canAccessOwnedRecord(appMeta, req.recruiter.id)) {
      return res.status(403).json({ error: 'Access denied: you do not own this application.' });
    }
    const body = runScreeningBodySchema.parse(req.body || {});
    const out = await orchestrateCandidateScreening(
      db,
      Number(req.params.applicationId),
      body?.customWeights || null,
      req.recruiterActor
    );
    res.json(out);
  } catch (err) {
    if (err.message === 'Application not found.') {
      return res.status(404).json({ error: err.message });
    }
    next(err);
  }
});

router.get('/:jobId/results', (req, res) => {
  const db = getDb();
  const jobId = Number(req.params.jobId);
  const job = db.prepare('SELECT * FROM jobs WHERE id = ?').get(jobId);
  if (!job) {
    return res.status(404).json({ error: 'Job not found.' });
  }
  if (!canAccessOwnedRecord(job, req.recruiter.id)) {
    return res.status(403).json({ error: 'Access denied: you do not own this job.' });
  }

  const rows = db.prepare(`
    SELECT a.id AS application_id, a.status, a.match_score, a.screening_summary,
      c.id AS candidate_id, c.name, c.email, c.total_experience_years, c.skills, c.is_demo,
      sr.*
    FROM applications a
    JOIN candidates c ON c.id = a.candidate_id
    LEFT JOIN screening_results sr ON sr.application_id = a.id
    WHERE a.job_id = ? AND (c.recruiter_id = ? OR c.is_demo = 1)
    ORDER BY COALESCE(a.match_score, -1) DESC
  `).all(jobId, req.recruiter.id);

  const formatted = rows.map((r) => ({
    applicationId: r.application_id,
    candidateId: r.candidate_id,
    candidateName: r.name,
    email: r.email,
    status: r.status,
    matchScore: r.match_score,
    screeningSummary: r.screening_summary,
    totalExperienceYears: r.total_experience_years,
    skills: JSON.parse(r.skills || '[]'),
    isDemo: Boolean(r.is_demo),
    screening: r.id ? hydrateScreeningRow(r) : null,
  }));

  res.json({ job: hydrateJobRow(job), results: formatted });
});

export default router;
