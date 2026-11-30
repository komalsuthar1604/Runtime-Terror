'use strict';

/**
 * Thin Gemini client (@google/genai v3):
 *   ai.models.generateContent({ model, contents, config: { systemInstruction, temperature,
 *     responseMimeType, responseSchema, abortSignal } }) -> response.text
 *
 * Keys: GEMINI_API_KEY (contract name), or GEMINI_API_KEY1 / GEMINI_API_KEY2. The first available key is
 * used; the next one is tried only if a key is rejected or out of quota (HTTP 401/403/429), within the
 * same timeout.
 *
 * generateJson() never throws. It returns { ok: true, data, model_name } or { ok: false, reason }.
 * Reasons: not_configured | timeout | service_error | invalid_output.
 */

// Cheapest stable Flash-Lite model: reads images/PDFs, supports JSON schema output.
const DEFAULT_MODEL = 'gemini-3.5-flash-lite';
const KEY_VARS = ['GEMINI_API_KEY', 'GEMINI_API_KEY1', 'GEMINI_API_KEY2'];
const PLACEHOLDER_KEYS = new Set(['', 'your-gemini-api-key']);
const PLACEHOLDER_MODELS = new Set(['', 'gemini-model-name']);
const FAILOVER_STATUSES = new Set([401, 403, 429]);
const TRANSIENT_STATUSES = new Set([500, 503]);
const RETRY_DELAY_MS = 1000;

const clients = new Map();

function apiKeys() {
  const keys = [];
  for (const v of KEY_VARS) {
    const k = (process.env[v] || '').trim();
    if (!PLACEHOLDER_KEYS.has(k) && !keys.includes(k)) keys.push(k);
  }
  return keys;
}

function isConfigured() {
  return apiKeys().length > 0;
}

function modelName() {
  const m = (process.env.GEMINI_MODEL || '').trim();
  return PLACEHOLDER_MODELS.has(m) ? DEFAULT_MODEL : m;
}

function getClient(key) {
  if (!clients.has(key)) {
    const { GoogleGenAI } = require('@google/genai');
    clients.set(key, new GoogleGenAI({ apiKey: key }));
  }
  return clients.get(key);
}

function shouldFailover(err) {
  if (!err) return false;
  if (FAILOVER_STATUSES.has(err.status)) return true;
  return /RESOURCE_EXHAUSTED|quota|rate limit|API key not valid|PERMISSION_DENIED/i.test(String(err.message || ''));
}

function parseJson(text) {
  if (typeof text !== 'string' || !text.trim()) return { ok: false };
  let t = text.trim();
  // tolerate a ```json fence even though JSON mode should not produce one
  const fence = t.match(/^```(?:json)?\s*([\s\S]*?)\s*```$/i);
  if (fence) t = fence[1];
  try {
    return { ok: true, data: JSON.parse(t) };
  } catch (_) {
    return { ok: false };
  }
}

/**
 * @param {object} p
 * @param {string} p.systemInstruction
 * @param {*} p.contents            string or Content[]
 * @param {object} p.responseSchema
 * @param {number} p.timeoutMs
 * @param {(obj:object)=>{valid:boolean}} [p.validate]
 */
async function generateJson({ systemInstruction, contents, responseSchema, timeoutMs, validate }) {
  const keys = apiKeys();
  if (keys.length === 0) return { ok: false, reason: 'not_configured' };
  const model = modelName();
  const controller = new AbortController();
  let timer;
  const timeout = new Promise((resolve) => {
    timer = setTimeout(() => {
      controller.abort();
      resolve({ timedOut: true });
    }, timeoutMs);
  });

  try {
    let result;
    let retried = false;
    for (let i = 0; i < keys.length; i += 1) {
      try {
        const call = getClient(keys[i]).models.generateContent({
          model,
          contents,
          config: {
            systemInstruction,
            temperature: 0,
            responseMimeType: 'application/json',
            responseSchema,
            abortSignal: controller.signal,
          },
        });
        result = await Promise.race([call, timeout]);
        break;
      } catch (err) {
        if (controller.signal.aborted) throw err;
        if (i < keys.length - 1 && shouldFailover(err)) continue;
        if (!retried && TRANSIENT_STATUSES.has(err && err.status)) {
          // one retry with the same key after a short pause (model overloaded / temporary error)
          retried = true;
          i -= 1;
          await Promise.race([new Promise((r) => setTimeout(r, RETRY_DELAY_MS)), timeout]);
          continue;
        }
        throw err;
      }
    }
    if (result && result.timedOut) return { ok: false, reason: 'timeout' };

    const parsed = parseJson(result && result.text);
    if (!parsed.ok) return { ok: false, reason: 'invalid_output' };
    if (validate && !validate(parsed.data).valid) return { ok: false, reason: 'invalid_output' };
    return { ok: true, data: parsed.data, model_name: model };
  } catch (err) {
    if (controller.signal.aborted || (err && err.name === 'AbortError')) return { ok: false, reason: 'timeout' };
    // Do not log the request (it contains customer data) or the key; the error type is enough.
    return { ok: false, reason: 'service_error' };
  } finally {
    clearTimeout(timer);
  }
}

module.exports = { generateJson, isConfigured, modelName, parseJson, apiKeys, DEFAULT_MODEL };
