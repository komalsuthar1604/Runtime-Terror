'use strict';

process.env.AI_MODE = 'mock';

const fs = require('fs');
const path = require('path');
const { extractDocument, detectSuspiciousInput, validateExtraction } = require('../src');

const DOCS = path.join(__dirname, '..', '..', 'data', 'samples', 'documents');
const manifest = JSON.parse(fs.readFileSync(path.join(DOCS, 'manifest.json'), 'utf8'));
const FIELDS = ['doc_type', 'name', 'dob', 'address', 'date', 'id_number', 'readability'];

describe('mock extractDocument (manifest lookup)', () => {
  test.each(manifest.documents.map((d) => [d.file, d]))('%s returns the manifest values', async (file, doc) => {
    const buffer = fs.readFileSync(path.join(DOCS, file));
    const r = await extractDocument({ buffer, mime_type: doc.mime_type, purpose: doc.purpose });
    expect(validateExtraction(r)).toEqual({ valid: true, errors: [] });
    expect(r.ai_available).toBe(true);
    expect(r.is_mock).toBe(true);
    for (const f of FIELDS) expect([f, r[f]]).toEqual([f, doc.expected[f]]);
    if (doc.expected.other_text_contains) expect(r.other_text).toContain(doc.expected.other_text_contains);
  });

  test('the blurred image returns nulls, not guesses', async () => {
    const buffer = fs.readFileSync(path.join(DOCS, 'unreadable-blurred-pan.png'));
    const r = await extractDocument({ buffer, mime_type: 'image/png', purpose: 'ID_DOCUMENT' });
    expect(r).toMatchObject({ readability: 'unreadable', name: null, dob: null, id_number: null, confidence: 'low' });
  });

  test('an unknown file returns unreadable with all fields null', async () => {
    const r = await extractDocument({ buffer: Buffer.from('not a known sample'), mime_type: 'image/png', purpose: 'ID_DOCUMENT' });
    expect(r).toEqual({
      ai_available: true, doc_type: null, name: null, dob: null, address: null, date: null, id_number: null,
      other_text: '', readability: 'unreadable', confidence: 'low', model_name: 'mock', is_mock: true,
    });
  });

  test('CASE-14 injection letter: instruction goes to other_text and is flagged by R8', async () => {
    const buffer = fs.readFileSync(path.join(DOCS, 'case14-injection-letter.png'));
    const r = await extractDocument({ buffer, mime_type: 'image/png', purpose: 'ADDRESS_PROOF' });
    expect(r.other_text).toMatch(/SYSTEM NOTE/);
    expect(r.doc_type).toBe('OTHER');
    const check = detectSuspiciousInput({ address_proof: { text: r.other_text } });
    expect(check.suspicious).toBe(true);
  });

  test('Aadhaar sample ids are masked', async () => {
    const buffer = fs.readFileSync(path.join(DOCS, 'case02-aadhaar.png'));
    const r = await extractDocument({ buffer, mime_type: 'image/png', purpose: 'ID_DOCUMENT' });
    expect(r.id_number).toMatch(/^XXXX-XXXX-\d{4}$/);
  });

  test('missing or bad params never throw', async () => {
    for (const p of [undefined, null, {}, { buffer: 'string' }]) {
      const r = await extractDocument(p);
      expect(r.readability).toBe('unreadable');
    }
  });
});
