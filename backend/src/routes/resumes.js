import { Router } from 'express';
import multer from 'multer';
import { getDb, logAudit } from '../db/database.js';
import { env } from '../config/env.js';
import {
  computeSha256,
  extractTextFromPdfBuffer,
  resolveStoredPdfPath,
  saveSecurePdf,
  validatePdfBuffer,
} from '../services/pdfService.js';
import {
  hydrateCandidateRow,
  orchestrateCandidateScreening,
  orchestrateResumeParsing,
} from '../agents/orchestrator.js';
import { aiAndUploadLimiter } from '../middleware/rateLimiter.js';
import { canAccessOwnedRecord } from '../middleware/auth.js';

const router = Router();

const upload = multer({
  storage: multer.memoryStorage(),
  limits: {
    fileSize: env.maxFileSizeBytes,
    files: 20,
  },
  fileFilter: (_req, file, cb) => {
    const isPdfMime = file.mimetype === 'application/pdf' || file.mimetype === 'application/x-pdf';
    const isPdfExt = file.originalname.toLowerCase().endsWith('.pdf');
    if (!isPdfMime && !isPdfExt) {
      return cb(new Error('Only PDF files are allowed.'));
    }
    cb(null, true);
  },
});

router.get('/', (req, res) => {
  const db = getDb();
  const rows = db.prepare(`
    SELECT c.id, c.name, c.email, c.original_filename, c.file_hash, c.file_size, c.ai_mode, c.is_demo, c.created_at,
      (SELECT COUNT(*) FROM applications a WHERE a.candidate_id = c.id) AS application_count
    FROM candidates c
    WHERE (c.recruiter_id = ? OR c.is_demo = 1)
    ORDER BY c.created_at DESC, c.id DESC
  `).all(req.recruiter.id);
  res.json({ resumes: rows });
});

router.get('/:candidateId/file', (req, res, next) => {
  try {
    const db = getDb();
    const cand = db.prepare('SELECT id, recruiter_id, is_demo, resume_path, original_filename FROM candidates WHERE id = ?').get(req.params.candidateId);
    if (!cand) {
      return res.status(404).json({ error: 'Candidate not found.' });
    }
    if (!canAccessOwnedRecord(cand, req.recruiter.id)) {
      return res.status(403).json({ error: 'Access denied: you do not own this resume file.' });
    }
    if (!cand.resume_path) {
      return res.status(404).json({ error: 'No stored PDF file for this record (demo seed record).' });
    }
    const resolved = resolveStoredPdfPath(cand.resume_path);
    if (!resolved) {
      return res.status(404).json({ error: 'Stored resume PDF file could not be located on disk.' });
    }
    res.setHeader('Content-Type', 'application/pdf');
    res.setHeader('Content-Disposition', `inline; filename="${encodeURIComponent(cand.original_filename || 'resume.pdf')}"`);
    res.sendFile(resolved);
  } catch (err) {
    next(err);
  }
});

router.post('/upload', aiAndUploadLimiter, upload.array('resumes', 20), async (req, res, next) => {
  try {
    const db = getDb();
    const files = req.files || [];
    if (files.length === 0) {
      return res.status(400).json({ error: 'Please select at least one PDF resume file to upload.' });
    }

    const jobId = req.body.jobId ? Number(req.body.jobId) : null;
    const autoScreen = req.body.autoScreen === 'true' || req.body.autoScreen === true;

    if (jobId) {
      const job = db.prepare('SELECT id, recruiter_id, is_demo FROM jobs WHERE id = ?').get(jobId);
      if (!job) {
        return res.status(404).json({ error: 'Selected job not found.' });
      }
      if (!canAccessOwnedRecord(job, req.recruiter.id)) {
        return res.status(403).json({ error: 'Access denied: you do not own the selected job.' });
      }
    }

    const results = [];

    for (const file of files) {
      try {
        validatePdfBuffer(file.buffer, file.originalname);
        const fileHash = computeSha256(file.buffer);

        const existingCandidate = db
          .prepare('SELECT * FROM candidates WHERE file_hash = ? AND (recruiter_id = ? OR is_demo = 1)')
          .get(fileHash, req.recruiter.id);
        if (existingCandidate) {
          let linkedAppId = null;
          let duplicateStatus = 'duplicate_file';

          if (jobId) {
            const existingApp = db.prepare('SELECT id FROM applications WHERE candidate_id = ? AND job_id = ?').get(existingCandidate.id, jobId);
            if (!existingApp) {
              const appRes = db.prepare('INSERT INTO applications (candidate_id, job_id, status, is_demo) VALUES (?, ?, ?, 0)').run(
                existingCandidate.id,
                jobId,
                'Applied'
              );
              linkedAppId = appRes.lastInsertRowid;
              duplicateStatus = 'duplicate_linked_to_job';
            } else {
              linkedAppId = existingApp.id;
            }
          }

          results.push({
            filename: file.originalname,
            status: duplicateStatus,
            duplicate: true,
            fileHash,
            candidateId: existingCandidate.id,
            applicationId: linkedAppId,
            candidate: hydrateCandidateRow(existingCandidate),
            message: duplicateStatus === 'duplicate_linked_to_job'
              ? 'Duplicate resume detected via SHA-256; existing candidate profile linked to selected job.'
              : 'Duplicate resume detected via SHA-256 hash. Skipped re-creation.',
          });
          continue;
        }

        const { text } = await extractTextFromPdfBuffer(file.buffer);
        const stored = saveSecurePdf(file.buffer);
        const parsedRes = await orchestrateResumeParsing({
          rawText: text,
          originalFilename: file.originalname,
        });
        const p = parsedRes.data;

        const insertCand = db.prepare(`
          INSERT INTO candidates (
            recruiter_id, name, email, phone, education, experience, total_experience_years,
            skills, projects, certifications, technical_expertise, achievements,
            raw_text, resume_path, original_filename, file_hash, file_size, ai_mode, is_demo
          ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 0)
        `).run(
          req.recruiter.id,
          p.name,
          p.email,
          p.phone,
          JSON.stringify(p.education),
          JSON.stringify(p.experience),
          p.total_experience_years,
          JSON.stringify(p.skills),
          JSON.stringify(p.projects),
          JSON.stringify(p.certifications),
          JSON.stringify(p.technical_expertise),
          JSON.stringify(p.achievements),
          text,
          stored.storedPath,
          file.originalname,
          fileHash,
          file.size,
          parsedRes.aiMode
        );

        const candidateId = insertCand.lastInsertRowid;
        let applicationId = null;
        let screeningOutcome = null;

        if (jobId) {
          const appRes = db.prepare(`
            INSERT INTO applications (candidate_id, job_id, status, is_demo)
            VALUES (?, ?, 'Applied', 0)
          `).run(candidateId, jobId);
          applicationId = appRes.lastInsertRowid;

          if (autoScreen) {
            screeningOutcome = await orchestrateCandidateScreening(db, applicationId, null, req.recruiterActor);
          }
        }

        logAudit(db, {
          actor: req.recruiterActor,
          action: 'UPLOAD_RESUME',
          entityType: 'candidate',
          entityId: candidateId,
          details: {
            filename: file.originalname,
            jobId,
            aiMode: parsedRes.aiMode,
            autoScreened: Boolean(screeningOutcome),
          },
        });

        results.push({
          filename: file.originalname,
          status: 'uploaded',
          duplicate: false,
          candidateId,
          applicationId,
          matchScore: screeningOutcome?.application?.match_score ?? null,
          candidate: hydrateCandidateRow(db.prepare('SELECT * FROM candidates WHERE id = ?').get(candidateId)),
          screening: screeningOutcome?.screening || null,
          aiMeta: {
            aiMode: parsedRes.aiMode,
            provider: parsedRes.provider,
            isMockAi: parsedRes.isMockAi,
            modelUsed: parsedRes.modelUsed,
            notice: parsedRes.notice,
          },
        });
      } catch (fileErr) {
        results.push({
          filename: file.originalname,
          status: 'error',
          error: fileErr.message,
        });
      }
    }

    const uploadedCount = results.filter((r) => r.status === 'uploaded').length;
    const duplicateCount = results.filter((r) => r.duplicate).length;
    const errorCount = results.filter((r) => r.status === 'error').length;

    res.status(uploadedCount > 0 || duplicateCount > 0 ? 200 : 400).json({
      summary: { total: files.length, uploadedCount, duplicateCount, errorCount },
      results,
    });
  } catch (err) {
    next(err);
  }
});

export default router;
