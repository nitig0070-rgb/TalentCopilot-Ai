# API & MCP Reference

Base URL: `http://localhost:4000/api`

## Health & Authentication

- `GET /api/health` — Public health check returning active AI provider (`GroqCloud`, `Ollama (Local)`, `Anthropic Claude`, or `Demo Fallback`) and model.
- `POST /api/auth/register` — Register a recruiter account (`name`, `email`, `password`, optional `company`). Enforces `role = 'recruiter'`, hashes password with `bcrypt`, returns signed JWT.
- `POST /api/auth/login` — Authenticate recruiter with email and password, returns signed JWT.
- `GET /api/auth/me` — Protected (`Authorization: Bearer <token>`); returns the authenticated recruiter profile.
- `POST /api/auth/logout` — Protected; revokes the current JWT server-side.

> All `/api/jobs`, `/api/resumes`, `/api/candidates`, `/api/screening`, `/api/interviews`, `/api/dashboard`, and `/api/connectors` endpoints require `Authorization: Bearer <token>` and enforce recruiter account ownership (`403` on cross-recruiter access to private records).

## Jobs

- `GET /api/jobs?status=&search=` — List jobs with applicant & shortlist counts.
- `GET /api/jobs/:id` — Get full job details.
- `POST /api/jobs` — Create a job description.
- `PUT /api/jobs/:id` — Update job fields, extracted requirements, or `scoring_weights`.
- `DELETE /api/jobs/:id` — Delete a job and cascading applications.
- `POST /api/jobs/:id/analyze` — Invoke **Agent 1 (JD Analyzer)** and store structured requirements.

## Resumes

- `POST /api/resumes/upload` — Multipart form (`resumes` field, up to 20 PDFs; optional `jobId`, `autoScreen`). Validates PDFs, checks SHA-256 duplicates, extracts text, runs **Agent 2 (Resume Parser)**, and optionally screens.
- `GET /api/resumes` — List uploaded resume metadata.
- `GET /api/resumes/:candidateId/file` — Stream stored PDF inline for authenticated recruiter preview.

## Candidates

- `GET /api/candidates?search=&jobId=&status=&minScore=&maxScore=&sortBy=&recordType=` — Filter & sort candidates.
- `GET /api/candidates/compare?ids=1,2,3` — Side-by-side comparison payload.
- `GET /api/candidates/export/csv` — Download filtered candidate report as CSV.
- `GET /api/candidates/:id` — Full candidate profile, applications, screening breakdowns, notes, questions, schedules, and audit timeline.
- `PUT /api/candidates/:id/status` — Update application pipeline status (`Applied`, `Screening`, `Shortlisted`, `Interview`, `Selected`, `Rejected`, `Withdrawn`).
- `GET /api/candidates/:id/screening` — Fetch latest screening result for candidate.
- `POST /api/candidates/:id/notes` — Add a recruiter note.

## Screening

- `POST /api/screening/:jobId/run` — Bulk screen all (or specified `applicationIds`) candidates for a job using **Agent 3 (Candidate Matcher)**.
- `POST /api/screening/application/:applicationId/run` — Screen or re-screen a single application.
- `GET /api/screening/:jobId/results` — Ranked screening results for a job.

## Interview Questions & Coordination

- `POST /api/interviews/:applicationId/generate` — Invoke **Agent 4 (Interview Question Generator)** with `difficulty`, `categories`, `count`.
- `GET /api/interviews/:applicationId/questions?category=&difficulty=` — Fetch filtered interview questions.
- `GET /api/interviews/:applicationId/slots?preferredDate=` — Suggest available interview slots.
- `POST /api/interviews/:applicationId/schedule` — Create a `Pending Approval` interview draft + email preview.
- `POST /api/interviews/schedule/:scheduleId/confirm` — Human recruiter confirmation dispatches calendar/invite connector.
- `PUT /api/interviews/schedule/:scheduleId/reschedule` — Reschedule an interview slot.

## Dashboard & Connectors

- `GET /api/dashboard/stats?jobId=&recordType=` — Live SQLite KPIs, pipeline funnel, job-wise stats, top candidates, recent jobs, daily trend, and audit activity.
- `GET /api/connectors/status` — Status of Google Drive, Gmail, Google Calendar, and n8n connectors.
- `POST /api/connectors/n8n/test` — Trigger a test n8n webhook (or local mock log if `N8N_WEBHOOK_URL` is unset).

## MCP Server Tools (`backend/src/mcp/mcpServer.js`)

Run over stdio with `npm --prefix backend run mcp`.

| Tool | Auth Required | Purpose |
|------|---------------|---------|
| `get_job_details` | No | Fetch job requirements and weights |
| `get_candidate_details` | No | Fetch structured candidate profile (redacts `raw_text`) |
| `search_candidates` | No | Search candidates by query, jobId, or status |
| `get_candidate_screening_results` | No | Fetch explainable screening breakdown |
| `update_candidate_status` | `authToken` | Update candidate pipeline status |
| `generate_interview_questions` | `authToken` | Generate tailored interview questions |
