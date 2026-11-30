'use strict';

/**
 * Deterministic mock of compareRecords (AI_MODE=mock).
 * Same input -> same output, always schema-valid, is_mock: true.
 * Handles the common Indian name/address variations the real prompt describes,
 * so tests and offline demos behave like the design expects.
 */

const { ACCEPTED_ADDRESS_PROOF_TYPES } = require('./schema');

const MOCK_MODEL_NAME = 'mock';

const HONORIFICS = new Set(['mr', 'mrs', 'ms', 'miss', 'smt', 'shri', 'shree', 'sri', 'dr', 'late', 'kum', 'sushri']);

const DOC_LABELS = {
  PAN: 'PAN', AADHAAR: 'Aadhaar', PASSPORT: 'passport', VOTER_ID: 'voter ID', DRIVING_LICENCE: 'driving licence',
  ELECTRICITY_BILL: 'electricity bill', WATER_BILL: 'water bill', GAS_BILL: 'gas bill', TELEPHONE_BILL: 'telephone bill',
  PROPERTY_TAX_RECEIPT: 'property tax receipt', PENSION_ORDER: 'pension order', EMPLOYER_LETTER: 'employer letter',
  RENT_AGREEMENT: 'rent agreement', OTHER: 'document',
};

const ALTERNATIVES_MESSAGE =
  'You can instead upload a utility bill (electricity, water, gas, phone) in your name from the last two months, or update the address on your Aadhaar.';

// ---------- names ----------

function cap(s) {
  return s.charAt(0).toUpperCase() + s.slice(1);
}

/** "R.K. Sharma" -> ["r","k","sharma"]; "RK Sharma" -> ["r","k","sharma"]. */
function nameTokens(name) {
  if (typeof name !== 'string') return [];
  const raw = name.normalize('NFKD').replace(/[̀-ͯ]/g, '').replace(/[^A-Za-z\s]/g, ' ').trim();
  if (!raw) return [];
  const out = [];
  for (const t of raw.split(/\s+/)) {
    const lower = t.toLowerCase();
    if (HONORIFICS.has(lower)) continue;
    // "RK", "SK": short all-caps token without vowels = run-together initials
    if (t.length > 1 && t.length <= 3 && t === t.toUpperCase() && !/[AEIOU]/.test(t)) {
      out.push(...lower.split(''));
    } else {
      out.push(lower);
    }
  }
  return out;
}

/** Rough transliteration key: Shekhar ~ Sekhar, Lakshmi ~ Laxmi, Mohammad ~ Muhammed. */
function phonetic(token) {
  return token
    .replace(/x/g, 'ks')
    .replace(/q/g, 'k')
    .replace(/ck/g, 'k')
    .replace(/([bcdgjkpst])h/g, '$1')
    .replace(/ph/g, 'f')
    .replace(/w/g, 'v')
    .replace(/z/g, 'j')
    .replace(/ee|ii|y$/g, 'i')
    .replace(/oo|uu/g, 'u')
    .replace(/[aeiou]+/g, (v) => (v.length > 1 ? v[0] : v))
    .replace(/(.)\1+/g, '$1');
}

const same = (a, b) => a === b || phonetic(a) === phonetic(b);
const isInitial = (t) => t.length === 1;

function display(tokens) {
  return tokens.map((t) => (t.length === 1 ? t.toUpperCase() : cap(t))).join(' ');
}

/** Match an abbreviated name (with initials) against a full name. */
function matchInitials(abbr, full) {
  const remaining = full.slice();
  const fullTokens = abbr.filter((t) => !isInitial(t));
  const initials = abbr.filter(isInitial);
  if (fullTokens.length === 0 || initials.length === 0) return null;
  for (const t of fullTokens) {
    const i = remaining.findIndex((f) => same(f, t));
    if (i === -1) return null;
    remaining.splice(i, 1);
  }
  // initials must match first letters of remaining full-name parts, in order
  let pos = 0;
  const matchedWords = [];
  for (const ini of initials) {
    while (pos < remaining.length && remaining[pos][0] !== ini) pos += 1;
    if (pos >= remaining.length) return null;
    matchedWords.push(remaining[pos]);
    pos += 1;
  }
  return { count: initials.length, initials, matchedWords };
}

/**
 * compareNames(appName, recordName)
 * -> { kind, suggestion, confidence, explanation }
 */
function compareNames(appName, recName) {
  const A = nameTokens(appName);
  const B = nameTokens(recName);

  if (A.length === 0 || B.length === 0) {
    return { kind: 'missing', suggestion: 'uncertain', confidence: 'low', explanation: 'A name is missing on one of the records.' };
  }
  if (A.join(' ') === B.join(' ')) {
    if (A.length === 1) {
      return { kind: 'exact_single', suggestion: 'likely_same', confidence: 'high',
        explanation: 'Single-name customer; the names match. A missing surname is not a mismatch.' };
    }
    return { kind: 'exact', suggestion: 'likely_same', confidence: 'high', explanation: 'The names match.' };
  }
  if (A.length === B.length && A.every((t, i) => same(t, B[i]))) {
    const pairs = A.map((t, i) => [t, B[i]]).filter(([x, y]) => x !== y);
    const listed = pairs.map(([x, y]) => `'${cap(x)}' and '${cap(y)}'`).join(', ');
    return { kind: 'spelling', suggestion: 'likely_same', confidence: 'high',
      explanation: `${listed} are common English spellings of the same name.` };
  }
  if (A.length === B.length && A.map(phonetic).sort().join(' ') === B.map(phonetic).sort().join(' ')) {
    return { kind: 'order', suggestion: 'likely_same', confidence: 'high', explanation: 'Same name parts in a different order.' };
  }

  // initials: whichever side uses more initials is the abbreviated one
  const aInit = A.filter(isInitial).length;
  const bInit = B.filter(isInitial).length;
  if (aInit !== bInit) {
    const [abbr, full, abbrRaw, fullRaw] = aInit > bInit ? [A, B, appName, recName] : [B, A, recName, appName];
    const m = matchInitials(abbr, full);
    if (m) {
      const initialsText = m.initials.map((i) => i.toUpperCase()).join(' ');
      const wordsText = m.matchedWords.map(cap).join(' ');
      if (m.count >= 2) {
        return { kind: 'initials', suggestion: 'likely_same', confidence: 'high',
          explanation: `'${initialsText}' matches the initials of '${wordsText}'; the other name parts match.` };
      }
      return { kind: 'single_initial', suggestion: 'uncertain', confidence: 'low',
        explanation: `'${String(abbrRaw).trim()}' could be '${String(fullRaw).trim()}' ('${initialsText}' matches '${wordsText}'), but a single initial with a common surname is not enough to be sure.`,
        strongExplanation: `'${initialsText}' matches the initial of '${wordsText}' and the other name part matches ('${String(abbrRaw).trim()}' vs '${String(fullRaw).trim()}'); the address is also the same place.` };
    }
  }

  if (A.length === 1 || B.length === 1) {
    const [single, multi] = A.length === 1 ? [A, B] : [B, A];
    if (multi.some((t) => same(t, single[0]))) {
      return { kind: 'single_name_partial', suggestion: 'possibly_same', confidence: 'medium',
        explanation: `One record has only the single name '${cap(single[0])}', which appears in '${display(multi)}'. Single-name customers are common; check the other details.` };
    }
  }

  const [shorter, longer] = A.length <= B.length ? [A, B] : [B, A];
  const pool = longer.slice();
  const subset = shorter.every((t) => {
    const i = pool.findIndex((p) => same(p, t));
    if (i === -1) return false;
    pool.splice(i, 1);
    return true;
  });
  if (subset && shorter.length >= 2) {
    return { kind: 'subset', suggestion: 'likely_same', confidence: 'medium',
      explanation: `All parts of '${display(shorter)}' appear in '${display(longer)}'; the extra part ('${display(pool)}') is missing from one record.` };
  }

  if (same(A[0], B[0]) && !same(A[A.length - 1], B[B.length - 1])) {
    return { kind: 'surname_differs', suggestion: 'possibly_same', confidence: 'medium',
      explanation: `First name '${cap(A[0])}' matches; the surname differs ('${cap(A[A.length - 1])}' vs '${cap(B[B.length - 1])}'), possibly due to a change after marriage.`,
      appSurname: cap(A[A.length - 1]), recSurname: cap(B[B.length - 1]) };
  }
  if (same(A[A.length - 1], B[B.length - 1])) {
    return { kind: 'first_name_differs', suggestion: 'likely_different', confidence: 'medium',
      explanation: `The surname matches but the first names differ ('${cap(A[0])}' vs '${cap(B[0])}').` };
  }
  return { kind: 'different', suggestion: 'likely_different', confidence: 'medium',
    explanation: `The names '${String(appName).trim()}' and '${String(recName).trim()}' have different first names and surnames.` };
}

// ---------- addresses ----------

const ADDRESS_ABBREVIATIONS = [
  [/\bh\.?\s*no\.?(?=\s|\d|$)/g, 'house '],
  [/\bhouse\s+no\.?(?=\s|\d|$)/g, 'house '],
  [/\bsec(?:t)?\.?\s*-?\s*(?=\d)/g, 'sector '],
  [/\bsec\b\.?/g, 'sector'],
  [/\brd\b\.?/g, 'road'],
  [/\bnr\b\.?/g, 'near'],
  [/\bopp\b\.?/g, 'opposite'],
  [/\bapts?\b\.?/g, 'apartments'],
  [/\bflr\b\.?/g, 'floor'],
  [/\bblr\b/g, 'bengaluru'],
  [/\bbangalore\b/g, 'bengaluru'],
  [/\bbombay\b/g, 'mumbai'],
];
const STOP_WORDS = new Set(['house', 'flat', 'no', 'the', 'of', 'and', 'india']);
const LANDMARK_RE = /\b(?:near|opposite|behind|beside|next to)\b[^,]*/g;

function normaliseAddress(address) {
  let s = String(address || '').toLowerCase();
  for (const [re, rep] of ADDRESS_ABBREVIATIONS) s = s.replace(re, rep);
  const hadLandmark = LANDMARK_RE.test(s);
  LANDMARK_RE.lastIndex = 0;
  s = s.replace(LANDMARK_RE, ' ');
  const pin = (s.match(/\b\d{6}\b/) || [null])[0];
  const withoutPin = pin ? s.replace(pin, ' ') : s;
  const numbers = withoutPin.match(/\b\d+[a-z]?\b/g) || [];
  const words = (withoutPin.match(/[a-z]+/g) || []).filter((w) => w.length > 1 && !STOP_WORDS.has(w));
  return { pin, numbers, words, hadLandmark };
}

/** -> { status: 'match' | 'partial' | 'different' | 'missing', explanation } */
function compareAddresses(appAddress, recAddress) {
  if (!appAddress || !recAddress || !String(appAddress).trim() || !String(recAddress).trim()) {
    return { status: 'missing', explanation: '' };
  }
  if (String(appAddress).trim().toLowerCase() === String(recAddress).trim().toLowerCase()) {
    return { status: 'exact', explanation: 'The addresses match.' };
  }
  const a = normaliseAddress(appAddress);
  const b = normaliseAddress(recAddress);
  const sharedNumbers = a.numbers.filter((n) => b.numbers.includes(n));
  const allNumbersMatch = a.numbers.length > 0 && b.numbers.length > 0 &&
    (a.numbers.every((n) => b.numbers.includes(n)) || b.numbers.every((n) => a.numbers.includes(n)));
  const setB = new Set(b.words);
  const sharedWords = a.words.filter((w) => setB.has(w));
  const overlap = sharedWords.length / Math.max(1, Math.min(a.words.length, b.words.length));

  if (a.pin && b.pin && a.pin !== b.pin) {
    return { status: 'different', explanation: `The PIN codes differ (${a.pin} vs ${b.pin}), so these are different places.` };
  }
  if (a.pin && b.pin && a.pin === b.pin) {
    if (allNumbersMatch && sharedNumbers.length > 0) {
      const parts = ['House/ward number'];
      if (sharedWords.includes('sector')) parts.push('sector');
      const listed = `${parts.join(', ')} and PIN code (${a.pin})`;
      const extra = a.hadLandmark || b.hadLandmark ? 'only the landmark and abbreviations differ' : 'only the formatting and abbreviations differ';
      return { status: 'match', explanation: `${listed} match; ${extra}.` };
    }
    return { status: 'partial', explanation: `Same PIN code (${a.pin}) but the house or street details differ.` };
  }
  if (overlap >= 0.6 && (sharedNumbers.length > 0 || (a.numbers.length === 0 && b.numbers.length === 0))) {
    return { status: 'match', explanation: 'The addresses share the same street details; only formatting differs.' };
  }
  return { status: 'different', explanation: 'The addresses do not appear to be the same place.' };
}

// ---------- compareRecords (mock) ----------

function docLabel(docType) {
  return DOC_LABELS[docType] || 'document';
}

function compareRecordsMock(input) {
  const application = (input && input.application) || {};
  const record = (input && input.compared_record) || {};
  const rules = (input && input.rule_results) || {};
  const type = record.type || 'DOCUMENT';
  const appName = typeof application.name === 'string' ? application.name : '';
  const recName = typeof record.name === 'string' ? record.name : '';

  const nameCmp = compareNames(appName, recName);
  const addrCmp = compareAddresses(application.address, record.address);

  let suggestion = nameCmp.suggestion;
  let confidence = nameCmp.confidence;
  let documentCategory = 'not_applicable';
  let message = '';
  const differences = [];

  if (nameCmp.kind !== 'exact' && nameCmp.kind !== 'exact_single') {
    differences.push({ field: 'name', application: appName, document: recName, explanation: nameCmp.explanation });
  }
  if (addrCmp.status !== 'missing' && addrCmp.status !== 'exact') {
    differences.push({ field: 'address', application: String(application.address), document: String(record.address), explanation: addrCmp.explanation });
  }

  // A single initial is weak on its own; a matching address makes it more likely.
  if (nameCmp.kind === 'single_initial' && addrCmp.status === 'match') {
    suggestion = 'likely_same';
    confidence = 'medium';
    differences[0].explanation = nameCmp.strongExplanation;
  } else if (nameCmp.kind === 'single_initial') {
    message = 'Please upload another document that shows your full name.';
  }

  if (nameCmp.kind === 'surname_differs' && type !== 'ADDRESS_PROOF') {
    message = `The surname on your ${docLabel(record.doc_type)} (${nameCmp.recSurname}) is different from your application (${nameCmp.appSurname}). If your name changed after marriage, please upload your marriage certificate.`;
  }

  if (type === 'EXISTING_CUSTOMER' && suggestion === 'likely_same' && addrCmp.status === 'different') {
    suggestion = 'likely_different';
    confidence = 'medium';
    differences.push({ field: 'record', application: appName, document: recName,
      explanation: 'The name matches, but the existing record has an address in a different place. A common name and date-of-birth match is not enough to treat them as the same person.' });
  }

  if (type === 'ADDRESS_PROOF') {
    documentCategory = ACCEPTED_ADDRESS_PROOF_TYPES.includes(record.doc_type) ? 'accepted' : 'not_accepted';
    if (nameCmp.suggestion === 'likely_different') {
      suggestion = 'likely_different';
      confidence = 'medium';
      differences[0].explanation = `The ${docLabel(record.doc_type)} is in another person's name ('${recName}'), possibly a landlord or family member. It does not prove that the customer lives at this address.`;
      message = `The ${docLabel(record.doc_type)} you uploaded is in another person's name. Please upload a utility bill (electricity, water, gas, phone) in your own name from the last two months, or update the address on your Aadhaar.`;
    } else if (nameCmp.kind === 'surname_differs') {
      message = `The ${docLabel(record.doc_type)} is in a different surname (${nameCmp.recSurname}). Please upload a proof of address in your own name, or a document that shows your change of name.`;
    }
    if (addrCmp.status === 'different' && suggestion !== 'likely_different') {
      suggestion = 'uncertain';
      confidence = 'low';
    }
    if (documentCategory === 'not_accepted') {
      differences.push({ field: 'doc_type', application: 'accepted address proof', document: String(record.doc_type || ''),
        explanation: `A ${docLabel(record.doc_type)} is not on the accepted list for proof of address (utility bill, property tax receipt, government pension order, government/PSU employer letter).` });
      const what = record.doc_type === 'RENT_AGREEMENT' ? 'A rent agreement' : 'This document';
      message = `${what} can't be used as proof of address. ${ALTERNATIVES_MESSAGE}`;
    }
  }

  // Backend rule flags (docs/build-contract.md §8) win over our own reading of the record.
  let forceReview = false;
  if (type === 'ADDRESS_PROOF' && rules.address_proof_type_accepted === false && documentCategory !== 'not_accepted') {
    documentCategory = 'not_accepted';
    message = `This document can't be used as proof of address. ${ALTERNATIVES_MESSAGE}`;
  }
  if (type === 'ADDRESS_PROOF' && rules.bill_recent_enough === false) {
    differences.push({ field: 'date', application: 'within the last two months', document: String(record.date || ''),
      explanation: 'The bill is more than two months old.' });
    forceReview = true;
    message = message || 'Your bill is more than two months old. Please upload a bill from the last two months.';
  }
  if (type === 'EXISTING_CUSTOMER' && rules.pan_match === false) {
    suggestion = 'likely_different';
    confidence = 'medium';
    differences.push({ field: 'pan', application: 'see rule results', document: 'see rule results',
      explanation: 'The existing record has a different PAN, so this is most likely a different person with a similar name and the same date of birth.' });
  }

  // Hard-rule context: never suggest "same person" when the DOB rule failed.
  if (rules.dob_match === false) {
    differences.push({ field: 'dob', application: 'see rule results', document: 'see rule results', explanation: 'The date of birth rule failed.' });
    if (suggestion === 'likely_same' || suggestion === 'possibly_same') {
      suggestion = 'uncertain';
      confidence = 'low';
    }
  }

  const needsStaffReview = forceReview || !(suggestion === 'likely_same' && confidence === 'high' && documentCategory !== 'not_accepted');

  return {
    ai_available: true,
    suggestion,
    confidence,
    differences,
    document_category: documentCategory,
    needs_staff_review: needsStaffReview,
    customer_message_draft: message,
    model_name: MOCK_MODEL_NAME,
    is_mock: true,
  };
}

module.exports = { compareRecordsMock, compareNames, compareAddresses, nameTokens, phonetic, MOCK_MODEL_NAME };
