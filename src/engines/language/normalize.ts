/**
 * Vachan Language Engine — Input Normalization
 * Strictly implements SPEC 8.1:
 * - Safe handling of non-string inputs without calling user-controlled toString()
 * - Unicode NFC normalization
 * - Devanagari digit conversion (०-९ -> 0-9)
 * - Zero-width character handling (never silently concatenates distinct digits)
 * - Lowercase Latin characters
 * - Valid Indian (1,00,000) and International (100,000) digit grouping
 * - Explicit detection of malformed digit grouping
 * - Whitespace collapsing and trimming
 */

import { NormalizedInput } from './types';

// Zero-width characters regex: ZWSP, ZWNJ, ZWJ, BOM
const ZERO_WIDTH_BETWEEN_DIGITS_REGEX = /(?<=\d)[\u200B\u200C\u200D\uFEFF]+(?=\d)/g;
const ZERO_WIDTH_REGEX = /[\u200B\u200C\u200D\uFEFF]/g;

// Devanagari digits U+0966 (०) to U+096F (९)
const DEVANAGARI_DIGITS: Record<string, string> = {
  '०': '0',
  '१': '1',
  '२': '2',
  '३': '3',
  '४': '4',
  '५': '5',
  '६': '6',
  '७': '7',
  '८': '8',
  '९': '9',
};

/**
 * Validates whether a comma-separated digit string conforms to:
 * - Indian grouping: e.g., 10,000, 1,00,000, 1,00,00,000
 * - International 3-digit grouping: e.g., 100,000, 1,000,000
 */
function isValidDigitGrouping(commaNum: string): boolean {
  const indianPattern = /^\d{1,2}(,\d{2})*,\d{3}$/;
  const internationalPattern = /^\d{1,3}(,\d{3})+$/;

  return indianPattern.test(commaNum) || internationalPattern.test(commaNum);
}

export function normalizeInput(rawInput: unknown): NormalizedInput {
  // Never invoke String(rawInput) or arbitrary .toString() on non-strings
  if (typeof rawInput !== 'string') {
    return {
      raw: '',
      normalized: '',
      tokens: [],
      hasMalformedGrouping: false,
    };
  }

  // 1. Unicode NFC normalization
  let text = rawInput.normalize('NFC');

  // 2. Convert Devanagari numerals to ASCII digits before zero-width digit check
  text = text.replace(/[०-९]/g, (digit) => DEVANAGARI_DIGITS[digit] ?? digit);

  // 3. Prevent silent concatenation of distinct digits separated by zero-width characters
  text = text.replace(ZERO_WIDTH_BETWEEN_DIGITS_REGEX, ' ');

  // 4. Strip remaining zero-width characters
  text = text.replace(ZERO_WIDTH_REGEX, '');

  // 5. Lowercase Latin text
  text = text.toLowerCase();

  // 6. Inspect digit comma grouping
  const commaNumberRegex = /\d[\d,]*(?:,\d+)+/g;
  let hasMalformedGrouping = false;

  if (/\d,,+\d/.test(text)) {
    hasMalformedGrouping = true;
  }

  text = text.replace(commaNumberRegex, (match) => {
    if (isValidDigitGrouping(match)) {
      return match.replace(/,/g, '');
    } else {
      hasMalformedGrouping = true;
      return match; // preserve raw match so error can report it
    }
  });

  // 7. Collapse internal whitespace and trim
  text = text.replace(/\s+/g, ' ').trim();

  // 8. Extract tokens
  const tokens = text.length > 0 ? text.split(' ') : [];

  return {
    raw: rawInput,
    normalized: text,
    tokens,
    hasMalformedGrouping,
  };
}
