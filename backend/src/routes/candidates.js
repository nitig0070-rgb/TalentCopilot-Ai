import { Router } from 'express';
import { z } from 'zod';
import { getDb, logAudit } from '../db/database.js';
import { hydrateCandidateRow, hydrateJobRow, hydrateScreeningRow } from '../agents/orchestrator.js';
import { triggerN8nEvent } from '../services/connectorsService.js';
import { canAccessOwnedRecord } from '../middleware/auth.js';

const router = Router();

const VALID_STATUSES = ['Applied', 'Screening', 'Shortlisted', 'Interview', 'Selected', 'Rejected', 'Withdrawn'];

const statusSchema = z.object({
  status: z.enum(VALID_STATUSES),
  applicationId: z.number().optional(),
  reason: z.string().max(500).optional(),
});

const noteSchema = z.object({
  applicationId: z.number(),
  note: z.string().min(1).max(2000),
});

function queryCandidateRows(db, filters, recruiterId) {
  const { search, jobId, status, minScore, maxScore, sortBy = 'score_desc', recordType } = filters;

  let query = `
    SELECT
      a.id AS application_id,
      a.status AS application_status,
      a.match_score,
      a.screening_summary,
      a.created_at AS applied_at,
      a.updated_at AS status_updated_at,
      j.id AS job_id,
      j.title AS job_title,
      c.*
    FROM candidates c
    LEFT JOIN applications a ON a.candidate_id = c.id
    LEFT JOIN jobs j ON j.id = a.job_id
    WHERE (c.recruiter_id = ? OR c.is_demo = 1)
  `;
  const params = [recruiterId];

  if (jobId && jobId !== 'all') {
    query += ' AND a.job_id = ?';
    params.push(Number(jobId));
  }
  if (status && status !== 'All') {
    query += ' AND a.status = ?';
    params.push(status);
  }
  if (minScore !== undefined && minScore !== '') {
    query += ' AND a.match_score >= ?';
    params.push(Number(minScore));
  }
  if (maxScore !== undefined && maxScore !== '') {
    query += ' AND a.match_score <= ?';
    params.push(Number(maxScore));
  }
  if (recordType === 'real') {
    query += ' AND c.is_demo = 0';
  } else if (recordType === 'demo') {
    query += ' AND c.is_demo = 1';
  }
  if (search) {
    query += ' AND (c.name LIKE ? OR c.email LIKE ? OR c.skills LIKE ? OR j.title LIKE ?)';
    const term = `%${search}%`;
    params.push(term, term, term, term);
  }

  const sortMap = {
    score_desc: 'COALESCE(a.match_score, -1) DESC, c.created_at DESC',
    score_asc: 'COALESCE(a.match_score, 999) ASC, c.created_at DESC',
    date_desc: 'c.created_at DESC, c.id DESC',
    date_asc: 'c.created_at ASC, c.id ASC',
    name_asc: 'COALESCE(c.name, c.original_filename) ASC',
  };
  query += ` ORDER BY ${sortMap[sortBy] || sortMap.score_desc}`;

  return db.prepare(query).all(...params).map((row) => ({
    ...hydrateCandidateRow(row),
    application_id: row.application_id,
    application_status: row.application_status || 'Applied',
    match_score: row.match_score,
    screening_summary: row.screening_summary,
    applied_at: row.applied_at || row.created_at,
    status_updated_at: row.status_updated_at,
    job_id: row.job_id,
    job_title: row.job_title,
  }));
}

router.get('/', (req, res) => {
  const db = getDb();
  const candidates = queryCandidateRows(db, req.query, req.recruiter.id);
  res.json({ candidates });
});

router.get('/compare', (req, res) => {
  const db = getDb();
  const rawIds = String(req.query.ids || '')
    .split(',')
    .map((x) => Number(x.trim()))
    .filter((n) => Number.isInteger(n) && n > 0);

  if (rawIds.length < 2) {
    return res.status(400).json({ error: 'Provide at least 2 candidate IDs to compare.' });
  }

  const placeholders = rawIds.map(() => '?').join(',');
  const rows = db.prepare(`
    SELECT a.id AS application_id, a.status AS application_status, a.match_score, a.screening_summary,
      j.id AS job_id, j.title AS job_title, j.required_skills AS job_required_skills,
      c.*
    FROM candidates c
    LEFT JOIN applications a ON a.candidate_id = c.id
    LEFT JOIN jobs j ON j.id = a.job_id
    WHERE c.id IN (${placeholders}) AND (c.recruiter_id = ? OR c.is_demo = 1)
  `).all(...rawIds, req.recruiter.id);

  const comparison = rows.map((row) => {
    const screening = row.application_id
      ? hydrateScreeningRow(db.prepare('SELECT * FROM screening_results WHERE application_id = ?').get(row.application_id))
      : null;
    return {
      ...hydrateCandidateRow(row),
      application_id: row.application_id,
      application_status: row.application_status,
      match_score: row.match_score,
      screening_summary: row.screening_summary,
      job_id: row.job_id,
      job_title: row.job_title,
      screening,
    };
  });

  res.json({ comparison });
});

router.get('/export/csv', (req, res) => {
  const db = getDb();
  const candidates = queryCandidateRows(db, req.query, req.recruiter.id);

  const escapeCsv = (val) => {
    const s = String(val ?? '');
    if (s.includes(',') || s.includes('"') || s.includes('\n')) {
      return `"${s.replace(/"/g, '""')}"`;
    }
    return s;
  };

  const headers = ['Candidate ID', 'Name', 'Email', 'Job Title', 'Experience (Years)', 'Skills', 'Match Score', 'Status', 'Record Type', 'Applied At'];
  const lines = [
    headers.join(','),
    ...candidates.map((c) => [
      c.id,
      c.name || c.original_filename || 'Unnamed',
      c.email || '',
      c.job_title || 'Unassigned',
      c.total_experience_years ?? 'Unknown',
      (c.skills || []).join('; '),
      c.match_score ?? 'Not Screened',
      c.application_status,
      c.is_demo ? 'Demo' : 'Real',
      c.applied_at,
    ].map(escapeCsv).join(',')),
  ];

  res.setHeader('Content-Type', 'text/csv; charset=utf-8');
  res.setHeader('Content-Disposition', 'attachment; filename="candidates_report.csv"');
  res.send(lines.join('\n'));
});

router.get('/:id', (req, res, next) => {
  try {
    const db = getDb();
    const candRow = db.prepare('SELECT * FROM candidates WHERE id = ?').get(req.params.id);
    if (!candRow) {
      return res.status(404).json({ error: 'Candidate not found.' });
    }
    if (!canAccessOwnedRecord(candRow, req.recruiter.id)) {
      return res.status(403).json({ error: 'Access denied: you do not own this candidate record.' });
    }
    const candidate = hydrateCandidateRow(candRow);

    const applications = db.prepare(`
      SELECT a.*, j.title AS job_title, j.location AS job_location, j.required_skills AS job_required_skills
      FROM applications a
      JOIN jobs j ON j.id = a.job_id
      WHERE a.candidate_id = ?
      ORDER BY a.created_at DESC
    `).all(candidate.id).map((app) => {
      const screening = hydrateScreeningRow(
        db.prepare('SELECT * FROM screening_results WHERE application_id = ?').get(app.id)
      );
      const questions = db.prepare('SELECT * FROM interview_questions WHERE application_id = ? ORDER BY id DESC')
        .all(app.id)
        .map((q) => ({ ...q, evaluation_points: JSON.parse(q.evaluation_points || '[]') }));
      const notes = db.prepare('SELECT * FROM recruiter_notes WHERE application_id = ? ORDER BY created_at DESC, id DESC').all(app.id);
      const schedules = db.prepare('SELECT * FROM interview_schedules WHERE application_id = ? ORDER BY created_at DESC').all(app.id);

      return {
        ...app,
        job_required_skills: JSON.parse(app.job_required_skills || '[]'),
        screening,
        questions,
        notes,
        schedules,
      };
    });

    const appIds = applications.map((a) => String(a.id));
    let timeline = [];
    if (appIds.length > 0) {
      const placeholders = appIds.map(() => '?').join(',');
      timeline = db.prepare(`
        SELECT * FROM audit_logs
        WHERE (entity_type = 'candidate' AND entity_id = ?)
           OR (entity_type = 'application' AND entity_id IN (${placeholders}))
        ORDER BY created_at DESC, id DESC
        LIMIT 30
      `).all(String(candidate.id), ...appIds);
    } else {
      timeline = db.prepare(`
        SELECT * FROM audit_logs
        WHERE entity_type = 'candidate' AND entity_id = ?
        ORDER BY created_at DESC, id DESC
        LIMIT 30
      `).all(String(candidate.id));
    }

    res.json({
      candidate,
      applications,
      timeline: timeline.map((t) => ({ ...t, details: JSON.parse(t.details || '{}') })),
    });
  } catch (err) {
    next(err);
  }
});

router.put('/:id/status', async (req, res, next) => {
  try {
    const db = getDb();
    const parsed = statusSchema.parse(req.body);

    const cand = db.prepare('SELECT id, recruiter_id, is_demo, name FROM candidates WHERE id = ?').get(req.params.id);
    if (!cand) {
      return res.status(404).json({ error: 'Candidate not found.' });
    }
    if (!canAccessOwnedRecord(cand, req.recruiter.id)) {
      return res.status(403).json({ error: 'Access denied: you do not own this candidate record.' });
    }

    let app;
    if (parsed.applicationId) {
      app = db.prepare('SELECT * FROM applications WHERE id = ? AND candidate_id = ?').get(parsed.applicationId, cand.id);
    } else {
      app = db.prepare('SELECT * FROM applications WHERE candidate_id = ? ORDER BY id DESC LIMIT 1').get(cand.id);
    }

    if (!app) {
      return res.status(404).json({ error: 'Application record not found for candidate.' });
    }

    const previousStatus = app.status;
    db.prepare('UPDATE applications SET status = ?, updated_at = CURRENT_TIMESTAMP WHERE id = ?').run(parsed.status, app.id);

    logAudit(db, {
      actor: req.recruiterActor,
      action: 'UPDATE_CANDIDATE_STATUS',
      entityType: 'application',
      entityId: app.id,
      details: { previousStatus, newStatus: parsed.status, reason: parsed.reason || null },
    });

    const n8nResult = await triggerN8nEvent('candidate.status_changed', {
      applicationId: app.id,
      candidateId: cand.id,
      previousStatus,
      newStatus: parsed.status,
    });

    const updatedApp = db.prepare('SELECT * FROM applications WHERE id = ?').get(app.id);
    res.json({ application: updatedApp, n8nResult });
  } catch (err) {
    next(err);
  }
});

router.get('/:id/screening', (req, res) => {
  const db = getDb();
  const cand = db.prepare('SELECT id, recruiter_id, is_demo FROM candidates WHERE id = ?').get(req.params.id);
  if (!cand) {
    return res.status(404).json({ error: 'Candidate not found.' });
  }
  if (!canAccessOwnedRecord(cand, req.recruiter.id)) {
    return res.status(403).json({ error: 'Access denied: you do not own this candidate record.' });
  }
  const app = db.prepare('SELECT * FROM applications WHERE candidate_id = ? ORDER BY id DESC LIMIT 1').get(req.params.id);
  if (!app) {
    return res.status(404).json({ error: 'No application found for this candidate.' });
  }
  const screening = hydrateScreeningRow(db.prepare('SELECT * FROM screening_results WHERE application_id = ?').get(app.id));
  const job = hydrateJobRow(db.prepare('SELECT * FROM jobs WHERE id = ?').get(app.job_id));
  res.json({ application: app, screening, job });
});

router.post('/:id/notes', (req, res, next) => {
  try {
    const db = getDb();
    const cand = db.prepare('SELECT id, recruiter_id, is_demo FROM candidates WHERE id = ?').get(req.params.id);
    if (!cand) {
      return res.status(404).json({ error: 'Candidate not found.' });
    }
    if (!canAccessOwnedRecord(cand, req.recruiter.id)) {
      return res.status(403).json({ error: 'Access denied: you do not own this candidate record.' });
    }
    const parsed = noteSchema.parse({
      applicationId: Number(req.body.applicationId),
      note: req.body.note,
    });

    const app = db.prepare('SELECT id FROM applications WHERE id = ? AND candidate_id = ?').get(parsed.applicationId, req.params.id);
    if (!app) {
      return res.status(404).json({ error: 'Application not found for candidate.' });
    }

    const resInsert = db.prepare('INSERT INTO recruiter_notes (application_id, author, note) VALUES (?, ?, ?)').run(
      parsed.applicationId,
      req.recruiterActor,
      parsed.note
    );

    logAudit(db, {
      actor: req.recruiterActor,
      action: 'ADD_RECRUITER_NOTE',
      entityType: 'application',
      entityId: parsed.applicationId,
      details: { noteId: resInsert.lastInsertRowid },
    });

    const note = db.prepare('SELECT * FROM recruiter_notes WHERE id = ?').get(resInsert.lastInsertRowid);
    res.status(201).json({ note });
  } catch (err) {
    next(err);
  }
});

export default router;
