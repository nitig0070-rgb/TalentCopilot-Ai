import { Router } from 'express';
import { getDb } from '../db/database.js';
import { getConnectorsStatus, triggerN8nEvent } from '../services/connectorsService.js';

const router = Router();

router.get('/stats', (req, res) => {
  const db = getDb();
  const { jobId, recordType } = req.query;
  const rid = req.recruiter.id;

  const jobFilterSql = jobId && jobId !== 'all' ? ' AND a.job_id = ?' : '';
  const candOwnerSql = ' AND (c.recruiter_id = ? OR c.is_demo = 1)';
  const jobOwnerSql = ' AND (j.recruiter_id = ? OR j.is_demo = 1)';
  const candDemoSql = recordType === 'real' ? ' AND c.is_demo = 0' : recordType === 'demo' ? ' AND c.is_demo = 1' : '';
  const jobDemoSql = recordType === 'real' ? ' AND j.is_demo = 0' : recordType === 'demo' ? ' AND j.is_demo = 1' : '';

  const appParams = [rid];
  if (jobId && jobId !== 'all') appParams.push(Number(jobId));

  const totalCandidates = db.prepare(`
    SELECT COUNT(DISTINCT c.id) AS count
    FROM candidates c
    LEFT JOIN applications a ON a.candidate_id = c.id
    WHERE 1=1 ${candOwnerSql} ${candDemoSql} ${jobFilterSql}
  `).get(...appParams).count;

  const totalActiveJobs = db.prepare(`
    SELECT COUNT(*) AS count FROM jobs j WHERE j.status = 'Active' ${jobOwnerSql} ${jobDemoSql}
  `).get(rid).count;

  const totalShortlisted = db.prepare(`
    SELECT COUNT(*) AS count
    FROM applications a
    JOIN candidates c ON c.id = a.candidate_id
    WHERE a.status = 'Shortlisted' ${candOwnerSql} ${candDemoSql} ${jobFilterSql}
  `).get(...appParams).count;

  const underReview = db.prepare(`
    SELECT COUNT(*) AS count
    FROM applications a
    JOIN candidates c ON c.id = a.candidate_id
    WHERE a.status IN ('Applied', 'Screening') ${candOwnerSql} ${candDemoSql} ${jobFilterSql}
  `).get(...appParams).count;

  const totalInterviews = db.prepare(`
    SELECT COUNT(*) AS count
    FROM applications a
    JOIN candidates c ON c.id = a.candidate_id
    WHERE a.status = 'Interview' ${candOwnerSql} ${candDemoSql} ${jobFilterSql}
  `).get(...appParams).count;

  const avgScoreRow = db.prepare(`
    SELECT ROUND(AVG(a.match_score), 1) AS avg_score
    FROM applications a
    JOIN candidates c ON c.id = a.candidate_id
    WHERE a.match_score IS NOT NULL ${candOwnerSql} ${candDemoSql} ${jobFilterSql}
  `).get(...appParams);

  const pipelineRaw = db.prepare(`
    SELECT a.status, COUNT(*) AS count
    FROM applications a
    JOIN candidates c ON c.id = a.candidate_id
    WHERE 1=1 ${candOwnerSql} ${candDemoSql} ${jobFilterSql}
    GROUP BY a.status
  `).all(...appParams);

  const orderedStages = ['Applied', 'Screening', 'Shortlisted', 'Interview', 'Selected', 'Rejected', 'Withdrawn'];
  const stageMap = Object.fromEntries(pipelineRaw.map((r) => [r.status, r.count]));
  const pipeline = orderedStages.map((stage) => ({
    stage,
    count: stageMap[stage] || 0,
  }));

  const jobStats = db.prepare(`
    SELECT
      j.id, j.title, j.status, j.location, j.is_demo,
      COUNT(a.id) AS total_applicants,
      SUM(CASE WHEN a.status = 'Shortlisted' THEN 1 ELSE 0 END) AS shortlisted,
      SUM(CASE WHEN a.status = 'Interview' THEN 1 ELSE 0 END) AS interviews,
      ROUND(AVG(a.match_score), 1) AS avg_score
    FROM jobs j
    LEFT JOIN applications a ON a.job_id = j.id
    WHERE 1=1 ${jobOwnerSql} ${jobDemoSql}
    GROUP BY j.id
    ORDER BY total_applicants DESC, j.created_at DESC
  `).all(rid);

  const topCandidates = db.prepare(`
    SELECT
      c.id, c.name, c.email, c.skills, c.total_experience_years, c.is_demo,
      a.id AS application_id, a.status, a.match_score, a.screening_summary,
      j.id AS job_id, j.title AS job_title
    FROM applications a
    JOIN candidates c ON c.id = a.candidate_id
    JOIN jobs j ON j.id = a.job_id
    WHERE a.match_score IS NOT NULL ${candOwnerSql} ${candDemoSql} ${jobFilterSql}
    ORDER BY a.match_score DESC, a.updated_at DESC
    LIMIT 6
  `).all(...appParams).map((row) => ({
    ...row,
    skills: JSON.parse(row.skills || '[]'),
    is_demo: Boolean(row.is_demo),
  }));

  const recentJobs = db.prepare(`
    SELECT j.*,
      (SELECT COUNT(*) FROM applications a WHERE a.job_id = j.id) AS applicant_count
    FROM jobs j
    WHERE 1=1 ${jobOwnerSql} ${jobDemoSql}
    ORDER BY j.created_at DESC, j.id DESC
    LIMIT 5
  `).all(rid).map((j) => ({
    ...j,
    required_skills: JSON.parse(j.required_skills || '[]'),
    is_demo: Boolean(j.is_demo),
  }));

  const recentActivity = db.prepare(`
    SELECT * FROM audit_logs
    WHERE actor = ? OR actor = 'System'
    ORDER BY created_at DESC, id DESC
    LIMIT 12
  `).all(req.recruiterActor).map((row) => ({
    ...row,
    details: JSON.parse(row.details || '{}'),
  }));

  const dailyActivity = db.prepare(`
    SELECT substr(a.created_at, 1, 10) AS date, COUNT(*) AS applications
    FROM applications a
    JOIN candidates c ON c.id = a.candidate_id
    WHERE 1=1 ${candOwnerSql}
    GROUP BY substr(a.created_at, 1, 10)
    ORDER BY date ASC
    LIMIT 14
  `).all(rid);

  res.json({
    metrics: {
      totalCandidates,
      totalActiveJobs,
      totalShortlisted,
      underReview,
      totalInterviews,
      averageMatchScore: avgScoreRow?.avg_score ?? 0,
    },
    pipeline,
    jobStats,
    topCandidates,
    recentJobs,
    recentActivity,
    dailyActivity,
  });
});

export const connectorsRouter = Router();

connectorsRouter.get('/status', (_req, res) => {
  res.json({ connectors: getConnectorsStatus() });
});

connectorsRouter.post('/n8n/test', async (req, res) => {
  const result = await triggerN8nEvent('copilot.health_ping', {
    triggeredBy: req.recruiterActor,
    message: 'Test event from TalentPilot AI Recruitment Copilot',
  });
  res.json(result);
});

export default router;
