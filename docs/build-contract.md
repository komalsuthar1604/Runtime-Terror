# Build Contract

> The single source of truth for how the frontend, backend and AI package connect during the build.
> All three parts must use these names exactly. Changes need agreement from the whole team.

## 1. Repository layout and ownership rules

| Folder | Contains | Notes |
|---|---|---|
| `frontend/` | Next.js app (customer + staff screens, file upload, "check extracted details" step) | Own `package.json`, tests, README |
| `backend/` | Node.js + Express API, file uploads and storage, rules, data access, DB schema, seed | Own `package.json`, tests, README |
| `ai/` | AI package: `extractDocument()`, suspicious-input check, `compareRecords()`, output validation, evaluation | Own `package.json`, tests, README (AI design note) |
| `data/samples/kyc-cases.json` | Synthetic test cases + mock existing customers | Read-only for frontend and backend |
| `data/samples/documents/` | Synthetic specimen document images + `manifest.json` (expected extraction per file) | Read-only for frontend and backend |
| `docs/` | Problem framing, design, diagrams, this contract | Frozen during the build |

- Each part edits only its own folder. There is no root `package.json`.
- Shared files (`docs/*`, `README.md`, `.env.example`, `.gitignore`) are not edited during the build.
- Commit small and often; `git pull --rebase` before every push; never commit `.env`.

## 2. Ports and configuration

| Part | Address | Reads config from |
|---|---|---|
| Backend | `http://localhost:4000` | Root `.env` (copied from `.env.example`) |
| AI package | Loaded by the backend; eval script runs on its own | Root `.env` |
| Frontend | `http://localhost:3000` | `frontend/.env.local` (copied from `frontend/.env.example`) |

| Variable | Used by | Values |
|---|---|---|
| `DATABASE_URL` | backend | PostgreSQL (Supabase Session pooler) connection string |
| `TEST_DATABASE_URL` | backend tests (optional) | A **separate** Supabase project; empty = embedded test database. Must never equal `DATABASE_URL` |
| `GEMINI_API_KEY`, `GEMINI_MODEL` | ai | Gemini key and model name (`gemini-3.5-flash-lite`). Optional fallback keys: `GEMINI_API_KEY1`, `GEMINI_API_KEY2` |
| `AI_MODE` | ai | `mock` (default) or `real` |
| `STAFF_DEMO_TOKEN` | backend, frontend (typed in by staff) | Any string |
| `PORT`, `FRONTEND_ORIGIN` | backend | `4000`, `http://localhost:3000` |
| `UPLOAD_DIR`, `MAX_UPLOAD_MB` | backend | `./uploads` (git-ignored), `5` |
| `NEXT_PUBLIC_API_URL`, `NEXT_PUBLIC_USE_MOCK` | frontend | `http://localhost:4000`, `true`/`false` |

## 3. Naming

- JSON fields use `snake_case`.
- Dates use `YYYY-MM-DD`.
- IDs are UUID strings.

## 4. Application input

Same shape as a case in `data/samples/kyc-cases.json`.

```json
{
  "application": {
    "name": "Rajesh Kumar Sharma",
    "dob": "1990-04-15",
    "address": "Flat 3B, Green Park Apartments, Pune 411001",
    "pan": "ABCDE1234F"
  },
  "document": {
    "doc_type": "PAN",
    "name": "R K Sharma",
    "dob": "1990-04-15",
    "address": "",
    "id_number": "ABCDE1234F",
    "file_id": "uuid-of-upload"
  },
  "address_proof": null
}
```

The document fields are the values **confirmed by the customer** after AI extraction (Section 5, `POST /api/uploads`). The backend compares them with what AI extracted for that `file_id` and records any `corrected_fields`.

| Field | Allowed values / rules |
|---|---|
| `application.pan` | Required. `^[A-Z]{5}[0-9]{4}[A-Z]$` |
| `document.doc_type` | `PAN`, `AADHAAR`, `PASSPORT`, `VOTER_ID`, `DRIVING_LICENCE` (PAN counts as an identity document for name/DOB comparison in the prototype) |
| `document.address` | Optional (PAN has no address) |
| `document.id_number` | Masked for Aadhaar (`XXXX-XXXX-1234`) |
| `address_proof` | `null`, or an object: |
| `address_proof.doc_type` | `ELECTRICITY_BILL`, `WATER_BILL`, `GAS_BILL`, `TELEPHONE_BILL`, `PROPERTY_TAX_RECEIPT`, `PENSION_ORDER`, `EMPLOYER_LETTER`, `RENT_AGREEMENT`, `OTHER` |
| `address_proof.name`, `.address`, `.date` | Required when `address_proof` is given |
| `address_proof.text` | Optional free text from the document (filled from extraction `other_text`) |
| `document.file_id`, `address_proof.file_id` | Optional. The `file_id` returned by `POST /api/uploads`. Without it, the details count as typed in manually. |

## 5. API endpoints

Base URL: `http://localhost:4000`. Endpoints under `/api/review/` need the header `x-staff-token: <STAFF_DEMO_TOKEN>` (simulated access control).

| Method | Path | Request body | Response |
|---|---|---|---|
| GET | `/api/health` | — | `{ "ok": true }` |
| POST | `/api/uploads` | `multipart/form-data`: `file` (JPEG/PNG/PDF, max `MAX_UPLOAD_MB`), `purpose` (`ID_DOCUMENT` or `ADDRESS_PROOF`) | `201 { "file_id", "purpose", "extracted": ExtractionResult }` |
| POST | `/api/applications` | Application input (Section 4) | `201 { "id", "status", "customer_message" }` |
| GET | `/api/applications/:id` | — | `{ "id", "status", "customer_message" }` |
| POST | `/api/applications/:id/documents` | `{ "document"?, "address_proof"? }` | `{ "id", "status" }` |
| GET | `/api/review/cases?status=NEEDS_REVIEW` | — | `{ "cases": [ CaseSummary ] }` |
| GET | `/api/review/cases/:id` | — | `CaseDetail` |
| POST | `/api/review/cases/:id/decision` | `{ "decision", "reason", "customer_message" }` | `{ "id", "status" }` |
| GET | `/api/review/files/:file_id` | — | The uploaded file, with its content type (staff token required) |

`POST /api/uploads` always returns `201` for a valid file, even if extraction fails — then `extracted` is `{ "ai_available": false, "reason": "..." }` and the customer types the details.

**Errors** (all endpoints):
```json
{ "error": { "code": "VALIDATION_ERROR", "message": "PAN must look like ABCDE1234F" } }
```
| Code | HTTP status |
|---|---|
| `VALIDATION_ERROR` | 400 |
| `UNSUPPORTED_FILE` | 400 (not JPEG/PNG/PDF by content) |
| `FILE_TOO_LARGE` | 400 |
| `UNAUTHORIZED` | 401 |
| `NOT_FOUND` | 404 |
| `SERVER_ERROR` | 500 (no internal details) |

## 6. Statuses, decisions and tags

**Application status:** `AUTO_PASSED`, `NEEDS_REVIEW`, `INFO_REQUESTED`, `APPROVED`, `REJECTED`, `REACTIVATION_OFFERED`

**Staff decision → new status:**
| `decision` | Status |
|---|---|
| `APPROVE` | `APPROVED` |
| `REQUEST_INFO` | `INFO_REQUESTED` |
| `REJECT` | `REJECTED` |
| `REACTIVATE` | `REACTIVATION_OFFERED` |

Decisions are accepted only while the status is `NEEDS_REVIEW` (otherwise `400 VALIDATION_ERROR`).
`POST /api/applications/:id/documents` is accepted only while the status is `INFO_REQUESTED` and always moves the case back to `NEEDS_REVIEW`.

**`agreed_with_ai`** compares the decision with the `suggestion` of the latest AI result that has `ai_available: true` (nothing else, e.g. `needs_staff_review` is ignored):
| `decision` | Agrees when `suggestion` is |
|---|---|
| `APPROVE`, `REACTIVATE` | `likely_same` or `possibly_same` |
| `REJECT` | `likely_different` |
| `REQUEST_INFO` | `uncertain` |

No available AI result → `agreed_with_ai: null`. When it is `false`, a non-empty `reason` is required (`400 VALIDATION_ERROR` otherwise).

**Reason tags:** `NAME_MISMATCH`, `ADDRESS_MISMATCH`, `ADDRESS_PROOF`, `POSSIBLE_EXISTING_CUSTOMER`, `EXISTING_CUSTOMER`, `RULE_FAILED`, `SUSPICIOUS_INPUT`, `AI_UNAVAILABLE`, `EXTRACTION_CORRECTED` (customer changed an AI-extracted field), `MANUAL_ENTRY` (no upload or extraction failed)

**Customer messages set by the backend:**
- `AUTO_PASSED`: "Your account has been opened (simulated)."
- `NEEDS_REVIEW`: "Your application is being reviewed. We will tell you if we need anything else."
- After a staff decision: the `customer_message` the staff member sent.

## 7. Review data shapes

**CaseSummary**
```json
{
  "id": "uuid",
  "name": "Rajesh Kumar Sharma",
  "status": "NEEDS_REVIEW",
  "reason_tags": ["NAME_MISMATCH"],
  "ai_suggestion": "likely_same",
  "ai_confidence": "high",
  "created_at": "2026-11-30T10:15:00Z"
}
```

**CaseDetail**
```json
{
  "id": "uuid",
  "status": "NEEDS_REVIEW",
  "created_at": "2026-11-30T10:15:00Z",
  "application": { "name": "", "dob": "", "address": "", "pan": "" },
  "document": { "doc_type": "", "name": "", "dob": "", "address": "", "id_number": "" },
  "address_proof": null,
  "rule_results": [
    { "id": "R3", "name": "DOB match", "result": "pass", "detail": "DOB matches the document" }
  ],
  "suspicious_input": false,
  "reason_tags": ["NAME_MISMATCH"],
  "matched_customer": null,
  "files": [],
  "ai_results": [],
  "decisions": []
}
```

- `files[]` (one per upload linked to the application):
```json
{
  "file_id": "uuid",
  "purpose": "ID_DOCUMENT",
  "original_name": "pan.png",
  "mime_type": "image/png",
  "extracted": { "doc_type": "PAN", "name": "R K Sharma", "...": "..." },
  "corrected_fields": ["name"],
  "is_mock": false
}
```
  The image itself is loaded separately from `GET /api/review/files/:file_id` (with the staff token).

- `rule_results[].result`: `pass`, `fail`, `flag`, `skip`
- `matched_customer` (or `null`):
```json
{
  "customer_id": "CUST-0001",
  "name": "Vikram Malhotra",
  "dob": "1985-06-11",
  "address": "9, Model Town, Delhi 110009",
  "pan_masked": "XXXXX1111A",
  "accounts": [
    { "account_masked": "XXXXXX4821", "type": "SAVINGS", "opened": "2020-02-14",
      "last_customer_transaction": "2023-08-30", "status": "INOPERATIVE" }
  ]
}
```
- `ai_results[]`: an `AIResult` (Section 8) plus `"compared_with": "DOCUMENT" | "ADDRESS_PROOF" | "EXISTING_CUSTOMER"`
- `decisions[]`: `{ "decision", "reason", "agreed_with_ai", "created_at" }`
- PAN and account numbers in review responses are always masked.

## 8. AI package interface

The backend loads the package from `ai/` (CommonJS, `main: src/index.js`).

```js
const { extractDocument, detectSuspiciousInput, compareRecords, validateAiOutput } = require('<path to>/ai');

// Reads an uploaded file. Never throws. Times out after 20 seconds.
await extractDocument({
  buffer,                 // file contents (Buffer)
  mime_type,              // "image/jpeg" | "image/png" | "application/pdf"
  purpose                 // "ID_DOCUMENT" | "ADDRESS_PROOF"
})
// -> ExtractionResult

// Synchronous and deterministic (no AI).
detectSuspiciousInput(anyObject)
// -> { suspicious: boolean, matches: string[] }

// Never throws. Times out after 10 seconds.
await compareRecords({
  application:     { name, address },
  compared_record: { type: "DOCUMENT" | "ADDRESS_PROOF" | "EXISTING_CUSTOMER", doc_type, name, address, date },
  rule_results:    { dob_match: true },
  untrusted:       false
})
// -> AIResult
```

`rule_results` sent by the backend (booleans only — never ID numbers or the DOB itself):
| `compared_record.type` | `rule_results` |
|---|---|
| `DOCUMENT` | `{ dob_match }` |
| `ADDRESS_PROOF` | `{ dob_match, address_proof_type_accepted, bill_recent_enough }` |
| `EXISTING_CUSTOMER` | `{ dob_match: true, pan_match }` — `pan_match` is `true`, `false`, or `null` when the old record has no PAN |

**ExtractionResult** — when extraction worked:
```json
{
  "ai_available": true,
  "doc_type": "PAN",
  "name": "R K Sharma",
  "dob": "1990-04-15",
  "address": null,
  "date": null,
  "id_number": "ABCDE1234F",
  "other_text": "",
  "readability": "clear",
  "confidence": "high",
  "model_name": "gemini-...",
  "is_mock": false
}
```
| Field | Allowed values / rules |
|---|---|
| `doc_type` | Any `document.doc_type` or `address_proof.doc_type` value from Section 4 |
| `name`, `dob`, `address`, `date`, `id_number` | String or `null` if not clearly readable (never guessed). Aadhaar `id_number` is always masked to `XXXX-XXXX-1234`. |
| `other_text` | Any other text on the document (max 1000 chars) — checked by rule R8 |
| `readability` | `clear`, `partly_readable`, `unreadable` |
| `confidence` | `high`, `medium`, `low` |

**ExtractionResult** — when extraction failed: `{ "ai_available": false, "reason": "timeout", "is_mock": false }`

**Mock extraction** (`AI_MODE=mock`): the file's SHA-256 hash is looked up in `data/samples/documents/manifest.json`; known sample files return their expected fields (`is_mock: true`); unknown files return `readability: "unreadable"` with all fields `null`.

**AIResult** — when AI is available:
```json
{
  "ai_available": true,
  "suggestion": "likely_same",
  "confidence": "high",
  "differences": [
    { "field": "name", "application": "Rajesh Kumar Sharma", "document": "R K Sharma",
      "explanation": "'R K' matches the initials of 'Rajesh Kumar'" }
  ],
  "document_category": "not_applicable",
  "needs_staff_review": true,
  "customer_message_draft": "",
  "model_name": "gemini-...",
  "is_mock": false,
  "untrusted": false
}
```
| Field | Allowed values |
|---|---|
| `suggestion` | `likely_same`, `possibly_same`, `likely_different`, `uncertain` |
| `confidence` | `high`, `medium`, `low` |
| `document_category` | `accepted`, `not_accepted`, `not_applicable` |

**AIResult** — when AI is not available (service down, timeout, invalid output, package missing):
```json
{ "ai_available": false, "reason": "timeout", "is_mock": false }
```

- `AI_MODE=mock` returns deterministic results with `"is_mock": true`.
- Full ID numbers are never sent to the model.
- If `untrusted` is true, the result always has `needs_staff_review: true` and `untrusted: true`.
