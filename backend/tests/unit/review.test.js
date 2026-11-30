'use strict';

const { agreedWithAi } = require('../../src/services/review');

const SUGGESTIONS = ['likely_same', 'possibly_same', 'likely_different', 'uncertain'];
const ai = (suggestion, needs_staff_review = false) => ({ ai_available: true, suggestion, needs_staff_review });

describe('agreedWithAi (based only on the AI suggestion)', () => {
  test('no AI result, or AI unavailable -> null', () => {
    for (const decision of ['APPROVE', 'REACTIVATE', 'REJECT', 'REQUEST_INFO']) {
      expect(agreedWithAi(decision, null)).toBeNull();
      expect(agreedWithAi(decision, { ai_available: false, reason: 'timeout' })).toBeNull();
    }
  });

  // Full decision x suggestion table.
  const AGREES = {
    APPROVE: ['likely_same', 'possibly_same'],
    REACTIVATE: ['likely_same', 'possibly_same'],
    REJECT: ['likely_different'],
    REQUEST_INFO: ['uncertain'],
  };
  const cases = Object.entries(AGREES).flatMap(([decision, agreeing]) =>
    SUGGESTIONS.map((s) => [decision, s, agreeing.includes(s)])
  );

  test.each(cases)('%s vs %s -> %s', (decision, suggestion, expected) => {
    expect(agreedWithAi(decision, ai(suggestion))).toBe(expected);
  });

  test.each(cases)('%s vs %s -> %s, whatever needs_staff_review says', (decision, suggestion, expected) => {
    expect(agreedWithAi(decision, ai(suggestion, true))).toBe(expected);
  });
});
