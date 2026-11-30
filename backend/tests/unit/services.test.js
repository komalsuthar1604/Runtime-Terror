'use strict';

// Pure service helpers: file type sniffing, masking, text comparison, AI client guards. No database.
const fs = require('fs');
const path = require('path');
const os = require('os');
const { detectFileType } = require('../../src/services/fileType');
const { maskPan, maskAadhaar, maskIdNumber, maskExtracted } = require('../../src/services/masking');
const { sameText, comparable } = require('../../src/services/text');
const { safeOriginalName } = require('../../src/services/uploads');
const { loadAiPackage, createStubAi, wrapAi } = require('../../src/services/aiClient');
const { createFakeAi } = require('../helpers/fakeAi');
const { documentPath } = require('../helpers/cases');

const silent = { warn: () => {} };

describe('detectFileType', () => {
  test('recognises PNG, JPEG and PDF by their first bytes', () => {
    expect(detectFileType(fs.readFileSync(documentPath('case01-pan.png')))).toEqual({ mime: 'image/png', ext: 'png' });
    expect(detectFileType(Buffer.from([0xff, 0xd8, 0xff, 0xdb]))).toEqual({ mime: 'image/jpeg', ext: 'jpg' });
    expect(detectFileType(Buffer.from('%PDF-1.7'))).toEqual({ mime: 'application/pdf', ext: 'pdf' });
  });
  test('rejects text, GIF, HTML, empty and too-short buffers', () => {
    for (const b of [Buffer.from('hello'), Buffer.from('GIF89a'), Buffer.from('<html>'), Buffer.alloc(0), Buffer.from([0x89, 0x50])]) {
      expect(detectFileType(b)).toBeNull();
    }
    expect(detectFileType('not a buffer')).toBeNull();
  });
});

describe('masking', () => {
  test('PAN keeps the last 5 characters', () => {
    expect(maskPan('VWXYZ1111A')).toBe('XXXXX1111A');
    expect(maskPan(null)).toBeNull();
  });
  test('Aadhaar keeps the last 4 digits in any input form', () => {
    expect(maskAadhaar('1234 5678 4821')).toBe('XXXX-XXXX-4821');
    expect(maskAadhaar('XXXX-XXXX-4821')).toBe('XXXX-XXXX-4821');
  });
  test('maskIdNumber by document type; 12 digits are always treated as Aadhaar', () => {
    expect(maskIdNumber('PAN', 'ABCDE1234F')).toBe('XXXXX1234F');
    expect(maskIdNumber('PASSPORT', 'Z1234567')).toBe('XXXX4567');
    expect(maskIdNumber('VOTER_ID', '123456789012')).toBe('XXXX-XXXX-9012');
    expect(maskExtracted({ doc_type: 'PAN', id_number: 'ABCDE1234F', name: 'R K Sharma' })).toEqual({
      doc_type: 'PAN',
      id_number: 'XXXXX1234F',
      name: 'R K Sharma',
    });
    expect(maskExtracted({ ai_available: false, reason: 'timeout' })).toEqual({ ai_available: false, reason: 'timeout' });
  });
});

describe('text comparison', () => {
  test('sameText ignores case, spaces and punctuation', () => {
    expect(sameText('S. Patel', 's patel')).toBe(true);
    expect(sameText('H.No. 12, Sec-5', 'h no 12 sec 5')).toBe(true);
    expect(sameText('Rajesh Kumar Sharma', 'R K Sharma')).toBe(false);
  });
  test('comparable trims, collapses spaces and ignores case only', () => {
    expect(comparable('  R  K Sharma ')).toBe('r k sharma');
    expect(comparable(null)).toBe('');
  });
  test('safeOriginalName strips directories and control characters', () => {
    expect(safeOriginalName('../../etc/passwd')).toBe('passwd');
    expect(safeOriginalName('C:\\docs\\pan\u0000.png')).toBe('pan.png');
    expect(safeOriginalName('')).toBe('upload');
    expect(safeOriginalName('a'.repeat(300))).toHaveLength(200);
  });
});

describe('aiClient', () => {
  test('loadAiPackage falls back to stubs when the package is missing', () => {
    const ai = loadAiPackage(path.join(os.tmpdir(), 'no-such-ai-package-xyz'), { log: silent });
    expect(ai.isStub).toBe(true);
    expect(ai.stubReason).toBe('ai_package_missing');
  });

  test('loadAiPackage falls back to stubs when the package throws on load or lacks functions', () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'ai-pkg-'));
    fs.writeFileSync(path.join(dir, 'index.js'), "throw new Error('boom')");
    expect(loadAiPackage(dir, { log: silent }).stubReason).toBe('ai_package_failed_to_load');
    const dir2 = fs.mkdtempSync(path.join(os.tmpdir(), 'ai-pkg-'));
    fs.writeFileSync(path.join(dir2, 'index.js'), 'module.exports = { extractDocument() {} }');
    expect(loadAiPackage(dir2, { log: silent }).stubReason).toBe('ai_package_incomplete');
  });

  test('stub functions return the contract "unavailable" shape; R8 detector is withheld', async () => {
    const ai = wrapAi(createStubAi());
    expect(await ai.extractDocument({ buffer: Buffer.from('x') })).toEqual({ ai_available: false, reason: 'ai_package_missing', is_mock: false });
    expect(await ai.compareRecords({})).toEqual({ ai_available: false, reason: 'ai_package_missing', is_mock: false });
    expect(ai.detectSuspiciousInput).toBeUndefined();
    expect(ai.isStub).toBe(true);
  });

  test('a hanging AI call times out -> ai_available false, reason timeout', async () => {
    const hanging = { ...createFakeAi(), compareRecords: () => new Promise(() => {}), extractDocument: () => new Promise(() => {}) };
    const ai = wrapAi(hanging, { timeouts: { extractMs: 20, compareMs: 20 } });
    expect(await ai.compareRecords({})).toEqual({ ai_available: false, reason: 'timeout', is_mock: false });
    expect(await ai.extractDocument({ buffer: Buffer.from('x') })).toEqual({ ai_available: false, reason: 'timeout', is_mock: false });
  });

  test('a throwing AI call -> ai_available false', async () => {
    const throwing = {
      ...createFakeAi(),
      compareRecords: async () => {
        throw new Error('network');
      },
      detectSuspiciousInput: () => {
        throw new Error('bug');
      },
    };
    const ai = wrapAi(throwing);
    expect(await ai.compareRecords({})).toEqual(expect.objectContaining({ ai_available: false }));
    expect(ai.detectSuspiciousInput({ a: 1 })).toBeNull();
  });

  test('invalid comparison output -> invalid_output; unknown keys are dropped from valid output', async () => {
    const fake = createFakeAi();
    const bad = wrapAi({ ...fake, compareRecords: async () => ({ ai_available: true, suggestion: 'approve' }) });
    expect(await bad.compareRecords({})).toEqual(expect.objectContaining({ ai_available: false, reason: 'invalid_output' }));

    const extra = wrapAi({
      ...fake,
      compareRecords: async (req) => ({ ...(await fake.compareRecords(req)), action: 'APPROVE_ACCOUNT' }),
    });
    const out = await extra.compareRecords({
      application: { name: 'A', address: 'x' },
      compared_record: { type: 'DOCUMENT', doc_type: 'PAN', name: 'A', address: null, date: null },
      rule_results: {},
    });
    expect(out.ai_available).toBe(true);
    expect(out).not.toHaveProperty('action');
  });

  test('untrusted input forces untrusted + needs_staff_review even if the AI says otherwise', async () => {
    const fake = createFakeAi();
    const lax = wrapAi({
      ...fake,
      compareRecords: async (req) => ({ ...(await fake.compareRecords({ ...req, untrusted: false })), needs_staff_review: false }),
    });
    const out = await lax.compareRecords({
      application: { name: 'A', address: 'x' },
      compared_record: { type: 'DOCUMENT', doc_type: 'PAN', name: 'A', address: null, date: null },
      rule_results: {},
      untrusted: true,
    });
    expect(out).toEqual(expect.objectContaining({ untrusted: true, needs_staff_review: true }));
  });

  test('a full Aadhaar number returned by extraction is masked again', async () => {
    const leaky = wrapAi({
      ...createFakeAi(),
      extractDocument: async () => ({
        ai_available: true, doc_type: 'AADHAAR', name: 'A', dob: null, address: null, date: null,
        id_number: '1234 5678 9012', other_text: '', readability: 'clear', confidence: 'high', model_name: 'm', is_mock: true,
      }),
    });
    expect((await leaky.extractDocument({ buffer: Buffer.from('x') })).id_number).toBe('XXXX-XXXX-9012');
  });
});
