'use strict';

/**
 * The only repository: PostgreSQL (Supabase). Parameterised queries only — never build SQL from input.
 * createPgRepo(pool) returns the repo; repo.transaction(fn) runs fn(txRepo) inside BEGIN/COMMIT.
 */

/**
 * Minimum pg_trgm similarity(name) for a "possible existing customer" (rule R10); DOB must also match.
 *
 * Why 0.25 and not "> 0.3": CASE-16 ("S. Devi" in the database vs "Sunita Devi Kumari" applying)
 * scores EXACTLY 0.30. pg_trgm lower-cases, splits words on non-alphanumerics and pads each word
 * ("  s ", "  devi ", ...) before taking trigrams:
 *   "S. Devi"            -> {"  s"," s ","  d"," de","dev","evi","vi "}                       =  7 trigrams
 *   "Sunita Devi Kumari" -> 7 (sunita) + 5 (devi) + 7 (kumari)                                = 19 trigrams
 *   shared               -> "  s" + the 5 "devi" trigrams                                      =  6
 *   similarity = shared / union = 6 / (7 + 19 - 6) = 6 / 20 = 0.30
 * So "> 0.3" would miss the forgotten-account case. The DOB filter keeps false positives low,
 * and every candidate still goes to the AI and then to staff — nothing is matched automatically.
 */
const SIMILAR_NAME_THRESHOLD = 0.25;
const MAX_SIMILAR_CANDIDATES = 3;

const iso = (value) => (value instanceof Date ? value.toISOString() : value);

function mapApplication(row) {
  if (!row) return null;
  return {
    id: row.id,
    name: row.name,
    dob: row.dob,
    address: row.address,
    pan: row.pan,
    document: row.id_document,
    address_proof: row.address_proof,
    rule_results: row.rule_results,
    suspicious_input: row.suspicious_input,
    reason_tags: row.reason_tags,
    matched_customer_id: row.matched_customer_id,
    status: row.status,
    customer_message: row.customer_message,
    created_at: iso(row.created_at),
    updated_at: iso(row.updated_at),
  };
}

function mapCustomer(row) {
  if (!row) return null;
  const customer = {
    id: row.id,
    customer_code: row.customer_code,
    name: row.name,
    dob: row.dob,
    pan: row.pan,
    address: row.address,
  };
  if (row.score !== undefined) customer.similarity = Number(row.score);
  return customer;
}

const mapAccount = (row) => ({
  account_masked: row.account_number_masked,
  type: row.type,
  opened: row.opened_on,
  last_customer_transaction: row.last_customer_txn_on,
  status: row.status,
});

const mapUpload = (row) =>
  row && {
    id: row.id,
    application_id: row.application_id,
    purpose: row.purpose,
    original_name: row.original_name,
    mime_type: row.mime_type,
    size_bytes: row.size_bytes,
    storage_path: row.storage_path,
    extracted: row.extracted,
    extraction_valid: row.extraction_valid,
    is_mock: row.is_mock,
    corrected_fields: row.corrected_fields,
    created_at: iso(row.created_at),
  };

/** Rebuild the contract AIResult (+ compared_with) from a row. */
function mapAiResult(row) {
  const base = row.ai_available
    ? {
        ai_available: true,
        suggestion: row.suggestion,
        confidence: row.confidence,
        differences: row.differences,
        document_category: row.document_category,
        needs_staff_review: row.needs_staff_review,
        customer_message_draft: row.customer_message_draft || '',
        model_name: row.model_name || '',
        is_mock: row.is_mock,
        untrusted: row.untrusted,
      }
    : { ai_available: false, reason: row.unavailable_reason || 'unknown', is_mock: row.is_mock };
  return { ...base, compared_with: row.compared_with, id: row.id, created_at: iso(row.created_at) };
}

const mapDecision = (row) => ({
  id: row.id,
  decision: row.decision,
  reason: row.reason,
  agreed_with_ai: row.agreed_with_ai,
  final_customer_message: row.final_customer_message,
  reviewer: row.reviewer,
  created_at: iso(row.created_at),
});

const json = (value) => (value === undefined ? null : JSON.stringify(value));

// Columns updateApplication may change, mapped from repo field name -> column (+ JSON flag).
const UPDATABLE = {
  document: ['id_document', true],
  address_proof: ['address_proof', true],
  rule_results: ['rule_results', true],
  suspicious_input: ['suspicious_input', false],
  reason_tags: ['reason_tags', true],
  matched_customer_id: ['matched_customer_id', false],
  status: ['status', false],
  customer_message: ['customer_message', false],
};

function createPgRepo(db, { pool = db } = {}) {
  const q = async (text, params = []) => (await db.query(text, params)).rows;
  const one = async (text, params) => (await q(text, params))[0] || null;

  const repo = {
    async saveApplication(a) {
      return mapApplication(
        await one(
          `INSERT INTO applications
             (name, dob, address, pan, id_document, address_proof, rule_results, suspicious_input,
              reason_tags, matched_customer_id, status, customer_message)
           VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12)
           RETURNING *`,
          [
            a.name,
            a.dob,
            a.address,
            a.pan,
            json(a.document),
            json(a.address_proof ?? null),
            json(a.rule_results || []),
            Boolean(a.suspicious_input),
            json(a.reason_tags || []),
            a.matched_customer_id || null,
            a.status,
            a.customer_message ?? null,
          ]
        )
      );
    },

    async getApplication(id) {
      return mapApplication(await one('SELECT * FROM applications WHERE id = $1', [id]));
    },

    /**
     * Update allowed fields. With { whereStatus }, only updates if the status is still that value
     * (returns null otherwise), so two concurrent requests cannot both act on the same case.
     */
    async updateApplication(id, patch, { whereStatus } = {}) {
      const sets = [];
      const params = [id];
      for (const [key, value] of Object.entries(patch)) {
        const target = UPDATABLE[key];
        if (!target) throw new Error(`updateApplication: field "${key}" cannot be updated`);
        const [column, isJson] = target;
        params.push(isJson ? json(value) : value);
        sets.push(`${column} = $${params.length}`);
      }
      if (sets.length === 0) return repo.getApplication(id);
      sets.push('updated_at = clock_timestamp()');
      let where = 'id = $1';
      if (whereStatus) {
        params.push(whereStatus);
        where += ` AND status = $${params.length}`;
      }
      return mapApplication(await one(`UPDATE applications SET ${sets.join(', ')} WHERE ${where} RETURNING *`, params));
    },

    /** Applications with `status`, oldest first, each with its latest available AI suggestion. */
    async listCases(status) {
      const rows = await q(
        `SELECT a.id, a.name, a.status, a.reason_tags, a.created_at,
                ai.suggestion AS ai_suggestion, ai.confidence AS ai_confidence
           FROM applications a
           LEFT JOIN LATERAL (
             SELECT suggestion, confidence FROM ai_results r
              WHERE r.application_id = a.id AND r.ai_available
              ORDER BY r.seq DESC LIMIT 1
           ) ai ON true
          WHERE a.status = $1
          ORDER BY a.seq ASC`,
        [status]
      );
      return rows.map((r) => ({
        id: r.id,
        name: r.name,
        status: r.status,
        reason_tags: r.reason_tags,
        ai_suggestion: r.ai_suggestion ?? null,
        ai_confidence: r.ai_confidence ?? null,
        created_at: iso(r.created_at),
      }));
    },

    async saveAiResult(applicationId, comparedWith, r, { outputValid = Boolean(r && r.ai_available) } = {}) {
      const available = Boolean(r && r.ai_available);
      return mapAiResult(
        await one(
          `INSERT INTO ai_results
             (application_id, compared_with, ai_available, unavailable_reason, suggestion, confidence,
              differences, document_category, needs_staff_review, customer_message_draft, model_name,
              is_mock, output_valid, untrusted)
           VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14)
           RETURNING *`,
          [
            applicationId,
            comparedWith,
            available,
            available ? null : (r && r.reason) || 'unknown',
            available ? r.suggestion : null,
            available ? r.confidence : null,
            json(available ? r.differences : []),
            available ? r.document_category : null,
            available ? Boolean(r.needs_staff_review) : null,
            available ? r.customer_message_draft || '' : null,
            available ? r.model_name || null : null,
            Boolean(r && r.is_mock),
            outputValid,
            Boolean(r && r.untrusted),
          ]
        )
      );
    },

    async listAiResults(applicationId) {
      const rows = await q('SELECT * FROM ai_results WHERE application_id = $1 ORDER BY seq ASC', [
        applicationId,
      ]);
      return rows.map(mapAiResult);
    },

    async saveDecision(d) {
      return mapDecision(
        await one(
          `INSERT INTO review_decisions
             (application_id, reviewer, decision, reason, agreed_with_ai, final_customer_message)
           VALUES ($1, $2, $3, $4, $5, $6) RETURNING *`,
          [d.application_id, d.reviewer, d.decision, d.reason || '', d.agreed_with_ai ?? null, d.final_customer_message]
        )
      );
    },

    async listDecisions(applicationId) {
      const rows = await q(
        'SELECT * FROM review_decisions WHERE application_id = $1 ORDER BY seq ASC',
        [applicationId]
      );
      return rows.map(mapDecision);
    },

    async saveUpload(u) {
      return mapUpload(
        await one(
          `INSERT INTO uploaded_files
             (purpose, original_name, mime_type, size_bytes, storage_path, extracted, extraction_valid, is_mock)
           VALUES ($1, $2, $3, $4, $5, $6, $7, $8) RETURNING *`,
          [
            u.purpose,
            u.original_name,
            u.mime_type,
            u.size_bytes,
            u.storage_path,
            json(u.extracted),
            Boolean(u.extraction_valid),
            Boolean(u.is_mock),
          ]
        )
      );
    },

    async getUpload(id) {
      return mapUpload(await one('SELECT * FROM uploaded_files WHERE id = $1', [id]));
    },

    /** Link an upload to an application (only if it is not linked to a different one). */
    async linkUploadToApplication(fileId, applicationId, correctedFields = []) {
      return mapUpload(
        await one(
          `UPDATE uploaded_files SET application_id = $2, corrected_fields = $3
            WHERE id = $1 AND (application_id IS NULL OR application_id = $2)
            RETURNING *`,
          [fileId, applicationId, json(correctedFields)]
        )
      );
    },

    async listUploadsForApplication(applicationId) {
      const rows = await q(
        'SELECT * FROM uploaded_files WHERE application_id = $1 ORDER BY seq ASC',
        [applicationId]
      );
      return rows.map(mapUpload);
    },

    /** R9: exact match on PAN and DOB. */
    async findCustomerByPanAndDob(pan, dob) {
      return mapCustomer(await one('SELECT * FROM customers WHERE pan = $1 AND dob = $2', [pan, dob]));
    },

    /** R10: same DOB and a similar name (pg_trgm), best first, at most 3. */
    async findSimilarCustomers(name, dob) {
      const rows = await q(
        `SELECT c.*, similarity(c.name, $1) AS score
           FROM customers c
          WHERE c.dob = $2 AND similarity(c.name, $1) >= $3
          ORDER BY score DESC, c.customer_code ASC
          LIMIT $4`,
        [name, dob, SIMILAR_NAME_THRESHOLD, MAX_SIMILAR_CANDIDATES]
      );
      return rows.map(mapCustomer);
    },

    async getCustomer(id) {
      return mapCustomer(await one('SELECT * FROM customers WHERE id = $1', [id]));
    },

    async getAccounts(customerId) {
      const rows = await q('SELECT * FROM accounts WHERE customer_id = $1 ORDER BY opened_on ASC NULLS LAST', [
        customerId,
      ]);
      return rows.map(mapAccount);
    },

    /**
     * Upsert synthetic customers and their accounts. Idempotent.
     * Keyed on customer_code (CUST-0001...) because old records may have no PAN (CUST-0002);
     * PAN stays unique through the customers_pan_idx index.
     */
    async seedCustomers(list) {
      return repo.transaction(async (tx) => {
        let accounts = 0;
        for (const c of list) {
          const row = await tx._one(
            `INSERT INTO customers (customer_code, name, dob, pan, address)
             VALUES ($1, $2, $3, $4, $5)
             ON CONFLICT (customer_code) DO UPDATE
               SET name = EXCLUDED.name, dob = EXCLUDED.dob, pan = EXCLUDED.pan, address = EXCLUDED.address
             RETURNING id`,
            [c.customer_code, c.name, c.dob, c.pan || null, c.address]
          );
          for (const a of c.accounts || []) {
            await tx._one(
              `INSERT INTO accounts
                 (customer_id, account_number_masked, type, opened_on, last_customer_txn_on, status)
               VALUES ($1, $2, $3, $4, $5, $6)
               ON CONFLICT (customer_id, account_number_masked) DO UPDATE
                 SET type = EXCLUDED.type, opened_on = EXCLUDED.opened_on,
                     last_customer_txn_on = EXCLUDED.last_customer_txn_on, status = EXCLUDED.status`,
              [row.id, a.account_masked, a.type, a.opened || null, a.last_customer_transaction || null, a.status]
            );
            accounts += 1;
          }
        }
        return { customers: list.length, accounts };
      });
    },

    /** Run fn(txRepo) in one transaction. Nested calls reuse the current transaction. */
    async transaction(fn) {
      if (db !== pool) return fn(repo);
      const client = await pool.connect();
      try {
        await client.query('BEGIN');
        const result = await fn(createPgRepo(client, { pool }));
        await client.query('COMMIT');
        return result;
      } catch (err) {
        await client.query('ROLLBACK').catch(() => {});
        throw err;
      } finally {
        client.release();
      }
    },

    async close() {
      if (db === pool) await pool.end();
    },

    _one: one,
  };

  return repo;
}

module.exports = { createPgRepo, SIMILAR_NAME_THRESHOLD, MAX_SIMILAR_CANDIDATES };
