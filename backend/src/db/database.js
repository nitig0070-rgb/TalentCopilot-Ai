import Database from 'better-sqlite3';
import fs from 'fs';
import path from 'path';
import { env } from '../config/env.js';

let dbInstance = null;

export function createDatabase(dbFilePath = env.dbPath) {
  if (dbFilePath !== ':memory:') {
    fs.mkdirSync(path.dirname(dbFilePath), { recursive: true });
  }

  const db = new Database(dbFilePath);
  db.pragma('journal_mode = WAL');
  db.pragma('foreign_keys = ON');

  initializeSchema(db);
  return db;
}

export function getDb() {
  if (!dbInstance) {
    dbInstance = createDatabase(env.dbPath);
  }
  return dbInstance;
}

export function setDbForTesting(db) {
  dbInstance = db;
}

function migrateLegacyTables(db) {
  const jobCols = db.prepare('PRAGMA table_info(jobs)').all().map((c) => c.name);
  if (!jobCols.includes('recruiter_id')) {
    db.exec('ALTER TABLE jobs ADD COLUMN recruiter_id INTEGER REFERENCES recruiters(id) ON DELETE CASCADE');
  }

  const candCols = db.prepare('PRAGMA table_info(candidates)').all().map((c) => c.name);
  if (!candCols.includes('recruiter_id')) {
    db.exec('ALTER TABLE candidates ADD COLUMN recruiter_id INTEGER REFERENCES recruiters(id) ON DELETE CASCADE');
  }

  const candDdl = db.prepare("SELECT sql FROM sqlite_master WHERE type='table' AND name='candidates'").get()?.sql || '';
  if (/file_hash\s+TEXT\s+UNIQUE/i.test(candDdl)) {
    db.pragma('foreign_keys = OFF');
    db.exec(`
      BEGIN TRANSACTION;
      CREATE TABLE candidates_new (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        recruiter_id INTEGER,
        name TEXT,
        email TEXT,
        phone TEXT,
        education TEXT NOT NULL DEFAULT '[]',
        experience TEXT NOT NULL DEFAULT '[]',
        total_experience_years REAL,
        skills TEXT NOT NULL DEFAULT '[]',
        projects TEXT NOT NULL DEFAULT '[]',
        certifications TEXT NOT NULL DEFAULT '[]',
        technical_expertise TEXT NOT NULL DEFAULT '[]',
        achievements TEXT NOT NULL DEFAULT '[]',
        raw_text TEXT,
        resume_path TEXT,
        original_filename TEXT,
        file_hash TEXT,
        file_size INTEGER,
        ai_mode TEXT NOT NULL DEFAULT 'none',
        is_demo INTEGER NOT NULL DEFAULT 0,
        created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
        FOREIGN KEY (recruiter_id) REFERENCES recruiters(id) ON DELETE CASCADE
      );
      INSERT INTO candidates_new (
        id, recruiter_id, name, email, phone, education, experience, total_experience_years,
        skills, projects, certifications, technical_expertise, achievements, raw_text,
        resume_path, original_filename, file_hash, file_size, ai_mode, is_demo, created_at
      )
      SELECT
        id, recruiter_id, name, email, phone, education, experience, total_experience_years,
        skills, projects, certifications, technical_expertise, achievements, raw_text,
        resume_path, original_filename, file_hash, file_size, ai_mode, is_demo, created_at
      FROM candidates;
      DROP TABLE candidates;
      ALTER TABLE candidates_new RENAME TO candidates;
      COMMIT;
    `);
    db.pragma('foreign_keys = ON');
  }
}

export function initializeSchema(db) {
  db.exec(`
    CREATE TABLE IF NOT EXISTS recruiters (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      name TEXT NOT NULL,
      email TEXT NOT NULL UNIQUE COLLATE NOCASE,
      password_hash TEXT NOT NULL,
      role TEXT NOT NULL DEFAULT 'recruiter' CHECK(role = 'recruiter'),
      company TEXT NOT NULL DEFAULT 'TalentPilot AI',
      created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
      updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
    );

    CREATE TABLE IF NOT EXISTS revoked_tokens (
      jti TEXT PRIMARY KEY,
      expires_at INTEGER NOT NULL,
      created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
    );

    CREATE TABLE IF NOT EXISTS jobs (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      recruiter_id INTEGER,
      title TEXT NOT NULL,
      description TEXT NOT NULL,
      required_skills TEXT NOT NULL DEFAULT '[]',
      preferred_skills TEXT NOT NULL DEFAULT '[]',
      min_experience INTEGER NOT NULL DEFAULT 0,
      max_experience INTEGER,
      education_requirements TEXT DEFAULT '',
      location TEXT DEFAULT 'Remote',
      employment_type TEXT DEFAULT 'Full-time',
      responsibilities TEXT NOT NULL DEFAULT '[]',
      evaluation_criteria TEXT NOT NULL DEFAULT '[]',
      scoring_weights TEXT NOT NULL DEFAULT '{"requiredSkills":40,"relevantExperience":25,"projectRelevance":20,"preferredSkills":10,"education":5}',
      ai_analysis TEXT,
      ai_mode TEXT NOT NULL DEFAULT 'none',
      status TEXT NOT NULL DEFAULT 'Active' CHECK(status IN ('Active', 'Paused', 'Closed')),
      is_demo INTEGER NOT NULL DEFAULT 0,
      created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
      updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
      FOREIGN KEY (recruiter_id) REFERENCES recruiters(id) ON DELETE CASCADE
    );

    CREATE TABLE IF NOT EXISTS candidates (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      recruiter_id INTEGER,
      name TEXT,
      email TEXT,
      phone TEXT,
      education TEXT NOT NULL DEFAULT '[]',
      experience TEXT NOT NULL DEFAULT '[]',
      total_experience_years REAL,
      skills TEXT NOT NULL DEFAULT '[]',
      projects TEXT NOT NULL DEFAULT '[]',
      certifications TEXT NOT NULL DEFAULT '[]',
      technical_expertise TEXT NOT NULL DEFAULT '[]',
      achievements TEXT NOT NULL DEFAULT '[]',
      raw_text TEXT,
      resume_path TEXT,
      original_filename TEXT,
      file_hash TEXT,
      file_size INTEGER,
      ai_mode TEXT NOT NULL DEFAULT 'none',
      is_demo INTEGER NOT NULL DEFAULT 0,
      created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
      FOREIGN KEY (recruiter_id) REFERENCES recruiters(id) ON DELETE CASCADE
    );

    CREATE TABLE IF NOT EXISTS applications (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      candidate_id INTEGER NOT NULL,
      job_id INTEGER NOT NULL,
      status TEXT NOT NULL DEFAULT 'Applied' CHECK(status IN ('Applied', 'Screening', 'Shortlisted', 'Interview', 'Selected', 'Rejected', 'Withdrawn')),
      match_score REAL,
      screening_summary TEXT,
      is_demo INTEGER NOT NULL DEFAULT 0,
      created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
      updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
      FOREIGN KEY (candidate_id) REFERENCES candidates(id) ON DELETE CASCADE,
      FOREIGN KEY (job_id) REFERENCES jobs(id) ON DELETE CASCADE,
      UNIQUE(candidate_id, job_id)
    );

    CREATE TABLE IF NOT EXISTS screening_results (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      application_id INTEGER NOT NULL UNIQUE,
      matching_skills TEXT NOT NULL DEFAULT '[]',
      missing_mandatory_skills TEXT NOT NULL DEFAULT '[]',
      missing_preferred_skills TEXT NOT NULL DEFAULT '[]',
      relevant_experience_evidence TEXT NOT NULL DEFAULT '[]',
      relevant_project_evidence TEXT NOT NULL DEFAULT '[]',
      unknown_fields TEXT NOT NULL DEFAULT '[]',
      evaluation_breakdown TEXT NOT NULL DEFAULT '{}',
      supporting_evidence TEXT NOT NULL DEFAULT '[]',
      ai_summary TEXT,
      scoring_weights_used TEXT NOT NULL DEFAULT '{}',
      ai_mode TEXT NOT NULL DEFAULT 'none',
      created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
      FOREIGN KEY (application_id) REFERENCES applications(id) ON DELETE CASCADE
    );

    CREATE TABLE IF NOT EXISTS interview_questions (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      application_id INTEGER NOT NULL,
      category TEXT NOT NULL CHECK(category IN ('Technical', 'Project-based', 'Conceptual', 'HR', 'Scenario-based')),
      difficulty TEXT NOT NULL CHECK(difficulty IN ('Beginner', 'Intermediate', 'Advanced')),
      question TEXT NOT NULL,
      skill_assessed TEXT,
      evaluation_points TEXT NOT NULL DEFAULT '[]',
      ai_mode TEXT NOT NULL DEFAULT 'none',
      created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
      FOREIGN KEY (application_id) REFERENCES applications(id) ON DELETE CASCADE
    );

    CREATE TABLE IF NOT EXISTS recruiter_notes (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      application_id INTEGER NOT NULL,
      author TEXT NOT NULL DEFAULT 'Lead Recruiter',
      note TEXT NOT NULL,
      created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
      FOREIGN KEY (application_id) REFERENCES applications(id) ON DELETE CASCADE
    );

    CREATE TABLE IF NOT EXISTS interview_schedules (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      application_id INTEGER NOT NULL,
      interviewer_name TEXT NOT NULL,
      interviewer_email TEXT NOT NULL,
      scheduled_slot TEXT NOT NULL,
      duration_minutes INTEGER NOT NULL DEFAULT 45,
      meeting_link TEXT,
      email_draft TEXT,
      status TEXT NOT NULL DEFAULT 'Pending Approval' CHECK(status IN ('Pending Approval', 'Confirmed', 'Rescheduled', 'Cancelled')),
      connector_mode TEXT NOT NULL DEFAULT 'mock',
      approved_by TEXT,
      created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
      FOREIGN KEY (application_id) REFERENCES applications(id) ON DELETE CASCADE
    );

    CREATE TABLE IF NOT EXISTS audit_logs (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      actor TEXT NOT NULL,
      action TEXT NOT NULL,
      entity_type TEXT NOT NULL,
      entity_id TEXT,
      details TEXT NOT NULL DEFAULT '{}',
      created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
    );
  `);

  migrateLegacyTables(db);

  db.exec(`
    CREATE INDEX IF NOT EXISTS idx_recruiters_email ON recruiters(email);
    CREATE INDEX IF NOT EXISTS idx_jobs_recruiter ON jobs(recruiter_id);
    CREATE INDEX IF NOT EXISTS idx_candidates_recruiter ON candidates(recruiter_id);
    CREATE UNIQUE INDEX IF NOT EXISTS idx_candidates_recruiter_hash ON candidates(recruiter_id, file_hash) WHERE recruiter_id IS NOT NULL;
    CREATE INDEX IF NOT EXISTS idx_applications_job ON applications(job_id);
    CREATE INDEX IF NOT EXISTS idx_applications_candidate ON applications(candidate_id);
    CREATE INDEX IF NOT EXISTS idx_applications_status ON applications(status);
    CREATE INDEX IF NOT EXISTS idx_candidates_hash ON candidates(file_hash);
    CREATE INDEX IF NOT EXISTS idx_questions_application ON interview_questions(application_id);
    CREATE INDEX IF NOT EXISTS idx_audit_created ON audit_logs(created_at DESC);
  `);
}

export function logAudit(db, { actor = 'Recruiter', action, entityType, entityId = null, details = {} }) {
  const stmt = db.prepare(`
    INSERT INTO audit_logs (actor, action, entity_type, entity_id, details)
    VALUES (?, ?, ?, ?, ?)
  `);
  stmt.run(actor, action, entityType, entityId ? String(entityId) : null, JSON.stringify(details));
}
