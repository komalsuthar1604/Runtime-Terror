# Backend — rules for coding agents

This folder is the Express API of the KYC onboarding prototype.
Source of truth: `../docs/build-contract.md` (names, shapes, codes) and `../docs/02-design.md` (Sections 3–6, 10).

## Hard rules
- Only create or edit files inside `backend/`. Never touch `frontend/`, `ai/`, `docs/`, `data/`, the root `README.md`, `.env.example` or `.gitignore`.
- Plain JavaScript, Node 22, CommonJS (`require` / `module.exports`), Express 5. No TypeScript.
- Endpoint paths, JSON field names (snake_case), statuses, reason tags, error codes and the error shape
  `{ "error": { "code", "message" } }` must match `docs/build-contract.md` exactly.
- Config comes from the root `.env` (loaded by `src/config.js` from `../.env`). Never hard-code secrets.
  Vars: `DATABASE_URL`, `TEST_DATABASE_URL`, `AI_MODE`, `GEMINI_API_KEY`, `GEMINI_MODEL`,
  `STAFF_DEMO_TOKEN`, `PORT` (4000), `FRONTEND_ORIGIN`, `UPLOAD_DIR` (./uploads), `MAX_UPLOAD_MB` (5).
- Storage is PostgreSQL only (Supabase): `src/repo/pgRepo.js` is the only repository. No in-memory repo.
- SQL: parameterised queries only. `db/schema.sql` must stay idempotent and keep RLS enabled on every table.
- DB tests (`tests/db/`) never use `DATABASE_URL`. Without `TEST_DATABASE_URL`, Jest globalSetup starts an embedded
  PGlite Postgres (with pg_trgm) and globalTeardown stops it. With `TEST_DATABASE_URL` (a separate Supabase project),
  the guard refuses to run if it is the same database as `DATABASE_URL`. Each DB test file applies the schema,
  TRUNCATEs all tables and seeds (`tests/helpers/db.js`). Unit tests (`tests/unit/`) must not touch a database.
  Jest runs `--runInBand`.
- Order rows by the `seq` identity column, never by timestamps alone.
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
  db/schema.sql            PostgreSQL schema (pg_trgm, 6 tables, RLS on, idempotent)
  scripts/db-init.js       applies db/schema.sql               (npm run db:init)
  scripts/seed.js          upserts existing customers          (npm run seed)
  scripts/lookup-customer.js  manual R9/R10 lookup check
  src/
    server.js              creates the repo and listens on PORT
    app.js                 createApp({ config, repo, ai, now }) -> Express app (no listen)
    config.js              reads ../.env
    constants.js           statuses, decisions, reason tags, document types (from the contract)
    errors.js              AppError + helpers
    middleware/            staffAuth.js (simulated access control), errorHandler.js
    validation/            schemas.js (zod strict request schemas), aiSchemas.js (AI output shapes), dates.js
    rules/index.js         runRules(input, { now, detectSuspiciousInput }) -> rule_results (pure)
    repo/                  index.js (createRepo, applySchema, seed data), pool.js (pg Pool, SSL), pgRepo.js
    services/              aiClient.js (load + guard the ai package), onboarding.js (submit flow), review.js,
                           uploads.js, fileType.js (magic bytes), masking.js, text.js
    routes/                health.js, uploads.js, applications.js, review.js
  tests/                   Jest + Supertest (fake AI, fixed date 2026-11-30, temp UPLOAD_DIR)
    unit/                  no database: run with `npm run test:unit`, no TEST_DATABASE_URL needed
    db/                    API + repo tests against TEST_DATABASE_URL (`npm run test:db`)
    helpers/               globalSetup.js / globalTeardown.js (embedded PGlite), dbGuard.js, db.js, testApp.js,
                           fakeAi.js, cases.js
```
