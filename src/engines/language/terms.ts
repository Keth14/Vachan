/**
 * Vachan Language Engine — Semantic Term Classification & Extraction
 * Strictly implements SPEC 8.2, 8.3 & Acceptance Criteria P1, P3, P4, P5, P6:
 * - Distinguishes money, rate, period, method, and duration
 * - Identifies missing rate periods explicitly
 * - Never treats money words alone as a percentage rate
 * - Refuses unsupported duration units (days, weeks, calendar dates) without converting
 * - Operates context-aware when caller supplies expectedField
 */

import { normalizeInput } from './normalize';
import { parseNumber } from './numbers';
import {
  ExpectedField,
  ExtractedTerms,
} from './types';

export interface ExtractTermsOptions {
  expectedField?: ExpectedField;
}

// Helper to match phrase with flexible boundaries (compatible with Devanagari & Latin)
function matchPhrase(text: string, phrase: string): boolean {
  const esc = phrase.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const reg = new RegExp(`(?:^|[\\s.,!?])${esc}(?:[\\s.,!?]|$)`, 'i');
  return reg.test(text);
}

const ZERO_INTEREST_PATTERNS = [
  'zero interest',
  'byaj nahi',
  'bina byaj',
  'बिना ब्याज',
  '0%',
];

const METHOD_SIMPLE_PATTERNS = [
  'simple interest',
  'sadha byaj',
  'साधारण ब्याज',
  'simple',
];

const METHOD_COMPOUND_PATTERNS = [
  'compound',
  'byaj pe byaj',
  'चक्रवृद्धि',
  'compounded',
];

const RATE_PERIOD_MONTH_PATTERNS = [
  'har mahine',
  'monthly',
  'per month',
  'mahine',
  'महीने',
  'प्रति माह',
];

const RATE_PERIOD_YEAR_PATTERNS = [
  'saalana',
  'सालाना',
  'yearly',
  'per year',
  'per annum',
  'har saal',
  'हर साल',
];

const UNSUPPORTED_DAYS_REGEX = /(?:^|[\s.,!?])(\d+|[a-z\u0900-\u097F]+)\s*(?:days|din|दिन)(?:[\s.,!?]|$)/i;
const UNSUPPORTED_WEEKS_REGEX = /(?:^|[\s.,!?])(\d+|[a-z\u0900-\u097F]+)\s*(?:weeks|hafte|हफ़्ते|हफ्ते)(?:[\s.,!?]|$)/i;
const UNSUPPORTED_CALENDAR_REGEX = /(?:^|[\s.,!?])(january|february|march|april|may|june|july|august|september|october|november|december|जनवरी|फ़रवरी|फरवरी|मार्च|अप्रैल|मई|जून|जुलाई|अगस्त|सितंबर|अक्टूबर|नवंबर|दिसंबर)\s*(?:mein|में)?(?:[\s.,!?]|$)/i;

export function extractTerms(
  rawInput: unknown,
  options?: ExtractTermsOptions
): ExtractedTerms {
  const normalized = normalizeInput(rawInput);
  const text = normalized.normalized;

  const result: ExtractedTerms = {
    unclassifiedNumbers: [],
    ambiguities: [],
    unsupportedUnits: [],
    errors: [],
  };

  if (!text) {
    return result;
  }

  // 1. Check for unsupported duration units (Acceptance P5)
  const daysMatch = UNSUPPORTED_DAYS_REGEX.exec(text);
  if (daysMatch) {
    result.unsupportedUnits.push({
      unit: 'days',
      raw: daysMatch[0].trim(),
    });
  }

  const weeksMatch = UNSUPPORTED_WEEKS_REGEX.exec(text);
  if (weeksMatch) {
    result.unsupportedUnits.push({
      unit: 'weeks',
      raw: weeksMatch[0].trim(),
    });
  }

  const calMatch = UNSUPPORTED_CALENDAR_REGEX.exec(text);
  if (calMatch) {
    result.unsupportedUnits.push({
      unit: 'calendar_date',
      raw: calMatch[0].trim(),
    });
  }

  // 2. Check for explicit Zero Interest
  if (ZERO_INTEREST_PATTERNS.some((p) => matchPhrase(text, p))) {
    result.rateBps = 0;
    result.ratePeriod = 'none';
    result.method = 'none';
  }

  // 3. Rate extraction
  if (result.rateBps === undefined) {
    extractRate(text, result, options);
  }

  // 4. Rate Method extraction
  if (result.method === undefined) {
    if (METHOD_SIMPLE_PATTERNS.some((p) => matchPhrase(text, p))) {
      result.method = 'simple';
    } else if (METHOD_COMPOUND_PATTERNS.some((p) => matchPhrase(text, p))) {
      result.method = 'compound_monthly';
    } else if (options?.expectedField === 'method') {
      if (text.includes('simple') || text.includes('sadha')) {
        result.method = 'simple';
      } else if (text.includes('compound') || text.includes('byaj')) {
        result.method = 'compound_monthly';
      }
    }
  }

  // 5. Duration extraction (months and years only)
  extractDuration(text, result);

  // 6. Money / Principal extraction
  extractMoney(text, result);

  // 7. Context fallback for bare numbers when expectedField is provided
  if (options?.expectedField) {
    applyContextFallback(text, result, options.expectedField);
  } else {
    // If no expected field and no terms extracted, check if it's a bare number
    if (
      result.principalPaise === undefined &&
      result.rateBps === undefined &&
      result.durationMonths === undefined &&
      result.unsupportedUnits.length === 0
    ) {
      const numRes = parseNumber(text);
      if (numRes.status === 'valid') {
        result.unclassifiedNumbers.push({
          value: numRes.value,
          raw: text,
        });
      }
    }
  }

  return result;
}

function extractRate(
  text: string,
  result: ExtractedTerms,
  options?: ExtractTermsOptions
): void {
  // Check for "X rupees per month" without "per hundred" -> NOT A RATE (P4)
  if (/(?:^|[\s.,!?])\d+\s+rupees\s+(?:per\s+month|har\s+mahine)(?:[\s.,!?]|$)/i.test(text)) {
    return;
  }

  let rateNumberStr: string | null = null;

  // Match percent: e.g. "3%", "1.75%", "2 percent", "dedh percent", "pratishat"
  const percentRegex = /(?:^|[\s.,!?])((?:[0-9]+(?:\.[0-9]+)?|[a-z\u0900-\u097F]+(?:\s+[a-z\u0900-\u097F]+)?))\s*(?:%|percent\b|pratishat\b|प्रतिशत)/i;
  const percentMatch = percentRegex.exec(text);

  if (percentMatch) {
    rateNumberStr = percentMatch[1].trim();
  } else {
    // Match saikda / per hundred: e.g. "do rupaye saikda", "dedh rupaye saikda", "5 rupaye per hundred"
    const saikdaRegex = /(?:^|[\s.,!?])((?:[0-9]+(?:\.[0-9]+)?|[a-z\u0900-\u097F]+(?:\s+[a-z\u0900-\u097F]+)?))\s*(?:rupaye|rupees|रुपये)?\s*(?:saikda|sainkda|sekda|सैकड़ा|per hundred|sau pe|सौ पे)/i;
    const saikdaMatch = saikdaRegex.exec(text);
    if (saikdaMatch) {
      rateNumberStr = saikdaMatch[1].trim();
    }
  }

  // If expectedField is rate and text is just a number
  if (!rateNumberStr && options?.expectedField === 'rate') {
    rateNumberStr = text;
  }

  if (rateNumberStr) {
    const numRes = parseNumber(rateNumberStr);
    if (numRes.status === 'valid') {
      if (numRes.decimalPlaces > 2) {
        result.errors.push({
          code: 'UNSUPPORTED_PRECISION',
          message: 'Unsupported precision: maximum 2 decimal places permitted for rate',
          field: 'rate',
        });
        return;
      }

      // Convert percentage rate to basis points: 2% -> 200 bps, 1.75% -> 175 bps
      const bps = Math.round(numRes.value * 100);

      if (bps > 10000) {
        result.errors.push({
          code: 'OUT_OF_RANGE',
          message: 'Rate exceeds maximum allowed rate of 100% (10000 bps)',
          field: 'rate',
        });
        return;
      }

      result.rateBps = bps;

      // Extract Rate Period
      if (RATE_PERIOD_MONTH_PATTERNS.some((p) => matchPhrase(text, p))) {
        result.ratePeriod = 'month';
      } else if (RATE_PERIOD_YEAR_PATTERNS.some((p) => matchPhrase(text, p))) {
        result.ratePeriod = 'year';
      } else {
        // Explicitly set to missing (Acceptance Criterion P3)
        result.ratePeriod = 'missing';
      }
    } else if (numRes.status === 'error') {
      result.errors.push({
        code: numRes.code,
        message: numRes.message,
        field: 'rate',
      });
    }
  } else if (options?.expectedField === 'ratePeriod') {
    if (RATE_PERIOD_MONTH_PATTERNS.some((p) => matchPhrase(text, p))) {
      result.ratePeriod = 'month';
    } else if (RATE_PERIOD_YEAR_PATTERNS.some((p) => matchPhrase(text, p))) {
      result.ratePeriod = 'year';
    }
  }
}

function extractDuration(
  text: string,
  result: ExtractedTerms
): void {
  // Check for combined year + month, e.g. "ek saal chhe mahine"
  const comboYearMonthRegex = /(?:^|[\s.,!?])([a-z\u0900-\u097F]+|\d+)\s*(?:saal|year|साल|वर्ष)\s+([a-z\u0900-\u097F]+|\d+)\s*(?:mahina|mahine|month|months|महीने|महीना)(?:[\s.,!?]|$)/i;
  const comboMatch = comboYearMonthRegex.exec(text);
  if (comboMatch) {
    const yearPart = parseNumber(comboMatch[1]);
    const monthPart = parseNumber(comboMatch[2]);
    if (yearPart.status === 'valid' && monthPart.status === 'valid') {
      const totalMonths = Math.round(yearPart.value * 12 + monthPart.value);
      if (totalMonths >= 1 && totalMonths <= 120) {
        result.durationMonths = totalMonths;
        return;
      }
    }
  }

  // Months pattern
  // Scan all occurrences of months words, skipping occurrences preceded by "per", "har", "प्रति"
  const monthTokenRegex = /(?:^|[\s.,!?])(?:(for)\s+)?([a-z\u0900-\u097F]+|\d+)\s+(months?|mahina|mahine|महीने|महीना)(?:[\s.,!?]|$)/gi;
  let mMatch: RegExpExecArray | null;

  while ((mMatch = monthTokenRegex.exec(text)) !== null) {
    const token = mMatch[2].trim().toLowerCase();
    // Skip if it is a rate period indicator like "per month" or "har mahine"
    if (token === 'per' || token === 'har' || token === 'प्रति' || token === 'prati') {
      continue;
    }
    const parsed = parseNumber(token);
    if (parsed.status === 'valid' && Number.isInteger(parsed.value)) {
      if (parsed.value >= 1 && parsed.value <= 120) {
        result.durationMonths = parsed.value;
        return;
      }
    }
  }

  // Years pattern
  const yearsRegex = /(?:^|[\s.,!?])([a-z\u0900-\u097F]+|\d+(?:\.\d+)?)\s*(?:saal|years?|साल|वर्ष)(?:[\s.,!?]|$)/i;
  const matchYears = yearsRegex.exec(text);

  if (matchYears) {
    const token = matchYears[1].trim().toLowerCase();
    if (token !== 'har' && token !== 'per' && token !== 'प्रति') {
      const parsed = parseNumber(token);
      if (parsed.status === 'valid') {
        const months = Math.round(parsed.value * 12);
        if (months >= 1 && months <= 120) {
          result.durationMonths = months;
          return;
        }
      }
    }
  }
}

function extractMoney(
  text: string,
  result: ExtractedTerms
): void {
  // Clean surrounding punctuation helper
  const cleanNumStr = (s: string) => s.replace(/^[^0-9a-z\u0900-\u097F]+|[^0-9a-z\u0900-\u097F]+$/gi, '').trim();

  // Pattern 1: Symbol prefix e.g. ₹10000, ₹₹₹₹ 50,000, Rs. 1,00,000, inr 50000
  const prefixRegex = /(?:[₹]+|rs\.?|inr)\s*([0-9\s,a-z\u0900-\u097F]+?)(?:(?=[.,;!?\s]+(?:percent|%|saikda|per|for|simple|compound|byaj|saal|mahine|months?)|[.,;!?\s]{2,})|$)/i;
  const prefixMatch = prefixRegex.exec(text);

  if (prefixMatch) {
    const moneyStr = cleanNumStr(prefixMatch[1]);
    const parsed = parseNumber(moneyStr);
    if (parsed.status === 'valid') {
      result.principalPaise = parsed.paise;
      return;
    }
  }

  // Pattern 2: Suffix e.g. "50 hazaar rupaye", "das hazaar rupaye", "5 rupees"
  const suffixRegex = /([0-9\s,a-z\u0900-\u097F]+?)\s*(?:rupaye|rupees|rupee|रुपये|रुपए|रुपया)(?:[\s.,!?]|$)/i;
  const suffixMatch = suffixRegex.exec(text);

  if (suffixMatch) {
    const moneyStr = cleanNumStr(suffixMatch[1]);
    const parsed = parseNumber(moneyStr);
    if (parsed.status === 'valid') {
      result.principalPaise = parsed.paise;
      return;
    }
  }
}

function applyContextFallback(
  text: string,
  result: ExtractedTerms,
  expectedField: ExpectedField
): void {
  if (expectedField === 'principal' && result.principalPaise === undefined) {
    const parsed = parseNumber(text, { expectedField: 'principal' });
    if (parsed.status === 'valid') {
      result.principalPaise = parsed.paise;
    } else if (parsed.status === 'error') {
      result.errors.push({
        code: parsed.code,
        message: parsed.message,
        field: 'principal',
      });
    }
  } else if (expectedField === 'durationMonths' && result.durationMonths === undefined) {
    const parsed = parseNumber(text, { expectedField: 'durationMonths' });
    if (parsed.status === 'valid' && Number.isInteger(parsed.value)) {
      result.durationMonths = parsed.value;
    } else if (parsed.status === 'error') {
      result.errors.push({
        code: parsed.code,
        message: parsed.message,
        field: 'durationMonths',
      });
    }
  }
}
