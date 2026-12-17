# TalentPilot AI — Intelligent Recruitment Copilot (ATS Platform)

An end-to-end, explainable AI-powered Applicant Tracking System (ATS) built with **React + Vite + Tailwind CSS**, **Node.js + Express + Better-SQLite3**, **Anthropic Claude AI**, and a standalone **Model Context Protocol (MCP)** server.

Human recruiters retain final hiring, shortlisting, and rejection authority at every stage.

---

## Core Capabilities

1. **Recruiter Dashboard**: Live SQLite KPIs (Total Candidates, Active Jobs, Shortlisted, Under Review, Interviews, Avg Match Score), Recharts pipeline & intake visualizations, job-wise stats, top matching candidates, and audit activity feed.
2. **Job Description Management & JD Analyzer Agent**: Create/edit/delete JDs, extract mandatory/preferred skills, experience, education, responsibilities, and evaluation criteria via Claude AI, and customize role scoring weights (default `40 / 25 / 20 / 10 / 5`).
3. **Resume Upload & Document Parsing**: Drag-and-drop multi-PDF upload, `%PDF-` magic-byte & size validation, SHA-256 duplicate detection, private file storage outside web root, and prompt-injection-hardened extraction via the **Resume Parser Agent**.
4. **Explainable AI Candidate Screening**: **Candidate Matching Agent** produces transparent weighted scores, matching/missing skills, supporting evidence quotes, and explicit `unknown_fields` warnings without auto-rejecting candidates.
5. **Candidate Management & Side-by-Side Comparison**: Search, filter by job/status/score/demo-vs-real, sort, update pipeline stages (`Applied -> Screening -> Shortlisted -> Interview -> Selected` + `Rejected` / `Withdrawn`), add recruiter notes, export CSV, and compare up to 3 candidates side-by-side.
6. **AI Interview Question Generator**: **Interview Question Agent** generates Technical, Project-based, Conceptual, HR, and Scenario-based questions at Beginner/Intermediate/Advanced levels with evaluation rubrics and Markdown export.
7. **Interview Coordination & Modular Connectors**: Suggest interview slots, draft invitations, require human approval before confirming, and integrate cleanly with n8n webhooks or clearly labelled mock Google Drive / Gmail / Calendar connectors when OAuth credentials are not set.
8. **Official MCP Server**: Standalone stdio server using `@modelcontextprotocol/sdk` with read & token-authorized write tools.

---

## Deploy from GitHub

Connect the `main` branch to a single Node.js 24 web service with persistent storage. Use the repository root, build with `npm run build`, start with `npm start`, and check `/api/health`. Express serves the built React app and API on the host's `PORT`.

- Set `NODE_ENV=production` and `FRONTEND_URL` to the public HTTPS origin without a trailing slash.
- Set `JWT_SECRET` to a private random value. Generate one with `node -e "console.log(require('crypto').randomBytes(32).toString('hex'))"`.
- Set `AI_PROVIDER=groq` and supply `GROQ_API_KEY` through the host's secret settings, or use `AI_PROVIDER=demo` for local heuristic analysis.
- Mount a persistent volume, for example at `/data`, and set `DB_PATH=/data/recruitment.db` and `UPLOAD_DIR=/data/uploads`. Keep one instance so all requests use the same SQLite file and uploads.

## Quick Start

### 1. Install Dependencies

```bash
npm --prefix backend install
npm --prefix frontend install
```

### 2. Configure Environment Variables

Inspect `backend/.env.example` and update `backend/.env`:

```env
PORT=4000
FRONTEND_URL=http://localhost:5173

# AI Provider: groq | ollama | anthropic | demo | auto
AI_PROVIDER=groq

# GroqCloud (Default Cloud Inference)
GROQ_API_KEY=gsk_...
GROQ_MODEL=openai/gpt-oss-20b
GROQ_BASE_URL=https://api.groq.com/openai/v1
GROQ_TIMEOUT_MS=60000

# Optional Local Ollama
OLLAMA_BASE_URL=http://127.0.0.1:11434
OLLAMA_MODEL=mistral:latest
OLLAMA_TIMEOUT_MS=240000

# Optional Anthropic Claude API
ANTHROPIC_API_KEY=
CLAUDE_MODEL=claude-sonnet-4-20250514

DB_PATH=./data/recruitment.db
UPLOAD_DIR=./uploads
MAX_FILE_SIZE_MB=10
RECRUITER_API_TOKEN=dev-recruiter-token
N8N_WEBHOOK_URL=
```

> **Note on AI Modes**:
> - `AI_PROVIDER=groq` uses GroqCloud (`https://api.groq.com/openai/v1/chat/completions`) with `openai/gpt-oss-20b`.
> - `AI_PROVIDER=ollama` uses your local Ollama server (`mistral:latest` by default) with zero API cost.
> - `AI_PROVIDER=anthropic` uses Anthropic Claude when `ANTHROPIC_API_KEY` is configured.
> - `AI_PROVIDER=demo` runs deterministic local heuristics and explicitly labels outputs as `demo_fallback` / `isMockAi: true`.
> - When `groq` or `ollama` is selected and fails (missing key, `429` rate limit, timeout, or offline server), the API returns a clear error instead of silently falling back to Demo mode.

### 3. Run Backend & Frontend

In terminal 1 (Backend API on `http://localhost:4000`):
```bash
npm run dev:backend
```

In terminal 2 (Frontend Vite dev server on `http://localhost:5173`):
```bash
npm run dev:frontend
```

On first startup, the backend initializes SQLite tables and seeds realistic demo jobs/candidates (tagged `is_demo = 1` with a `Demo` badge in the UI).

### 4. Run Standalone MCP Server (Optional)

```bash
npm --prefix backend run mcp
```

### 5. Run Tests

```bash
npm --prefix backend test
npm --prefix frontend run build
```

---

## Documentation

- [Architecture Documentation](docs/ARCHITECTURE.md)
- [REST API & MCP Reference](docs/API.md)
- [Test Results](docs/TEST_RESULTS.md)
