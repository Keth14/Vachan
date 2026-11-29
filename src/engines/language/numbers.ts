/**
 * Vachan Language Engine — Strict Grammatical Number Parser
 * Deterministic, exact-arithmetic parser using isolated Decimal.js.
 * - Zero skipped tokens: every token in a numeric expression must conform to grammar.
 * - Never sums unrelated adjacent numbers (e.g. "10000 20000" or "10000 not 20000" rejected).
 * - Rejects repeated or out-of-order multipliers (e.g. "lakh lakh", "hazaar hazaar").
 * - Rejects oversized numbers, malformed decimals, negative numbers, and >2 decimal places.
 * - Uses Unicode-aware disjunction splitting ("ya", "or", "या").
 */

import Decimal from 'decimal.js';
import { normalizeInput } from './normalize';
import { lookupNumberWord } from './lexicon';
import { ExpectedField, NumberParseResult } from './types';

// Isolated Decimal configuration for exact language arithmetic
const LanguageDecimal = Decimal.clone({
  precision: 50,
  rounding: Decimal.ROUND_HALF_UP,
});

const MAX_SAFE_DECIMAL = new LanguageDecimal(Number.MAX_SAFE_INTEGER);

export interface ParseNumberOptions {
  expectedField?: ExpectedField;
}

const CURRENCY_WORD_REGEX = /(?:^|(?<=[\s.,!?]))(?:rupaye|rupees|rupee|रुपये|रुपए|रुपया|inr|rs\.?)(?=[\s.,!?]|$)/gi;

function stripCurrencyMarkers(text: string): string {
  return text
    .replace(/₹/g, ' ')
    .replace(CURRENCY_WORD_REGEX, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

/**
 * Checks if input is an alternative / disjunctive expression, e.g.
 * "das ya bees hazaar", "दस या बीस हज़ार", "ten or twenty or thirty thousand", "10,000 or 20,000"
 */
function checkForDisjunction(
  cleanedText: string,
  options?: ParseNumberOptions
): NumberParseResult | null {
  const tokens = cleanedText.split(' ').filter(Boolean);
  const disjunctionWords = new Set(['ya', 'or', 'या']);

  if (!tokens.some((t) => disjunctionWords.has(t))) {
    return null;
  }

  // Split tokens into segments separated by ya/or/या
  const segments: string[][] = [];
  let current: string[] = [];
  for (const tok of tokens) {
    if (disjunctionWords.has(tok)) {
      if (current.length === 0) {
        return {
          status: 'error',
          code: 'UNRECOGNIZED',
          message: 'Malformed alternative expression',
          rawMatched: cleanedText,
        };
      }
      segments.push(current);
      current = [];
    } else {
      current.push(tok);
    }
  }
  if (current.length === 0) {
    return {
      status: 'error',
      code: 'UNRECOGNIZED',
      message: 'Trailing alternative operator without value',
      rawMatched: cleanedText,
    };
  }
  segments.push(current);

  if (segments.length < 2) {
    return null;
  }

  // If the last segment ends with a multiplier (e.g. "thousand", "hazaar", "हज़ार"),
  // distribute that multiplier to earlier segments that lack a multiplier.
  const lastSeg = segments[segments.length - 1];
  const lastTok = lastSeg[lastSeg.length - 1];
  const trailingMult = lookupNumberWord(lastTok)?.multiplier;

  const candidates: number[] = [];
  for (let i = 0; i < segments.length; i++) {
    const segTokens = [...segments[i]];
    if (
      trailingMult !== undefined &&
      i < segments.length - 1 &&
      !segTokens.some((t) => lookupNumberWord(t)?.multiplier !== undefined)
    ) {
      segTokens.push(lastTok);
    }
    const segStr = segTokens.join(' ');
    const res = parseSingleNumber(segStr, options);
    if (res.status !== 'valid') {
      return res; // Propagate error (e.g. OUT_OF_RANGE, UNRECOGNIZED, UNSUPPORTED_PRECISION)
    }
    candidates.push(res.value);
  }

  return {
    status: 'ambiguous',
    candidates,
    rawMatched: cleanedText,
    reason: 'Multiple alternative values stated',
  };
}

/**
 * Parses a single, non-disjunctive numeric phrase using strict grammar and exact Decimal arithmetic.
 */
function parseSingleNumber(
  cleaned: string,
  options?: ParseNumberOptions
): NumberParseResult {
  if (!cleaned) {
    return {
      status: 'error',
      code: 'UNRECOGNIZED',
      message: 'No numeric content found',
    };
  }

  // Check for negative numbers (including "-10000", "minus 50", etc.)
  if (
    cleaned.startsWith('-') ||
    /(?:^|\s)-/.test(cleaned) ||
    /(?:^|\s)(?:minus|ऋण)(?:\s|$)/.test(cleaned)
  ) {
    return {
      status: 'error',
      code: 'NEGATIVE_NOT_ALLOWED',
      message: 'Negative numbers are not permitted',
      rawMatched: cleaned,
    };
  }

  const tokens = cleaned.split(' ').filter(Boolean);

  // Validate any token containing a decimal point
  for (const tok of tokens) {
    if (tok.includes('.')) {
      if (!/^\d+\.\d+$/.test(tok)) {
        return {
          status: 'error',
          code: 'UNRECOGNIZED',
          message: `Malformed decimal expression: "${tok}"`,
          rawMatched: tok,
        };
      }
      const fracPart = tok.split('.')[1];
      if (fracPart.length > 2) {
        return {
          status: 'error',
          code: 'UNSUPPORTED_PRECISION',
          message: 'Unsupported precision: maximum 2 decimal places permitted',
          rawMatched: tok,
        };
      }
    }
  }

  // Single digit/decimal fast path
  if (tokens.length === 1 && /^\d+(?:\.\d+)?$/.test(tokens[0])) {
    const intPart = tokens[0].split('.')[0];
    if (intPart.length > 16) {
      return {
        status: 'error',
        code: 'OUT_OF_RANGE',
        message: 'Numeric value exceeds safe integer range',
        rawMatched: tokens[0],
      };
    }
    const dec = new LanguageDecimal(tokens[0]);
    if (!dec.isFinite() || dec.gt(MAX_SAFE_DECIMAL)) {
      return {
        status: 'error',
        code: 'OUT_OF_RANGE',
        message: 'Numeric value exceeds safe integer range',
        rawMatched: tokens[0],
      };
    }
    const decPlaces = tokens[0].includes('.') ? tokens[0].split('.')[1].length : 0;
    return validateAndReturn(dec, decPlaces, cleaned, options);
  }

  // Grammatical state machine for word & mixed-word/digit expressions
  let total = new LanguageDecimal(0);
  let lastGroupMultiplier = Infinity;
  let i = 0;

  while (i < tokens.length) {
    let coeff: InstanceType<typeof LanguageDecimal> | null = null;
    let isSpecialSadhe = false;
    let isSpecialSawa = false;

    const tok = tokens[i];
    const entry = lookupNumberWord(tok);

    // 1. Check for 'sadhe' (X + 0.5)
    if (entry?.isSadheOffset) {
      isSpecialSadhe = true;
      i++;
      if (i >= tokens.length) {
        return {
          status: 'error',
          code: 'UNRECOGNIZED',
          message: 'Incomplete "sadhe" expression',
          rawMatched: cleaned,
        };
      }
      const nextTok = tokens[i];
      const nextEntry = lookupNumberWord(nextTok);
      if (/^\d+$/.test(nextTok)) {
        coeff = new LanguageDecimal(nextTok).plus('0.5');
        i++;
      } else if (nextEntry?.value !== undefined && nextEntry.multiplier === undefined) {
        coeff = new LanguageDecimal(nextEntry.value).plus('0.5');
        i++;
      } else {
        return {
          status: 'error',
          code: 'UNRECOGNIZED',
          message: `Expected number after "sadhe", found "${nextTok}"`,
          rawMatched: cleaned,
        };
      }
    }
    // 2. Check for special fractions (dedh=1.5, dhai=2.5, sawa=1.25)
    else if (entry?.specialFraction !== undefined) {
      coeff = new LanguageDecimal(entry.specialFraction);
      if (entry.specialFraction === 1.25) {
        isSpecialSawa = true;
      }
      i++;
    }
    // 3. Check for digit/decimal token
    else if (/^\d+(?:\.\d+)?$/.test(tok)) {
      const intPart = tok.split('.')[0];
      if (intPart.length > 16) {
        return {
          status: 'error',
          code: 'OUT_OF_RANGE',
          message: 'Numeric value exceeds safe integer range',
          rawMatched: tok,
        };
      }
      coeff = new LanguageDecimal(tok);
      i++;
    }
    // 4. Check for lexicon word number (0..99)
    else if (entry?.value !== undefined && entry.multiplier === undefined) {
      let val = entry.value;
      i++;
      // Support unhyphenated English compound tens like "twenty five" (20..90 followed by 1..9)
      if (
        entry.language === 'en' &&
        val >= 20 &&
        val <= 90 &&
        val % 10 === 0 &&
        i < tokens.length
      ) {
        const unitEntry = lookupNumberWord(tokens[i]);
        if (
          unitEntry?.language === 'en' &&
          unitEntry.value !== undefined &&
          unitEntry.value >= 1 &&
          unitEntry.value <= 9 &&
          unitEntry.multiplier === undefined
        ) {
          val += unitEntry.value;
          i++;
        }
      }
      coeff = new LanguageDecimal(val);
    }
    // 5. Standalone or leading "hundred" / "sau" / "सौ" (e.g. "hundred", "hundred thousand")
    else if (i === 0 && entry?.value === 100 && entry.multiplier === 100) {
      coeff = new LanguageDecimal(1);
      // Do not increment i; let the multiplier block consume "hundred" and any following larger multiplier
    }
    // 6. Anything else (including bare multipliers without coefficient, or unrecognized words) is INVALID
    else {
      return {
        status: 'error',
        code: 'UNRECOGNIZED',
        message: `Unexpected token "${tok}" in number expression`,
        rawMatched: cleaned,
      };
    }

    // Check if followed by a multiplier
    let groupMultiplier = 1;
    if (i < tokens.length) {
      const nextEntry = lookupNumberWord(tokens[i]);
      if (nextEntry?.multiplier !== undefined) {
        groupMultiplier = nextEntry.multiplier;
        i++;

        // Support "two hundred thousand", "hundred thousand", "two hundred fifty thousand"
        if (groupMultiplier === 100 && i < tokens.length) {
          const afterHundred = lookupNumberWord(tokens[i]);
          if (afterHundred?.multiplier !== undefined && afterHundred.multiplier > 100) {
            coeff = coeff.times(100);
            groupMultiplier = afterHundred.multiplier;
            i++;
          } else {
            // Check for "<100 number> <larger multiplier>", e.g. "two hundred fifty thousand"
            const subEntry = afterHundred;
            let subVal: number | null = null;
            let subConsumed = 0;

            if (/^\d+$/.test(tokens[i]) && Number(tokens[i]) < 100) {
              subVal = Number(tokens[i]);
              subConsumed = 1;
            } else if (subEntry?.value !== undefined && subEntry.multiplier === undefined) {
              subVal = subEntry.value;
              subConsumed = 1;
              if (
                subEntry.language === 'en' &&
                subVal >= 20 &&
                subVal <= 90 &&
                subVal % 10 === 0 &&
                i + 1 < tokens.length
              ) {
                const uEntry = lookupNumberWord(tokens[i + 1]);
                if (uEntry?.language === 'en' && uEntry.value !== undefined && uEntry.value >= 1 && uEntry.value <= 9) {
                  subVal += uEntry.value;
                  subConsumed = 2;
                }
              }
            }

            if (subVal !== null && i + subConsumed < tokens.length) {
              const afterSub = lookupNumberWord(tokens[i + subConsumed]);
              if (afterSub?.multiplier !== undefined && afterSub.multiplier > 100) {
                coeff = coeff.times(100).plus(subVal);
                groupMultiplier = afterSub.multiplier;
                i += subConsumed + 1;
              }
            }
          }
        }
      }
    }

    // sawa and sadhe must precede a multiplier in currency/large numbers
    if ((isSpecialSawa || isSpecialSadhe) && groupMultiplier === 1) {
      // Allow standalone if needed? SPEC 8.1: "sawa = 1.25 (before a multiplier), sadhe X = X + 0.5 (before a multiplier)"
      return {
        status: 'error',
        code: 'UNRECOGNIZED',
        message: 'Fractional modifier must precede a multiplier (e.g. sawa lakh, sadhe teen hazaar)',
        rawMatched: cleaned,
      };
    }

    // Enforce strictly decreasing multipliers across additive groups (prevents "10000 20000", "lakh lakh", etc.)
    if (groupMultiplier >= lastGroupMultiplier) {
      return {
        status: 'error',
        code: 'UNRECOGNIZED',
        message: 'Invalid multiplier order or adjacent unrelated numbers',
        rawMatched: cleaned,
      };
    }

    lastGroupMultiplier = groupMultiplier;
    const groupValue = coeff.times(groupMultiplier);
    total = total.plus(groupValue);
  }

  if (!total.isFinite() || total.gt(MAX_SAFE_DECIMAL)) {
    return {
      status: 'error',
      code: 'OUT_OF_RANGE',
      message: 'Numeric value exceeds safe integer range',
      rawMatched: cleaned,
    };
  }

  const decPlaces = total.decimalPlaces();
  if (decPlaces > 2) {
    return {
      status: 'error',
      code: 'UNSUPPORTED_PRECISION',
      message: 'Unsupported precision: maximum 2 decimal places permitted',
      rawMatched: cleaned,
    };
  }

  return validateAndReturn(total, decPlaces, cleaned, options);
}

function validateAndReturn(
  valDec: InstanceType<typeof LanguageDecimal>,
  decimalPlaces: number,
  rawMatched: string,
  options?: ParseNumberOptions
): NumberParseResult {
  const expectedField = options?.expectedField;
  const val = valDec.toNumber();

  // Principal bounds check (₹100 to ₹1,00,00,000)
  if (expectedField === 'principal') {
    if (valDec.lt(100)) {
      return {
        status: 'error',
        code: 'BELOW_MINIMUM',
        message: 'Principal is below minimum allowed value of ₹100',
        rawMatched,
      };
    }
    if (valDec.gt(10000000)) {
      return {
        status: 'error',
        code: 'OUT_OF_RANGE',
        message: 'Principal exceeds maximum allowed value of ₹1,00,00,000 (1 crore)',
        rawMatched,
      };
    }
  }

  // Duration bounds check (1 to 120 whole months)
  if (expectedField === 'durationMonths') {
    if (valDec.lt(1) || valDec.gt(120) || !valDec.isInteger()) {
      return {
        status: 'error',
        code: 'OUT_OF_RANGE',
        message: 'Duration must be an integer between 1 and 120 months',
        rawMatched,
      };
    }
  }

  const paiseDec = valDec.times(100).round();
  const paise = paiseDec.lte(MAX_SAFE_DECIMAL) ? paiseDec.toNumber() : undefined;

  return {
    status: 'valid',
    value: val,
    paise,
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

  const cleaned = stripCurrencyMarkers(normalized.normalized);
  if (!cleaned) {
    return {
      status: 'error',
      code: 'UNRECOGNIZED',
      message: 'No numeric content found',
    };
  }

  // Check for disjunction (ambiguity)
  const disjunctionResult = checkForDisjunction(cleaned, options);
  if (disjunctionResult) {
    return disjunctionResult;
  }

  return parseSingleNumber(cleaned, options);
}
