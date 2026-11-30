import Decimal from 'decimal.js';

// Isolated Decimal configuration for deterministic financial arithmetic
export const FinanceDecimal = Decimal.clone({
  precision: 50,
  rounding: Decimal.ROUND_HALF_UP,
});

export class FinanceOverflowError extends Error {
  readonly code = 'E_OVERFLOW';
  constructor(message: string = 'Financial calculation exceeded maximum safe integer') {
    super(message);
    this.name = 'FinanceOverflowError';
  }
}

export class FinanceValidationError extends Error {
  readonly code = 'E_VALIDATION';
  constructor(message: string) {
    super(message);
    this.name = 'FinanceValidationError';
  }
}

export type RatePeriod = 'month' | 'year' | 'none';
export type InterestMethod = 'simple' | 'compound_monthly' | 'none';

export interface FinanceInput {
  principalPaise: number;
  fixedRepaymentPaise?: number;
  rateBps: number;
  ratePeriod: RatePeriod;
  method: InterestMethod;
  durationMonths: number;
  /** Exact day-based duration; legacy durationMonths must be 0. Only zero-rate/fixed totals. */
  durationDays?: number;
}

export interface FinanceResult {
  totalPaise: number;
  interestPaise: number;
  comparisons: {
    yearlySimplePercent: string;
    effectiveYearlyCompoundPercent: string;
  };
}

const MIN_PRINCIPAL_PAISE = 10000; // ₹100
const MAX_PRINCIPAL_PAISE = 1000000000; // ₹1,00,00,000 (1 crore)
const MIN_RATE_BPS = 0;
const MAX_RATE_BPS = 10000; // 100%
const MIN_DURATION_MONTHS = 1;
const MAX_DURATION_MONTHS = 120;

export function validateFinanceInput(input: FinanceInput): void {
  const { principalPaise, rateBps, ratePeriod, method, durationMonths } = input;

  if (
    typeof principalPaise !== 'number' ||
    !Number.isSafeInteger(principalPaise) ||
    principalPaise < MIN_PRINCIPAL_PAISE ||
    principalPaise > MAX_PRINCIPAL_PAISE
  ) {
    throw new FinanceValidationError(
      `Principal must be a safe integer between ₹100 and ₹1,00,00,000 (${MIN_PRINCIPAL_PAISE} and ${MAX_PRINCIPAL_PAISE} paise). Received: ${principalPaise}`
    );
  }

  if (
    typeof rateBps !== 'number' ||
    !Number.isSafeInteger(rateBps) ||
    rateBps < MIN_RATE_BPS ||
    rateBps > MAX_RATE_BPS
  ) {
    throw new FinanceValidationError(
      `Rate must be an integer between ${MIN_RATE_BPS} and ${MAX_RATE_BPS} basis points (0% to 100%). Received: ${rateBps}`
    );
  }

  if (input.durationDays !== undefined) {
    if (!Number.isSafeInteger(input.durationDays) || input.durationDays < 1 || input.durationDays > 3650 || durationMonths !== 0 || rateBps !== 0 || ratePeriod !== 'none' || method !== 'none') {
      throw new FinanceValidationError('Day-based repayment requires 1–3650 exact days, zero separate rate and no month duration.');
    }
  } else if (
    typeof durationMonths !== 'number' ||
    !Number.isSafeInteger(durationMonths) ||
    durationMonths < MIN_DURATION_MONTHS ||
    durationMonths > MAX_DURATION_MONTHS
  ) {
    throw new FinanceValidationError(
      `Duration must be an integer between ${MIN_DURATION_MONTHS} and ${MAX_DURATION_MONTHS} months. Received: ${durationMonths}`
    );
  }

  if (input.fixedRepaymentPaise !== undefined) {
    if (!Number.isSafeInteger(input.fixedRepaymentPaise) || input.fixedRepaymentPaise < principalPaise ||
        rateBps !== 0 || ratePeriod !== 'none' || method !== 'none') {
      throw new FinanceValidationError('Fixed repayment must be at least the principal, with no separate percentage terms.');
    }
    return;
  }

  if (rateBps === 0) {
    if (ratePeriod !== 'none' || method !== 'none') {
      throw new FinanceValidationError(
        `When rate is 0 bps, ratePeriod and method must both be 'none'. Received ratePeriod: '${ratePeriod}', method: '${method}'`
      );
    }
  } else {
    if (ratePeriod !== 'month' && ratePeriod !== 'year') {
      throw new FinanceValidationError(
        `For positive rate, ratePeriod must be 'month' or 'year'. Received: '${ratePeriod}'`
      );
    }
    if (method !== 'simple' && method !== 'compound_monthly') {
      throw new FinanceValidationError(
        `For positive rate, method must be 'simple' or 'compound_monthly'. Received: '${method}'`
      );
    }
  }
}

export function calculateFinance(input: FinanceInput): FinanceResult {
  validateFinanceInput(input);
  if (input.fixedRepaymentPaise !== undefined) {
    return { totalPaise: input.fixedRepaymentPaise, interestPaise: input.fixedRepaymentPaise - input.principalPaise,
      comparisons: { yearlySimplePercent: 'N/A', effectiveYearlyCompoundPercent: 'N/A' } };
  }

  const P = new FinanceDecimal(input.principalPaise);
  const r = new FinanceDecimal(input.rateBps).dividedBy(10000);
  const n = new FinanceDecimal(input.durationMonths);

  let rawTotal: InstanceType<typeof FinanceDecimal>;

  if (input.rateBps === 0) {
    rawTotal = P;
  } else if (input.method === 'simple') {
    if (input.ratePeriod === 'month') {
      // Simple, rate per month: total = P * (1 + r * n)
      rawTotal = P.times(new FinanceDecimal(1).plus(r.times(n)));
    } else {
      // Simple, rate per year: total = P * (1 + r * n / 12)
      rawTotal = P.times(new FinanceDecimal(1).plus(r.times(n).dividedBy(12)));
    }
  } else {
    // compound_monthly
    if (input.ratePeriod === 'month') {
      // Compound monthly, rate per month: total = P * (1 + r)^n
      rawTotal = P.times(new FinanceDecimal(1).plus(r).pow(n));
    } else {
      // Compound monthly, rate per year: monthly rate m = r / 12, total = P * (1 + m)^n
      const m = r.dividedBy(12);
      rawTotal = P.times(new FinanceDecimal(1).plus(m).pow(n));
    }
  }

  // Perform single half-up rounding to the nearest paise at the end of the calculation
  const roundedTotal = rawTotal.toDecimalPlaces(0, FinanceDecimal.ROUND_HALF_UP);
  const roundedInterest = roundedTotal.minus(P);

  // Overflow check: compare as Decimal against Number.MAX_SAFE_INTEGER before converting
  const maxSafe = new FinanceDecimal(Number.MAX_SAFE_INTEGER);
  if (roundedTotal.greaterThan(maxSafe) || roundedInterest.greaterThan(maxSafe)) {
    throw new FinanceOverflowError(
      `Financial calculation result exceeds Number.MAX_SAFE_INTEGER (${Number.MAX_SAFE_INTEGER})`
    );
  }

  // Comparisons (display only)
  let yearlySimpleStr: string;
  let effectiveCompoundStr: string;

  if (input.rateBps === 0) {
    yearlySimpleStr = '0.00';
    effectiveCompoundStr = '0.00';
  } else {
    // Yearly simple: r * 12 if monthly, else r
    const yearlySimple = input.ratePeriod === 'month' ? r.times(12) : r;
    yearlySimpleStr = yearlySimple
      .times(100)
      .toDecimalPlaces(2, FinanceDecimal.ROUND_HALF_UP)
      .toFixed(2);

    // Monthly rate m
    const m = input.ratePeriod === 'month' ? r : r.dividedBy(12);
    // Effective yearly rate, compound monthly: (1 + m)^12 - 1
    const effectiveCompound = new FinanceDecimal(1).plus(m).pow(12).minus(1);
    effectiveCompoundStr = effectiveCompound
      .times(100)
      .toDecimalPlaces(2, FinanceDecimal.ROUND_HALF_UP)
      .toFixed(2);
  }

  return {
    totalPaise: roundedTotal.toNumber(),
    interestPaise: roundedInterest.toNumber(),
    comparisons: {
      yearlySimplePercent: yearlySimpleStr,
      effectiveYearlyCompoundPercent: effectiveCompoundStr,
    },
  };
}
