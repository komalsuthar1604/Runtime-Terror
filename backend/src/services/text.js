'use strict';

/** For "did the customer change this field?": trim, collapse spaces, ignore case. */
function comparable(value) {
  if (value === null || value === undefined) return '';
  return String(value).trim().replace(/\s+/g, ' ').toLowerCase();
}

/** For name/address mismatch: also treat punctuation as spaces ("S. Patel" == "s patel"). */
function matchKey(value) {
  return comparable(value)
    .replace(/[^\p{L}\p{N}]+/gu, ' ')
    .trim();
}

const sameText = (a, b) => matchKey(a) === matchKey(b);

module.exports = { comparable, matchKey, sameText };
