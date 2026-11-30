-- KYC onboarding prototype schema (docs/02-design.md Section 4). SYNTHETIC DATA ONLY.
-- Idempotent: safe to re-run with `npm run db:init`.
-- gen_random_uuid() is built into PostgreSQL 13+ (no pgcrypto needed).
-- Lists are ordered by the identity column "seq" (insert order). Timestamps use clock_timestamp() (not now())
-- so they differ within a transaction, but they can still tie at coarse clock resolution, so never sort by them alone.

CREATE EXTENSION IF NOT EXISTS pg_trgm;

-- Existing bank customers. One row per person = one customer ID (UCIC).
CREATE TABLE IF NOT EXISTS customers (
  id            UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  customer_code TEXT NOT NULL UNIQUE,            -- bank customer ID shown to staff, e.g. CUST-0001
  name          TEXT NOT NULL,
  dob           DATE NOT NULL,
  pan           TEXT,                            -- nullable: old records may have no PAN
  address       TEXT NOT NULL,
  created_at    TIMESTAMPTZ NOT NULL DEFAULT clock_timestamp()
);

CREATE TABLE IF NOT EXISTS accounts (
  id                    UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  customer_id           UUID NOT NULL REFERENCES customers(id) ON DELETE CASCADE,
  account_number_masked TEXT NOT NULL CHECK (account_number_masked ~ '^X+[0-9]{4}$'),  -- only masked numbers
  type                  TEXT NOT NULL,
  opened_on             DATE,
  last_customer_txn_on  DATE,
  status                TEXT NOT NULL CHECK (status IN ('ACTIVE', 'INOPERATIVE', 'UNCLAIMED', 'CLOSED')),
  UNIQUE (customer_id, account_number_masked)
);

CREATE TABLE IF NOT EXISTS applications (
  id                  UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  seq                 BIGINT GENERATED ALWAYS AS IDENTITY UNIQUE,  -- insert order
  name                TEXT NOT NULL,
  dob                 DATE NOT NULL,
  address             TEXT NOT NULL,
  pan                 TEXT NOT NULL,
  id_document         JSONB NOT NULL,              -- details as confirmed by the customer
  address_proof       JSONB,
  rule_results        JSONB NOT NULL DEFAULT '[]'::jsonb,
  suspicious_input    BOOLEAN NOT NULL DEFAULT false,
  reason_tags         JSONB NOT NULL DEFAULT '[]'::jsonb,
  matched_customer_id UUID REFERENCES customers(id),
  status              TEXT NOT NULL CHECK (status IN (
                        'SUBMITTED', 'AUTO_PASSED', 'NEEDS_REVIEW', 'INFO_REQUESTED',
                        'APPROVED', 'REJECTED', 'REACTIVATION_OFFERED')),
  customer_message    TEXT,
  created_at          TIMESTAMPTZ NOT NULL DEFAULT clock_timestamp(),
  updated_at          TIMESTAMPTZ NOT NULL DEFAULT clock_timestamp()
);

-- One row per upload. The file itself lives in UPLOAD_DIR, never in the database.
CREATE TABLE IF NOT EXISTS uploaded_files (
  id               UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  seq              BIGINT GENERATED ALWAYS AS IDENTITY UNIQUE,  -- insert order
  application_id   UUID REFERENCES applications(id) ON DELETE SET NULL,  -- null until submitted
  purpose          TEXT NOT NULL CHECK (purpose IN ('ID_DOCUMENT', 'ADDRESS_PROOF')),
  original_name    TEXT NOT NULL,
  mime_type        TEXT NOT NULL CHECK (mime_type IN ('image/jpeg', 'image/png', 'application/pdf')),
  size_bytes       INTEGER NOT NULL CHECK (size_bytes > 0),
  storage_path     TEXT NOT NULL,                -- file name inside UPLOAD_DIR (random UUID)
  extracted        JSONB NOT NULL,
  extraction_valid BOOLEAN NOT NULL DEFAULT false,
  is_mock          BOOLEAN NOT NULL DEFAULT false,
  corrected_fields JSONB NOT NULL DEFAULT '[]'::jsonb,
  created_at       TIMESTAMPTZ NOT NULL DEFAULT clock_timestamp()
);

-- Every AI comparison, kept separately for audit and for measuring AI accuracy.
CREATE TABLE IF NOT EXISTS ai_results (
  id                     UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  seq                    BIGINT GENERATED ALWAYS AS IDENTITY UNIQUE,  -- insert order
  application_id         UUID NOT NULL REFERENCES applications(id) ON DELETE CASCADE,
  compared_with          TEXT NOT NULL CHECK (compared_with IN ('DOCUMENT', 'ADDRESS_PROOF', 'EXISTING_CUSTOMER')),
  ai_available           BOOLEAN NOT NULL,
  unavailable_reason     TEXT,
  suggestion             TEXT,
  confidence             TEXT,
  differences            JSONB NOT NULL DEFAULT '[]'::jsonb,
  document_category      TEXT,
  needs_staff_review     BOOLEAN,
  customer_message_draft TEXT,
  model_name             TEXT,
  is_mock                BOOLEAN NOT NULL DEFAULT false,
  output_valid           BOOLEAN NOT NULL DEFAULT false,
  untrusted              BOOLEAN NOT NULL DEFAULT false,
  created_at             TIMESTAMPTZ NOT NULL DEFAULT clock_timestamp()
);

-- Every staff decision, including whether staff agreed with the AI.
CREATE TABLE IF NOT EXISTS review_decisions (
  id                     UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  seq                    BIGINT GENERATED ALWAYS AS IDENTITY UNIQUE,  -- insert order
  application_id         UUID NOT NULL REFERENCES applications(id) ON DELETE CASCADE,
  reviewer               TEXT NOT NULL,
  decision               TEXT NOT NULL CHECK (decision IN ('APPROVE', 'REQUEST_INFO', 'REJECT', 'REACTIVATE')),
  reason                 TEXT NOT NULL DEFAULT '',
  agreed_with_ai         BOOLEAN,                -- null when there was no AI suggestion
  final_customer_message TEXT NOT NULL,
  created_at             TIMESTAMPTZ NOT NULL DEFAULT clock_timestamp()
);

-- Indexes
CREATE INDEX IF NOT EXISTS customers_name_trgm_idx ON customers USING gin (name gin_trgm_ops);
CREATE UNIQUE INDEX IF NOT EXISTS customers_pan_idx ON customers (pan) WHERE pan IS NOT NULL;
CREATE INDEX IF NOT EXISTS customers_dob_idx ON customers (dob);
CREATE INDEX IF NOT EXISTS accounts_customer_idx ON accounts (customer_id);
CREATE INDEX IF NOT EXISTS applications_status_created_idx ON applications (status, created_at);
CREATE INDEX IF NOT EXISTS uploaded_files_application_idx ON uploaded_files (application_id);
CREATE INDEX IF NOT EXISTS ai_results_application_idx ON ai_results (application_id, created_at);
CREATE INDEX IF NOT EXISTS review_decisions_application_idx ON review_decisions (application_id, created_at);

-- Row Level Security ON with NO policies: Supabase's public Data API (anon / authenticated roles)
-- cannot read or write these tables. The backend connects as the table owner, which bypasses RLS
-- (RLS is deliberately not FORCEd). Re-running ENABLE is a no-op.
ALTER TABLE customers        ENABLE ROW LEVEL SECURITY;
ALTER TABLE accounts         ENABLE ROW LEVEL SECURITY;
ALTER TABLE applications     ENABLE ROW LEVEL SECURITY;
ALTER TABLE uploaded_files   ENABLE ROW LEVEL SECURITY;
ALTER TABLE ai_results       ENABLE ROW LEVEL SECURITY;
ALTER TABLE review_decisions ENABLE ROW LEVEL SECURITY;
