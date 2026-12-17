import { z } from 'zod';
import { runStructuredAgent } from './claudeClient.js';

const strArr = z.preprocess((v) => (Array.isArray(v) ? v.filter(Boolean).map(String) : []), z.array(z.string()));
const clampScore = z.preprocess((v) => {
  const n = Number(v);
  if (Number.isNaN(n)) return 0;
  return Math.max(0, Math.min(100, Math.round(n)));
}, z.number().min(0).max(100));

const dimSchema = (defaultWeight) =>
  z.preprocess(
    (v) => (v && typeof v === 'object' ? v : { score: 0, weight: defaultWeight, note: 'Evaluated.' }),
    z.object({
      score: clampScore,
      weight: z.preprocess((w) => (Number.isNaN(Number(w)) ? defaultWeight : Number(w)), z.number()),
      note: z.preprocess((n) => (n ? String(n) : 'Evaluated based on resume profile.'), z.string()),
    })
  );

export const screeningResultSchema = z.object({
  match_score: clampScore,
  matching_skills: strArr.default([]),
  missing_mandatory_skills: strArr.default([]),
  missing_preferred_skills: strArr.default([]),
  relevant_experience_evidence: strArr.default([]),
  relevant_project_evidence: strArr.default([]),
  unknown_fields: strArr.default([]),
  evaluation_breakdown: z.object({
    requiredSkills: dimSchema(40),
    relevantExperience: dimSchema(25),
    projectRelevance: dimSchema(20),
    preferredSkills: dimSchema(10),
    education: dimSchema(5),
  }),
  supporting_evidence: strArr.default([]),
  ai_summary: z.preprocess((v) => (v ? String(v) : 'Explainable screening summary generated.'), z.string().min(1)),
});

export const DEFAULT_SCORING_WEIGHTS = {
  requiredSkills: 40,
  relevantExperience: 25,
  projectRelevance: 20,
  preferredSkills: 10,
  education: 5,
};

function normalizeSkill(s) {
  return String(s || '').toLowerCase().replace(/\.js$/i, '').trim();
}

function heuristicMatchCandidate({ job, candidate, weights }) {
  const reqSkills = job.required_skills || [];
  const prefSkills = job.preferred_skills || [];
  const candSkills = candidate.skills || [];
  const candText = `${candSkills.join(' ')} ${candidate.raw_text || ''}`.toLowerCase();

  const hasSkill = (target) => {
    const norm = normalizeSkill(target);
    return candSkills.some((cs) => normalizeSkill(cs) === norm) || candText.includes(norm);
  };

  const matchingReq = reqSkills.filter(hasSkill);
  const missingReq = reqSkills.filter((s) => !hasSkill(s));
  const matchingPref = prefSkills.filter(hasSkill);
  const missingPref = prefSkills.filter((s) => !hasSkill(s));

  const unknownFields = [];
  if (candidate.total_experience_years === null || candidate.total_experience_years === undefined) {
    unknownFields.push('total_experience_years');
  }
  if (!candidate.education || candidate.education.length === 0) {
    unknownFields.push('education');
  }
  if (!candidate.projects || candidate.projects.length === 0) {
    unknownFields.push('projects');
  }

  const reqScore = reqSkills.length > 0 ? Math.round((matchingReq.length / reqSkills.length) * 100) : 75;
  const prefScore = prefSkills.length > 0 ? Math.round((matchingPref.length / prefSkills.length) * 100) : 75;

  const minExp = Number(job.min_experience || 0);
  let expScore = 70;
  let expNote = 'Total years of experience not explicitly stated (marked as unknown).';
  if (candidate.total_experience_years !== null && candidate.total_experience_years !== undefined) {
    const yrs = Number(candidate.total_experience_years);
    if (minExp === 0 || yrs >= minExp) {
      expScore = 95;
      expNote = `${yrs} years documented, meeting the ${minExp}+ year target.`;
    } else {
      expScore = Math.max(35, Math.round((yrs / Math.max(1, minExp)) * 90));
      expNote = `${yrs} years documented vs ${minExp}+ year target.`;
    }
  }

  const projCount = (candidate.projects || []).length;
  const projScore = projCount > 0 ? Math.min(95, 70 + projCount * 10) : 60;
  const projNote = projCount > 0
    ? `${projCount} project(s) documented in candidate profile.`
    : 'No standalone projects section extracted (unknown/not listed).';

  const eduCount = (candidate.education || []).length;
  const eduScore = eduCount > 0 ? 90 : 65;
  const eduNote = eduCount > 0
    ? `Education listed: ${candidate.education.map((e) => e.degree).filter(Boolean).join('; ')}`
    : 'Education details not detected in resume (marked unknown).';

  const totalWeight = Object.values(weights).reduce((a, b) => a + Number(b || 0), 0) || 100;
  const weightedSum =
    reqScore * (weights.requiredSkills / totalWeight) +
    expScore * (weights.relevantExperience / totalWeight) +
    projScore * (weights.projectRelevance / totalWeight) +
    prefScore * (weights.preferredSkills / totalWeight) +
    eduScore * (weights.education / totalWeight);

  const matchScore = Math.round(weightedSum);

  const expEvidence = (candidate.experience || []).map((e) =>
    `${e.role || 'Role'} at ${e.company || 'Company'}: ${(e.highlights || []).slice(0, 2).join(' ')}`
  );
  const projEvidence = (candidate.projects || []).map((p) => `${p.name}: ${p.description || 'Listed project'}`);

  const supportingEvidence = [
    matchingReq.length ? `Matched mandatory skills: ${matchingReq.join(', ')}` : 'No direct mandatory skill matches found.',
    ...expEvidence.slice(0, 2),
    ...projEvidence.slice(0, 2),
  ].filter(Boolean);

  return {
    match_score: matchScore,
    matching_skills: [...new Set([...matchingReq, ...matchingPref])],
    missing_mandatory_skills: missingReq,
    missing_preferred_skills: missingPref,
    relevant_experience_evidence: expEvidence,
    relevant_project_evidence: projEvidence,
    unknown_fields: unknownFields,
    evaluation_breakdown: {
      requiredSkills: { score: reqScore, weight: weights.requiredSkills, note: `${matchingReq.length}/${reqSkills.length} required skills matched.` },
      relevantExperience: { score: expScore, weight: weights.relevantExperience, note: expNote },
      projectRelevance: { score: projScore, weight: weights.projectRelevance, note: projNote },
      preferredSkills: { score: prefScore, weight: weights.preferredSkills, note: `${matchingPref.length}/${prefSkills.length} preferred skills matched.` },
      education: { score: eduScore, weight: weights.education, note: eduNote },
    },
    supporting_evidence: supportingEvidence,
    ai_summary: `Explainable evaluation score: ${matchScore}/100. Matched ${matchingReq.length}/${reqSkills.length} mandatory skills.${missingReq.length ? ` Missing: ${missingReq.join(', ')}.` : ' All mandatory skills present.'}${unknownFields.length ? ` Unknown fields noted: ${unknownFields.join(', ')}.` : ''} Final decision remains with human recruiter.`,
  };
}

export async function matchCandidateToJob({ job, candidate, customWeights }) {
  const weights = { ...DEFAULT_SCORING_WEIGHTS, ...(job.scoring_weights || {}), ...(customWeights || {}) };

  const systemPrompt = `You are Agent 3: Candidate Matcher. Evaluate candidate vs job objectively.
Rules: Do not treat match_score as hiring probability; do not infer protected traits; flag missing resume fields in unknown_fields; never auto-reject; cite evidence.
Weights: requiredSkills ${weights.requiredSkills}%, relevantExperience ${weights.relevantExperience}%, projectRelevance ${weights.projectRelevance}%, preferredSkills ${weights.preferredSkills}%, education ${weights.education}%.
Return ONLY JSON:
{"match_score":0-100,"matching_skills":string[],"missing_mandatory_skills":string[],"missing_preferred_skills":string[],"relevant_experience_evidence":string[],"relevant_project_evidence":string[],"unknown_fields":string[],"evaluation_breakdown":{"requiredSkills":{"score":0-100,"weight":${weights.requiredSkills},"note":string},"relevantExperience":{"score":0-100,"weight":${weights.relevantExperience},"note":string},"projectRelevance":{"score":0-100,"weight":${weights.projectRelevance},"note":string},"preferredSkills":{"score":0-100,"weight":${weights.preferredSkills},"note":string},"education":{"score":0-100,"weight":${weights.education},"note":string}},"supporting_evidence":string[],"ai_summary":string}`;

  const userPrompt = `JOB:${JSON.stringify({
    title: job.title,
    required_skills: job.required_skills,
    preferred_skills: job.preferred_skills,
    min_experience: job.min_experience,
    education_requirements: job.education_requirements,
  })}\nCANDIDATE:${JSON.stringify({
    name: candidate.name,
    total_experience_years: candidate.total_experience_years,
    skills: candidate.skills,
    education: candidate.education,
    experience: (candidate.experience || []).slice(0, 3),
    projects: (candidate.projects || []).slice(0, 3),
  })}`;

  return runStructuredAgent({
    agentName: 'Candidate Matching Agent',
    systemPrompt,
    userPrompt,
    schema: screeningResultSchema,
    maxTokens: 900,
    demoFallback: () => heuristicMatchCandidate({ job, candidate, weights }),
  });
}
