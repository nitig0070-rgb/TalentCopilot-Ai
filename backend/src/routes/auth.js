import { Router } from 'express';
import bcrypt from 'bcryptjs';
import { z } from 'zod';
import { getDb, logAudit } from '../db/database.js';
import { requireRecruiterAuth, signRecruiterToken } from '../middleware/auth.js';
import { authLimiter } from '../middleware/rateLimiter.js';

const router = Router();

const registerSchema = z.object({
  name: z.string().trim().min(2, 'Full name must be at least 2 characters').max(100),
  email: z.string().trim().email('Please enter a valid work email address').max(160),
  password: z
    .string()
    .min(8, 'Password must be at least 8 characters')
    .max(128)
    .regex(/[A-Za-z]/, 'Password must contain at least one letter')
    .regex(/[0-9]/, 'Password must contain at least one number'),
  company: z.string().trim().max(120).optional().default('TalentPilot AI'),
});

const loginSchema = z.object({
  email: z.string().trim().email('Please enter a valid email address'),
  password: z.string().min(1, 'Password is required'),
});

router.post('/register', authLimiter, async (req, res, next) => {
  try {
    if (req.body?.role && req.body.role !== 'recruiter') {
      return res.status(403).json({
        error: 'Registration is restricted to recruiter accounts only. Candidate registration is not permitted.',
      });
    }

    const parsed = registerSchema.parse(req.body);
    const normalizedEmail = parsed.email.toLowerCase();
    const db = getDb();

    const existing = db.prepare('SELECT id FROM recruiters WHERE email = ?').get(normalizedEmail);
    if (existing) {
      return res.status(409).json({ error: 'A recruiter account with this email already exists.' });
    }

    const passwordHash = await bcrypt.hash(parsed.password, 12);
    const insert = db
      .prepare(`
        INSERT INTO recruiters (name, email, password_hash, role, company)
        VALUES (?, ?, ?, 'recruiter', ?)
      `)
      .run(parsed.name, normalizedEmail, passwordHash, parsed.company || 'TalentPilot AI');

    const recruiter = db
      .prepare('SELECT id, name, email, role, company, created_at FROM recruiters WHERE id = ?')
      .get(insert.lastInsertRowid);

    const { token } = signRecruiterToken(recruiter);

    logAudit(db, {
      actor: `${recruiter.name} (${recruiter.email})`,
      action: 'RECRUITER_REGISTER',
      entityType: 'recruiter',
      entityId: recruiter.id,
      details: { company: recruiter.company },
    });

    res.status(201).json({ token, recruiter });
  } catch (err) {
    next(err);
  }
});

router.post('/login', authLimiter, async (req, res, next) => {
  try {
    const parsed = loginSchema.parse(req.body);
    const normalizedEmail = parsed.email.toLowerCase();
    const db = getDb();

    const row = db
      .prepare('SELECT id, name, email, password_hash, role, company, created_at FROM recruiters WHERE email = ?')
      .get(normalizedEmail);

    if (!row) {
      return res.status(401).json({ error: 'Invalid email or password.' });
    }
    if (row.role !== 'recruiter') {
      return res.status(403).json({ error: 'Access restricted to recruiter accounts only.' });
    }

    const validPassword = await bcrypt.compare(parsed.password, row.password_hash);
    if (!validPassword) {
      return res.status(401).json({ error: 'Invalid email or password.' });
    }

    const recruiter = {
      id: row.id,
      name: row.name,
      email: row.email,
      role: row.role,
      company: row.company,
      created_at: row.created_at,
    };

    const { token } = signRecruiterToken(recruiter);

    logAudit(db, {
      actor: `${recruiter.name} (${recruiter.email})`,
      action: 'RECRUITER_LOGIN',
      entityType: 'recruiter',
      entityId: recruiter.id,
      details: {},
    });

    res.json({ token, recruiter });
  } catch (err) {
    next(err);
  }
});

router.get('/me', requireRecruiterAuth, (req, res) => {
  res.json({ recruiter: req.recruiter });
});

router.post('/logout', requireRecruiterAuth, (req, res) => {
  const db = getDb();
  const { jti, exp } = req.authTokenPayload || {};

  if (jti) {
    db.prepare(`
      INSERT OR IGNORE INTO revoked_tokens (jti, expires_at)
      VALUES (?, ?)
    `).run(jti, exp || Math.floor(Date.now() / 1000) + 86400 * 7);

    // Prune expired revocations opportunistically
    db.prepare('DELETE FROM revoked_tokens WHERE expires_at < ?').run(Math.floor(Date.now() / 1000));
  }

  logAudit(db, {
    actor: req.recruiterActor,
    action: 'RECRUITER_LOGOUT',
    entityType: 'recruiter',
    entityId: req.recruiter.id,
    details: {},
  });

  res.json({ loggedOut: true });
});

export default router;
