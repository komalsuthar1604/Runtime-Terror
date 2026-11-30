# Runtime Terrors — Customer Onboarding Hackathon

KYC onboarding prototype for a fictional Indian bank: customers upload their ID and address proof, AI reads
and compares the documents, deterministic rules and a returning-customer lookup route each case, and a bank
staff member makes every decision. **Synthetic data only.**

## Team

**Team name:** Runtime Terrors

| Name | GitHub | Role |
| --- | --- | --- |
| Himanshu Jain | [HimanshuJain-2004](https://github.com/HimanshuJain-2004) | TODO: role |
| Parth Sharma | [Mercy03-sb](https://github.com/Mercy03-sb) | TODO: role |
| Komal | [komalsuthar1604](https://github.com/komalsuthar1604) | TODO: role |

**Repository:** https://github.com/komalsuthar1604/Runtime-Terror

## Chosen problem

**Sector:** Indian retail banking, savings-account opening (KYC under RBI rules, simplified).

Genuine customers get stuck or are handled wrongly at KYC because the bank's standard checks don't recognise them:
1. **Name / address written differently** across documents: initials ("R K Sharma" vs "Rajesh Kumar Sharma"),
   transliteration ("Shekhar" / "Sekhar"), name order, surname change after marriage, informal landmark-based addresses.
2. **Non-standard proof of address**: rent agreements, old utility bills, bills in a landlord's name.
3. **A forgotten old account** at the same bank, so a duplicate customer is created instead of reactivating it.

Staff resolve these manually and inconsistently, and customers get a generic "KYC failed" instead of what to fix.
**Parked:** Video-KYC (V-CIP) session failures and non-standard income proof — see [docs/01-problem-framing.md](docs/01-problem-framing.md) §8.

## Solution summary

1. The customer enters their details and **uploads** their ID (and address proof if the ID shows an old address).
2. **AI extracts** the document fields; the customer **checks and corrects** them (corrections are recorded).
3. **Rules** (R1–R8) check required fields, PAN format, age, DOB match, document types, bill age and
   instruction-like text (prompt injection). A failed hard rule sends the case straight to staff — AI is not asked.
4. The **database** looks for an existing customer: exact PAN + DOB, then same DOB + similar name (`pg_trgm`).
5. **AI compares** the application with the document, the address proof and any old record, and explains the differences.
   It only recommends; it never decides.
6. Clean cases pass automatically; everything else goes to the **staff queue**. Staff see the document image,
   extracted vs confirmed values, rule results, AI suggestion and masked old-account details, then approve,
   ask for information, reject or offer reactivation — with a reason when they disagree with the AI.
7. The customer sees the staff message on the status page and can upload a replacement document.

Full design: [docs/02-design.md](docs/02-design.md) · Interface contract: [docs/build-contract.md](docs/build-contract.md) ·
Diagrams: [docs/diagrams/](docs/diagrams/) (architecture, journey, AI flow).

## Tech stack

| Part | Technology | Folder |
| --- | --- | --- |
| Frontend | Next.js (React), Clerk for customer sign-in | [`frontend/`](frontend/) |
| Backend API | Node.js 22, Express 5, zod validation, multer uploads | [`backend/`](backend/) |
| Database | Supabase PostgreSQL with `pg_trgm` (similar-name search) and row level security on every table | [`backend/db/schema.sql`](backend/db/schema.sql) |
| AI | Google Gemini (`gemini-3.5-flash-lite`) via the `ai/` package, with a deterministic mock mode | [`ai/`](ai/) |
| Tests | Jest + Supertest (backend, ai), Vitest + Testing Library (frontend) | each package's `tests/` |

## Setup and run

Requirements: Node.js 22, a Supabase project, a Gemini API key (only for real AI mode).

```powershell
# 1. Configuration (never commit .env or .env.local)
Copy-Item .env.example .env                                  # root: DATABASE_URL, GEMINI_*, AI_MODE, STAFF_DEMO_TOKEN...
Copy-Item frontend/.env.example frontend/.env.local          # frontend: NEXT_PUBLIC_*, Clerk keys

# 2. AI package (required for AI_MODE=real)
cd ai;       npm ci; cd ..

# 3. Backend + database (db:init and seed are idempotent)
cd backend;  npm ci
npm run db:init                                              # pg_trgm, 6 tables, indexes, RLS
npm run seed                                                 # 3 synthetic existing customers
npm run dev                                                  # http://localhost:4000

# 4. Frontend (second terminal)
cd frontend; npm ci
npm run dev                                                  # http://localhost:3000
```

- Root `.env`: set `DATABASE_URL` (Supabase **Session pooler** URI), `STAFF_DEMO_TOKEN`, `AI_MODE` (`mock` or `real`),
  `GEMINI_API_KEY` and `GEMINI_MODEL=gemini-3.5-flash-lite`. Keep `FRONTEND_ORIGIN=http://localhost:3000`.
- `frontend/.env.local`: `NEXT_PUBLIC_API_URL=http://localhost:4000`, `NEXT_PUBLIC_USE_MOCK=false` to use the real backend,
  and both Clerk keys. Next.js does not read the root `.env`.
- Staff pages: enter the `STAFF_DEMO_TOKEN` value on the staff sign-in page.
- Package details: [backend/README.md](backend/README.md), [ai/README.md](ai/README.md), [frontend/README.md](frontend/README.md).

## Tests

| Package | Command | What it covers |
| --- | --- | --- |
| backend | `cd backend; npm test` (or `npm run test:unit` / `npm run test:db`) | rules, validation, uploads, submit flow, review, repository, and `tests/db/ai-integration.test.js`: every sample case through the real API with the real `ai/` package (mock mode). No setup: uses an embedded test PostgreSQL unless `TEST_DATABASE_URL` points at a separate Supabase project |
| ai | `cd ai; npm test` · `npm run eval` | injection detection, output validation, mock comparison/extraction, timeouts and failures; eval against all sample cases |
| frontend | `cd frontend; npm test; npm run lint; npm run build` | API client, customer form, staff decision panel, resubmit flow |

Results, smoke test and AI test cases: [docs/04-test-summary.md](docs/04-test-summary.md).

## Implemented vs simulated

| Component | Status | Notes |
| --- | --- | --- |
| Customer form, upload, check-extracted-details, status page | Implemented | Next.js |
| Staff queue, case review, decisions | Implemented | Next.js; document image loaded with the staff token |
| API, validation, rules R1–R8, upload checks | Implemented | Express; file type checked by content |
| Returning-customer lookup (R9 exact PAN + DOB, R10 similar name) | Implemented | Supabase PostgreSQL, `pg_trgm` |
| Document extraction and record comparison | Implemented (external) | Gemini via `ai/`; customer confirms every extracted field |
| Mock AI | Simulated | Deterministic results for tests and offline demos (`is_mock: true`, labelled in the UI) |
| Customer sign-in | Implemented (Clerk) | Protects the customer pages only |
| Staff login | Simulated | Shared demo token (`x-staff-token`) |
| Account opening / reactivation | Simulated | Status change and message only |
| File storage | Simulated | Local git-ignored folder instead of private cloud storage |
| Aadhaar / PAN verification with government systems, forgery detection | Not built | Documents assumed genuine |
| SMS / email to customers | Simulated | Message shown on the status page |

## Assumptions

- The bank is fictional; all people, documents and the existing-customer database are synthetic (`data/samples/`).
- KYC rules are simplified from the RBI KYC Directions (accepted ID types, deemed OVDs for address, utility bill ≤ 2 months, age ≥ 18).
- One bank only: no Central KYC Registry or other-bank lookups.
- Documents are assumed genuine; the customer confirms what AI extracted.
- Gemini is reachable during the demo; otherwise mock mode is used and labelled.

## Known limitations

- **Staff authentication is a shared demo token**; every decision is recorded as reviewer `staff-demo`.
- **Customer API endpoints rely on unguessable UUIDs**; there is no server-side check that a case belongs to the signed-in customer.
- **Clerk protects the Next.js pages only**, not direct calls to the Express API.
- **Uploads are stored in a local folder** on the backend machine (git-ignored, only served to staff), not encrypted cloud storage.
- **Synthetic data only**; never upload real ID documents (Gemini free tier may use inputs to improve its services).
- **Database TLS certificate is not pinned/verified** (`rejectUnauthorized: false`); production should verify Supabase's CA.
- AI suggestions can be wrong; mitigated by rules first, field-level reasons, untrusted flag on injected input, and staff review of every non-clean case.
- Extraction may differ in letter case from the document data (e.g. "R K SHARMA"); the comparison ignores case.

## Documents

- [docs/01-problem-framing.md](docs/01-problem-framing.md) — problem, evidence, assumptions, parked problems
- [docs/02-design.md](docs/02-design.md) — journey, architecture, data model, API, rules, AI design, security
- [docs/diagrams/](docs/diagrams/) — architecture, user journey, AI flow
- [docs/build-contract.md](docs/build-contract.md) — exact interfaces between frontend, backend and ai
- [ai/README.md](ai/README.md) — **AI design note** (model, prompts, guardrails, eval results, failure modes)
- [docs/04-test-summary.md](docs/04-test-summary.md) — test results and AI test cases
