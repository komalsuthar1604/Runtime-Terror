'use strict';

const { agreedWithAi } = require('../../src/services/review');

const ai = (suggestion, needs_staff_review = false) => ({ ai_available: true, suggestion, needs_staff_review });

describe('agreedWithAi', () => {
  test('no AI result, or AI unavailable -> null', () => {
    expect(agreedWithAi('APPROVE', null)).toBeNull();
    expect(agreedWithAi('REJECT', { ai_available: false, reason: 'timeout' })).toBeNull();
  });

  test.each([
    ['APPROVE', 'likely_same', true],
    ['APPROVE', 'possibly_same', true],
    ['APPROVE', 'likely_different', false],
    ['APPROVE', 'uncertain', false],
    ['REACTIVATE', 'likely_same', true],
    ['REACTIVATE', 'uncertain', false],
    ['REJECT', 'likely_different', true],
    ['REJECT', 'uncertain', true],
    ['REJECT', 'likely_same', false],
    ['REQUEST_INFO', 'uncertain', true],
    ['REQUEST_INFO', 'possibly_same', false],
  ])('%s vs %s (needs_staff_review false) -> %s', (decision, suggestion, expected) => {
    expect(agreedWithAi(decision, ai(suggestion, false))).toBe(expected);
  });

  test('REJECT / REQUEST_INFO also agree when the AI said needs_staff_review', () => {
    expect(agreedWithAi('REQUEST_INFO', ai('likely_same', true))).toBe(true);
    expect(agreedWithAi('REJECT', ai('possibly_same', true))).toBe(true);
    expect(agreedWithAi('APPROVE', ai('likely_different', true))).toBe(false);
  });
});
