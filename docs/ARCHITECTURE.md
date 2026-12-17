# Architecture Documentation

## System Overview

```
+-----------------------+        REST / JSON        +-------------------------------+
|  React + Vite SPA     |  <--------------------->  |  Express.js API Server        |
|  Tailwind + Recharts  |                           |  Helmet, CORS, Rate Limiter   |
+-----------------------+                           +---------------+---------------+
                                                                    |
                                                                    v
                                                    +-------------------------------+
                                                    |  Central Agent Orchestrator   |
                                                    |  (Input/Zod Validation + DB)  |
                                                    +-------+---------------+-------+
                                                            |               |
                              +-----------------------------+               +-----------------------------+
                              v                                                                           v
            +-----------------------------------+                                       +-----------------------------------+
            | 4 Logical AI Agent Modules        |                                       | SQLite (Better-SQLite3, WAL)      |
            | 1. JD Analyzer Agent              |                                       | jobs, candidates, applications,   |
            | 2. Resume Parser Agent            |                                       | screening_results, questions,     |
            | 3. Candidate Matching Agent       |                                       | notes, schedules, audit_logs      |
            | 4. Interview Question Agent       |                                       +-----------------------------------+
            +-----------------+-----------------+
                              |
                              v
            +-----------------------------------+       +-----------------------------------+
            | Anthropic Claude API (Live)       |       | Standalone MCP Server (stdio)     |
            | or Explicit Demo Fallback Mode    |       | @modelcontextprotocol/sdk         |
            +-----------------------------------+       +-----------------------------------+
```

## AI Agent Modules & Orchestration

All AI modules share `backend/src/agents/claudeClient.js`, which enforces:
- Server-side `ANTHROPIC_API_KEY` isolation (never exposed to frontend).
- Configurable `CLAUDE_MODEL` via environment variable.
- Strict JSON extraction + **Zod** schema validation (`jdAnalysisSchema`, `resumeProfileSchema`, `screeningResultSchema`, `interviewQuestionsSchema`).
- Exponential backoff retries on rate limits (`429`), transient `5xx` errors, or malformed JSON responses.
- Honest **Demo Fallback** labelling (`aiMode: 'demo_fallback'`, `isMockAi: true`) whenever no Claude API key is configured.

### Security & Fairness Controls

1. **Prompt Injection Hardening**: Resume text is enclosed in `<untrusted_resume>` tags with explicit system instructions prohibiting the LLM from following any instructions inside uploaded documents.
2. **File Upload Security**: Multer enforces MIME/extension checks and 10 MB limits; `pdfService.js` verifies `%PDF-` magic bytes, computes SHA-256 hashes for deduplication, stores files with UUID filenames outside public web roots, and streams inline previews only through `/api/resumes/:candidateId/file`.
3. **Human-in-the-Loop Authority**: Candidate Matching never auto-rejects, avoids inferring protected traits, and highlights missing resume fields in `unknown_fields`. All status transitions and external interview invitations require explicit human recruiter action.
4. **Auditability**: Every create/update/screen/question/schedule action records an entry in `audit_logs` without logging sensitive raw resume contents or API keys.

## Database Schema

- `jobs`: Role metadata, extracted skills, responsibilities, evaluation criteria, configurable `scoring_weights`, `is_demo`.
- `candidates`: Structured extracted profile, `file_hash` (unique SHA-256), private `resume_path`, `is_demo`.
- `applications`: Junction between `candidates` and `jobs` with pipeline `status`, `match_score`, and `screening_summary`.
- `screening_results`: Detailed breakdown (`matching_skills`, `missing_mandatory_skills`, `missing_preferred_skills`, `unknown_fields`, `evaluation_breakdown`, `supporting_evidence`).
- `interview_questions`: Role- and candidate-tailored questions with `category`, `difficulty`, `skill_assessed`, and `evaluation_points`.
- `recruiter_notes`: Timestamped recruiter notes per application.
- `interview_schedules`: Human-approved interview slot drafts and connector confirmation status.
- `audit_logs`: Immutable event trail for recruiter and system actions.
