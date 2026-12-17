import { Router } from 'express';
import { z } from 'zod';
import { getDb, logAudit } from '../db/database.js';
import { hydrateJobRow, orchestrateJobAnalysis } from '../agents/orchestrator.js';
import { DEFAULT_SCORING_WEIGHTS } from '../agents/candidateMatcherAgent.js';
import { aiAndUploadLimiter } from '../middleware/rateLimiter.js';
import { canAccessOwnedRecord } from '../middleware/auth.js';

const router = Router();

const weightsSchema = z.object({
  requiredSkills: z.number().min(0).max(100),
  relevantExperience: z.number().min(0).max(100),
  projectRelevance: z.number().min(0).max(100),
  preferredSkills: z.number().min(0).max(100),
  education: z.number().min(0).max(100),
});

const jobPayloadSchema = z.object({
  title: z.string().min(2).max(180),
  description: z.string().min(15),
  required_skills: z.array(z.string()).default([]),
  preferred_skills: z.array(z.string()).default([]),
  min_experience: z.coerce.number().min(0).max(50).default(0),
  max_experience: z.coerce.number().min(0).max(60).nullable().optional(),
  education_requirements: z.string().nullable().optional(),
  location: z.string().default('Remote'),
  employment_type: z.string().default('Full-time'),
  responsibilities: z.array(z.string()).default([]),
  evaluation_criteria: z.array(z.string()).default([]),
  scoring_weights: weightsSchema.optional(),
  status: z.enum(['Active', 'Paused', 'Closed']).default('Active'),
});

router.get('/', (req, res) => {
  const db = getDb();
  const { status, search } = req.query;

  let query = `
    SELECT j.*,
      (SELECT COUNT(*) FROM applications a JOIN candidates c ON c.id = a.candidate_id WHERE a.job_id = j.id AND (c.recruiter_id = ? OR c.is_demo = 1)) AS applicant_count,
      (SELECT COUNT(*) FROM applications a JOIN candidates c ON c.id = a.candidate_id WHERE a.job_id = j.id AND a.status = 'Shortlisted' AND (c.recruiter_id = ? OR c.is_demo = 1)) AS shortlisted_count,
      (SELECT ROUND(AVG(a.match_score), 1) FROM applications a JOIN candidates c ON c.id = a.candidate_id WHERE a.job_id = j.id AND a.match_score IS NOT NULL AND (c.recruiter_id = ? OR c.is_demo = 1)) AS avg_score
    FROM jobs j
    WHERE (j.recruiter_id = ? OR j.is_demo = 1)
  `;
  const rid = req.recruiter.id;
  const params = [rid, rid, rid, rid];

  if (status && status !== 'All') {
    query += ' AND j.status = ?';
    params.push(status);
  }
  if (search) {
    query += ' AND (j.title LIKE ? OR j.description LIKE ? OR j.location LIKE ?)';
    const term = `%${search}%`;
    params.push(term, term, term);
  }

  query += ' ORDER BY j.created_at DESC, j.id DESC';
  const rows = db.prepare(query).all(...params).map(hydrateJobRow);
  res.json({ jobs: rows });
});

router.get('/:id', (req, res, next) => {
  try {
    const db = getDb();
    const rid = req.recruiter.id;
    const row = db.prepare(`
      SELECT j.*,
        (SELECT COUNT(*) FROM applications a JOIN candidates c ON c.id = a.candidate_id WHERE a.job_id = j.id AND (c.recruiter_id = ? OR c.is_demo = 1)) AS applicant_count,
        (SELECT COUNT(*) FROM applications a JOIN candidates c ON c.id = a.candidate_id WHERE a.job_id = j.id AND a.status = 'Shortlisted' AND (c.recruiter_id = ? OR c.is_demo = 1)) AS shortlisted_count,
        (SELECT ROUND(AVG(a.match_score), 1) FROM applications a JOIN candidates c ON c.id = a.candidate_id WHERE a.job_id = j.id AND a.match_score IS NOT NULL AND (c.recruiter_id = ? OR c.is_demo = 1)) AS avg_score
      FROM jobs j WHERE j.id = ?
    `).get(rid, rid, rid, req.params.id);

    if (!row) {
      return res.status(404).json({ error: 'Job not found.' });
    }
    if (!canAccessOwnedRecord(row, rid)) {
      return res.status(403).json({ error: 'Access denied: you do not own this job description.' });
    }
    res.json({ job: hydrateJobRow(row) });
  } catch (err) {
    next(err);
  }
});

router.post('/', (req, res, next) => {
  try {
    const db = getDb();
    const parsed = jobPayloadSchema.parse(req.body);
    const weights = parsed.scoring_weights || DEFAULT_SCORING_WEIGHTS;

    const result = db.prepare(`
      INSERT INTO jobs (
        recruiter_id, title, description, required_skills, preferred_skills,
        min_experience, max_experience, education_requirements,
        location, employment_type, responsibilities, evaluation_criteria,
        scoring_weights, status, is_demo
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 0)
    `).run(
      req.recruiter.id,
      parsed.title,
      parsed.description,
      JSON.stringify(parsed.required_skills),
      JSON.stringify(parsed.preferred_skills),
      parsed.min_experience,
      parsed.max_experience ?? null,
      parsed.education_requirements || '',
      parsed.location,
      parsed.employment_type,
      JSON.stringify(parsed.responsibilities),
      JSON.stringify(parsed.evaluation_criteria),
      JSON.stringify(weights),
      parsed.status
    );

    logAudit(db, {
      actor: req.recruiterActor,
      action: 'CREATE_JOB',
      entityType: 'job',
      entityId: result.lastInsertRowid,
      details: { title: parsed.title },
    });

    const job = hydrateJobRow(db.prepare('SELECT * FROM jobs WHERE id = ?').get(result.lastInsertRowid));
    res.status(201).json({ job });
  } catch (err) {
    next(err);
  }
});

router.put('/:id', (req, res, next) => {
  try {
    const db = getDb();
    const existing = db.prepare('SELECT * FROM jobs WHERE id = ?').get(req.params.id);
    if (!existing) {
      return res.status(404).json({ error: 'Job not found.' });
    }
    if (!canAccessOwnedRecord(existing, req.recruiter.id)) {
      return res.status(403).json({ error: 'Access denied: you do not own this job description.' });
    }

    const parsed = jobPayloadSchema.partial().parse(req.body);
    const current = hydrateJobRow(existing);

    const updated = {
      title: parsed.title ?? current.title,
      description: parsed.description ?? current.description,
      required_skills: parsed.required_skills ?? current.required_skills,
      preferred_skills: parsed.preferred_skills ?? current.preferred_skills,
      min_experience: parsed.min_experience ?? current.min_experience,
      max_experience: parsed.max_experience !== undefined ? parsed.max_experience : current.max_experience,
      education_requirements: parsed.education_requirements !== undefined ? parsed.education_requirements : current.education_requirements,
      location: parsed.location ?? current.location,
      employment_type: parsed.employment_type ?? current.employment_type,
      responsibilities: parsed.responsibilities ?? current.responsibilities,
      evaluation_criteria: parsed.evaluation_criteria ?? current.evaluation_criteria,
      scoring_weights: parsed.scoring_weights ?? current.scoring_weights,
      status: parsed.status ?? current.status,
    };

    db.prepare(`
      UPDATE jobs SET
        title = ?, description = ?, required_skills = ?, preferred_skills = ?,
        min_experience = ?, max_experience = ?, education_requirements = ?,
        location = ?, employment_type = ?, responsibilities = ?, evaluation_criteria = ?,
        scoring_weights = ?, status = ?, updated_at = CURRENT_TIMESTAMP
      WHERE id = ?
    `).run(
      updated.title,
      updated.description,
      JSON.stringify(updated.required_skills),
      JSON.stringify(updated.preferred_skills),
      updated.min_experience,
      updated.max_experience,
      updated.education_requirements || '',
      updated.location,
      updated.employment_type,
      JSON.stringify(updated.responsibilities),
      JSON.stringify(updated.evaluation_criteria),
      JSON.stringify(updated.scoring_weights),
      updated.status,
      req.params.id
    );

    logAudit(db, {
      actor: req.recruiterActor,
      action: 'UPDATE_JOB',
      entityType: 'job',
      entityId: req.params.id,
      details: { title: updated.title, status: updated.status },
    });

    const job = hydrateJobRow(db.prepare('SELECT * FROM jobs WHERE id = ?').get(req.params.id));
    res.json({ job });
  } catch (err) {
    next(err);
  }
});

router.delete('/:id', (req, res, next) => {
  try {
    const db = getDb();
    const existing = db.prepare('SELECT id, title, recruiter_id, is_demo FROM jobs WHERE id = ?').get(req.params.id);
    if (!existing) {
      return res.status(404).json({ error: 'Job not found.' });
    }
    if (!canAccessOwnedRecord(existing, req.recruiter.id)) {
      return res.status(403).json({ error: 'Access denied: you do not own this job description.' });
    }

    db.prepare('DELETE FROM jobs WHERE id = ?').run(req.params.id);
    logAudit(db, {
      actor: req.recruiterActor,
      action: 'DELETE_JOB',
      entityType: 'job',
      entityId: req.params.id,
      details: { title: existing.title },
    });

    res.json({ deleted: true, id: Number(req.params.id) });
  } catch (err) {
    next(err);
  }
});

router.post('/:id/analyze', aiAndUploadLimiter, async (req, res, next) => {
  try {
    const db = getDb();
    const existing = db.prepare('SELECT id, recruiter_id, is_demo FROM jobs WHERE id = ?').get(req.params.id);
    if (!existing) {
      return res.status(404).json({ error: 'Job not found.' });
    }
    if (!canAccessOwnedRecord(existing, req.recruiter.id)) {
      return res.status(403).json({ error: 'Access denied: you do not own this job description.' });
    }
    const out = await orchestrateJobAnalysis(db, Number(req.params.id), req.recruiterActor);
    res.json(out);
  } catch (err) {
    if (err.message === 'Job not found.') {
      return res.status(404).json({ error: err.message });
    }
    next(err);
  }
});

export default router;
