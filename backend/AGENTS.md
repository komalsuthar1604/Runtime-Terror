# Backend — rules for coding agents

This folder is the Express API of the KYC onboarding prototype.
Source of truth: `../docs/build-contract.md` (names, shapes, codes) and `../docs/02-design.md` (Sections 3–6, 10).

## Hard rules
- Only create or edit files inside `backend/`. Never touch `frontend/`, `ai/`, `docs/`, `data/`, the root `README.md`, `.env.example` or `.gitignore`.
- Plain JavaScript, Node 22, CommonJS (`require` / `module.exports`), Express 5. No TypeScript.
- Endpoint paths, JSON field names (snake_case), statuses, reason tags, error codes and the error shape
  `{ "error": { "code", "message" } }` must match `docs/build-contract.md` exactly.
- Config comes from the root `.env` (loaded by `src/config.js` from `../.env`). Never hard-code secrets.
  Vars: `DATABASE_URL`, `DB_MODE` (memory|postgres, default memory), `AI_MODE`, `GEMINI_API_KEY`, `GEMINI_MODEL`,
  `STAFF_DEMO_TOKEN`, `PORT` (4000), `FRONTEND_ORIGIN`, `UPLOAD_DIR` (./uploads), `MAX_UPLOAD_MB` (5).
- SQL: parameterised queries only.
- Rules (`src/rules/`) are pure functions: no DB, no AI, no clock (`now` is passed in).
- The AI package (`../ai`) is loaded only through `src/services/aiClient.js`; the backend must keep working when it is missing.
- Never return or log full ID numbers in review responses: PAN, Aadhaar and account numbers are masked.
- Never serve `UPLOAD_DIR` statically; files are only sent by `GET /api/review/files/:file_id` (staff token).
- Error responses never include stack traces or internal details.
- Run `npm test` after every change. Do not run git commands; suggest a commit message (`feat(api): ...`).

## Folder layout
```
backend/
  CLAUDE.md, AGENTS.md     this file (identical copies)
  README.md                setup and endpoint list
  package.json
  db/schema.sql            PostgreSQL schema (pg_trgm, 6 tables)
  scripts/db-init.js       applies db/schema.sql      (npm run db:init)
  scripts/seed.js          loads existing customers   (npm run seed)
  src/
    server.js              listens on PORT
    app.js                 createApp({ config, repo, ai, now }) -> Express app (no listen)
    config.js              reads ../.env
    errors.js              AppError + helpers
    middleware/            staffAuth.js (simulated access control), errorHandler.js
    validation/schemas.js  zod .strict() schemas
    rules/index.js         runRules(input, { now }) -> rule_results (pure)
    repo/                  index.js (picks by DB_MODE), memoryRepo.js, pgRepo.js
    services/              aiClient.js, onboarding.js, review.js, uploads.js, masking.js, similarity.js
    routes/                health.js, uploads.js, applications.js, review.js
  tests/                   Jest + Supertest (DB_MODE=memory, fake AI, fixed date 2026-11-30)
```
