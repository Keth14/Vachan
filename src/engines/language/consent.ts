/**
 * Vachan Language Engine — Strict Whole-Utterance Consent
 * Strictly implements SPEC 8.4 & Acceptance Criterion P7:
 * - Exact whole-utterance matching against approved lists
 * - No substring, fuzzy, or keyword matching
 * - Leading/trailing punctuation stripped
 * - Conservative peripheral filler stripping ('ji', 'please', 'जी', 'प्लीज')
 * - Negation strictly prioritized over affirmation
 * - Ambiguous / mixed / conflicting phrases return 'unclear'
 * - Empty string and silence return 'unclear'
 * - Any utterance longer than 8 words returns 'unclear'
 */

import { normalizeInput } from './normalize';
import { ConsentResult } from './types';

// Punctuation to strip from ends of utterance
const STRIP_PUNCTUATION_REGEX = /^[.,\/#!$%\^&\*;:{}=\-_`~()?"'‘’“”]+|[.,\/#!$%\^&\*;:{}=\-_`~()?"'‘’“”]+$/g;

// Approved affirmative exact phrases (SPEC 8.4)
const APPROVED_YES_PHRASES = new Set<string>([
  'haan',
  'ha',
  'haan ji',
  'ji haan',
  'yes',
  'yeah',
  'yes i agree',
  'i agree',
  'agree',
  'sahi hai',
  'theek hai',
  'main sahmat hoon',
  'हाँ',
  'हां',
  'हाँ जी',
  'जी हाँ',
  'ठीक है',
  'सही है',
  'मैं सहमत हूँ',
]);

// Approved negative exact phrases (SPEC 8.4)
const APPROVED_NO_PHRASES = new Set<string>([
  'nahi',
  'nahin',
  'no',
  'i do not agree',
  "i don't agree",
  'not agree',
  'galat',
  'sahi nahi hai',
  'theek nahi hai',
  'main sahmat nahi hoon',
  'नहीं',
  'गलत',
  'सही नहीं है',
  'ठीक नहीं है',
  'मैं सहमत नहीं हूँ',
]);

/**
 * Strips outer punctuation and approved peripheral filler words ('ji', 'please', 'जी', 'प्लीज')
 */
function cleanUtterance(raw: string): string {
  let s = raw.trim();

  // Strip leading/trailing punctuation repeatedly
  let prev = '';
  while (s !== prev) {
    prev = s;
    s = s.replace(STRIP_PUNCTUATION_REGEX, '').trim();
  }

  // Strip peripheral fillers if they leave a recognized base
  // e.g., "yes ji" -> "yes", "please yes" -> "yes"
  // Do NOT strip internal words (e.g. "yes please explain")
  const fillers = ['ji', 'please', 'जी', 'प्लीज'];
  for (const filler of fillers) {
    const tokens = s.split(' ');
    if (tokens.length > 1) {
      if (tokens[0] === filler && !APPROVED_YES_PHRASES.has(s) && !APPROVED_NO_PHRASES.has(s)) {
        s = tokens.slice(1).join(' ').trim();
      } else if (tokens[tokens.length - 1] === filler && !APPROVED_YES_PHRASES.has(s) && !APPROVED_NO_PHRASES.has(s)) {
        s = tokens.slice(0, -1).join(' ').trim();
      }
    }
  }

  return s;
}

export function interpretConsent(rawInput: unknown): ConsentResult {
  // Silence / non-string handling
  if (typeof rawInput !== 'string') {
    return {
      intent: 'unclear',
      normalized: '',
      wordCount: 0,
      isSilence: true,
      reason: 'Empty or non-string input (silence)',
    };
  }

  const normalized = normalizeInput(rawInput);
  const text = normalized.normalized;

  if (!text) {
    return {
      intent: 'unclear',
      normalized: '',
      wordCount: 0,
      isSilence: true,
      reason: 'Silence or whitespace-only input',
    };
  }

  const cleaned = cleanUtterance(text);
  const words = cleaned ? cleaned.split(' ') : [];
  const wordCount = words.length;

  // Rule: Any utterance longer than 8 words is unclear (SPEC 8.4)
  if (wordCount > 8) {
    return {
      intent: 'unclear',
      normalized: cleaned,
      wordCount,
      isSilence: false,
      reason: 'Utterance is longer than 8 words',
    };
  }

  // Negation always wins over affirmation (SPEC 8.4)
  // Check NO list first
  if (APPROVED_NO_PHRASES.has(cleaned)) {
    return {
      intent: 'no',
      normalized: cleaned,
      matchedPhrase: cleaned,
      wordCount,
      isSilence: false,
    };
  }

  // Check YES list
  if (APPROVED_YES_PHRASES.has(cleaned)) {
    return {
      intent: 'yes',
      normalized: cleaned,
      matchedPhrase: cleaned,
      wordCount,
      isSilence: false,
    };
  }

  // Anything else is strictly unclear
  return {
    intent: 'unclear',
    normalized: cleaned,
    wordCount,
    isSilence: false,
    reason: 'Does not match any approved affirmative or negative phrase',
  };
}
