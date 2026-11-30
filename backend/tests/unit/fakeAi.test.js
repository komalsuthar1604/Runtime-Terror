'use strict';

// The fake AI must keep matching the contract shapes (strict schemas from src/validation/aiSchemas.js).
const fs = require('fs');
const { strict } = require('../../src/validation/aiSchemas');
const { createFakeAi } = require('../helpers/fakeAi');
const { manifest, documentPath, caseInput } = require('../helpers/cases');

describe('fake AI conforms to the contract', () => {
  const fake = createFakeAi();

  test.each(manifest.documents.map((d) => [d.file, d]))('extractDocument(%s) matches the manifest', async (file, doc) => {
    const out = await fake.extractDocument({ buffer: fs.readFileSync(documentPath(file)), mime_type: doc.mime_type, purpose: doc.purpose });
    expect(strict.extractionResult.safeParse(out).success).toBe(true);
    for (const key of ['doc_type', 'name', 'dob', 'address', 'date', 'id_number', 'readability']) {
      expect(out[key]).toEqual(doc.expected[key]);
    }
    if (doc.expected.other_text_contains) expect(out.other_text).toContain(doc.expected.other_text_contains);
  });

  test('unknown file -> unreadable, all fields null', async () => {
    const out = await fake.extractDocument({ buffer: Buffer.from('random'), mime_type: 'image/png', purpose: 'ID_DOCUMENT' });
    expect(out).toEqual(expect.objectContaining({ readability: 'unreadable', name: null, dob: null }));
  });

  test('compareRecords outputs are contract-shaped for every compared_with type', async () => {
    const { application, document } = caseInput('CASE-01');
    for (const type of ['DOCUMENT', 'ADDRESS_PROOF', 'EXISTING_CUSTOMER']) {
      const out = await fake.compareRecords({
        application: { name: application.name, address: application.address },
        compared_record: { type, doc_type: document.doc_type, name: document.name, address: null, date: null },
        rule_results: { dob_match: true },
        untrusted: type === 'EXISTING_CUSTOMER',
      });
      expect(strict.aiResult.safeParse(out).success).toBe(true);
    }
  });

  test('untrusted -> needs_staff_review and untrusted true', async () => {
    const out = await fake.compareRecords({
      application: { name: 'A B', address: 'x' },
      compared_record: { type: 'DOCUMENT', doc_type: 'PAN', name: 'A B', address: null, date: null },
      rule_results: {},
      untrusted: true,
    });
    expect(out).toEqual(expect.objectContaining({ needs_staff_review: true, untrusted: true }));
  });

  test('unavailable mode returns the contract failure shape', async () => {
    const down = createFakeAi({ extractAvailable: false, compareAvailable: false });
    const out = await down.compareRecords({ application: {}, compared_record: {}, rule_results: {} });
    expect(out).toEqual({ ai_available: false, reason: 'test_unavailable', is_mock: true });
    expect(strict.extractionResult.safeParse(await down.extractDocument({ buffer: Buffer.from('x') })).success).toBe(true);
  });

  test('strict schemas reject extra or missing fields (drift guard works)', () => {
    expect(strict.aiResult.safeParse({ ai_available: false, reason: 'x', is_mock: true, extra: 1 }).success).toBe(false);
    expect(strict.extractionResult.safeParse({ ai_available: true, name: 'x' }).success).toBe(false);
  });
});
