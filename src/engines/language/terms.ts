/**
 * Vachan Language Engine — Semantic Term Classification & Extraction
 * Strictly implements SPEC 8.2, 8.3 & Acceptance Criteria P1, P3, P4, P5, P6:
 * - Span-based extraction: rate, duration, and money spans do not cross-contaminate.
 * - All-candidate detection: never uses first-match-wins; surfaces conflicting candidates as ambiguities.
 * - Strict principal bounds [₹100, ₹1,00,00,000] enforced on every extraction path.
 * - Distinguishes principal from interest charges and repayment amounts.
 * - Exact Decimal arithmetic for year-to-month conversions; never rounds fractional months.
 * - Context fallback never overrides ambiguity, unsupported units, malformed grouping, or errors.
 */

import Decimal from 'decimal.js';
import { normalizeInput } from './normalize';
import { parseNumber } from './numbers';
import {
  ExpectedField,
  ExtractedTerms,
  RateMethod,
} from './types';

const TermsDecimal = Decimal.clone({
  precision: 50,
  rounding: Decimal.ROUND_HALF_UP,
});

export interface ExtractTermsOptions {
  expectedField?: ExpectedField;
}

interface Span {
  start: number;
  end: number;
}

function isOverlapping(span: Span, consumed: Span[]): boolean {
  return consumed.some((c) => span.start < c.end && span.end > c.start);
}

// Unicode-aware phrase matching (supports Devanagari, Latin, symbols)
const BOUNDARY_START = '(?:^|[\\s.,!?;:()"\'‘’“”])';
const BOUNDARY_END = '(?=[\\s.,!?;:()"\'‘’“”]|$)';

function findAllPhraseMatches(text: string, phrase: string): Span[] {
  const esc = phrase.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const reg = new RegExp(`${BOUNDARY_START}(${esc})${BOUNDARY_END}`, 'gi');
  const spans: Span[] = [];
  let m: RegExpExecArray | null;
  while ((m = reg.exec(text)) !== null) {
    const matchStart = m.index + (m[0].length - m[1].length);
    spans.push({ start: matchStart, end: matchStart + m[1].length });
  }
  return spans;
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
  'compound monthly',
  'byaj pe byaj',
  'चक्रवृद्धि',
  'compounded',
  'compound',
];

const RATE_PERIOD_MONTH_PATTERNS = [
  'har mahine',
  'monthly',
  'per month',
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

const UNSUPPORTED_DAYS_REGEX = new RegExp(
  `${BOUNDARY_START}((?:\\d+|[a-z\\u0900-\\u097F]+)\\s*(?:days|din|दिन))${BOUNDARY_END}`,
  'gi'
);
const UNSUPPORTED_WEEKS_REGEX = new RegExp(
  `${BOUNDARY_START}((?:\\d+|[a-z\\u0900-\\u097F]+)\\s*(?:weeks|hafte|हफ़्ते|हफ्ते))${BOUNDARY_END}`,
  'gi'
);
const UNSUPPORTED_CALENDAR_REGEX = new RegExp(
  `${BOUNDARY_START}((?:january|february|march|april|may|june|july|august|september|october|november|december|जनवरी|फ़रवरी|फरवरी|मार्च|अप्रैल|मई|जून|जुलाई|अगस्त|सितंबर|अक्टूबर|नवंबर|दिसंबर)(?:\\s+(?:mein|में))?)${BOUNDARY_END}`,
  'gi'
);

export function extractTerms(
  rawInput: unknown,
  options?: ExtractTermsOptions
): ExtractedTerms {
  const normalized = normalizeInput(rawInput);

  const result: ExtractedTerms = {
    unclassifiedNumbers: [],
    ambiguities: [],
    unsupportedUnits: [],
    errors: [],
  };

  if (normalized.hasMalformedGrouping) {
    result.errors.push({
      code: 'MALFORMED_GROUPING',
      message: 'Malformed digit grouping detected',
    });
    return result;
  }

  const text = normalized.normalized;
  if (!text) {
    return result;
  }

  const consumedSpans: Span[] = [];

  // 1. Detect ALL unsupported duration units (days, weeks, calendar dates)
  detectUnsupportedUnits(text, result, consumedSpans);

  // 2. Detect ALL Duration spans FIRST (so "six mahine" is owned by duration, not ratePeriod)
  const durationCandidates: number[] = [];
  detectDurations(text, result, consumedSpans, durationCandidates);

  // 3. Detect ALL Rate & Rate-Period spans (consuming saikda/rupaye inside rate spans!)
  const rateCandidates: number[] = [];
  let hasZeroInterest = false;
  detectRates(text, result, consumedSpans, rateCandidates, (isZero) => {
    hasZeroInterest = isZero;
  });

  // 4. Detect ALL Interest Method candidates
  const methodCandidates = new Set<RateMethod>();
  if (hasZeroInterest && rateCandidates.length === 1 && rateCandidates[0] === 0) {
    methodCandidates.add('none');
  }
  for (const p of METHOD_SIMPLE_PATTERNS) {
    if (findAllPhraseMatches(text, p).length > 0) {
      methodCandidates.add('simple');
    }
  }
  for (const p of METHOD_COMPOUND_PATTERNS) {
    if (findAllPhraseMatches(text, p).length > 0) {
      methodCandidates.add('compound_monthly');
    }
  }

  if (methodCandidates.size > 1) {
    result.ambiguities.push({
      field: 'method',
      candidates: Array.from(methodCandidates),
      reason: 'Multiple conflicting interest calculation methods stated',
    });
    result.method = undefined;
  } else if (methodCandidates.size === 1 && !(hasZeroInterest && rateCandidates.length > 1)) {
    result.method = Array.from(methodCandidates)[0];
  }

  // 5. Resolve Duration candidates
  const uniqueDurations = Array.from(new Set(durationCandidates));
  if (uniqueDurations.length > 1) {
    result.ambiguities.push({
      field: 'durationMonths',
      candidates: uniqueDurations,
      reason: 'Multiple conflicting durations stated',
    });
    result.durationMonths = undefined;
  } else if (
    uniqueDurations.length === 1 &&
    result.unsupportedUnits.length === 0 &&
    !result.errors.some((e) => e.field === 'durationMonths')
  ) {
    result.durationMonths = uniqueDurations[0];
  }

  // 6. Detect ALL Money / Principal candidates on remaining unconsumed spans
  detectMoney(text, result, consumedSpans);

  // 7. Context fallback (ONLY if no ambiguity, no unsupported units, and no errors)
  const hasBlockingIssues =
    result.ambiguities.length > 0 ||
    result.unsupportedUnits.length > 0 ||
    result.errors.length > 0;

  if (options?.expectedField && !hasBlockingIssues) {
    applyContextFallback(text, result, options.expectedField);
  } else if (!options?.expectedField && !hasBlockingIssues) {
    // If no expected field and nothing was extracted, check for bare unclassified numbers
    if (
      result.principalPaise === undefined &&
      result.rateBps === undefined &&
      result.durationMonths === undefined &&
      consumedSpans.length === 0
    ) {
      const numRes = parseNumber(text);
      if (numRes.status === 'valid') {
        result.unclassifiedNumbers.push({
          value: numRes.value,
          raw: text,
        });
      } else if (numRes.status === 'ambiguous') {
        result.ambiguities.push({
          field: 'unclassified',
          candidates: numRes.candidates,
          reason: numRes.reason,
        });
      }
    }
  }

  return result;
}

function detectUnsupportedUnits(
  text: string,
  result: ExtractedTerms,
  consumedSpans: Span[]
): void {
  let m: RegExpExecArray | null;

  UNSUPPORTED_DAYS_REGEX.lastIndex = 0;
  while ((m = UNSUPPORTED_DAYS_REGEX.exec(text)) !== null) {
    const start = m.index + (m[0].length - m[1].length);
    consumedSpans.push({ start, end: start + m[1].length });
    result.unsupportedUnits.push({ unit: 'days', raw: m[1].trim() });
  }

  UNSUPPORTED_WEEKS_REGEX.lastIndex = 0;
  while ((m = UNSUPPORTED_WEEKS_REGEX.exec(text)) !== null) {
    const start = m.index + (m[0].length - m[1].length);
    consumedSpans.push({ start, end: start + m[1].length });
    result.unsupportedUnits.push({ unit: 'weeks', raw: m[1].trim() });
  }

  UNSUPPORTED_CALENDAR_REGEX.lastIndex = 0;
  while ((m = UNSUPPORTED_CALENDAR_REGEX.exec(text)) !== null) {
    const start = m.index + (m[0].length - m[1].length);
    consumedSpans.push({ start, end: start + m[1].length });
    result.unsupportedUnits.push({ unit: 'calendar_date', raw: m[1].trim() });
  }
}

function detectDurations(
  text: string,
  result: ExtractedTerms,
  consumedSpans: Span[],
  durationCandidates: number[]
): void {
  // 1. Combined year + month: "ek saal chhe mahine"
  const comboRegex = new RegExp(
    `${BOUNDARY_START}(([a-z\\u0900-\\u097F]+|\\d+)\\s*(?:saal|year|साल|वर्ष)\\s+([a-z\\u0900-\\u097F]+|\\d+)\\s*(?:mahina|mahine|month|months|महीने|महीना))${BOUNDARY_END}`,
    'gi'
  );
  let m: RegExpExecArray | null;
  while ((m = comboRegex.exec(text)) !== null) {
    const start = m.index + (m[0].length - m[1].length);
    const span = { start, end: start + m[1].length };
    if (isOverlapping(span, consumedSpans)) continue;

    const yearPart = parseNumber(m[2]);
    const monthPart = parseNumber(m[3]);
    if (yearPart.status === 'valid' && monthPart.status === 'valid') {
      const monthsDec = new TermsDecimal(yearPart.value).times(12).plus(monthPart.value);
      if (!monthsDec.isInteger()) {
        result.errors.push({
          code: 'UNSUPPORTED_PRECISION',
          message: 'Fractional months are not supported',
          field: 'durationMonths',
        });
      } else if (monthsDec.lt(1) || monthsDec.gt(120)) {
        result.errors.push({
          code: 'OUT_OF_RANGE',
          message: 'Duration must be between 1 and 120 months',
          field: 'durationMonths',
        });
      } else {
        consumedSpans.push(span);
        durationCandidates.push(monthsDec.toNumber());
      }
    }
  }

  // 2. Months phrases: "(for) N months / mahine"
  const monthsRegex = new RegExp(
    `${BOUNDARY_START}((?:for\\s+)?([a-z\\u0900-\\u097F]+|\\d+(?:\\.\\d+)?)\\s+(?:months?|mahina|mahine|महीने|महीना))${BOUNDARY_END}`,
    'gi'
  );
  while ((m = monthsRegex.exec(text)) !== null) {
    const start = m.index + (m[0].length - m[1].length);
    const span = { start, end: start + m[1].length };
    if (isOverlapping(span, consumedSpans)) continue;

    const token = m[2].trim().toLowerCase();
    if (token === 'per' || token === 'har' || token === 'प्रति' || token === 'prati') {
      continue; // Belongs to rate period ("per month" / "har mahine")
    }

    const parsed = parseNumber(token);
    if (parsed.status === 'valid') {
      const dec = new TermsDecimal(parsed.value);
      if (!dec.isInteger()) {
        result.errors.push({
          code: 'UNSUPPORTED_PRECISION',
          message: 'Fractional months are not supported',
          field: 'durationMonths',
        });
      } else if (dec.lt(1) || dec.gt(120)) {
        result.errors.push({
          code: 'OUT_OF_RANGE',
          message: 'Duration must be between 1 and 120 months',
          field: 'durationMonths',
        });
      } else {
        consumedSpans.push(span);
        durationCandidates.push(dec.toNumber());
      }
    }
  }

  // 3. Years phrases: "N saal / years" (EXACT integer check, no rounding!)
  const yearsRegex = new RegExp(
    `${BOUNDARY_START}(([a-z\\u0900-\\u097F]+|\\d+(?:\\.\\d+)?)\\s*(?:saal|years?|साल|वर्ष))${BOUNDARY_END}`,
    'gi'
  );
  while ((m = yearsRegex.exec(text)) !== null) {
    const start = m.index + (m[0].length - m[1].length);
    const span = { start, end: start + m[1].length };
    if (isOverlapping(span, consumedSpans)) continue;

    const token = m[2].trim().toLowerCase();
    if (token === 'per' || token === 'har' || token === 'प्रति' || token === 'prati') {
      continue; // Belongs to rate period ("per year" / "har saal")
    }

    const parsed = parseNumber(token);
    if (parsed.status === 'valid') {
      const monthsDec = new TermsDecimal(parsed.value).times(12);
      if (!monthsDec.isInteger()) {
        consumedSpans.push(span);
        result.errors.push({
          code: 'UNSUPPORTED_PRECISION',
          message: 'Non-integral year-to-month conversion is not supported (must be whole months)',
          field: 'durationMonths',
        });
      } else if (monthsDec.lt(1) || monthsDec.gt(120)) {
        consumedSpans.push(span);
        result.errors.push({
          code: 'OUT_OF_RANGE',
          message: 'Duration must be between 1 and 120 months',
          field: 'durationMonths',
        });
      } else {
        consumedSpans.push(span);
        durationCandidates.push(monthsDec.toNumber());
      }
    }
  }
}

function detectRates(
  text: string,
  result: ExtractedTerms,
  consumedSpans: Span[],
  rateCandidates: number[],
  setZeroInterest: (val: boolean) => void
): void {
  // 1. Check for Zero Interest phrases
  for (const p of ZERO_INTEREST_PATTERNS) {
    const spans = findAllPhraseMatches(text, p);
    for (const span of spans) {
      if (!isOverlapping(span, consumedSpans)) {
        consumedSpans.push(span);
        rateCandidates.push(0);
        setZeroInterest(true);
      }
    }
  }

  // 2. Check for Percent rate expressions globally: e.g. "2%", "3%", "1.75%", "dedh percent", "1.755 percent"
  const percentRegex = /(?:^|[\s.,!?;:()])((?:[0-9]+(?:\.[0-9]+)?|[a-z\u0900-\u097F]+(?:\s+[a-z\u0900-\u097F]+)?)\s*(?:%|percent\b|pratishat\b|प्रतिशत))(?=[\s.,!?;:()]|$)/gi;
  let m: RegExpExecArray | null;

  while ((m = percentRegex.exec(text)) !== null) {
    const fullPhrase = m[1];
    const start = m.index + (m[0].length - fullPhrase.length);
    const span = { start, end: start + fullPhrase.length };
    if (isOverlapping(span, consumedSpans)) continue;

    // Extract the numeric prefix before %, percent, pratishat
    const numStr = fullPhrase.replace(/\s*(?:%|percent|pratishat|प्रतिशत)$/i, '').trim();
    // Skip if numStr is "0" and we already matched "0%" as zero interest
    if (numStr === '0' && rateCandidates.includes(0)) continue;

    const numRes = parseNumber(numStr);
    if (numRes.status === 'valid') {
      consumedSpans.push(span);
      if (numRes.decimalPlaces > 2) {
        result.errors.push({
          code: 'UNSUPPORTED_PRECISION',
          message: 'Unsupported precision: maximum 2 decimal places permitted for rate',
          field: 'rate',
        });
        continue;
      }
      const bpsDec = new TermsDecimal(numRes.value).times(100);
      if (bpsDec.gt(10000)) {
        result.errors.push({
          code: 'OUT_OF_RANGE',
          message: 'Rate exceeds maximum allowed rate of 100% (10000 bps)',
          field: 'rate',
        });
        continue;
      }
      rateCandidates.push(bpsDec.toNumber());
    } else if (numRes.status === 'ambiguous') {
      consumedSpans.push(span);
      const bpsList = numRes.candidates.map((c) => new TermsDecimal(c).times(100).toNumber());
      rateCandidates.push(...bpsList);
    } else if (numRes.status === 'error') {
      consumedSpans.push(span);
      result.errors.push({
        code: numRes.code,
        message: numRes.message,
        field: 'rate',
      });
    }
  }

  // 3. Check for Saikda / Per-Hundred rate expressions globally
  // Consumes the "rupaye/rupees" inside the saikda phrase so Money won't re-extract it!
  const saikdaRegex = /(?:^|[\s.,!?;:()])((?:[0-9]+(?:\.[0-9]+)?|[a-z\u0900-\u097F]+(?:\s+[a-z\u0900-\u097F]+)?)\s*(?:rupaye|rupees|रुपये|रुपए)?\s*(?:saikda|sainkda|sekda|सैकड़ा|per hundred|sau pe|सौ पे))(?=[\s.,!?;:()]|$)/gi;
  while ((m = saikdaRegex.exec(text)) !== null) {
    const fullPhrase = m[1];
    const start = m.index + (m[0].length - fullPhrase.length);
    const span = { start, end: start + fullPhrase.length };
    if (isOverlapping(span, consumedSpans)) continue;

    const numStr = fullPhrase
      .replace(/\s*(?:rupaye|rupees|रुपये|रुपए)?\s*(?:saikda|sainkda|sekda|सैकड़ा|per hundred|sau pe|सौ पे)$/i, '')
      .trim();

    const numRes = parseNumber(numStr);
    if (numRes.status === 'valid') {
      consumedSpans.push(span);
      if (numRes.decimalPlaces > 2) {
        result.errors.push({
          code: 'UNSUPPORTED_PRECISION',
          message: 'Unsupported precision: maximum 2 decimal places permitted for rate',
          field: 'rate',
        });
        continue;
      }
      const bpsDec = new TermsDecimal(numRes.value).times(100);
      if (bpsDec.gt(10000)) {
        result.errors.push({
          code: 'OUT_OF_RANGE',
          message: 'Rate exceeds maximum allowed rate of 100% (10000 bps)',
          field: 'rate',
        });
        continue;
      }
      rateCandidates.push(bpsDec.toNumber());
    } else if (numRes.status === 'error') {
      consumedSpans.push(span);
      result.errors.push({
        code: numRes.code,
        message: numRes.message,
        field: 'rate',
      });
    }
  }

  // 4. Collect Rate Period candidates ONLY from unconsumed spans (never from duration spans!)
  const periodCandidates = new Set<'month' | 'year'>();
  for (const p of RATE_PERIOD_MONTH_PATTERNS) {
    for (const span of findAllPhraseMatches(text, p)) {
      if (!isOverlapping(span, consumedSpans)) {
        consumedSpans.push(span);
        periodCandidates.add('month');
      }
    }
  }
  for (const p of RATE_PERIOD_YEAR_PATTERNS) {
    for (const span of findAllPhraseMatches(text, p)) {
      if (!isOverlapping(span, consumedSpans)) {
        consumedSpans.push(span);
        periodCandidates.add('year');
      }
    }
  }

  // 5. Resolve Rate & RatePeriod
  const uniqueRates = Array.from(new Set(rateCandidates));
  if (uniqueRates.length > 1) {
    result.ambiguities.push({
      field: 'rateBps',
      candidates: uniqueRates,
      reason: 'Multiple conflicting interest rates stated',
    });
    result.rateBps = undefined;
    result.ratePeriod = undefined;
    return;
  }

  if (uniqueRates.length === 1 && !result.errors.some((e) => e.field === 'rate')) {
    const rate = uniqueRates[0];
    result.rateBps = rate;

    if (rate === 0) {
      result.ratePeriod = 'none';
    } else if (periodCandidates.size > 1) {
      result.ambiguities.push({
        field: 'ratePeriod',
        candidates: Array.from(periodCandidates),
        reason: 'Conflicting interest periods stated',
      });
      result.ratePeriod = undefined;
    } else if (periodCandidates.size === 1) {
      result.ratePeriod = Array.from(periodCandidates)[0];
    } else {
      result.ratePeriod = 'missing';
    }
  } else if (uniqueRates.length === 0 && periodCandidates.size > 1) {
    result.ambiguities.push({
      field: 'ratePeriod',
      candidates: Array.from(periodCandidates),
      reason: 'Conflicting interest periods stated',
    });
  }
}

function detectMoney(
  text: string,
  result: ExtractedTerms,
  consumedSpans: Span[]
): void {
  const principalCandidates: number[] = [];

  // Helper to check if money span is preceded by non-principal role (interest or repayment)
  const isNonPrincipalRole = (spanStart: number): boolean => {
    const preceding = text.slice(Math.max(0, spanStart - 25), spanStart).trim().toLowerCase();
    return /\b(interest|byaj|ब्याज|repay|repayment|return|total|wapas|वापस|लौटाना)\s*$/.test(preceding);
  };

  // Helper to process a matched numeric string for principal
  const processPrincipalMatch = (moneyStr: string, span: Span) => {
    if (isOverlapping(span, consumedSpans)) return;
    if (isNonPrincipalRole(span.start)) {
      consumedSpans.push(span);
      return;
    }

    const parsed = parseNumber(moneyStr, { expectedField: 'principal' });
    consumedSpans.push(span);

    if (parsed.status === 'valid' && parsed.paise !== undefined) {
      principalCandidates.push(parsed.paise);
    } else if (parsed.status === 'ambiguous') {
      const paiseList = parsed.candidates.map((c) => new TermsDecimal(c).times(100).round().toNumber());
      principalCandidates.push(...paiseList);
    } else if (parsed.status === 'error') {
      result.errors.push({
        code: parsed.code,
        message: parsed.message,
        field: 'principal',
      });
    }
  };

  // Pattern 1: Currency prefix (₹10000, Rs. 1,00,000, INR 50000, ₹-10000)
  // Also handles disjunctive prefixes like "₹10000 or ₹20000" by matching each ₹ token!
  const prefixRegex = /((?:[₹]+|rs\.?|inr)\s*-?[0-9\s,.\-a-z\u0900-\u097F]+?)(?=(?:\s+(?:ya|or|या|percent|%|saikda|per|for|simple|compound|byaj|saal|mahine|months?)|[.,;!?]+(?:\s|$)|$))/gi;
  let m: RegExpExecArray | null;
  while ((m = prefixRegex.exec(text)) !== null) {
    const span = { start: m.index, end: m.index + m[1].length };
    if (isOverlapping(span, consumedSpans)) continue;
    const rawNum = m[1].replace(/^(?:[₹]+|rs\.?|inr)\s*/i, '').trim();
    if (rawNum) {
      processPrincipalMatch(rawNum, span);
    }
  }

  // Pattern 2: Currency suffix ("50 hazaar rupaye", "das ya bees hazaar rupaye", "5 rupees")
  const suffixRegex = /(-?[0-9\s,.\-a-z\u0900-\u097F]+?)\s*(?:rupaye|rupees|rupee|रुपये|रुपए|रुपया)(?=[\s.,!?;:()]|$)/gi;
  while ((m = suffixRegex.exec(text)) !== null) {
    const span = { start: m.index, end: m.index + m[0].length };
    if (isOverlapping(span, consumedSpans)) continue;
    const rawNum = m[1].trim();
    if (rawNum) {
      processPrincipalMatch(rawNum, span);
    }
  }

  // Resolve Principal candidates
  const uniquePrincipals = Array.from(new Set(principalCandidates));
  if (uniquePrincipals.length > 1) {
    result.ambiguities.push({
      field: 'principalPaise',
      candidates: uniquePrincipals,
      reason: 'Multiple conflicting principal amounts stated',
    });
    result.principalPaise = undefined;
  } else if (
    uniquePrincipals.length === 1 &&
    !result.errors.some((e) => e.field === 'principal')
  ) {
    result.principalPaise = uniquePrincipals[0];
  }
}

function applyContextFallback(
  text: string,
  result: ExtractedTerms,
  expectedField: ExpectedField
): void {
  if (expectedField === 'principal' && result.principalPaise === undefined) {
    const parsed = parseNumber(text, { expectedField: 'principal' });
    if (parsed.status === 'valid' && parsed.paise !== undefined) {
      result.principalPaise = parsed.paise;
    } else if (parsed.status === 'ambiguous') {
      result.ambiguities.push({
        field: 'principalPaise',
        candidates: parsed.candidates.map((c) => new TermsDecimal(c).times(100).round().toNumber()),
        reason: parsed.reason,
      });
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
    } else if (parsed.status === 'ambiguous') {
      result.ambiguities.push({
        field: 'durationMonths',
        candidates: parsed.candidates,
        reason: parsed.reason,
      });
    } else if (parsed.status === 'error') {
      result.errors.push({
        code: parsed.code,
        message: parsed.message,
        field: 'durationMonths',
      });
    }
  } else if (expectedField === 'rate' && result.rateBps === undefined) {
    const parsed = parseNumber(text);
    if (parsed.status === 'valid') {
      if (parsed.decimalPlaces > 2) {
        result.errors.push({
          code: 'UNSUPPORTED_PRECISION',
          message: 'Unsupported precision: maximum 2 decimal places permitted for rate',
          field: 'rate',
        });
        return;
      }
      const bpsDec = new TermsDecimal(parsed.value).times(100);
      if (bpsDec.gt(10000)) {
        result.errors.push({
          code: 'OUT_OF_RANGE',
          message: 'Rate exceeds maximum allowed rate of 100% (10000 bps)',
          field: 'rate',
        });
        return;
      }
      result.rateBps = bpsDec.toNumber();
      if (result.rateBps === 0) {
        result.ratePeriod = 'none';
      } else {
        result.ratePeriod = 'missing';
      }
    } else if (parsed.status === 'ambiguous') {
      result.ambiguities.push({
        field: 'rateBps',
        candidates: parsed.candidates.map((c) => new TermsDecimal(c).times(100).toNumber()),
        reason: parsed.reason,
      });
    } else if (parsed.status === 'error') {
      result.errors.push({
        code: parsed.code,
        message: parsed.message,
        field: 'rate',
      });
    }
  } else if (expectedField === 'ratePeriod' && result.ratePeriod === undefined) {
    if (RATE_PERIOD_MONTH_PATTERNS.some((p) => findAllPhraseMatches(text, p).length > 0)) {
      result.ratePeriod = 'month';
    } else if (RATE_PERIOD_YEAR_PATTERNS.some((p) => findAllPhraseMatches(text, p).length > 0)) {
      result.ratePeriod = 'year';
    }
  } else if (expectedField === 'method' && result.method === undefined) {
    if (METHOD_SIMPLE_PATTERNS.some((p) => findAllPhraseMatches(text, p).length > 0)) {
      result.method = 'simple';
    } else if (METHOD_COMPOUND_PATTERNS.some((p) => findAllPhraseMatches(text, p).length > 0)) {
      result.method = 'compound_monthly';
    }
  }
}
