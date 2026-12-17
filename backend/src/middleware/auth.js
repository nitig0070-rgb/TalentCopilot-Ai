import jwt from 'jsonwebtoken';
import { v4 as uuidv4 } from 'uuid';
import { env } from '../config/env.js';
import { getDb } from '../db/database.js';

export function signRecruiterToken(recruiter) {
  const jti = uuidv4();
  const token = jwt.sign(
    {
      sub: String(recruiter.id),
      email: recruiter.email,
      name: recruiter.name,
      role: 'recruiter',
      jti,
    },
    env.jwtSecret,
    { expiresIn: env.jwtExpiresIn }
  );
  return { token, jti };
}

export function requireRecruiterAuth(req, res, next) {
  const authHeader = req.headers.authorization;
  if (!authHeader || !authHeader.startsWith('Bearer ')) {
    return res.status(401).json({ error: 'Authentication required. Please sign in as a recruiter.' });
  }

  const token = authHeader.slice(7).trim();
  if (!token) {
    return res.status(401).json({ error: 'Authentication token is missing.' });
  }

  let decoded;
  try {
    decoded = jwt.verify(token, env.jwtSecret);
  } catch (err) {
    const msg = err?.name === 'TokenExpiredError'
      ? 'Session expired. Please sign in again.'
      : 'Invalid authentication token.';
    return res.status(401).json({ error: msg });
  }

  if (decoded?.role !== 'recruiter') {
    return res.status(403).json({ error: 'Access restricted to recruiter accounts only.' });
  }

  const db = getDb();
  if (decoded.jti) {
    const revoked = db.prepare('SELECT jti FROM revoked_tokens WHERE jti = ?').get(decoded.jti);
    if (revoked) {
      return res.status(401).json({ error: 'Session has been signed out. Please sign in again.' });
    }
  }

  const recruiter = db
    .prepare('SELECT id, name, email, role, company, created_at FROM recruiters WHERE id = ?')
    .get(Number(decoded.sub));

  if (!recruiter || recruiter.role !== 'recruiter') {
    return res.status(401).json({ error: 'Recruiter account not found or unauthorized.' });
  }

  req.recruiter = recruiter;
  req.authTokenPayload = decoded;
  req.recruiterActor = `${recruiter.name} (${recruiter.email})`;
  next();
}

export function canAccessOwnedRecord(record, recruiterId) {
  if (!record) return false;
  if (record.is_demo === 1 || record.is_demo === true) return true;
  return Number(record.recruiter_id) === Number(recruiterId);
}
