'use strict';

// Masking for ID numbers in review responses (contract Section 7: PAN and account numbers always masked).

const PAN_RE = /^[A-Z]{5}[0-9]{4}[A-Z]$/;

/** 'VWXYZ1111A' -> 'XXXXX1111A' */
function maskPan(pan) {
  if (pan === null || pan === undefined || pan === '') return pan ?? null;
  const value = String(pan).trim().toUpperCase();
  return PAN_RE.test(value) ? `XXXXX${value.slice(5)}` : maskGeneric(value);
}

/** Any Aadhaar form -> 'XXXX-XXXX-1234' (only the last 4 digits are kept). */
function maskAadhaar(value) {
  if (value === null || value === undefined || value === '') return value ?? null;
  const digits = String(value).replace(/\D/g, '');
  return digits.length >= 4 ? `XXXX-XXXX-${digits.slice(-4)}` : 'XXXX-XXXX-XXXX';
}

/** Keep only the last 4 characters. */
function maskGeneric(value) {
  if (value === null || value === undefined || value === '') return value ?? null;
  const s = String(value).trim();
  return s.length > 4 ? `${'X'.repeat(s.length - 4)}${s.slice(-4)}` : 'X'.repeat(s.length);
}

function maskIdNumber(docType, value) {
  if (value === null || value === undefined || value === '') return value ?? null;
  if (docType === 'PAN') return maskPan(value);
  if (docType === 'AADHAAR') return maskAadhaar(value);
  // A 12-digit number is treated as an Aadhaar number whatever the declared type.
  if (/^\d{4}[\s-]?\d{4}[\s-]?\d{4}$/.test(String(value).trim())) return maskAadhaar(value);
  return maskGeneric(value);
}

/** Extraction result with its id_number masked (for staff review responses). */
function maskExtracted(extracted) {
  if (!extracted || typeof extracted !== 'object' || !('id_number' in extracted)) return extracted;
  return { ...extracted, id_number: maskIdNumber(extracted.doc_type, extracted.id_number) };
}

module.exports = { maskPan, maskAadhaar, maskGeneric, maskIdNumber, maskExtracted };
