/**
 * Vachan Language Engine — Semantic Term Classification & Extraction
 * Strictly implements SPEC 8.2, 8.3 & Acceptance Criteria P1, P3, P4, P5, P6:
 * - Span-based extraction: unsupported rate intervals, durations, rates, and money do not cross-contaminate.
 * - All-candidate detection: never uses first-match-wins; surfaces conflicting candidates as ambiguities.
 * - Negation-aware: negated methods/rates never become affirmative or infer the opposite method.
 * - Unsupported rate intervals (weekly, daily, quarterly, every N months) rejected without becoming durations or missing-period prompts.
 * - Strict principal bounds [₹100, ₹1,00,00,000] enforced on every extraction path.
 * - Distinguishes principal from interest charges and repayment amounts (preceding & following context).
 * - Exact Decimal arithmetic for year-to-month conversions; never rounds fractional months.
 * - Context fallback never overrides ambiguity, unsupported units, malformed grouping, or errors.
 */

import Decimal from 'decimal.js';
import { normalizeInput } from './normalize';
import { parseNumber } from './numbers';
import { lookupNumberWord } from './lexicon';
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

// Unicode-aware boundaries (supports Devanagari, Latin, danda/double danda, symbols; excludes '.' so '.5%' is not split!)
const BOUNDARY_START = '(?:^|[\\s,!?;:()"\'‘’“”।॥])';
const BOUNDARY_END = '(?=[\\s,!?;:()"\'‘’“”।॥]|$)';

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

// Standalone negation, rejection, and cancellation markers (Unicode-aware token matching)
const NEGATION_MARKERS = new Set<string>([
  'no',
  'not',
  'nahi',
  'nahin',
  'nhi',
  'nah',
  'nope',
  'nai',
  'naahi',
  'na',
  'mat',
  'galat',
  'ghalat',
  'wrong',
  'incorrect',
  'cancel',
  'cancelled',
  'canceled',
  'never',
  'dont',
  "don't",
  'isnt',
  "isn't",
  'doesnt',
  "doesn't",
  'wasnt',
  "wasn't",
  'without',
  'except',
  'forget',
  'ignore',
  'scrap',
  'mistake',
  'नहीं',
  'नही',
  'नहि',
  'नहिं',
  'ना',
  'न',
  'मत',
  'गलत',
]);

function findNegationTokenSpans(text: string): Span[] {
  const spans: Span[] = [];
  const tokenRegex = /[\p{L}\p{M}\p{N}'’]+/gu;
  let m: RegExpExecArray | null;
  while ((m = tokenRegex.exec(text)) !== null) {
    const rawTok = m[0];
    const cleanTok = rawTok
      .replace(/’/g, "'")
      .replace(/^'+|'+$/g, '')
      .toLowerCase();
    if (NEGATION_MARKERS.has(cleanTok)) {
      spans.push({ start: m.index, end: m.index + rawTok.length });
    }
  }
  return spans;
}

// Negated method phrases (must be checked BEFORE zero-interest "byaj nahi" and affirmative methods)
const NEGATED_METHOD_PATTERNS = [
  'byaj pe byaj nahi',
  'sadha byaj nahi',
  'not simple interest',
  'not simple',
  'simple interest nahi',
  'simple nahi',
  'non compound',
  'non-compound',
  'compound interest nahi',
  'compound nahi',
  'चक्रवृद्धि नहीं',
  'साधारण ब्याज नहीं',
];

const ZERO_INTEREST_PATTERNS = [
  'zero interest',
  'zero percent',
  '0 percent',
  'zero pratishat',
  '0 pratishat',
  '0 प्रतिशत',
  'शून्य प्रतिशत',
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

const UNSUPPORTED_RATE_INTERVAL_REGEX = new RegExp(
  `${BOUNDARY_START}((?:per\\s+week|weekly|every\\s+week|har\\s+hafte|प्रति\\s+सप्ताह|per\\s+day|daily|every\\s+day|har\\s+din|rozana|प्रति\\s+दिन|quarterly|per\\s+quarter|every\\s+quarter|timahi|तिमाही|(?:every|per|har|हर)\\s+\\d+\\s+(?:months?|mahine|महीने)))${BOUNDARY_END}`,
  'gi'
);

const UNSUPPORTED_DAYS_REGEX = new RegExp(
  `${BOUNDARY_START}((?:\\d+|[a-z\\u0900-\\u097F]+)\\s*(?:days?|din|दिन))${BOUNDARY_END}`,
  'gi'
);
const UNSUPPORTED_WEEKS_REGEX = new RegExp(
  `${BOUNDARY_START}((?:\\d+|[a-z\\u0900-\\u097F]+)\\s*(?:weeks?|hafte|हफ़्ते|हफ्ते))${BOUNDARY_END}`,
  'gi'
);

// Unambiguous month names + Devanagari months
const UNAMBIGUOUS_CALENDAR_REGEX = new RegExp(
  `${BOUNDARY_START}((?:\\d{1,2}\\s+)?(?:january|february|april|july|september|october|november|december|जनवरी|फ़रवरी|फरवरी|मार्च|अप्रैल|मई|जून|जुलाई|अगस्त|सितंबर|अक्टूबर|नवंबर|दिसंबर)(?:\\s+\\d{4})?(?:\\s+(?:mein|me|में|ko|को))?)${BOUNDARY_END}`,
  'gi'
);

// Context-qualified ambiguous English month names (may, march, june, august)
const CONTEXT_CALENDAR_REGEX = new RegExp(
  `${BOUNDARY_START}((?:(?:in|on|by|until|till|before|after|\\d{1,2})\\s+(?:may|march|june|august)(?:\\s+\\d{4})?)|(?:(?:may|march|june|august)\\s+(?:\\d{1,2}|\\d{4}|mein|me|में|ko|को)))${BOUNDARY_END}`,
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

  // 1. Detect unsupported rate intervals FIRST (so "every 3 months" or "per 6 months" is not misread as duration!)
  let hasUnsupportedRateInterval = false;
  UNSUPPORTED_RATE_INTERVAL_REGEX.lastIndex = 0;
  let intervalMatch: RegExpExecArray | null;
  while ((intervalMatch = UNSUPPORTED_RATE_INTERVAL_REGEX.exec(text)) !== null) {
    const start = intervalMatch.index + (intervalMatch[0].length - intervalMatch[1].length);
    const span = { start, end: start + intervalMatch[1].length };
    consumedSpans.push(span);
    hasUnsupportedRateInterval = true;
    result.errors.push({
      code: 'UNSUPPORTED_RATE_PERIOD',
      message: `Unsupported interest rate interval "${intervalMatch[1].trim()}". Please express the rate per month or per year.`,
      field: 'ratePeriod',
    });
  }

  // 2. Detect negated methods FIRST (so "byaj pe byaj nahi" is not matched as "byaj nahi" zero interest!)
  let hasNegatedMethod = false;
  for (const p of NEGATED_METHOD_PATTERNS) {
    for (const span of findAllPhraseMatches(text, p)) {
      if (!isOverlapping(span, consumedSpans)) {
        consumedSpans.push(span);
        hasNegatedMethod = true;
      }
    }
  }

  // 3. Detect ALL unsupported duration units (days, weeks, calendar dates)
  detectUnsupportedUnits(text, result, consumedSpans);

  // 4. Detect ALL Duration spans (before ratePeriod so "six mahine" is owned by duration)
  const durationCandidates: number[] = [];
  detectDurations(text, result, consumedSpans, durationCandidates);

  // 5. Detect ALL Rate & Rate-Period spans (consuming saikda/rupaye inside rate spans!)
  const rateCandidates: number[] = [];
  let hasZeroInterest = false;
  detectRates(text, result, consumedSpans, rateCandidates, hasUnsupportedRateInterval, (isZero) => {
    hasZeroInterest = isZero;
  });

  // 6. Detect ALL Interest Method candidates
  const methodCandidates = new Set<RateMethod>();
  if (hasZeroInterest && rateCandidates.length === 1 && rateCandidates[0] === 0) {
    methodCandidates.add('none');
  }
  for (const p of METHOD_SIMPLE_PATTERNS) {
    for (const span of findAllPhraseMatches(text, p)) {
      if (!isOverlapping(span, consumedSpans)) {
        methodCandidates.add('simple');
      }
    }
  }
  for (const p of METHOD_COMPOUND_PATTERNS) {
    for (const span of findAllPhraseMatches(text, p)) {
      if (!isOverlapping(span, consumedSpans)) {
        methodCandidates.add('compound_monthly');
      }
    }
  }

  if (hasNegatedMethod) {
    result.method = undefined;
    result.errors.push({
      code: 'AMBIGUOUS_METHOD',
      message: 'Negated interest method requires explicit clarification (simple or compound monthly)',
      field: 'method',
    });
  } else if (methodCandidates.size > 1) {
    result.ambiguities.push({
      field: 'method',
      candidates: Array.from(methodCandidates),
      reason: 'Multiple conflicting interest calculation methods stated',
    });
    result.method = undefined;
    if (hasZeroInterest) {
      result.rateBps = undefined;
      result.ratePeriod = undefined;
    }
  } else if (methodCandidates.size === 1 && !(hasZeroInterest && rateCandidates.length > 1)) {
    result.method = Array.from(methodCandidates)[0];
  }

  // 7. Resolve Duration candidates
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

  // 8. Detect ALL Money / Principal candidates on remaining unconsumed spans
  detectMoney(text, result, consumedSpans);

  // 8.5. Shared Negation Safeguard:
  // Refuse to accept financial candidates if standalone negation/rejection/cancellation markers
  // appear outside valid standalone zero-interest expressions.
  const validZeroInterestSpans: Span[] = [];
  if (hasZeroInterest && !hasNegatedMethod && rateCandidates.length === 1 && rateCandidates[0] === 0) {
    for (const p of ZERO_INTEREST_PATTERNS) {
      validZeroInterestSpans.push(...findAllPhraseMatches(text, p));
    }
  }
  const negationSpans = findNegationTokenSpans(text);
  const unscopedNegations = negationSpans.filter(
    (ns) => !isOverlapping(ns, validZeroInterestSpans)
  );
  if (unscopedNegations.length > 0) {
    result.principalPaise = undefined;
    result.rateBps = undefined;
    result.ratePeriod = undefined;
    result.method = undefined;
    result.durationMonths = undefined;
    if (!result.errors.some((e) => e.code === 'NEGATED_VALUE')) {
      result.errors.push({
        code: 'NEGATED_VALUE',
        message: 'Negated or rejected financial value detected; please state agreed terms affirmatively without negation',
      });
    }
  }

  // 9. Context fallback (ONLY if no ambiguity, no unsupported units, and no errors)
  const hasBlockingIssues =
    result.ambiguities.length > 0 ||
    result.unsupportedUnits.length > 0 ||
    result.errors.length > 0;

  if (options?.expectedField && !hasBlockingIssues) {
    applyContextFallback(text, result, options.expectedField);
  } else if (!options?.expectedField && !hasBlockingIssues) {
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
    const span = { start, end: start + m[1].length };
    if (isOverlapping(span, consumedSpans)) continue;
    consumedSpans.push(span);
    result.unsupportedUnits.push({ unit: 'days', raw: m[1].trim() });
  }

  UNSUPPORTED_WEEKS_REGEX.lastIndex = 0;
  while ((m = UNSUPPORTED_WEEKS_REGEX.exec(text)) !== null) {
    const start = m.index + (m[0].length - m[1].length);
    const span = { start, end: start + m[1].length };
    if (isOverlapping(span, consumedSpans)) continue;
    consumedSpans.push(span);
    result.unsupportedUnits.push({ unit: 'weeks', raw: m[1].trim() });
  }

  UNAMBIGUOUS_CALENDAR_REGEX.lastIndex = 0;
  while ((m = UNAMBIGUOUS_CALENDAR_REGEX.exec(text)) !== null) {
    const start = m.index + (m[0].length - m[1].length);
    const span = { start, end: start + m[1].length };
    if (isOverlapping(span, consumedSpans)) continue;
    consumedSpans.push(span);
    result.unsupportedUnits.push({ unit: 'calendar_date', raw: m[1].trim() });
  }

  CONTEXT_CALENDAR_REGEX.lastIndex = 0;
  while ((m = CONTEXT_CALENDAR_REGEX.exec(text)) !== null) {
    const start = m.index + (m[0].length - m[1].length);
    const span = { start, end: start + m[1].length };
    if (isOverlapping(span, consumedSpans)) continue;
    consumedSpans.push(span);
    result.unsupportedUnits.push({ unit: 'calendar_date', raw: m[1].trim() });
  }
}

function detectDurations(
  text: string,
  result: ExtractedTerms,
  consumedSpans: Span[],
  durationCandidates: number[]
): void {
  // 1. Combined year + month: "2 years 3 months", "one year and six months", "ek saal aur chhe mahine"
  const comboRegex = new RegExp(
    `${BOUNDARY_START}(([a-z\\u0900-\\u097F]+|\\d+)\\s*(?:saal|years?|साल|वर्ष)(?:\\s+(?:and|aur|और))?\\s+([a-z\\u0900-\\u097F]+|\\d+)\\s*(?:mahina|mahine|months?|महीने|महीना))${BOUNDARY_END}`,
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
    `${BOUNDARY_START}((?:for\\s+)?([a-z\\u0900-\\u097F]+|-?\\d*(?:\\.\\d+)?)\\s+(?:months?|mahina|mahine|महीने|महीना))${BOUNDARY_END}`,
    'gi'
  );
  while ((m = monthsRegex.exec(text)) !== null) {
    const start = m.index + (m[0].length - m[1].length);
    const span = { start, end: start + m[1].length };
    if (isOverlapping(span, consumedSpans)) continue;

    const token = m[2].trim().toLowerCase();
    if (token === 'per' || token === 'har' || token === 'प्रति' || token === 'prati') {
      continue;
    }

    const parsed = parseNumber(token);
    if (parsed.status === 'valid') {
      const dec = new TermsDecimal(parsed.value);
      if (!dec.isInteger()) {
        consumedSpans.push(span);
        result.errors.push({
          code: 'UNSUPPORTED_PRECISION',
          message: 'Fractional months are not supported',
          field: 'durationMonths',
        });
      } else if (dec.lt(1) || dec.gt(120)) {
        consumedSpans.push(span);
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
    `${BOUNDARY_START}(([a-z\\u0900-\\u097F]+|-?\\d*(?:\\.\\d+)?)\\s*(?:saal|years?|साल|वर्ष))${BOUNDARY_END}`,
    'gi'
  );
  while ((m = yearsRegex.exec(text)) !== null) {
    const start = m.index + (m[0].length - m[1].length);
    const span = { start, end: start + m[1].length };
    if (isOverlapping(span, consumedSpans)) continue;

    const token = m[2].trim().toLowerCase();
    if (token === 'per' || token === 'har' || token === 'प्रति' || token === 'prati') {
      continue;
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
  hasUnsupportedRateInterval: boolean,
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

  // 2. Check for Percent rate expressions globally: e.g. "2%", ".5%", "-2%", "1.75%", "dedh percent"
  // Note: BOUNDARY_START does NOT contain '.' so '.5%' captures '.5' cleanly and never becomes '5%'!
  const percentRegex = new RegExp(
    `${BOUNDARY_START}((?:-?(?:\\.\\d+|\\d+(?:\\.\\d+)?)|[a-z\\u0900-\\u097F]+(?:\\s+[a-z\\u0900-\\u097F]+)?)\\s*(?:%|percent\\b|pratishat\\b|प्रतिशत))${BOUNDARY_END}`,
    'gi'
  );
  let m: RegExpExecArray | null;

  while ((m = percentRegex.exec(text)) !== null) {
    const fullPhrase = m[1];
    const start = m.index + (m[0].length - fullPhrase.length);
    const span = { start, end: start + fullPhrase.length };
    if (isOverlapping(span, consumedSpans)) continue;

    const numStr = fullPhrase.replace(/\s*(?:%|percent|pratishat|प्रतिशत)$/i, '').trim();
    if ((numStr === '0' || numStr === 'zero' || numStr === 'शून्य') && rateCandidates.includes(0)) {
      consumedSpans.push(span);
      continue;
    }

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

  // 3. Check for Saikda / Per-Hundred / "rs per 100" rate expressions globally
  const saikdaRegex = new RegExp(
    `${BOUNDARY_START}((?:-?(?:\\.\\d+|\\d+(?:\\.\\d+)?)|[a-z\\u0900-\\u097F]+(?:\\s+[a-z\\u0900-\\u097F]+)?)\\s*(?:rupaye|rupees|rs\\.?|रुपये|रुपए)?\\s*(?:saikda|sainkda|sekda|सैकड़ा|per hundred|per 100|sau pe|सौ पे))${BOUNDARY_END}`,
    'gi'
  );
  while ((m = saikdaRegex.exec(text)) !== null) {
    const fullPhrase = m[1];
    const start = m.index + (m[0].length - fullPhrase.length);
    const span = { start, end: start + fullPhrase.length };
    if (isOverlapping(span, consumedSpans)) continue;

    const numStr = fullPhrase
      .replace(/\s*(?:rupaye|rupees|rs\.?|रुपये|रुपए)?\s*(?:saikda|sainkda|sekda|सैकड़ा|per hundred|per 100|sau pe|सौ पे)$/i, '')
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

  // 4. Collect Rate Period candidates ONLY from unconsumed spans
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
    } else if (hasUnsupportedRateInterval) {
      // Do NOT invite missing-period reinterpretation when an unsupported interval was stated!
      result.ratePeriod = undefined;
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

function isNumericToken(tok: string, prevTok?: string): boolean {
  if (!tok) return false;
  if (/^-?\d*(?:\.\d+)?$/.test(tok) && tok !== '-' && tok !== '.') return true;
  if (tok === 'ya' || tok === 'or' || tok === 'या') return true;
  // Include unsupported fractional modifiers so they are NOT silently truncated off the front of a number!
  if (tok === 'paune' || tok === 'pauna' || tok === 'पौने' || tok === 'पौना') return true;
  // Guard English "I do" / "you do" / "we do" / "they do"
  if (tok === 'do' && (prevTok === 'i' || prevTok === 'you' || prevTok === 'we' || prevTok === 'they')) {
    return false;
  }
  const entry = lookupNumberWord(tok);
  return entry !== undefined;
}

function detectMoney(
  text: string,
  result: ExtractedTerms,
  consumedSpans: Span[]
): void {
  const principalCandidates: number[] = [];

  // Check both preceding AND following context for non-principal roles (interest or repayment)
  const isNonPrincipalRole = (spanStart: number, spanEnd: number): boolean => {
    const preceding = text.slice(Math.max(0, spanStart - 25), spanStart).trim().toLowerCase();
    const following = text.slice(spanEnd, Math.min(text.length, spanEnd + 25)).trim().toLowerCase();

    const preMatch = /(?:^|\s)(?:interest|byaj|ब्याज|repay|repayment|return|total|wapas|वापस|वापसी|लौटाना)$/.test(preceding);
    // Only treat a following role word as modifying this money span if it is NOT immediately followed by another number
    // (e.g. "12000 rupees repayment" -> repayment modifies 12000; "10000 rupees interest 2000" -> interest modifies 2000!)
    const postMatch = /^(?:interest|byaj|ब्याज|repay|repayment|return|wapas|वापस|वापसी|लौटाना)(?:\s*$|\s+(?!\d|[a-z\u0900-\u097F]*\d))/.test(following);
    return preMatch || postMatch;
  };

  const processPrincipalMatch = (moneyStr: string, span: Span) => {
    if (isOverlapping(span, consumedSpans)) return;
    if (isNonPrincipalRole(span.start, span.end)) {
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

  // Pattern 1: Currency prefix (₹10000, Rs 10000, Rs. 1,00,000, INR 50000, ₹-10000)
  const prefixRegex = /((?:[₹]+|rs\.?|inr)\s*-?[0-9\s,.\-a-z\u0900-\u097F]+?)(?=(?:\s+(?:ya|or|या|rs\.?|₹|inr|percent|%|saikda|per|for|simple|compound|byaj|saal|mahine|months?)|[.,;!?]+(?:\s|$)|$))/gi;
  let m: RegExpExecArray | null;
  while ((m = prefixRegex.exec(text)) !== null) {
    const span = { start: m.index, end: m.index + m[1].length };
    if (isOverlapping(span, consumedSpans)) continue;
    const rawNum = m[1].replace(/^(?:[₹]+|rs\.?|inr)\s*/i, '').trim();
    if (rawNum) {
      processPrincipalMatch(rawNum, span);
    }
  }

  // Pattern 2: Currency suffix ("50 hazaar rupaye", "पचास हज़ार रुपये", "das ya bees hazaar rupaye", "5 rupees")
  // Extract strictly backward-contiguous numeric tokens before the currency marker
  const suffixMarkerRegex = new RegExp(
    `${BOUNDARY_START}(rupaye|rupees|rupee|रुपये|रुपए|रुपया)${BOUNDARY_END}`,
    'gi'
  );
  while ((m = suffixMarkerRegex.exec(text)) !== null) {
    const markerStart = m.index + (m[0].length - m[1].length);
    const markerEnd = markerStart + m[1].length;
    if (isOverlapping({ start: markerStart, end: markerEnd }, consumedSpans)) continue;

    // Walk backward from markerStart to collect contiguous numeric tokens
    const prefixSlice = text.slice(0, markerStart);
    const collected: string[] = [];

    // Token walk backwards
    const words = prefixSlice.trimEnd().split(' ');
    for (let idx = words.length - 1; idx >= 0; idx--) {
      const w = words[idx].replace(/^[.,!?;:()"'‘’“”]+|[.,!?;:()"'‘’“”]+$/g, '');
      const prevW = idx > 0 ? words[idx - 1].replace(/^[.,!?;:()"'‘’“”]+|[.,!?;:()"'‘’“”]+$/g, '') : undefined;
      if (isNumericToken(w, prevW)) {
        collected.unshift(w);
      } else {
        break;
      }
    }

    if (collected.length > 0) {
      const numPhrase = collected.join(' ');
      const spanStart = prefixSlice.lastIndexOf(collected[0]);
      const span = { start: Math.max(0, spanStart), end: markerEnd };
      processPrincipalMatch(numPhrase, span);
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
