import { logAudit } from '../db/database.js';
import { analyzeJobDescription } from './jdAnalyzerAgent.js';
import { parseResumeText } from './resumeParserAgent.js';
import { matchCandidateToJob, DEFAULT_SCORING_WEIGHTS } from './candidateMatcherAgent.js';
import { generateInterviewQuestions } from './interviewQuestionAgent.js';

function safeJsonParse(str, fallback) {
  if (!str) return fallback;
  if (typeof str !== 'string') return str;
  try {
    return JSON.parse(str);
  } catch {
    return fallback;
  }
}

export function hydrateJobRow(row) {
  if (!row) return null;
  return {
    ...row,
    required_skills: safeJsonParse(row.required_skills, []),
    preferred_skills: safeJsonParse(row.preferred_skills, []),
    responsibilities: safeJsonParse(row.responsibilities, []),
    evaluation_criteria: safeJsonParse(row.evaluation_criteria, []),
    scoring_weights: safeJsonParse(row.scoring_weights, DEFAULT_SCORING_WEIGHTS),
    ai_analysis: safeJsonParse(row.ai_analysis, null),
    is_demo: Boolean(row.is_demo),
  };
}

export function hydrateCandidateRow(row) {
  if (!row) return null;
  return {
    ...row,
    education: safeJsonParse(row.education, []),
    experience: safeJsonParse(row.experience, []),
    skills: safeJsonParse(row.skills, []),
    projects: safeJsonParse(row.projects, []),
    certifications: safeJsonParse(row.certifications, []),
    technical_expertise: safeJsonParse(row.technical_expertise, []),
    achievements: safeJsonParse(row.achievements, []),
    is_demo: Boolean(row.is_demo),
  };
}

export function hydrateScreeningRow(row) {
  if (!row) return null;
  return {
    ...row,
    matching_skills: safeJsonParse(row.matching_skills, []),
    missing_mandatory_skills: safeJsonParse(row.missing_mandatory_skills, []),
    missing_preferred_skills: safeJsonParse(row.missing_preferred_skills, []),
    relevant_experience_evidence: safeJsonParse(row.relevant_experience_evidence, []),
    relevant_project_evidence: safeJsonParse(row.relevant_project_evidence, []),
    unknown_fields: safeJsonParse(row.unknown_fields, []),
    evaluation_breakdown: safeJsonParse(row.evaluation_breakdown, {}),
    supporting_evidence: safeJsonParse(row.supporting_evidence, []),
    scoring_weights_used: safeJsonParse(row.scoring_weights_used, DEFAULT_SCORING_WEIGHTS),
  };
}

/**
 * Central Orchestration Layer:
 * 1. Validates inputs
 * 2. Calls the right agent module
 * 3. Validates & persists structured outputs
 * 4. Writes audit trail
 */
export async function orchestrateJobAnalysis(db, jobId, actor = 'Recruiter') {
  const jobRow = db.prepare('SELECT * FROM jobs WHERE id = ?').get(jobId);
  if (!jobRow) throw new Error('Job not found.');
  const job = hydrateJobRow(jobRow);

  const result = await analyzeJobDescription({
    title: job.title,
    description: job.description,
    existingRequiredSkills: job.required_skills,
    existingPreferredSkills: job.preferred_skills,
  });

  const d = result.data;
  db.prepare(`
    UPDATE jobs
    SET required_skills = ?, preferred_skills = ?, min_experience = ?, max_experience = ?,
        education_requirements = ?, responsibilities = ?, evaluation_criteria = ?,
        ai_analysis = ?, ai_mode = ?, updated_at = CURRENT_TIMESTAMP
    WHERE id = ?
  `).run(
    JSON.stringify(d.mandatory_skills.length ? d.mandatory_skills : job.required_skills),
    JSON.stringify(d.preferred_skills.length ? d.preferred_skills : job.preferred_skills),
    d.min_experience_years ?? job.min_experience,
    d.max_experience_years ?? job.max_experience,
    d.education_requirements || job.education_requirements,
    JSON.stringify(d.responsibilities.length ? d.responsibilities : job.responsibilities),
    JSON.stringify(d.evaluation_criteria),
    JSON.stringify(d),
    result.aiMode,
    jobId
  );

  logAudit(db, {
    actor,
    action: 'ANALYZE_JD',
    entityType: 'job',
    entityId: jobId,
    details: { aiMode: result.aiMode, modelUsed: result.modelUsed },
  });

  return {
    job: hydrateJobRow(db.prepare('SELECT * FROM jobs WHERE id = ?').get(jobId)),
    aiMeta: { aiMode: result.aiMode, provider: result.provider, isMockAi: result.isMockAi, modelUsed: result.modelUsed, notice: result.notice },
  };
}

export async function orchestrateResumeParsing({ rawText, originalFilename }) {
  return parseResumeText({ rawText, originalFilename });
}

export async function orchestrateCandidateScreening(db, applicationId, customWeights = null, actor = 'Recruiter') {
  const appRow = db.prepare('SELECT * FROM applications WHERE id = ?').get(applicationId);
  if (!appRow) throw new Error('Application not found.');

  const job = hydrateJobRow(db.prepare('SELECT * FROM jobs WHERE id = ?').get(appRow.job_id));
  const candidate = hydrateCandidateRow(db.prepare('SELECT * FROM candidates WHERE id = ?').get(appRow.candidate_id));
  if (!job || !candidate) throw new Error('Associated job or candidate record missing.');

  const result = await matchCandidateToJob({ job, candidate, customWeights });
  const s = result.data;
  const weightsUsed = { ...DEFAULT_SCORING_WEIGHTS, ...(job.scoring_weights || {}), ...(customWeights || {}) };

  const upsertScreening = db.transaction(() => {
    db.prepare(`
      INSERT INTO screening_results (
        application_id, matching_skills, missing_mandatory_skills, missing_preferred_skills,
        relevant_experience_evidence, relevant_project_evidence, unknown_fields,
        evaluation_breakdown, supporting_evidence, ai_summary, scoring_weights_used, ai_mode
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
      ON CONFLICT(application_id) DO UPDATE SET
        matching_skills = excluded.matching_skills,
        missing_mandatory_skills = excluded.missing_mandatory_skills,
        missing_preferred_skills = excluded.missing_preferred_skills,
        relevant_experience_evidence = excluded.relevant_experience_evidence,
        relevant_project_evidence = excluded.relevant_project_evidence,
        unknown_fields = excluded.unknown_fields,
        evaluation_breakdown = excluded.evaluation_breakdown,
        supporting_evidence = excluded.supporting_evidence,
        ai_summary = excluded.ai_summary,
        scoring_weights_used = excluded.scoring_weights_used,
        ai_mode = excluded.ai_mode,
        created_at = CURRENT_TIMESTAMP
    `).run(
      applicationId,
      JSON.stringify(s.matching_skills),
      JSON.stringify(s.missing_mandatory_skills),
      JSON.stringify(s.missing_preferred_skills),
      JSON.stringify(s.relevant_experience_evidence),
      JSON.stringify(s.relevant_project_evidence),
      JSON.stringify(s.unknown_fields),
      JSON.stringify(s.evaluation_breakdown),
      JSON.stringify(s.supporting_evidence),
      s.ai_summary,
      JSON.stringify(weightsUsed),
      result.aiMode
    );

    const nextStatus = appRow.status === 'Applied' ? 'Screening' : appRow.status;
    db.prepare(`
      UPDATE applications
      SET match_score = ?, screening_summary = ?, status = ?, updated_at = CURRENT_TIMESTAMP
      WHERE id = ?
    `).run(s.match_score, s.ai_summary, nextStatus, applicationId);

    logAudit(db, {
      actor,
      action: 'SCREEN_CANDIDATE',
      entityType: 'application',
      entityId: applicationId,
      details: { matchScore: s.match_score, aiMode: result.aiMode },
    });
  });

  upsertScreening();

  return {
    application: db.prepare('SELECT * FROM applications WHERE id = ?').get(applicationId),
    screening: hydrateScreeningRow(db.prepare('SELECT * FROM screening_results WHERE application_id = ?').get(applicationId)),
    aiMeta: { aiMode: result.aiMode, provider: result.provider, isMockAi: result.isMockAi, modelUsed: result.modelUsed, notice: result.notice },
  };
}

export async function orchestrateInterviewQuestions(db, applicationId, { difficulty = 'Intermediate', categories = [], count = 6, replaceExisting = false, actor = 'Recruiter' }) {
  const appRow = db.prepare('SELECT * FROM applications WHERE id = ?').get(applicationId);
  if (!appRow) throw new Error('Application not found.');

  const job = hydrateJobRow(db.prepare('SELECT * FROM jobs WHERE id = ?').get(appRow.job_id));
  const candidate = hydrateCandidateRow(db.prepare('SELECT * FROM candidates WHERE id = ?').get(appRow.candidate_id));
  const screening = hydrateScreeningRow(db.prepare('SELECT * FROM screening_results WHERE application_id = ?').get(applicationId));

  const result = await generateInterviewQuestions({
    job,
    candidate,
    screening,
    difficulty,
    categories,
    count,
  });

  const saveTx = db.transaction(() => {
    if (replaceExisting) {
      db.prepare('DELETE FROM interview_questions WHERE application_id = ?').run(applicationId);
    }
    const insert = db.prepare(`
      INSERT INTO interview_questions (application_id, category, difficulty, question, skill_assessed, evaluation_points, ai_mode)
      VALUES (?, ?, ?, ?, ?, ?, ?)
    `);
    for (const q of result.data.questions) {
      insert.run(
        applicationId,
        q.category,
        q.difficulty,
        q.question,
        q.skill_assessed,
        JSON.stringify(q.evaluation_points),
        result.aiMode
      );
    }
    logAudit(db, {
      actor,
      action: 'GENERATE_INTERVIEW_QUESTIONS',
      entityType: 'application',
      entityId: applicationId,
      details: { count: result.data.questions.length, difficulty, aiMode: result.aiMode },
    });
  });

  saveTx();

  const saved = db.prepare('SELECT * FROM interview_questions WHERE application_id = ? ORDER BY id DESC').all(applicationId)
    .map((q) => ({ ...q, evaluation_points: safeJsonParse(q.evaluation_points, []) }));

  return {
    questions: saved,
    aiMeta: { aiMode: result.aiMode, provider: result.provider, isMockAi: result.isMockAi, modelUsed: result.modelUsed, notice: result.notice },
  };
}
