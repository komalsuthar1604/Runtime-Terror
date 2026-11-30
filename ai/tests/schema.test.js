'use strict';

const { validateAiOutput, validateExtraction } = require('../src');
const { comparisonResponseSchema, extractionResponseSchema } = require('../src/schema');

const goodComparison = () => ({
  suggestion: 'likely_same',
  confidence: 'high',
  differences: [{ field: 'name', application: 'Rajesh Kumar Sharma', document: 'R K Sharma', explanation: 'initials' }],
  document_category: 'not_applicable',
  needs_staff_review: true,
  customer_message_draft: '',
});

const goodExtraction = () => ({
  doc_type: 'PAN', name: 'R K Sharma', dob: '1990-04-15', address: null, date: null,
  id_number: 'ABCDE1234F', other_text: '', readability: 'clear', confidence: 'high',
});

describe('validateAiOutput', () => {
  test('accepts a valid model output and a full AIResult', () => {
    expect(validateAiOutput(goodComparison())).toEqual({ valid: true, errors: [] });
    const full = { ai_available: true, ...goodComparison(), model_name: 'gemini-x', is_mock: false, untrusted: false };
    expect(validateAiOutput(full).valid).toBe(true);
  });

  test('accepts the "AI unavailable" shape', () => {
    expect(validateAiOutput({ ai_available: false, reason: 'timeout', is_mock: false }).valid).toBe(true);
    expect(validateAiOutput({ ai_available: false }).valid).toBe(false);
  });

  test.each(['suggestion', 'confidence', 'differences', 'document_category', 'needs_staff_review', 'customer_message_draft'])(
    'rejects missing %s', (field) => {
      const o = goodComparison();
      delete o[field];
      const r = validateAiOutput(o);
      expect(r.valid).toBe(false);
      expect(r.errors.join(' ')).toContain(field);
    },
  );

  test.each([
    ['suggestion', 'MATCH'], ['suggestion', 'approved'], ['confidence', 'very_high'],
    ['document_category', 'verified'], ['needs_staff_review', 'no'], ['differences', 'none'],
  ])('rejects bad value %s=%p', (field, value) => {
    expect(validateAiOutput({ ...goodComparison(), [field]: value }).valid).toBe(false);
  });

  test('rejects malformed differences items', () => {
    expect(validateAiOutput({ ...goodComparison(), differences: [{ field: 'name' }] }).valid).toBe(false);
    expect(validateAiOutput({ ...goodComparison(), differences: ['x'] }).valid).toBe(false);
  });

  test('rejects non-objects', () => {
    for (const v of [null, undefined, 'json', 1, []]) expect(validateAiOutput(v).valid).toBe(false);
  });
});

describe('validateExtraction', () => {
  test('accepts valid output, including all-null unreadable', () => {
    expect(validateExtraction(goodExtraction()).valid).toBe(true);
    expect(validateExtraction({
      doc_type: null, name: null, dob: null, address: null, date: null, id_number: null,
      other_text: '', readability: 'unreadable', confidence: 'low',
    }).valid).toBe(true);
  });

  test.each(['doc_type', 'name', 'dob', 'address', 'date', 'id_number', 'other_text', 'readability', 'confidence'])(
    'rejects missing %s', (field) => {
      const o = goodExtraction();
      delete o[field];
      expect(validateExtraction(o).valid).toBe(false);
    },
  );

  test.each([
    ['doc_type', 'LIBRARY_CARD'], ['readability', 'blurry'], ['confidence', 'sure'],
    ['dob', '15/04/1990'], ['date', '2026-11'], ['name', 42], ['other_text', null], ['other_text', 'x'.repeat(1001)],
  ])('rejects bad value %s=%p', (field, value) => {
    expect(validateExtraction({ ...goodExtraction(), [field]: value }).valid).toBe(false);
  });
});

describe('Gemini response schemas', () => {
  test('list every required field with contract enums', () => {
    expect(comparisonResponseSchema.required).toEqual(
      ['suggestion', 'confidence', 'differences', 'document_category', 'needs_staff_review', 'customer_message_draft'],
    );
    expect(comparisonResponseSchema.properties.suggestion.enum).toEqual(['likely_same', 'possibly_same', 'likely_different', 'uncertain']);
    expect(extractionResponseSchema.required).toHaveLength(9);
    expect(extractionResponseSchema.properties.doc_type.enum).toContain('RENT_AGREEMENT');
  });
});
