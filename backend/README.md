# Backend — KYC onboarding API

Express API for the KYC onboarding prototype: file uploads with AI extraction, rule checks (R1–R10),
returning-customer lookup in PostgreSQL (Supabase), AI comparison and the staff review flow.

- Contract (names, shapes, error codes): [`../docs/build-contract.md`](../docs/build-contract.md)
- Design: [`../docs/02-design.md`](../docs/02-design.md)
- **Synthetic data only.** Never upload real ID documents.

## Setup

Requirements: Node.js 22+, a Supabase project (PostgreSQL) and, for tests, a **second** Supabase project.

```bash
# 1. Root .env (copy from .env.example and fill in)
cp ../.env.example ../.env

# 2. Install
cd backend && npm install
cd ../ai && npm ci           # the AI package's own dependencies (without them real AI mode fails, see below)
cd ../backend

# 3. Database (idempotent: safe to re-run)
npm run db:init              # schema: pg_trgm, 6 tables, indexes, row level security
npm run seed                 # 3 synthetic existing customers + accounts (upsert, no duplicates)

# 4. Run
npm run dev                  # http://localhost:4000, restarts on file changes
npm start                    # same, without watching
```

### Environment variables (root `.env`)

| Variable | Used for | Notes |
|---|---|---|
| `DATABASE_URL` | the app, `db:init`, `seed` | Supabase **Session pooler** URI (IPv4). Do not add `sslmode`; SSL is always on. |
| `TEST_DATABASE_URL` | `npm test` only (optional) | A **separate** Supabase project. Tests TRUNCATE every table. Leave empty to use the embedded test database. |
| `STAFF_DEMO_TOKEN` | `/api/review/*` | Any string; staff type it in the frontend. Empty = staff endpoints locked. |
| `AI_MODE`, `GEMINI_API_KEY`, `GEMINI_MODEL` | read by the `ai/` package | `mock` (default) or `real`. |
| `PORT` | server port | default `4000` |
| `FRONTEND_ORIGIN` | CORS | default `http://localhost:3000`; no other origin is allowed |
| `UPLOAD_DIR` | where uploads are stored | default `./uploads` (relative to `backend/`, git-ignored) |
| `MAX_UPLOAD_MB` | upload size limit | default `5` |

Database SSL: on, with `rejectUnauthorized: false` for the prototype (see `src/repo/pool.js`; production
should verify Supabase's CA certificate). `?sslmode=disable` is honoured only for a local non-Supabase database.

### The AI package

Run `npm ci` in `ai/` first: if its dependencies are missing, mock mode still works but every real-mode call
returns `{ ai_available: false, reason: "service_error" }` (the Gemini SDK cannot be loaded).

The backend loads `../ai` (`src/services/aiClient.js`). If it is missing or fails to load, the backend
**still runs** with stubs: uploads return `extracted: { ai_available: false, reason: "ai_package_missing" }`,
comparisons are recorded as `AI_UNAVAILABLE` (case goes to manual review), and rule R8 (suspicious input)
reports `skip`. Every AI call is wrapped: timeouts (extract 25 s, compare 15 s), output checked against
the contract shape (invalid → discarded), Aadhaar numbers masked again, untrusted input → `untrusted: true`.

## Tests

```bash
npm test             # everything: 225 tests (about 40 s with the embedded database)
npm run test:unit    # rules, validation, masking, AI client... no database
npm run test:db      # API + repository tests
```

- **No setup needed:** if `TEST_DATABASE_URL` is not set, Jest starts an **embedded in-memory PostgreSQL**
  (PGlite, with `pg_trgm`) on a free local port for the run and stops it afterwards (`tests/helpers/globalSetup.js`,
  `globalTeardown.js`; dev dependency only, nothing written to disk).
- **Optional real database:** set `TEST_DATABASE_URL` to a **separate** Supabase project to run the same tests
  there. The guard **refuses to run** if it points at the same database as `DATABASE_URL` (compared by host,
  port, user and database name). Tests never use `DATABASE_URL`.
- Each DB test file applies the schema, TRUNCATEs all tables and seeds the existing customers. Jest runs with `--runInBand`.
- Tests use a contract-checked fake AI (`tests/helpers/fakeAi.js`), a fixed date (2026-11-30) and a temporary upload folder.

Manual lookup check (rules R9/R10): `npm run lookup -- "Sunita Devi Kumari" 1978-01-19` → `CUST-0002 "S. Devi" similarity=0.30`.

## Endpoints

Base URL `http://localhost:4000`. JSON in and out (uploads are `multipart/form-data`).
Errors always look like `{ "error": { "code": "VALIDATION_ERROR", "message": "..." } }`
(`VALIDATION_ERROR` / `UNSUPPORTED_FILE` / `FILE_TOO_LARGE` 400, `UNAUTHORIZED` 401, `NOT_FOUND` 404, `SERVER_ERROR` 500).

| Method | Path | Who | Response |
|---|---|---|---|
| GET | `/api/health` | anyone | `{ ok: true }` |
| POST | `/api/uploads` | customer | `201 { file_id, purpose, extracted }` — form fields `file` (JPEG/PNG/PDF by content, ≤ `MAX_UPLOAD_MB`), `purpose` (`ID_DOCUMENT`/`ADDRESS_PROOF`) |
| POST | `/api/applications` | customer | `201 { id, status, customer_message }` |
| GET | `/api/applications/:id` | customer | `{ id, status, customer_message }` |
| POST | `/api/applications/:id/documents` | customer | `{ id, status }` — only when status is `INFO_REQUESTED` |
| GET | `/api/review/cases?status=NEEDS_REVIEW` | staff | `{ cases: [CaseSummary] }` |
| GET | `/api/review/cases/:id` | staff | `CaseDetail` (PAN, ID and account numbers masked; no storage paths) |
| POST | `/api/review/cases/:id/decision` | staff | `{ id, status }` — body `{ decision, reason, customer_message }` |
| GET | `/api/review/files/:file_id` | staff | the uploaded file, inline, with its content type |

Staff endpoints need the header `x-staff-token: <STAFF_DEMO_TOKEN>`.

### What happens on submit (`POST /api/applications`)
1. Validate (R1 required fields, R4 PAN format → 400; unknown fields rejected).
2. Compare confirmed document fields with the AI extraction of each `file_id` → `EXTRACTION_CORRECTED`
   (+ `corrected_fields` on the file); no upload or unreadable/failed extraction → `MANUAL_ENTRY`.
3. Rules R2 age, R3 DOB match, R5 ID type, R6 address-proof type, R7 bill ≤ 2 months, R8 suspicious input
   (fields + extracted `other_text`). Any fail → `RULE_FAILED`; R8 flag → `SUSPICIOUS_INPUT`.
4. If R2/R3/R5/R7 failed: stop here (no lookup, AI not called).
5. Existing customer: same PAN + DOB → `EXISTING_CUSTOMER`; else same DOB + similar name (pg_trgm ≥ 0.25) → `POSSIBLE_EXISTING_CUSTOMER`.
6. Name / address differs from the ID document → `NAME_MISMATCH` / `ADDRESS_MISMATCH`.
7. AI comparison for the document (if mismatch), the address proof (if any, `ADDRESS_PROOF`) and each possible
   existing customer (max 3). No ID numbers or DOB values are sent. Failure → `AI_UNAVAILABLE`.
8. `AUTO_PASSED` only if the only tag is `MANUAL_ENTRY` (or none); otherwise `NEEDS_REVIEW`.

Staff decision → status: `APPROVE` → `APPROVED`, `REQUEST_INFO` → `INFO_REQUESTED`, `REJECT` → `REJECTED`,
`REACTIVATE` → `REACTIVATION_OFFERED`. The staff `customer_message` becomes what the customer sees.
`agreed_with_ai` compares the decision with the latest available AI `suggestion` only
(`APPROVE`/`REACTIVATE` ↔ `likely_same`/`possibly_same`, `REJECT` ↔ `likely_different`, `REQUEST_INFO` ↔ `uncertain`;
`null` when there was no AI result). A `reason` is required when it is `false`.

## What is simulated

| Part | Prototype behaviour | In production |
|---|---|---|
| Staff login | Shared demo token in `x-staff-token`; every decision is recorded as reviewer `staff-demo` | Staff SSO with roles and audit logging |
| Account opening / reactivation | Only a status change and a message | Core banking integration |
| File storage | Local git-ignored folder (`UPLOAD_DIR`), random file names, only reachable via the staff endpoint | Private, encrypted cloud storage with retention and malware scanning |
| ID verification | Documents are assumed genuine | Government verification, tamper detection |
| Customer messages | Shown on the status page | SMS / email |
| Database TLS | Encrypted, certificate not verified | Verify Supabase's CA certificate |

## Folder layout

See [`CLAUDE.md`](CLAUDE.md) (identical to `AGENTS.md`).
