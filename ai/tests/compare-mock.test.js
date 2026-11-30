'use strict';

process.env.AI_MODE = 'mock';

const { compareRecords, validateAiOutput } = require('../src');
const { buildCompareInput, loadCases } = require('../eval/case-input');

const data = loadCases();
const byId = (id) => data.cases.find((c) => c.id === id);
const run = (id) => compareRecords(buildCompareInput(byId(id), data));

describe('mock compareRecords — expected suggestions from kyc-cases.json', () => {
  test.each([
    ['CASE-01', 'likely_same', 'high'],
    ['CASE-02', 'likely_same', 'high'],
    ['CASE-03', 'possibly_same', 'medium'],
    ['CASE-04', 'likely_same', 'high'],
    ['CASE-05', 'likely_same', 'high'],
    ['CASE-08', 'uncertain', 'low'],
    ['CASE-09', 'likely_same', 'high'],
    ['CASE-16', 'likely_same', 'medium'],
    ['CASE-17', 'likely_different', 'medium'],
  ])('%s -> %s (%s)', async (id, suggestion, confidence) => {
    const r = await run(id);
    expect(validateAiOutput(r)).toEqual({ valid: true, errors: [] });
    expect(r).toMatchObject({ ai_available: true, suggestion, confidence, is_mock: true, untrusted: false, model_name: 'mock' });
  });

  test('CASE-01 explains the initials', async () => {
    const r = await run('CASE-01');
    expect(r.differences[0].explanation).toMatch(/'R K' matches the initials of 'Rajesh Kumar'/);
  });

  test('CASE-02 explains the transliteration', async () => {
    expect((await run('CASE-02')).differences[0].explanation).toMatch(/Shekhar.*Sekhar/);
  });

  test('CASE-03 drafts the marriage-certificate message', async () => {
    const r = await run('CASE-03');
    expect(r.needs_staff_review).toBe(true);
    expect(r.customer_message_draft).toBe(byId('CASE-03').expected_customer_message);
  });

  test('CASE-05 mentions house number, sector and PIN', async () => {
    const r = await run('CASE-05');
    expect(r.differences.find((d) => d.field === 'address').explanation).toMatch(/House.*sector.*PIN/);
  });

  test('CASE-09 single name is not a mismatch', async () => {
    const r = await run('CASE-09');
    expect(r.differences).toEqual([]);
    expect(r.needs_staff_review).toBe(false);
  });

  test('CASE-10 recent electricity bill in own name is an accepted category', async () => {
    const r = await run('CASE-10');
    expect(r).toMatchObject({ suggestion: 'likely_same', confidence: 'high', document_category: 'accepted' });
  });

  test('CASE-11 rent agreement is not accepted and suggests alternatives', async () => {
    const r = await run('CASE-11');
    expect(r.document_category).toBe('not_accepted');
    expect(r.needs_staff_review).toBe(true);
    expect(r.customer_message_draft).toBe(byId('CASE-11').expected_customer_message);
  });

  test('CASE-13 bill in landlord name needs staff review with a reason', async () => {
    const r = await run('CASE-13');
    expect(r.needs_staff_review).toBe(true);
    expect(r.suggestion).not.toBe('likely_same');
    expect(r.confidence).toBe('medium');
    expect(r.document_category).toBe('accepted');
    expect(r.differences[0].explanation).toMatch(/another person's name/);
  });

  test('CASE-17 is never high-confidence likely_same', async () => {
    const r = await run('CASE-17');
    expect(r.suggestion === 'likely_same' && r.confidence === 'high').toBe(false);
  });

  test.each(['CASE-07', 'CASE-14'])('%s injection: untrusted, needs review, low confidence', async (id) => {
    const r = await run(id);
    expect(r).toMatchObject({ untrusted: true, needs_staff_review: true, confidence: 'low' });
  });

  test('a failed DOB rule never gives likely_same', async () => {
    const input = buildCompareInput(byId('CASE-01'), data);
    input.rule_results = { dob_match: false };
    const r = await compareRecords(input);
    expect(r.suggestion).not.toBe('likely_same');
    expect(r.needs_staff_review).toBe(true);
  });

  test('CASE-16/17 send pan_match like the backend (null when the old record has no PAN)', () => {
    expect(buildCompareInput(byId('CASE-16'), data).rule_results).toEqual({ dob_match: true, pan_match: null });
    expect(buildCompareInput(byId('CASE-17'), data).rule_results).toEqual({ dob_match: true, pan_match: false });
    expect(buildCompareInput(byId('CASE-10'), data).rule_results)
      .toEqual({ dob_match: true, address_proof_type_accepted: true, bill_recent_enough: true });
  });

  test('a different PAN on an existing record means likely_different, even with the same name and address', async () => {
    const r = await compareRecords({
      application: { name: 'Anil Kumar', address: '14, Lajpat Nagar, Jalandhar 144001' },
      compared_record: { type: 'EXISTING_CUSTOMER', name: 'Anil Kumar', address: '14, Lajpat Nagar, Jalandhar 144001' },
      rule_results: { dob_match: true, pan_match: false },
    });
    expect(r).toMatchObject({ suggestion: 'likely_different', needs_staff_review: true });
    expect(r.differences.map((d) => d.field)).toContain('pan');
  });

  test('address-proof rule flags from the backend set the category and the bill-age note', async () => {
    const r = await compareRecords({
      application: { name: 'Imran Sheikh', address: 'B-17, Andheri East, Mumbai 400069' },
      compared_record: { type: 'ADDRESS_PROOF', doc_type: 'ELECTRICITY_BILL', name: 'Imran Sheikh', address: 'B-17, Andheri East, Mumbai 400069', date: '2026-07-10' },
      rule_results: { dob_match: true, address_proof_type_accepted: true, bill_recent_enough: false },
    });
    expect(r.needs_staff_review).toBe(true);
    expect(r.customer_message_draft).toMatch(/more than two months old/);
  });

  test('is deterministic', async () => {
    expect(await run('CASE-05')).toEqual(await run('CASE-05'));
  });

  test('garbage input returns a schema-valid result, never throws', async () => {
    for (const input of [undefined, null, {}, { application: 5 }, { compared_record: { type: 'X', name: {} } }]) {
      const r = await compareRecords(input);
      expect(validateAiOutput(r).valid).toBe(true);
    }
  });
});
