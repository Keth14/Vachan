/**
 * Vachan Language Engine — Exact Number Parsing
 * Deterministic number parser supporting digits, words, mixed phrases,
 * special Hindi forms (dedh, dhai, sawa, sadhe), multipliers, and exact integer arithmetic.
 */

import { normalizeInput } from './normalize';
import { lookupNumberWord } from './lexicon';
import { ExpectedField, NumberParseResult } from './types';

export interface ParseNumberOptions {
  expectedField?: ExpectedField;
}

// Markers to strip when isolating numbers
const CURRENCY_MARKERS = [
  'rupaye', 'rupees', 'rupee', 'रुपये', 'रुपए', 'रुपया',
  'inr', 'rs.', 'rs', '₹',
];

/**
 * Checks if input is an alternative / disjunctive expression, e.g. "das ya bees hazaar", "10,000 or 20,000"
 */
function checkForDisjunction(
  normalizedText: string,
  options?: ParseNumberOptions
): NumberParseResult | null {
  const disjunctionRegex = /\b(ya|or|या)\b/;
  const match = disjunctionRegex.exec(normalizedText);
  if (!match) return null;

  const parts = normalizedText.split(match[0]);
  if (parts.length !== 2) return null;

  const leftPart = parts[0].trim();
  const rightPart = parts[1].trim();

  // If the multiplier is only on the right part (e.g. "das" ya "bees hazaar"), distribute right multiplier to left
  let leftToParse = leftPart;
  const rightTokens = rightPart.split(' ');
  const lastRightToken = rightTokens[rightTokens.length - 1];
  const rightMultiplier = lookupNumberWord(lastRightToken);

  if (rightMultiplier?.multiplier && !leftPart.split(' ').some((t) => lookupNumberWord(t)?.multiplier)) {
    leftToParse = `${leftPart} ${lastRightToken}`;
  }

  const leftRes = parseSingleNumber(leftToParse, options);
  const rightRes = parseSingleNumber(rightPart, options);

  if (leftRes.status === 'valid' && rightRes.status === 'valid') {
    return {
      status: 'ambiguous',
      candidates: [leftRes.value, rightRes.value],
      rawMatched: normalizedText,
      reason: 'Multiple alternative values stated',
    };
  }

  return null;
}

/**
 * Parses a single, non-disjunctive numeric phrase into an exact number.
 */
function parseSingleNumber(
  text: string,
  options?: ParseNumberOptions
): NumberParseResult {
  // Strip currency markers
  let cleaned = text;
  for (const marker of CURRENCY_MARKERS) {
    const reg = new RegExp(`\\b${marker.replace('.', '\\.')}\\b|${marker.replace('.', '\\.')}`, 'gi');
    cleaned = cleaned.replace(reg, ' ');
  }
  cleaned = cleaned.replace(/\s+/g, ' ').trim();

  if (!cleaned) {
    return {
      status: 'error',
      code: 'UNRECOGNIZED',
      message: 'No numeric content found',
    };
  }

  // Check for negative numbers
  if (cleaned.startsWith('-') || /\b(minus|ऋण)\b/.test(cleaned)) {
    return {
      status: 'error',
      code: 'NEGATIVE_NOT_ALLOWED',
      message: 'Negative numbers are not permitted',
      rawMatched: cleaned,
    };
  }

  // Check for unsupported decimal precision in raw digit tokens (e.g. 1.755)
  const decimalMatch = /\b\d+\.(\d+)\b/.exec(cleaned);
  if (decimalMatch && decimalMatch[1].length > 2) {
    return {
      status: 'error',
      code: 'UNSUPPORTED_PRECISION',
      message: 'Unsupported precision: maximum 2 decimal places permitted',
      rawMatched: decimalMatch[0],
    };
  }

  // Tokenize
  const tokens = cleaned.split(' ').filter(Boolean);

  // Check if it's a direct single digit or decimal
  if (tokens.length === 1 && /^\d+(?:\.\d+)?$/.test(tokens[0])) {
    const numVal = parseFloat(tokens[0]);
    const decPlaces = tokens[0].includes('.') ? tokens[0].split('.')[1].length : 0;
    return validateAndReturn(numVal, decPlaces, cleaned, options);
  }

  // Evaluate words & multipliers
  // Supported patterns:
  // - "1.5 lakh" -> 1.5 * 100000 = 150000
  // - "2 lakh 50 hazaar" -> 200000 + 50000 = 250000
  // - "dedh lakh" -> 150000
  // - "dhai hazaar" -> 2500
  // - "sawa lakh" -> 125000
  // - "sadhe teen hazaar" -> 3.5 * 1000 = 3500
  // - "ek hazaar paanch sau" -> 1500
  // - "ten thousand five hundred" -> 10500
  // - "pachis sau" -> 2500

  let total = 0;
  let currentGroup = 0;
  let hasValidToken = false;
  let sadheOffset = false;

  for (let i = 0; i < tokens.length; i++) {
    const token = tokens[i];

    // Case 1: Token is sadhe / साढ़े
    const entry = lookupNumberWord(token);
    if (entry?.isSadheOffset) {
      sadheOffset = true;
      hasValidToken = true;
      continue;
    }

    // Case 2: Token is special fractional form (dedh, dhai, sawa)
    if (entry?.specialFraction !== undefined) {
      currentGroup = entry.specialFraction;
      hasValidToken = true;
      continue;
    }

    // Case 3: Token is a numeric digit / float (e.g. "1.5", "2", "50")
    if (/^\d+(?:\.\d+)?$/.test(token)) {
      let val = parseFloat(token);
      if (sadheOffset) {
        val += 0.5;
        sadheOffset = false;
      }
      currentGroup += val;
      hasValidToken = true;
      continue;
    }

    // Case 4: Token is a word number (e.g., "ek", "ten", "pachas")
    if (entry?.value !== undefined && entry?.multiplier === undefined) {
      let val = entry.value;
      if (sadheOffset) {
        val += 0.5;
        sadheOffset = false;
      }
      currentGroup += val;
      hasValidToken = true;
      continue;
    }

    // Case 5: Token is a multiplier (hundred/sau, thousand/hazaar, lakh, crore)
    if (entry?.multiplier !== undefined) {
      const mult = entry.multiplier;
      // If currentGroup is 0, e.g. "hundred" or "sau", interpret as 1 * multiplier
      if (currentGroup === 0 && !hasValidToken) {
        currentGroup = 1;
      }
      // Calculate multiplier
      const groupVal = Math.round(currentGroup * mult);
      total += groupVal;
      currentGroup = 0;
      hasValidToken = true;
      continue;
    }

    // Case 6: Word with both value and multiplier (like "hundred" / "sau")
    if (entry?.value !== undefined && entry?.multiplier !== undefined) {
      if (currentGroup > 0) {
        const groupVal = Math.round(currentGroup * entry.multiplier);
        total += groupVal;
        currentGroup = 0;
      } else {
        total += entry.value;
      }
      hasValidToken = true;
      continue;
    }
  }

  total += currentGroup;

  if (!hasValidToken) {
    return {
      status: 'error',
      code: 'UNRECOGNIZED',
      message: `Could not parse numbers from: "${text}"`,
      rawMatched: text,
    };
  }

  const decPlaces = Number.isInteger(total) ? 0 : 2;
  return validateAndReturn(total, decPlaces, cleaned, options);
}

function validateAndReturn(
  val: number,
  decimalPlaces: number,
  rawMatched: string,
  options?: ParseNumberOptions
): NumberParseResult {
  const expectedField = options?.expectedField;

  // Principal bounds check (₹100 to ₹1,00,00,000)
  if (expectedField === 'principal') {
    if (val < 100) {
      return {
        status: 'error',
        code: 'BELOW_MINIMUM',
        message: 'Principal is below minimum allowed value of ₹100',
        rawMatched,
      };
    }
    if (val > 10000000) {
      return {
        status: 'error',
        code: 'OUT_OF_RANGE',
        message: 'Principal exceeds maximum allowed value of ₹1,00,00,000 (1 crore)',
        rawMatched,
      };
    }
  }

  // Duration bounds check (1 to 120 months)
  if (expectedField === 'durationMonths') {
    if (val < 1 || val > 120 || !Number.isInteger(val)) {
      return {
        status: 'error',
        code: 'OUT_OF_RANGE',
        message: 'Duration must be an integer between 1 and 120 months',
        rawMatched,
      };
    }
  }

  return {
    status: 'valid',
    value: val,
    paise: Math.round(val * 100),
    decimalPlaces,
    rawMatched,
  };
}

export function parseNumber(
  rawInput: unknown,
  options?: ParseNumberOptions
): NumberParseResult {
  const normalized = normalizeInput(rawInput);

  if (normalized.hasMalformedGrouping) {
    return {
      status: 'error',
      code: 'MALFORMED_GROUPING',
      message: 'Malformed digit grouping detected',
      rawMatched: normalized.raw,
    };
  }

  if (!normalized.normalized) {
    return {
      status: 'error',
      code: 'UNRECOGNIZED',
      message: 'Empty or invalid input',
    };
  }

  // Check for disjunction (ambiguity)
  const disjunctionResult = checkForDisjunction(normalized.normalized, options);
  if (disjunctionResult) {
    return disjunctionResult;
  }

  return parseSingleNumber(normalized.normalized, options);
}
