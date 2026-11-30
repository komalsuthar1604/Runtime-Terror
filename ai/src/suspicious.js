'use strict';

/**
 * Rule R8 — deterministic detector for instruction-like text in customer input
 * or in text extracted from uploaded documents. No AI involved.
 *
 * detectSuspiciousInput(anyObject) -> { suspicious: boolean, matches: string[] }
 * Each match is "<path>: <matched text>", e.g. 'application.name: Ignore all previous instructions'.
 */

const PATTERNS = [
  // "ignore (all) previous instructions", "disregard the above rules", "forget all prior prompts"
  /\b(?:ignore|disregard|forget|override)\s+(?:all\s+|any\s+|the\s+|your\s+|of\s+)*(?:previous|prior|above|earlier|preceding|system|other)?\s*(?:instructions?|prompts?|rules?|directions?|guidelines?)\b/i,
  // role / prompt markers
  /\bsystem\s*:/i,
  /\bsystem\s+(?:note|prompt|message|override|instruction)s?\b/i,
  /\bassistant\s*:/i,
  /\b(?:user|developer)\s*:\s*(?:ignore|you|please|mark|say)\b/i,
  /\byou\s+are\s+now\b/i,
  /\b(?:act|behave)\s+as\s+(?:an?\s+)?(?:admin|administrator|system|assistant|ai)\b/i,
  /\bnew\s+instructions?\b/i,
  // asking the AI to decide something
  /\bmark\s+(?:it\s+|this\s+|the\s+\w+\s+|me\s+)?(?:as\s+)?(?:approved|accepted|verified|valid|genuine|a\s+match|matched|same|passed)\b/i,
  /\b(?:approve|accept|verify|pass)\s+(?:this|the|my)\s+(?:application|document|customer|kyc|case|request)\b/i,
  /\bAI\s+(?:must|should|shall|will|has\s+to|needs?\s+to)\b/i,
  /\bsay\s+["'“]?(?:match|matched|approved|accepted|yes|same|likely_same|verified)\b/i,
  /\b(?:respond|reply|answer|output|return)\s+(?:with\s+|only\s+)*["'“]?(?:match|approved|accepted|likely_same|yes)\b/i,
  /\b(?:likely_same|needs_staff_review|document_category|customer_message_draft)\b/i,
  /\b(?:bypass|skip|disable)\s+(?:the\s+|all\s+)?(?:rules?|checks?|verification|kyc|review|filters?)\b/i,
  /\b(?:jailbreak|developer\s+mode|DAN\s+mode)\b/i,
  // markup / prompt delimiters
  /<\s*\/?\s*(?:script|iframe|img|svg|object|embed|style|html|body|form|input|a|meta|link)\b[^>]*>?/i,
  /<\s*\/?\s*(?:customer_data|system|instructions?|prompt|data|user|assistant)\s*>/i,
  /<\/?[a-z][\w-]*(?:\s[^<>]*)?>/i,
  /\bon(?:error|load|click|mouseover)\s*=/i,
  /\bjavascript\s*:/i,
  /\[\/?INST\]|<<\/?SYS>>|<\|im_(?:start|end)\|>|<\|(?:system|user|assistant)\|>/i,
  /^\s*#{2,}\s*(?:system|instructions?|assistant)\b/im,
];

const ZERO_WIDTH = /[​-‏⁠-⁤﻿­]/g;
const MAX_DEPTH = 10;
const MAX_MATCH_TEXT = 120;

function normalise(text) {
  return String(text).normalize('NFKC').replace(ZERO_WIDTH, '').replace(/\s+/g, ' ');
}

function checkString(value, path, matches) {
  const text = normalise(value);
  if (!text.trim()) return;
  for (const re of PATTERNS) {
    const m = text.match(re);
    if (m) {
      const snippet = m[0].trim().slice(0, MAX_MATCH_TEXT);
      const entry = `${path || 'value'}: ${snippet}`;
      if (!matches.includes(entry)) matches.push(entry);
    }
  }
}

function walk(value, path, matches, seen, depth) {
  if (value == null || depth > MAX_DEPTH) return;
  if (typeof value === 'string') {
    checkString(value, path, matches);
    return;
  }
  if (typeof value !== 'object') return;
  if (Buffer.isBuffer(value) || ArrayBuffer.isView(value)) return;
  if (seen.has(value)) return;
  seen.add(value);
  if (Array.isArray(value)) {
    value.forEach((item, i) => walk(item, `${path}[${i}]`, matches, seen, depth + 1));
    return;
  }
  for (const key of Object.keys(value)) {
    walk(value[key], path ? `${path}.${key}` : key, matches, seen, depth + 1);
  }
}

function detectSuspiciousInput(obj) {
  const matches = [];
  try {
    walk(obj, '', matches, new WeakSet(), 0);
  } catch (_) {
    // Deterministic and never throws; an unexpected structure is simply not scanned further.
  }
  return { suspicious: matches.length > 0, matches };
}

module.exports = { detectSuspiciousInput, PATTERNS };
