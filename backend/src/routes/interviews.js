import { Router } from 'express';
import { z } from 'zod';
import { getDb, logAudit } from '../db/database.js';
import { orchestrateInterviewQuestions } from '../agents/orchestrator.js';
import {
  buildInterviewInviteDraft,
  dispatchInterviewConfirmation,
  suggestInterviewSlots,
} from '../services/connectorsService.js';
import { aiAndUploadLimiter } from '../middleware/rateLimiter.js';
import { canAccessOwnedRecord } from '../middleware/auth.js';

const router = Router();

function checkApplicationOwnership(db, applicationId, recruiterId) {
  const row = db.prepare(`
    SELECT a.*, c.recruiter_id, c.is_demo
    FROM applications a
    JOIN candidates c ON c.id = a.candidate_id
    WHERE a.id = ?
  `).get(Number(applicationId));
  if (!row) return { error: { status: 404, message: 'Application not found.' } };
  if (!canAccessOwnedRecord(row, recruiterId)) {
    return { error: { status: 403, message: 'Access denied: you do not own this application.' } };
  }
  return { appRow: row };
}

const generateSchema = z.object({
  difficulty: z.enum(['Beginner', 'Intermediate', 'Advanced']).default('Intermediate'),
  categories: z.array(z.enum(['Technical', 'Project-based', 'Conceptual', 'HR', 'Scenario-based'])).default([]),
  count: z.coerce.number().min(1).max(15).default(6),
  replaceExisting: z.boolean().default(false),
});

const scheduleSchema = z.object({
  interviewerName: z.string().min(2),
  interviewerEmail: z.string().email(),
  scheduledSlot: z.string().min(5),
  durationMinutes: z.coerce.number().min(15).max(180).default(45),
});

router.post('/:applicationId/generate', aiAndUploadLimiter, async (req, res, next) => {
  try {
    const db = getDb();
    const check = checkApplicationOwnership(db, req.params.applicationId, req.recruiter.id);
    if (check.error) return res.status(check.error.status).json({ error: check.error.message });
    const parsed = generateSchema.parse(req.body || {});
    const out = await orchestrateInterviewQuestions(db, Number(req.params.applicationId), {
      ...parsed,
      actor: req.recruiterActor,
    });
    res.json(out);
  } catch (err) {
    if (err.message === 'Application not found.') {
      return res.status(404).json({ error: err.message });
    }
    next(err);
  }
});

router.get('/:applicationId/questions', (req, res) => {
  const db = getDb();
  const check = checkApplicationOwnership(db, req.params.applicationId, req.recruiter.id);
  if (check.error) return res.status(check.error.status).json({ error: check.error.message });
  const { category, difficulty } = req.query;

  let query = 'SELECT * FROM interview_questions WHERE application_id = ?';
  const params = [Number(req.params.applicationId)];

  if (category && category !== 'All') {
    query += ' AND category = ?';
    params.push(category);
  }
  if (difficulty && difficulty !== 'All') {
    query += ' AND difficulty = ?';
    params.push(difficulty);
  }

  query += ' ORDER BY id DESC';
  const questions = db.prepare(query).all(...params).map((q) => ({
    ...q,
    evaluation_points: JSON.parse(q.evaluation_points || '[]'),
  }));

  res.json({ questions });
});

router.get('/:applicationId/slots', (req, res) => {
  const db = getDb();
  const check = checkApplicationOwnership(db, req.params.applicationId, req.recruiter.id);
  if (check.error) return res.status(check.error.status).json({ error: check.error.message });
  const suggestion = suggestInterviewSlots(req.query.preferredDate);
  res.json(suggestion);
});

router.post('/:applicationId/schedule', (req, res, next) => {
  try {
    const db = getDb();
    const check = checkApplicationOwnership(db, req.params.applicationId, req.recruiter.id);
    if (check.error) return res.status(check.error.status).json({ error: check.error.message });
    const parsed = scheduleSchema.parse(req.body);
    const appRow = check.appRow;
    const candidate = db.prepare('SELECT * FROM candidates WHERE id = ?').get(appRow.candidate_id);
    const job = db.prepare('SELECT * FROM jobs WHERE id = ?').get(appRow.job_id);

    const draft = buildInterviewInviteDraft({
      candidateName: candidate?.name,
      candidateEmail: candidate?.email,
      jobTitle: job?.title,
      interviewerName: parsed.interviewerName,
      scheduledSlot: parsed.scheduledSlot,
      durationMinutes: parsed.durationMinutes,
    });

    const insert = db.prepare(`
      INSERT INTO interview_schedules (
        application_id, interviewer_name, interviewer_email, scheduled_slot,
        duration_minutes, email_draft, status, connector_mode
      ) VALUES (?, ?, ?, ?, ?, ?, 'Pending Approval', 'mock')
    `).run(
      appRow.id,
      parsed.interviewerName,
      parsed.interviewerEmail,
      parsed.scheduledSlot,
      parsed.durationMinutes,
      JSON.stringify(draft)
    );

    logAudit(db, {
      actor: req.recruiterActor,
      action: 'CREATE_INTERVIEW_DRAFT',
      entityType: 'application',
      entityId: appRow.id,
      details: { scheduleId: insert.lastInsertRowid, slot: parsed.scheduledSlot },
    });

    const schedule = db.prepare('SELECT * FROM interview_schedules WHERE id = ?').get(insert.lastInsertRowid);
    res.status(201).json({ schedule, draft });
  } catch (err) {
    next(err);
  }
});

router.post('/schedule/:scheduleId/confirm', async (req, res, next) => {
  try {
    const db = getDb();
    const schedule = db.prepare('SELECT * FROM interview_schedules WHERE id = ?').get(req.params.scheduleId);
    if (!schedule) {
      return res.status(404).json({ error: 'Interview schedule not found.' });
    }
    const check = checkApplicationOwnership(db, schedule.application_id, req.recruiter.id);
    if (check.error) return res.status(check.error.status).json({ error: check.error.message });

    const appRow = db.prepare('SELECT * FROM applications WHERE id = ?').get(schedule.application_id);
    const candidate = db.prepare('SELECT * FROM candidates WHERE id = ?').get(appRow.candidate_id);
    const job = db.prepare('SELECT * FROM jobs WHERE id = ?').get(appRow.job_id);

    const dispatch = await dispatchInterviewConfirmation({ schedule, candidate, job });

    db.prepare(`
      UPDATE interview_schedules
      SET status = 'Confirmed', meeting_link = ?, connector_mode = ?, approved_by = ?
      WHERE id = ?
    `).run(dispatch.meetingLink, dispatch.connectorMode, req.recruiterActor, schedule.id);

    db.prepare(`UPDATE applications SET status = 'Interview', updated_at = CURRENT_TIMESTAMP WHERE id = ?`).run(appRow.id);

    logAudit(db, {
      actor: req.recruiterActor,
      action: 'CONFIRM_INTERVIEW_SCHEDULE',
      entityType: 'application',
      entityId: appRow.id,
      details: { scheduleId: schedule.id, simulated: dispatch.simulated },
    });

    const updated = db.prepare('SELECT * FROM interview_schedules WHERE id = ?').get(schedule.id);
    res.json({ schedule: updated, dispatch });
  } catch (err) {
    next(err);
  }
});

router.put('/schedule/:scheduleId/reschedule', (req, res, next) => {
  try {
    const db = getDb();
    const { scheduledSlot } = z.object({ scheduledSlot: z.string().min(5) }).parse(req.body);
    const schedule = db.prepare('SELECT * FROM interview_schedules WHERE id = ?').get(req.params.scheduleId);
    if (!schedule) {
      return res.status(404).json({ error: 'Interview schedule not found.' });
    }
    const check = checkApplicationOwnership(db, schedule.application_id, req.recruiter.id);
    if (check.error) return res.status(check.error.status).json({ error: check.error.message });

    db.prepare(`UPDATE interview_schedules SET scheduled_slot = ?, status = 'Rescheduled' WHERE id = ?`).run(
      scheduledSlot,
      schedule.id
    );

    logAudit(db, {
      actor: req.recruiterActor,
      action: 'RESCHEDULE_INTERVIEW',
      entityType: 'application',
      entityId: schedule.application_id,
      details: { scheduleId: schedule.id, newSlot: scheduledSlot },
    });

    res.json({ schedule: db.prepare('SELECT * FROM interview_schedules WHERE id = ?').get(schedule.id) });
  } catch (err) {
    next(err);
  }
});

export default router;
