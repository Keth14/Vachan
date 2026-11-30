import Decimal from 'decimal.js';

const FormatDecimal = Decimal.clone({
  precision: 50,
  rounding: Decimal.ROUND_HALF_UP,
});

/**
 * Format integer paise into Indian rupee notation (e.g. 1000000 -> "₹10,000", 1268242 -> "₹12,682.42").
 */
export function formatINR(paise: number): string {
  const isNeg = paise < 0;
  const absPaise = Math.abs(Math.round(paise));
  const rupees = Math.floor(absPaise / 100);
  const remPaise = absPaise % 100;

  const rupeesFormatted = rupees.toLocaleString('en-IN');
  const paiseSuffix = remPaise > 0 ? `.${String(remPaise).padStart(2, '0')}` : '';
  return `${isNeg ? '-' : ''}₹${rupeesFormatted}${paiseSuffix}`;
}

/**
 * Exact conversion from structured rupee input string to integer paise (no floating-point rounding).
 */
export function exactRupeesToPaise(raw: string): number | null {
  const trimmed = raw.trim().replace(/,/g, '');
  if (!/^\d+(?:\.\d{1,2})?$/.test(trimmed)) return null;
  const dec = new FormatDecimal(trimmed).times(100);
  if (!dec.isInteger() || dec.gt(Number.MAX_SAFE_INTEGER)) return null;
  return dec.toNumber();
}

/**
 * Exact conversion from structured percentage string to integer basis points (no floating-point rounding).
 */
export function exactPercentToBps(raw: string): number | null {
  const trimmed = raw.trim();
  if (!/^\d+(?:\.\d{1,2})?$/.test(trimmed)) return null;
  const dec = new FormatDecimal(trimmed).times(100);
  if (!dec.isInteger() || dec.gt(10000)) return null;
  return dec.toNumber();
}

const EN_ONES = [
  '', 'one', 'two', 'three', 'four', 'five', 'six', 'seven', 'eight', 'nine',
  'ten', 'eleven', 'twelve', 'thirteen', 'fourteen', 'fifteen', 'sixteen', 'seventeen', 'eighteen', 'nineteen',
];
const EN_TENS = ['', '', 'twenty', 'thirty', 'forty', 'fifty', 'sixty', 'seventy', 'eighty', 'ninety'];

function twoDigitsEn(n: number): string {
  if (n < 20) return EN_ONES[n];
  const t = Math.floor(n / 10);
  const u = n % 10;
  return u > 0 ? `${EN_TENS[t]} ${EN_ONES[u]}` : EN_TENS[t];
}

function intToIndianWordsEn(n: number): string {
  if (n === 0) return 'zero';
  const parts: string[] = [];
  const crore = Math.floor(n / 10000000);
  let rem = n % 10000000;
  const lakh = Math.floor(rem / 100000);
  rem %= 100000;
  const thousand = Math.floor(rem / 1000);
  rem %= 1000;
  const hundred = Math.floor(rem / 100);
  rem %= 100;

  if (crore > 0) parts.push(`${intToIndianWordsEn(crore)} crore`);
  if (lakh > 0) parts.push(`${twoDigitsEn(lakh)} lakh`);
  if (thousand > 0) parts.push(`${twoDigitsEn(thousand)} thousand`);
  if (hundred > 0) parts.push(`${EN_ONES[hundred]} hundred`);
  if (rem > 0) parts.push(twoDigitsEn(rem));
  return parts.join(' ');
}

/**
 * Convert integer paise into readable Indian currency words.
 */
export function amountToWords(paise: number, lang: 'hi' | 'en'): string {
  const absPaise = Math.abs(Math.round(paise));
  const rupees = Math.floor(absPaise / 100);
  const remPaise = absPaise % 100;

  if (lang === 'hi') {
    const rFormatted = rupees.toLocaleString('en-IN');
    return remPaise > 0
      ? `${rFormatted} रुपये और ${remPaise} पैसे`
      : `${rFormatted} रुपये`;
  }

  const rWords = `${intToIndianWordsEn(rupees)} ${rupees === 1 ? 'rupee' : 'rupees'}`;
  if (remPaise > 0) {
    return `${rWords} and ${twoDigitsEn(remPaise)} paise`;
  }
  return rWords;
}

/**
 * Digit-by-digit spoken representation of rupees (for future Pass 4 speech synthesis).
 */
export function digitsSpoken(paise: number): string {
  const rupees = Math.floor(Math.abs(Math.round(paise)) / 100);
  return String(rupees).split('').join(' ');
}

/** Keep day-based periods exact; never turn a week into a month. */
export function repaymentDuration(months: number, days: number | undefined, lang: 'hi' | 'en'): string {
  if (days !== undefined) return lang === 'hi' ? `${days} दिन` : `${days} ${days === 1 ? 'day' : 'days'}`;
  return lang === 'hi' ? `${months} महीने` : `${months} ${months === 1 ? 'month' : 'months'}`;
}
