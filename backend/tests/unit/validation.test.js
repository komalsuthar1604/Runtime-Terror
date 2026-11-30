'use strict';

const {
  applicationInputSchema,
  documentsInputSchema,
  decisionInputSchema,
  caseListQuerySchema,
  uploadPurposeSchema,
  parseOrThrow,
} = require('../../src/validation/schemas');
const { AppError } = require('../../src/errors');
const { kycCases, caseInput, clone } = require('../helpers/cases');

function expect400(schema, data, messagePart) {
  let thrown;
  try {
    parseOrThrow(schema, data);
  } catch (err) {
    thrown = err;
  }
  expect(thrown).toBeInstanceOf(AppError);
  expect(thrown.status).toBe(400);
  expect(thrown.code).toBe('VALIDATION_ERROR');
  if (messagePart) expect(thrown.message).toMatch(messagePart);
  return thrown;
}

describe('application input schema', () => {
  test.each(kycCases.cases.map((c) => c.id))('sample %s is valid input', (id) => {
    expect(() => parseOrThrow(applicationInputSchema, caseInput(id))).not.toThrow();
  });

  test('address_proof defaults to null when omitted', () => {
    const input = caseInput('CASE-01');
    delete input.address_proof;
    expect(parseOrThrow(applicationInputSchema, input).address_proof).toBeNull();
  });

  test('PAN is trimmed and upper-cased before the format check', () => {
    const input = caseInput('CASE-01');
    input.application.pan = ' abcde1234f ';
    expect(parseOrThrow(applicationInputSchema, input).application.pan).toBe('ABCDE1234F');
  });

  test('missing DOB -> 400 naming the field (R1)', () => {
    const input = caseInput('CASE-01');
    delete input.application.dob;
    expect400(applicationInputSchema, input, /application\.dob: is required/);
  });

  test('bad PAN "12345" -> 400 with the contract message (R4)', () => {
    const input = caseInput('CASE-01');
    input.application.pan = '12345';
    expect400(applicationInputSchema, input, /PAN must look like ABCDE1234F/);
  });

  test('missing document -> 400 (R1)', () => {
    const input = caseInput('CASE-01');
    delete input.document;
    expect400(applicationInputSchema, input, /document: is required/);
  });

  test('empty name -> 400', () => {
    const input = caseInput('CASE-01');
    input.application.name = '   ';
    expect400(applicationInputSchema, input, /Name is required/);
  });

  test('unknown fields are rejected at every level', () => {
    expect400(applicationInputSchema, { ...caseInput('CASE-01'), is_admin: true }, /unknown field\(s\) is_admin/);
    const nested = caseInput('CASE-01');
    nested.document.approved = true;
    expect400(applicationInputSchema, nested, /document: unknown field\(s\) approved/);
  });

  test('dates must be real YYYY-MM-DD dates', () => {
    const wrongFormat = caseInput('CASE-01');
    wrongFormat.application.dob = '15/04/1990';
    expect400(applicationInputSchema, wrongFormat, /YYYY-MM-DD/);
    const notReal = caseInput('CASE-01');
    notReal.application.dob = '1990-02-30';
    expect400(applicationInputSchema, notReal, /not a real calendar date/);
  });

  test('length limits: name 100, address 300, text 1000', () => {
    const longName = caseInput('CASE-01');
    longName.application.name = 'a'.repeat(101);
    expect400(applicationInputSchema, longName, /at most 100/);
    const longAddress = caseInput('CASE-01');
    longAddress.application.address = 'a'.repeat(301);
    expect400(applicationInputSchema, longAddress, /at most 300/);
    const longText = caseInput('CASE-14');
    longText.address_proof.text = 'a'.repeat(1001);
    expect400(applicationInputSchema, longText, /at most 1000/);
  });

  test('wrong types -> 400', () => {
    const input = caseInput('CASE-01');
    input.application.name = 42;
    expect400(applicationInputSchema, input, /application\.name: has the wrong type/);
  });

  test('address_proof needs name, address and date, and a known doc_type', () => {
    const noDate = caseInput('CASE-10');
    delete noDate.address_proof.date;
    expect400(applicationInputSchema, noDate, /address_proof\.date: is required/);
    const badType = caseInput('CASE-10');
    badType.address_proof.doc_type = 'LIBRARY_CARD';
    expect400(applicationInputSchema, badType, /Address proof type must be one of/);
  });

  test('file_id must be a UUID when given', () => {
    const input = caseInput('CASE-01');
    input.document.file_id = 'not-a-uuid';
    expect400(applicationInputSchema, input, /file_id/);
    input.document.file_id = '3f1c2b6e-8a4d-4e0f-9b1a-2c3d4e5f6a7b';
    expect(() => parseOrThrow(applicationInputSchema, input)).not.toThrow();
  });

  test('an unknown document doc_type passes validation (rule R5 decides)', () => {
    const input = caseInput('CASE-01');
    input.document.doc_type = 'RATION_CARD';
    expect(parseOrThrow(applicationInputSchema, input).document.doc_type).toBe('RATION_CARD');
  });
});

describe('documents resubmission schema', () => {
  test('needs a document or an address_proof', () => {
    expect400(documentsInputSchema, {}, /Send a document or an address_proof/);
  });
  test('accepts an address_proof alone', () => {
    const { address_proof } = caseInput('CASE-10');
    expect(() => parseOrThrow(documentsInputSchema, { address_proof: clone(address_proof) })).not.toThrow();
  });
});

describe('decision schema', () => {
  test('valid decision; reason defaults to empty string', () => {
    const data = parseOrThrow(decisionInputSchema, { decision: 'APPROVE', customer_message: 'Opened.' });
    expect(data).toEqual({ decision: 'APPROVE', reason: '', customer_message: 'Opened.' });
  });
  test('unknown decision -> 400', () => {
    expect400(decisionInputSchema, { decision: 'MAYBE', customer_message: 'x' }, /decision must be one of/);
  });
  test('customer_message is required', () => {
    expect400(decisionInputSchema, { decision: 'REJECT', reason: 'x' }, /customer_message: is required/);
  });
});

describe('other schemas', () => {
  test('case list status defaults to NEEDS_REVIEW and rejects unknown statuses', () => {
    expect(parseOrThrow(caseListQuerySchema, {})).toEqual({ status: 'NEEDS_REVIEW' });
    expect400(caseListQuerySchema, { status: 'DONE' }, /status must be one of/);
  });
  test('upload purpose', () => {
    expect(parseOrThrow(uploadPurposeSchema, 'ADDRESS_PROOF')).toBe('ADDRESS_PROOF');
    expect400(uploadPurposeSchema, 'SELFIE', /purpose must be one of/);
  });
});
