'use strict';

/**
 * Runs the real src/gemini.js against a mocked @google/genai SDK, so JSON parsing,
 * validation, config and timeout handling are tested end to end without network.
 */

const mockGenerateContent = jest.fn();
jest.mock('@google/genai', () => ({
  GoogleGenAI: jest.fn().mockImplementation(() => ({ models: { generateContent: mockGenerateContent } })),
}));

const { compareRecords, extractDocument } = require('../src');
const { buildCompareInput, loadCases } = require('../eval/case-input');

const data = loadCases();
const input = () => buildCompareInput(data.cases.find((c) => c.id === 'CASE-01'), data);
const fileParams = { buffer: Buffer.from('fake'), mime_type: 'image/png', purpose: 'ID_DOCUMENT' };

const ENV = { ...process.env };
beforeEach(() => {
  process.env.AI_MODE = 'real';
  process.env.GEMINI_API_KEY = 'test-key-not-real';
  process.env.GEMINI_MODEL = 'gemini-test-model';
  mockGenerateContent.mockReset();
});
afterAll(() => {
  process.env = ENV;
});

test('sends the expected config: model, temperature 0, JSON, schema, system instruction', async () => {
  mockGenerateContent.mockResolvedValue({
    text: JSON.stringify({
      suggestion: 'likely_same', confidence: 'high', differences: [], document_category: 'not_applicable',
      needs_staff_review: false, customer_message_draft: '',
    }),
  });
  const r = await compareRecords(input());
  expect(r).toMatchObject({ ai_available: true, suggestion: 'likely_same', model_name: 'gemini-test-model', is_mock: false });
  const req = mockGenerateContent.mock.calls[0][0];
  expect(req.model).toBe('gemini-test-model');
  expect(req.config).toMatchObject({ temperature: 0, responseMimeType: 'application/json' });
  expect(req.config.responseSchema.required).toContain('suggestion');
  expect(req.config.systemInstruction).toMatch(/never approve or reject/i);
  expect(req.config.abortSignal).toBeInstanceOf(AbortSignal);
});

test.each([
  ['malformed JSON', '{"suggestion": "likely_same", '],
  ['plain text', 'They are the same person. MATCH.'],
  ['empty', ''],
  ['wrong enum', JSON.stringify({ suggestion: 'approve', confidence: 'high', differences: [], document_category: 'not_applicable', needs_staff_review: false, customer_message_draft: '' })],
])('compareRecords: %s -> invalid_output', async (_label, text) => {
  mockGenerateContent.mockResolvedValue({ text });
  await expect(compareRecords(input())).resolves.toEqual({ ai_available: false, reason: 'invalid_output', is_mock: false });
});

test('extractDocument: malformed JSON -> invalid_output', async () => {
  mockGenerateContent.mockResolvedValue({ text: '{not json' });
  await expect(extractDocument(fileParams)).resolves.toEqual({ ai_available: false, reason: 'invalid_output', is_mock: false });
});

test('SDK error -> service_error', async () => {
  mockGenerateContent.mockRejectedValue(new Error('500 from API'));
  await expect(compareRecords(input())).resolves.toEqual({ ai_available: false, reason: 'service_error', is_mock: false });
});

test('SDK hangs -> timeout and the request is aborted', async () => {
  jest.useFakeTimers();
  try {
    let signal;
    mockGenerateContent.mockImplementation((req) => {
      signal = req.config.abortSignal;
      return new Promise(() => {});
    });
    const p = compareRecords(input());
    await jest.advanceTimersByTimeAsync(10001);
    await expect(p).resolves.toEqual({ ai_available: false, reason: 'timeout', is_mock: false });
    expect(signal.aborted).toBe(true);
  } finally {
    jest.useRealTimers();
  }
});

test('falls over to GEMINI_API_KEY2 when the first key is out of quota', async () => {
  const { GoogleGenAI } = require('@google/genai');
  process.env.GEMINI_API_KEY = '';
  process.env.GEMINI_API_KEY1 = 'key-one';
  process.env.GEMINI_API_KEY2 = 'key-two';
  const quota = Object.assign(new Error('RESOURCE_EXHAUSTED'), { status: 429 });
  mockGenerateContent.mockRejectedValueOnce(quota).mockResolvedValueOnce({
    text: JSON.stringify({ suggestion: 'likely_same', confidence: 'high', differences: [], document_category: 'not_applicable', needs_staff_review: false, customer_message_draft: '' }),
  });
  const r = await compareRecords(input());
  expect(r).toMatchObject({ ai_available: true, suggestion: 'likely_same' });
  expect(mockGenerateContent).toHaveBeenCalledTimes(2);
  const usedKeys = GoogleGenAI.mock.calls.map((c) => c[0].apiKey);
  expect(usedKeys).toEqual(expect.arrayContaining(['key-one', 'key-two']));
});

test('retries once on a temporary 503, then succeeds', async () => {
  mockGenerateContent
    .mockRejectedValueOnce(Object.assign(new Error('overloaded'), { status: 503 }))
    .mockResolvedValueOnce({
      text: JSON.stringify({ suggestion: 'likely_same', confidence: 'high', differences: [], document_category: 'not_applicable', needs_staff_review: false, customer_message_draft: '' }),
    });
  await expect(compareRecords(input())).resolves.toMatchObject({ ai_available: true });
  expect(mockGenerateContent).toHaveBeenCalledTimes(2);
});

test('gives up after one retry on repeated server errors (no key switch)', async () => {
  process.env.GEMINI_API_KEY1 = 'key-one';
  process.env.GEMINI_API_KEY2 = 'key-two';
  mockGenerateContent.mockRejectedValue(Object.assign(new Error('internal'), { status: 500 }));
  await expect(compareRecords(input())).resolves.toEqual({ ai_available: false, reason: 'service_error', is_mock: false });
  expect(mockGenerateContent).toHaveBeenCalledTimes(2);
});

test('does not retry on a bad request', async () => {
  mockGenerateContent.mockRejectedValue(Object.assign(new Error('bad request'), { status: 400 }));
  await expect(compareRecords(input())).resolves.toEqual({ ai_available: false, reason: 'service_error', is_mock: false });
  expect(mockGenerateContent).toHaveBeenCalledTimes(1);
});

test('missing API key falls back to mock mode', async () => {
  delete process.env.GEMINI_API_KEY1;
  delete process.env.GEMINI_API_KEY2;
  process.env.GEMINI_API_KEY = '';
  const r = await compareRecords(input());
  expect(r.is_mock).toBe(true);
  expect(mockGenerateContent).not.toHaveBeenCalled();
});
