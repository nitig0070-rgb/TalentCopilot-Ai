# Test Results Summary

Automated integration tests are implemented in `backend/tests/workflow.test.js` using Node.js built-in test runner (`node --test`) against an isolated in-memory SQLite database and real HTTP Express endpoints.

## Executed Test Cases (Cases 1–10 + Bonus)

1. **Test Case 1 — Create Job Description**: `POST /api/jobs` persists JD and returns HTTP `201`.
2. **Test Case 2 — Analyze JD**: `POST /api/jobs/:id/analyze` extracts mandatory/preferred skills and criteria with structured validation.
3. **Test Case 3 & 4 — Multi-PDF Upload, Extraction & Duplicate Detection**: `POST /api/resumes/upload` parses valid multi-line PDF buffers via `pdf-parse`, extracts candidate contact/skills/experience, and detects identical re-uploads using SHA-256 hashing.
4. **Test Case 5 & 6 — Candidate Screening & Explainable Evidence**: `POST /api/screening/:jobId/run` computes weighted `match_score`, `evaluation_breakdown`, `supporting_evidence`, and transparently flags missing resume attributes in `unknown_fields`.
5. **Test Case 7 — Interview Question Generation**: `POST /api/interviews/:applicationId/generate` generates categorized questions with evaluation rubrics.
6. **Test Case 8 — Human-Controlled Pipeline Update**: `PUT /api/candidates/:id/status` transitions status to `Shortlisted` and logs audit history.
7. **Test Case 9 — Live Dashboard Telemetry**: `GET /api/dashboard/stats` reflects exact SQLite record counts and average match score.
8. **Test Case 10 — Invalid Input & Error Handling**: Non-PDF payload masquerading as `.pdf` is rejected with `Invalid PDF signature`; missing job returns HTTP `404`.
9. **Bonus — CSV Export & MCP Server**: `GET /api/candidates/export/csv` streams valid CSV; `createRecruitmentMcpServer()` instantiates official MCP server tools cleanly.

All 9 integration test blocks (covering Test Cases 1–10) passed (`9 pass, 0 fail`).
Note: Tests ran in Demo Fallback AI mode because no live `ANTHROPIC_API_KEY` was configured in the workspace `.env`.
