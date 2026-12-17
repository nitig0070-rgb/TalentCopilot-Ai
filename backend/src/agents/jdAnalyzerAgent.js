import { z } from 'zod';
import { runStructuredAgent } from './claudeClient.js';

const strArr = z.preprocess((v) => (Array.isArray(v) ? v.filter(Boolean).map(String) : []), z.array(z.string()));
const optStr = z.preprocess((v) => (v === null || v === undefined ? null : String(v)), z.string().nullable());
const optNum = (fallback = 0) =>
  z.preprocess((v) => (v === null || v === undefined || v === '' || Number.isNaN(Number(v)) ? fallback : Number(v)), z.number());

export const jdAnalysisSchema = z.object({
  title: z.string().min(1),
  summary: z.preprocess((v) => (v ? String(v) : 'Role requirements extracted.'), z.string().min(1)),
  seniority: z.preprocess((v) => (v ? String(v) : 'Mid-Senior'), z.string()),
  mandatory_skills: strArr.default([]),
  preferred_skills: strArr.default([]),
  min_experience_years: optNum(0).pipe(z.number().min(0)),
  max_experience_years: z.preprocess(
    (v) => (v === null || v === undefined || v === '' || Number.isNaN(Number(v)) ? null : Number(v)),
    z.number().nullable()
  ),
  education_requirements: optStr.default(null),
  responsibilities: strArr.default([]),
  evaluation_criteria: strArr.default([]),
});

const KNOWN_SKILLS_LEXICON = [
  'React', 'React.js', 'Next.js', 'TypeScript', 'JavaScript', 'Node.js', 'Express', 'Express.js',
  'Python', 'Django', 'FastAPI', 'Go', 'Java', 'Spring Boot', 'PostgreSQL', 'MySQL', 'SQLite', 'SQL',
  'MongoDB', 'Redis', 'Docker', 'Kubernetes', 'AWS', 'GCP', 'Azure', 'Terraform', 'CI/CD',
  'REST APIs', 'GraphQL', 'Tailwind CSS', 'HTML', 'CSS', 'Git', 'Linux', 'Kafka',
  'LLM Integration', 'Claude API', 'Prompt Engineering', 'Distributed Systems', 'Microservices',
  'Figma', 'Design Systems', 'User Research', 'Prototyping', 'Data Visualization', 'Accessibility (WCAG)',
  'Machine Learning', 'PyTorch', 'TensorFlow', 'System Design', 'Jest', 'Playwright',
];

function heuristicAnalyzeJd({ title, description }) {
  const text = `${title}\n${description}`;
  const lower = text.toLowerCase();

  const detectedSkills = KNOWN_SKILLS_LEXICON.filter((skill) => {
    const escaped = skill.toLowerCase().replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    return new RegExp(`(^|[^a-z0-9])${escaped}([^a-z0-9]|$)`, 'i').test(lower);
  });

  // Split preferred vs mandatory if "preferred" / "nice to have" / "bonus" appears
  const prefMarker = lower.search(/preferred|nice to have|bonus|plus:/);
  let mandatory = detectedSkills;
  let preferred = [];
  if (prefMarker !== -1) {
    const reqPart = text.slice(0, prefMarker).toLowerCase();
    const prefPart = text.slice(prefMarker).toLowerCase();
    mandatory = detectedSkills.filter((s) => reqPart.includes(s.toLowerCase()));
    preferred = detectedSkills.filter((s) => prefPart.includes(s.toLowerCase()) && !mandatory.includes(s));
    if (mandatory.length === 0) mandatory = detectedSkills;
  }

  const expMatch = text.match(/(\d+)\s*(?:-|to)\s*(\d+)\s*\+?\s*years?/i) || text.match(/(\d+)\+?\s*years?\s+(?:of\s+)?experience/i);
  const minExp = expMatch ? Number(expMatch[1]) : 2;
  const maxExp = expMatch && expMatch[2] ? Number(expMatch[2]) : null;

  const lines = description
    .split(/\r?\n|•|- /)
    .map((l) => l.trim())
    .filter((l) => l.length > 20 && l.length < 180);

  const responsibilities = lines.slice(0, 5);
  const eduMatch = text.match(
    /\b(?:bachelor['’]?s|master['’]?s|b\.?s\.?|m\.?s\.?|ph\.?d\.?)(?:\s+degree)?(?:\s+in\s+[a-z\s,&]+)?|\bdegree\s+in\s+[a-z\s,&]+/i
  );

  return {
    title,
    summary: `Structured role analysis for ${title} (${minExp}${maxExp ? `-${maxExp}` : '+'} yrs target experience).`,
    seniority: minExp >= 5 ? 'Senior' : minExp >= 2 ? 'Mid-Level' : 'Junior',
    mandatory_skills: [...new Set(mandatory)],
    preferred_skills: [...new Set(preferred)],
    min_experience_years: minExp,
    max_experience_years: maxExp,
    education_requirements: eduMatch ? eduMatch[0].trim() : null,
    responsibilities: responsibilities.length ? responsibilities : [`Deliver core objectives for ${title}`],
    evaluation_criteria: [
      mandatory.length ? `Verified proficiency in ${mandatory.slice(0, 4).join(', ')}` : 'Core technical domain alignment',
      `Relevant experience around ${minExp}+ years`,
      'Evidence of production ownership and measurable impact',
    ],
  };
}

export async function analyzeJobDescription({ title, description, existingRequiredSkills = [], existingPreferredSkills = [] }) {
  const systemPrompt = `You are Agent 1: JD Analyzer in an enterprise Applicant Tracking System.
Your job is to extract structured, objective, non-discriminatory job requirements from a job description.
Never infer protected characteristics or discriminatory criteria.
Return JSON with keys:
- title (string)
- summary (string, 1-2 concise sentences)
- seniority (string)
- mandatory_skills (string[])
- preferred_skills (string[])
- min_experience_years (number)
- max_experience_years (number | null)
- education_requirements (string | null)
- responsibilities (string[])
- evaluation_criteria (string[])`;

  const userPrompt = `Analyze this Job Description and extract structured requirements:
Job Title: ${title}
Pre-entered Required Skills: ${existingRequiredSkills.join(', ') || 'None'}
Pre-entered Preferred Skills: ${existingPreferredSkills.join(', ') || 'None'}

Description:
"""
${description}
"""`;

  return runStructuredAgent({
    agentName: 'JD Analyzer Agent',
    systemPrompt,
    userPrompt,
    schema: jdAnalysisSchema,
    demoFallback: () => heuristicAnalyzeJd({ title, description }),
  });
}
