import { z } from 'zod';
import { runStructuredAgent } from './claudeClient.js';

const VALID_CATEGORIES = ['Technical', 'Project-based', 'Conceptual', 'HR', 'Scenario-based'];
const VALID_DIFFICULTIES = ['Beginner', 'Intermediate', 'Advanced'];

function normalizeCategory(val) {
  const s = String(val || '').toLowerCase();
  if (s.includes('project')) return 'Project-based';
  if (s.includes('scenario')) return 'Scenario-based';
  if (s.includes('concept')) return 'Conceptual';
  if (s.includes('hr') || s.includes('behavior')) return 'HR';
  return 'Technical';
}

function normalizeDifficulty(val) {
  const s = String(val || '').toLowerCase();
  if (s.includes('begin') || s.includes('easy') || s.includes('junior')) return 'Beginner';
  if (s.includes('adv') || s.includes('hard') || s.includes('senior')) return 'Advanced';
  return 'Intermediate';
}

export const interviewQuestionsSchema = z.object({
  questions: z.array(z.object({
    category: z.preprocess(normalizeCategory, z.enum(VALID_CATEGORIES)),
    difficulty: z.preprocess(normalizeDifficulty, z.enum(VALID_DIFFICULTIES)),
    question: z.string().min(5),
    skill_assessed: z.preprocess((v) => (v ? String(v) : 'Core Engineering'), z.string().min(1)),
    evaluation_points: z.preprocess(
      (v) => (Array.isArray(v) && v.length ? v.map(String) : ['Assess depth of practical understanding']),
      z.array(z.string()).min(1)
    ),
  })).min(1),
});

function heuristicGenerateQuestions({ job, candidate, screening, difficulty = 'Intermediate', categories = [] }) {
  const targetDiff = ['Beginner', 'Intermediate', 'Advanced'].includes(difficulty) ? difficulty : 'Intermediate';
  const matched = screening?.matching_skills?.length ? screening.matching_skills : candidate.skills || job.required_skills || ['Core Architecture'];
  const gaps = screening?.missing_mandatory_skills || [];
  const firstProj = candidate.projects?.[0]?.name || 'your most complex production system';
  const primarySkill = matched[0] || job.required_skills?.[0] || 'System Design';
  const secondarySkill = matched[1] || job.required_skills?.[1] || 'API Design';
  const hasGap = gaps.length > 0;
  const conceptualSkill = hasGap ? gaps[0] : (job.preferred_skills?.[0] || primarySkill);

  const allQuestions = [
    {
      category: 'Technical',
      difficulty: targetDiff,
      question: `In the context of ${job.title}, how do you structure production ${primarySkill} code for maintainability, error resilience, and performance at scale?`,
      skill_assessed: primarySkill,
      evaluation_points: [
        `Demonstrates deep practical mastery of ${primarySkill}`,
        'Explains failure modes, edge cases, and profiling strategies',
        'Connects technical choices to business/latency requirements',
      ],
    },
    {
      category: 'Project-based',
      difficulty: targetDiff,
      question: `Looking at ${firstProj}, walk us through the hardest architectural tradeoff you made and what you would redesign today.`,
      skill_assessed: secondarySkill,
      evaluation_points: [
        'Clear ownership and concrete technical metrics',
        'Honest reflection on tradeoffs and alternatives considered',
        'Ability to articulate system boundaries cleanly',
      ],
    },
    {
      category: 'Conceptual',
      difficulty: targetDiff,
      question: hasGap
        ? `We noticed ${conceptualSkill} is listed as a key area for this role. How do you approach ramping up on ${conceptualSkill} patterns and integrating them safely into existing workflows?`
        : `Explain how ${conceptualSkill} fits into a high-reliability architecture for ${job.title}, including failure modes and operational tradeoffs.`,
      skill_assessed: conceptualSkill,
      evaluation_points: hasGap
        ? [
            'Structured learning & validation approach',
            'Understanding of foundational concepts even without direct tool history',
            'Risk mitigation during rollout',
          ]
        : [
            `Accurate conceptual grasp of ${conceptualSkill} internals and tradeoffs`,
            'Awareness of scaling limits, caching/consistency, or failure recovery',
            'Clear communication of design rationale',
          ],
    },
    {
      category: 'Scenario-based',
      difficulty: targetDiff,
      question: `Imagine a critical endpoint supporting ${job.title} responsibilities starts timing out under a 5x traffic spike. Walk through your first 30 minutes of triage and mitigation.`,
      skill_assessed: 'Incident Triage & Reliability',
      evaluation_points: [
        'Prioritizes customer impact and observability telemetry first',
        'Distinguishes database, network, and application bottlenecks',
        'Proposes both immediate mitigation and long-term prevention',
      ],
    },
    {
      category: 'HR',
      difficulty: targetDiff,
      question: `Tell us about a time you disagreed with a product or engineering stakeholder on technical scope for a deadline-driven launch. How did you resolve it?`,
      skill_assessed: 'Cross-functional Collaboration',
      evaluation_points: [
        'Data-driven, respectful communication',
        'Focus on shared outcomes rather than ego',
        'Clear alignment and follow-through',
      ],
    },
  ];

  const filtered = categories.length > 0
    ? allQuestions.filter((q) => categories.includes(q.category))
    : allQuestions;

  return { questions: filtered.length ? filtered : allQuestions };
}

export async function generateInterviewQuestions({ job, candidate, screening, difficulty = 'Intermediate', categories = [], count = 6 }) {
  const requestedCategories = categories.length > 0
    ? categories.join(', ')
    : 'Technical, Project-based, Conceptual, HR, Scenario-based';

  const systemPrompt = `You are Agent 4: Interview Question Generator.
Generate EXACTLY ${count} distinct "${difficulty}" questions distributed across: ${requestedCategories}.
Allowed category values: Technical, Project-based, Conceptual, HR, Scenario-based.
Allowed difficulty values: Beginner, Intermediate, Advanced.
Return ONLY JSON with ${count} items in the "questions" array: {"questions":[{"category":string,"difficulty":string,"question":string,"skill_assessed":string,"evaluation_points":string[]}]}`;

  const userPrompt = `Job:${job.title}|Required:${(job.required_skills || []).join(',')}\nCandidate:${candidate.name || 'Candidate'}|Skills:${(candidate.skills || []).join(',')}|Projects:${JSON.stringify((candidate.projects || []).slice(0, 2))}|Gaps:${(screening?.missing_mandatory_skills || []).join(',') || 'None'}`;

  return runStructuredAgent({
    agentName: 'Interview Question Generator Agent',
    systemPrompt,
    userPrompt,
    schema: interviewQuestionsSchema,
    maxTokens: 900,
    demoFallback: () => heuristicGenerateQuestions({ job, candidate, screening, difficulty, categories }),
  });
}
