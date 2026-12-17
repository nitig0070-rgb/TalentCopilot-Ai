import crypto from 'crypto';
import { logAudit } from './database.js';

export function seedDemoDataIfEmpty(db) {
  const jobCount = db.prepare('SELECT COUNT(*) AS count FROM jobs').get().count;
  if (jobCount > 0) {
    return { seeded: false, message: 'Database already contains records.' };
  }

  const insertJob = db.prepare(`
    INSERT INTO jobs (
      title, description, required_skills, preferred_skills,
      min_experience, max_experience, education_requirements,
      location, employment_type, responsibilities, evaluation_criteria,
      scoring_weights, ai_analysis, ai_mode, status, is_demo
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 1)
  `);

  const insertCandidate = db.prepare(`
    INSERT INTO candidates (
      name, email, phone, education, experience, total_experience_years,
      skills, projects, certifications, technical_expertise, achievements,
      raw_text, original_filename, file_hash, file_size, ai_mode, is_demo
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 1)
  `);

  const insertApp = db.prepare(`
    INSERT INTO applications (candidate_id, job_id, status, match_score, screening_summary, is_demo)
    VALUES (?, ?, ?, ?, ?, 1)
  `);

  const insertScreening = db.prepare(`
    INSERT INTO screening_results (
      application_id, matching_skills, missing_mandatory_skills, missing_preferred_skills,
      relevant_experience_evidence, relevant_project_evidence, unknown_fields,
      evaluation_breakdown, supporting_evidence, ai_summary, scoring_weights_used, ai_mode
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
  `);

  const insertQuestion = db.prepare(`
    INSERT INTO interview_questions (application_id, category, difficulty, question, skill_assessed, evaluation_points, ai_mode)
    VALUES (?, ?, ?, ?, ?, ?, ?)
  `);

  const insertNote = db.prepare(`
    INSERT INTO recruiter_notes (application_id, author, note) VALUES (?, ?, ?)
  `);

  const defaultWeights = {
    requiredSkills: 40,
    relevantExperience: 25,
    projectRelevance: 20,
    preferredSkills: 10,
    education: 5,
  };

  const runSeed = db.transaction(() => {
    const job1 = insertJob.run(
      'Senior Full-Stack Engineer (AI Platform)',
      'We are seeking a Senior Full-Stack Engineer to architect and scale our AI-powered enterprise productivity platform. You will build resilient React interfaces, Node.js/TypeScript APIs, and production LLM workflows with structured outputs and evaluation harnesses.',
      JSON.stringify(['React', 'Node.js', 'TypeScript', 'PostgreSQL', 'REST APIs', 'LLM Integration']),
      JSON.stringify(['Docker', 'Redis', 'Tailwind CSS', 'CI/CD', 'GraphQL']),
      4,
      8,
      "Bachelor's degree in Computer Science or equivalent practical engineering experience",
      'San Francisco, CA (Hybrid)',
      'Full-time',
      JSON.stringify([
        'Design and build end-to-end React + Node.js product features',
        'Develop reliable AI orchestration pipelines with structured JSON outputs',
        'Optimize database queries and backend API throughput',
        'Mentor junior engineers and uphold code quality standards',
      ]),
      JSON.stringify([
        'Demonstrated production React and Node.js architecture',
        'Experience integrating LLM APIs with validation and fallback strategies',
        'Strong relational database design and performance tuning',
      ]),
      JSON.stringify(defaultWeights),
      JSON.stringify({
        summary: 'Senior full-stack role balancing modern React/Node engineering with reliable LLM integration.',
        seniority: 'Senior (4-8 years)',
      }),
      'demo_fallback',
      'Active'
    );

    const job2 = insertJob.run(
      'Backend Systems Engineer',
      'Join our core infrastructure team to design high-throughput event processing services, distributed job queues, and secure APIs handling millions of daily requests.',
      JSON.stringify(['Node.js', 'SQL', 'Distributed Systems', 'REST APIs', 'Linux', 'Docker']),
      JSON.stringify(['Kubernetes', 'Kafka', 'Go', 'Prometheus', 'Terraform']),
      3,
      7,
      "Bachelor's or Master's in Computer Science or Engineering",
      'Remote (US / EU)',
      'Full-time',
      JSON.stringify([
        'Architect low-latency microservices and background workers',
        'Maintain 99.95% API uptime with robust observability',
        'Implement security best practices and rate-limiting controls',
      ]),
      JSON.stringify([
        'Production backend scalability and SQL tuning',
        'Containerized deployment and queue orchestration experience',
      ]),
      JSON.stringify(defaultWeights),
      JSON.stringify({
        summary: 'Backend-focused role centered on distributed reliability, SQL optimization, and containerized services.',
        seniority: 'Mid-Senior (3-7 years)',
      }),
      'demo_fallback',
      'Active'
    );

    const job3 = insertJob.run(
      'Product Designer (Enterprise SaaS)',
      'Lead design for B2B workflow dashboards, complex data tables, and AI copilot interaction patterns.',
      JSON.stringify(['Figma', 'Design Systems', 'User Research', 'Prototyping', 'Data Visualization']),
      JSON.stringify(['HTML/CSS', 'Accessibility (WCAG)', 'Motion Design']),
      3,
      6,
      'Degree in Design, HCI, or equivalent portfolio',
      'New York, NY',
      'Full-time',
      JSON.stringify([
        'Own end-to-end UX flows for enterprise analytics and AI workflows',
        'Maintain multi-product Figma component library',
      ]),
      JSON.stringify(['B2B SaaS portfolio demonstrating complex workflow simplification']),
      JSON.stringify(defaultWeights),
      null,
      'demo_fallback',
      'Paused'
    );

    const demoCandidates = [
      {
        name: 'Elena Rostova',
        email: 'elena.rostova@example.com',
        phone: '+1 (415) 555-0142',
        education: [{ degree: 'B.S. in Computer Science', institution: 'UC Berkeley', year: '2019' }],
        experience: [
          {
            role: 'Senior Software Engineer',
            company: 'FlowGrid AI',
            duration: '2022 - Present (3 yrs)',
            highlights: [
              'Built React + TypeScript analytics workspace serving 45k monthly enterprise users.',
              'Architected Node.js REST APIs and Claude/OpenAI structured extraction pipelines.',
              'Cut PostgreSQL query p95 latency by 52% via composite indexing.',
            ],
          },
          {
            role: 'Software Engineer',
            company: 'CloudLedger',
            duration: '2019 - 2022 (3 yrs)',
            highlights: ['Developed microservices in Node.js and Docker with Redis caching.'],
          },
        ],
        years: 6,
        skills: ['React', 'Node.js', 'TypeScript', 'PostgreSQL', 'REST APIs', 'LLM Integration', 'Docker', 'Redis', 'Tailwind CSS'],
        projects: [
          {
            name: 'DocuExtract Copilot',
            description: 'Automated contract parser using structured LLM outputs and Zod validation.',
            techStack: ['Node.js', 'TypeScript', 'React', 'PostgreSQL'],
          },
        ],
        certifications: ['AWS Certified Developer - Associate'],
        technicalExpertise: ['Full-Stack Architecture', 'LLM Orchestration', 'Relational Databases'],
        achievements: ['Led 4-person squad delivering AI workflow builder ahead of Q3 launch'],
        jobId: job1.lastInsertRowid,
        status: 'Shortlisted',
        score: 92,
        matching: ['React', 'Node.js', 'TypeScript', 'PostgreSQL', 'REST APIs', 'LLM Integration', 'Docker', 'Redis', 'Tailwind CSS'],
        missingMand: [],
        missingPref: ['CI/CD', 'GraphQL'],
        summary: 'Strong match (92/100). Meets all 6 mandatory skills with 6 years of relevant full-stack and LLM orchestration experience.',
      },
      {
        name: 'Marcus Vance',
        email: 'marcus.vance@example.com',
        phone: '+1 (646) 555-0189',
        education: [{ degree: 'M.S. in Software Engineering', institution: 'Georgia Tech', year: '2020' }],
        experience: [
          {
            role: 'Full-Stack Developer',
            company: 'FinPulse Labs',
            duration: '2021 - Present (4 yrs)',
            highlights: [
              'Maintained React dashboards and Node.js backend endpoints for portfolio risk.',
              'Integrated PostgreSQL reporting and Dockerized staging environments.',
            ],
          },
        ],
        years: 4,
        skills: ['React', 'Node.js', 'JavaScript', 'PostgreSQL', 'REST APIs', 'Docker', 'CI/CD'],
        projects: [
          {
            name: 'Realtime Portfolio Screener',
            description: 'React + Node.js financial filtering engine with WebSocket updates.',
            techStack: ['React', 'Node.js', 'PostgreSQL'],
          },
        ],
        certifications: [],
        technicalExpertise: ['Web Applications', 'SQL Optimization'],
        achievements: ['Reduced frontend bundle size by 34%'],
        jobId: job1.lastInsertRowid,
        status: 'Interview',
        score: 79,
        matching: ['React', 'Node.js', 'PostgreSQL', 'REST APIs', 'Docker', 'CI/CD'],
        missingMand: ['TypeScript', 'LLM Integration'],
        missingPref: ['Redis', 'Tailwind CSS', 'GraphQL'],
        summary: 'Solid match (79/100). Strong React/Node/PostgreSQL background across 4 years, though TypeScript and LLM integration are not explicitly evidenced.',
      },
      {
        name: 'Priya Nair',
        email: 'priya.nair@example.com',
        phone: '+1 (206) 555-0174',
        education: [{ degree: 'B.Tech in Information Technology', institution: 'NIT Surathkal', year: '2021' }],
        experience: [
          {
            role: 'Backend Engineer',
            company: 'ScaleStream',
            duration: '2021 - Present (4 yrs)',
            highlights: [
              'Designed Node.js and Go services processing 12M webhook events/day.',
              'Managed Docker containers, Kubernetes deployments, and PostgreSQL/SQL clusters.',
            ],
          },
        ],
        years: 4,
        skills: ['Node.js', 'SQL', 'Distributed Systems', 'REST APIs', 'Linux', 'Docker', 'Kubernetes', 'Kafka', 'Go'],
        projects: [
          {
            name: 'EventMesh Queue',
            description: 'Fault-tolerant retry dispatcher built with Kafka and Node.js.',
            techStack: ['Node.js', 'Kafka', 'Docker', 'PostgreSQL'],
          },
        ],
        certifications: ['Certified Kubernetes Application Developer'],
        technicalExpertise: ['Distributed Messaging', 'High-Throughput APIs'],
        achievements: ['Improved worker throughput by 3x during peak traffic'],
        jobId: job2.lastInsertRowid,
        status: 'Shortlisted',
        score: 94,
        matching: ['Node.js', 'SQL', 'Distributed Systems', 'REST APIs', 'Linux', 'Docker', 'Kubernetes', 'Kafka', 'Go'],
        missingMand: [],
        missingPref: ['Prometheus', 'Terraform'],
        summary: 'Exceptional backend match (94/100). Direct hands-on alignment with distributed systems, Node.js, SQL, Docker, and Kubernetes.',
      },
      {
        name: 'Daniel Kim',
        email: 'daniel.kim@example.com',
        phone: null,
        education: [{ degree: 'B.S. in Computer Engineering', institution: 'University of Washington', year: '2023' }],
        experience: [
          {
            role: 'Junior Frontend Engineer',
            company: 'BrightPixel Studio',
            duration: '2023 - Present (2 yrs)',
            highlights: ['Built marketing sites and component libraries using React, Tailwind CSS, and TypeScript.'],
          },
        ],
        years: 2,
        skills: ['React', 'TypeScript', 'Tailwind CSS', 'REST APIs'],
        projects: [
          {
            name: 'UI Kit Showcase',
            description: 'Accessible React design system built with Tailwind.',
            techStack: ['React', 'TypeScript', 'Tailwind CSS'],
          },
        ],
        certifications: [],
        technicalExpertise: ['Frontend UI Engineering'],
        achievements: ['Delivered WCAG AA compliance audit'],
        jobId: job1.lastInsertRowid,
        status: 'Screening',
        score: 54,
        matching: ['React', 'TypeScript', 'REST APIs', 'Tailwind CSS'],
        missingMand: ['Node.js', 'PostgreSQL', 'LLM Integration'],
        missingPref: ['Docker', 'Redis', 'CI/CD', 'GraphQL'],
        summary: 'Partial match (54/100). Strong modern React/TypeScript UI skills, but 2 years total experience falls below the 4-year target and backend/LLM skills are missing.',
      },
      {
        name: 'Sofia Alvarez',
        email: 'sofia.alvarez@example.com',
        phone: '+1 (312) 555-0118',
        education: [{ degree: 'B.F.A. Interaction Design', institution: 'RISD', year: '2020' }],
        experience: [
          {
            role: 'Product Designer',
            company: 'MetricFlow',
            duration: '2020 - Present (5 yrs)',
            highlights: ['Designed B2B SaaS reporting workflows, data tables, and Figma design systems.'],
          },
        ],
        years: 5,
        skills: ['Figma', 'Design Systems', 'User Research', 'Prototyping', 'Data Visualization', 'Accessibility (WCAG)'],
        projects: [
          {
            name: 'MetricFlow Design System 2.0',
            description: 'Tokenized Figma library across 4 enterprise modules.',
            techStack: ['Figma'],
          },
        ],
        certifications: [],
        technicalExpertise: ['Enterprise UX', 'Design Tokens'],
        achievements: ['Cut onboarding drop-off by 22% after workflow redesign'],
        jobId: job3.lastInsertRowid,
        status: 'Applied',
        score: 88,
        matching: ['Figma', 'Design Systems', 'User Research', 'Prototyping', 'Data Visualization', 'Accessibility (WCAG)'],
        missingMand: [],
        missingPref: ['HTML/CSS', 'Motion Design'],
        summary: 'Strong design match (88/100). Covers every mandatory requirement for Enterprise SaaS Product Design.',
      },
    ];

    demoCandidates.forEach((c, idx) => {
      const fakeHash = crypto.createHash('sha256').update(`demo-resume-${idx}-${c.email}`).digest('hex');
      const candRes = insertCandidate.run(
        c.name,
        c.email,
        c.phone,
        JSON.stringify(c.education),
        JSON.stringify(c.experience),
        c.years,
        JSON.stringify(c.skills),
        JSON.stringify(c.projects),
        JSON.stringify(c.certifications),
        JSON.stringify(c.technicalExpertise),
        JSON.stringify(c.achievements),
        `[DEMO RESUME TEXT FOR ${c.name}]\nEmail: ${c.email}\nExperience: ${c.years} years\nSkills: ${c.skills.join(', ')}`,
        `${c.name.toLowerCase().replace(/\s+/g, '_')}_resume.pdf`,
        fakeHash,
        102400 + idx * 4096,
        'demo_fallback'
      );

      const appRes = insertApp.run(candRes.lastInsertRowid, c.jobId, c.status, c.score, c.summary);

      const breakdown = {
        requiredSkills: { score: c.missingMand.length === 0 ? 95 : 60, weight: 40, note: `${c.matching.length} matching skills identified.` },
        relevantExperience: { score: c.years >= 4 ? 92 : 55, weight: 25, note: `${c.years} years of documented experience.` },
        projectRelevance: { score: 88, weight: 20, note: `Projects align with target architecture.` },
        preferredSkills: { score: 75, weight: 10, note: `Covers key preferred stack items.` },
        education: { score: 95, weight: 5, note: `Relevant degree listed.` },
      };

      insertScreening.run(
        appRes.lastInsertRowid,
        JSON.stringify(c.matching),
        JSON.stringify(c.missingMand),
        JSON.stringify(c.missingPref),
        JSON.stringify(c.experience.map((e) => `${e.role} at ${e.company} (${e.duration}): ${e.highlights[0]}`)),
        JSON.stringify(c.projects.map((p) => `${p.name}: ${p.description}`)),
        JSON.stringify(c.phone ? [] : ['phone']),
        JSON.stringify(breakdown),
        JSON.stringify([
          `Skills listed: ${c.skills.slice(0, 5).join(', ')}`,
          `Most recent role: ${c.experience[0]?.role} at ${c.experience[0]?.company}`,
        ]),
        c.summary,
        JSON.stringify(defaultWeights),
        'demo_fallback'
      );

      if (idx === 0) {
        insertQuestion.run(
          appRes.lastInsertRowid,
          'Technical',
          'Advanced',
          'In DocuExtract Copilot, how did you enforce reliable structured JSON outputs from LLMs and handle schema validation failures?',
          'LLM Integration',
          JSON.stringify(['Schema enforcement strategies (Zod/JSON Schema)', 'Retry/repair strategies on malformed responses', 'Latency & token tradeoffs']),
          'demo_fallback'
        );
        insertQuestion.run(
          appRes.lastInsertRowid,
          'Project-based',
          'Intermediate',
          'Walk through the PostgreSQL query optimization at FlowGrid AI that reduced p95 latency by 52%. How did you diagnose the bottleneck?',
          'PostgreSQL',
          JSON.stringify(['EXPLAIN ANALYZE diagnostics', 'Index selection & cardinality', 'Regression monitoring']),
          'demo_fallback'
        );
        insertNote.run(appRes.lastInsertRowid, 'Lead Recruiter', 'Strong systems thinker and directly relevant AI platform background. Recommend technical deep-dive.');
      }
    });

    logAudit(db, {
      actor: 'System',
      action: 'SEED_DEMO_DATA',
      entityType: 'database',
      details: { jobsSeeded: 3, candidatesSeeded: demoCandidates.length },
    });
  });

  runSeed();
  return { seeded: true, message: 'Demo data seeded successfully.' };
}
