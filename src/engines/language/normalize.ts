/**
 * Vachan Language Engine — Input Normalization
 * Strictly implements SPEC 8.1:
 * - Unicode NFC normalization
 * - Lowercase Latin characters
 * - Devanagari digit conversion (०-९ -> 0-9)
 * - Zero-width character stripping (ZWSP, ZWNJ, ZWJ, BOM)
 * - Whitespace collapsing and trimming
 * - Valid Indian (1,00,000) and International (100,000) digit grouping
 * - Explicit detection of malformed digit grouping
 */

import { NormalizedInput } from './types';

// Zero-width characters regex: ZWSP, ZWNJ, ZWJ, BOM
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
  // Indian numbering system: 1-2 digits, then pairs of 2 digits, ending with 3 digits
  // OR international system: 1-3 digits, then groups of 3 digits
  const indianPattern = /^\d{1,2}(,\d{2})*,\d{3}$/;
  const internationalPattern = /^\d{1,3}(,\d{3})+$/;

  return indianPattern.test(commaNum) || internationalPattern.test(commaNum);
}

export function normalizeInput(rawInput: unknown): NormalizedInput {
  if (typeof rawInput !== 'string') {
    return {
      raw: String(rawInput ?? ''),
      normalized: '',
      tokens: [],
      hasMalformedGrouping: false,
    };
  }

  // 1. Unicode NFC normalization
  let text = rawInput.normalize('NFC');

  // 2. Strip zero-width characters
  text = text.replace(ZERO_WIDTH_REGEX, '');

  // 3. Convert Devanagari numerals to ASCII digits
  text = text.replace(/[०-९]/g, (digit) => DEVANAGARI_DIGITS[digit] ?? digit);

  // 4. Lowercase Latin text
  text = text.toLowerCase();

  // 5. Inspect digit comma grouping
  // Matches any digit sequence with commas, e.g. 10,000 or 1,000,00
  const commaNumberRegex = /\b\d[\d,]*(?:,\d+)+\b/g;
  let hasMalformedGrouping = false;

  text = text.replace(commaNumberRegex, (match) => {
    if (isValidDigitGrouping(match)) {
      return match.replace(/,/g, '');
    } else {
      hasMalformedGrouping = true;
      return match; // preserve raw match so error can report it
    }
  });

  // 6. Collapse internal whitespace and trim
  text = text.replace(/\s+/g, ' ').trim();

  // 7. Extract tokens
  const tokens = text.length > 0 ? text.split(' ') : [];

  return {
    raw: rawInput,
    normalized: text,
    tokens,
    hasMalformedGrouping,
  };
}
