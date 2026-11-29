import { describe, it, expect } from 'vitest';
import {
  calculateFinance,
  FinanceOverflowError,
  FinanceValidationError,
  type FinanceInput,
} from '../../src/engines/finance/finance';

describe('Deterministic Finance Engine', () => {
  describe('Required Test Vectors (SPEC 7.3)', () => {
    it('F-A: 10,000 @ 2%/mo simple 12mo', () => {
      const result = calculateFinance({
        principalPaise: 1000000,
        rateBps: 200,
        ratePeriod: 'month',
        method: 'simple',
        durationMonths: 12,
      });
      expect(result.totalPaise).toBe(1240000);
      expect(result.interestPaise).toBe(240000);
      expect(result.comparisons.yearlySimplePercent).toBe('24.00');
      expect(result.comparisons.effectiveYearlyCompoundPercent).toBe('26.82');
    });

    it('F-B: 10,000 @ 2%/mo compound 12mo', () => {
      const result = calculateFinance({
        principalPaise: 1000000,
        rateBps: 200,
        ratePeriod: 'month',
        method: 'compound_monthly',
        durationMonths: 12,
      });
      expect(result.totalPaise).toBe(1268242);
      expect(result.interestPaise).toBe(268242);
      expect(result.comparisons.yearlySimplePercent).toBe('24.00');
      expect(result.comparisons.effectiveYearlyCompoundPercent).toBe('26.82');
    });

    it('F-C1: 20,000 @ 3%/mo simple 12mo', () => {
      const result = calculateFinance({
        principalPaise: 2000000,
        rateBps: 300,
        ratePeriod: 'month',
        method: 'simple',
        durationMonths: 12,
      });
      expect(result.totalPaise).toBe(2720000);
      expect(result.interestPaise).toBe(720000);
      expect(result.comparisons.yearlySimplePercent).toBe('36.00');
      expect(result.comparisons.effectiveYearlyCompoundPercent).toBe('42.58');
    });

    it('F-C2: 20,000 @ 3%/mo compound 12mo', () => {
      const result = calculateFinance({
        principalPaise: 2000000,
        rateBps: 300,
        ratePeriod: 'month',
        method: 'compound_monthly',
        durationMonths: 12,
      });
      expect(result.totalPaise).toBe(2851522);
      expect(result.interestPaise).toBe(851522);
      expect(result.comparisons.yearlySimplePercent).toBe('36.00');
      expect(result.comparisons.effectiveYearlyCompoundPercent).toBe('42.58');
    });

    it('F-D1: 17,850 @ 2%/mo simple 12mo', () => {
      const result = calculateFinance({
        principalPaise: 1785000,
        rateBps: 200,
        ratePeriod: 'month',
        method: 'simple',
        durationMonths: 12,
      });
      expect(result.totalPaise).toBe(2213400);
      expect(result.interestPaise).toBe(428400);
      expect(result.comparisons.yearlySimplePercent).toBe('24.00');
      expect(result.comparisons.effectiveYearlyCompoundPercent).toBe('26.82');
    });

    it('F-D2: 17,850 @ 2%/mo compound 12mo', () => {
      const result = calculateFinance({
        principalPaise: 1785000,
        rateBps: 200,
        ratePeriod: 'month',
        method: 'compound_monthly',
        durationMonths: 12,
      });
      expect(result.totalPaise).toBe(2263812);
      expect(result.interestPaise).toBe(478812);
      expect(result.comparisons.yearlySimplePercent).toBe('24.00');
      expect(result.comparisons.effectiveYearlyCompoundPercent).toBe('26.82');
    });

    it('F-E1: 10,000 @ 1.75%/mo simple 7mo', () => {
      const result = calculateFinance({
        principalPaise: 1000000,
        rateBps: 175,
        ratePeriod: 'month',
        method: 'simple',
        durationMonths: 7,
      });
      expect(result.totalPaise).toBe(1122500);
      expect(result.interestPaise).toBe(122500);
      expect(result.comparisons.yearlySimplePercent).toBe('21.00');
      expect(result.comparisons.effectiveYearlyCompoundPercent).toBe('23.14');
    });

    it('F-E2: 10,000 @ 1.75%/mo compound 7mo', () => {
      const result = calculateFinance({
        principalPaise: 1000000,
        rateBps: 175,
        ratePeriod: 'month',
        method: 'compound_monthly',
        durationMonths: 7,
      });
      expect(result.totalPaise).toBe(1129122);
      expect(result.interestPaise).toBe(129122);
      expect(result.comparisons.yearlySimplePercent).toBe('21.00');
      expect(result.comparisons.effectiveYearlyCompoundPercent).toBe('23.14');
    });

    it('F-F1: 10,000 @ 24%/yr simple 12mo', () => {
      const result = calculateFinance({
        principalPaise: 1000000,
        rateBps: 2400,
        ratePeriod: 'year',
        method: 'simple',
        durationMonths: 12,
      });
      expect(result.totalPaise).toBe(1240000);
      expect(result.interestPaise).toBe(240000);
      expect(result.comparisons.yearlySimplePercent).toBe('24.00');
      expect(result.comparisons.effectiveYearlyCompoundPercent).toBe('26.82');
    });

    it('F-F2: 10,000 @ 24%/yr compound 12mo', () => {
      const result = calculateFinance({
        principalPaise: 1000000,
        rateBps: 2400,
        ratePeriod: 'year',
        method: 'compound_monthly',
        durationMonths: 12,
      });
      expect(result.totalPaise).toBe(1268242);
      expect(result.interestPaise).toBe(268242);
      expect(result.comparisons.yearlySimplePercent).toBe('24.00');
      expect(result.comparisons.effectiveYearlyCompoundPercent).toBe('26.82');
    });

    it('F-G1: 10,000 @ 12%/yr simple 18mo', () => {
      const result = calculateFinance({
        principalPaise: 1000000,
        rateBps: 1200,
        ratePeriod: 'year',
        method: 'simple',
        durationMonths: 18,
      });
      expect(result.totalPaise).toBe(1180000);
      expect(result.interestPaise).toBe(180000);
      expect(result.comparisons.yearlySimplePercent).toBe('12.00');
      expect(result.comparisons.effectiveYearlyCompoundPercent).toBe('12.68');
    });

    it('F-G2: 10,000 @ 12%/yr compound 18mo', () => {
      const result = calculateFinance({
        principalPaise: 1000000,
        rateBps: 1200,
        ratePeriod: 'year',
        method: 'compound_monthly',
        durationMonths: 18,
      });
      expect(result.totalPaise).toBe(1196147);
      expect(result.interestPaise).toBe(196147);
      expect(result.comparisons.yearlySimplePercent).toBe('12.00');
      expect(result.comparisons.effectiveYearlyCompoundPercent).toBe('12.68');
    });

    it('F-H: 5,000 @ 0% none 12mo', () => {
      const result = calculateFinance({
        principalPaise: 500000,
        rateBps: 0,
        ratePeriod: 'none',
        method: 'none',
        durationMonths: 12,
      });
      expect(result.totalPaise).toBe(500000);
      expect(result.interestPaise).toBe(0);
      expect(result.comparisons.yearlySimplePercent).toBe('0.00');
      expect(result.comparisons.effectiveYearlyCompoundPercent).toBe('0.00');
    });

    it('F-T: 150 @ 0.01%/mo simple 1mo (exact half-paise rounding up to 2 paise)', () => {
      const result = calculateFinance({
        principalPaise: 15000,
        rateBps: 1,
        ratePeriod: 'month',
        method: 'simple',
        durationMonths: 1,
      });
      expect(result.totalPaise).toBe(15002);
      expect(result.interestPaise).toBe(2);
      expect(result.comparisons.yearlySimplePercent).toBe('0.12');
    });

    it('F-U1: 10,000 @ 2%/mo simple 1mo', () => {
      const result = calculateFinance({
        principalPaise: 1000000,
        rateBps: 200,
        ratePeriod: 'month',
        method: 'simple',
        durationMonths: 1,
      });
      expect(result.totalPaise).toBe(1020000);
      expect(result.interestPaise).toBe(20000);
      expect(result.comparisons.yearlySimplePercent).toBe('24.00');
    });

    it('F-U2: 50,000 @ 36%/yr simple 6mo', () => {
      const result = calculateFinance({
        principalPaise: 5000000,
        rateBps: 3600,
        ratePeriod: 'year',
        method: 'simple',
        durationMonths: 6,
      });
      expect(result.totalPaise).toBe(5900000);
      expect(result.interestPaise).toBe(900000);
      expect(result.comparisons.yearlySimplePercent).toBe('36.00');
      expect(result.comparisons.effectiveYearlyCompoundPercent).toBe('42.58');
    });

    it('F-U3: 50,000 @ 36%/yr compound 6mo', () => {
      const result = calculateFinance({
        principalPaise: 5000000,
        rateBps: 3600,
        ratePeriod: 'year',
        method: 'compound_monthly',
        durationMonths: 6,
      });
      expect(result.totalPaise).toBe(5970261);
      expect(result.interestPaise).toBe(970261);
      expect(result.comparisons.yearlySimplePercent).toBe('36.00');
      expect(result.comparisons.effectiveYearlyCompoundPercent).toBe('42.58');
    });
  });

  describe('Additional Rounding Boundary Test', () => {
    it('₹150 principal, 0.01% annual simple interest, 4 months produces exactly ₹150.01', () => {
      const result = calculateFinance({
        principalPaise: 15000,
        rateBps: 1,
        ratePeriod: 'year',
        method: 'simple',
        durationMonths: 4,
      });
      expect(result.totalPaise).toBe(15001);
      expect(result.interestPaise).toBe(1);
    });
  });

  describe('Overflow and Bounds Tests (SPEC 7.4)', () => {
    it('₹1 crore @ 100%/month compound 120mo throws FinanceOverflowError with E_OVERFLOW', () => {
      expect(() =>
        calculateFinance({
          principalPaise: 1000000000, // ₹1 crore
          rateBps: 10000, // 100%
          ratePeriod: 'month',
          method: 'compound_monthly',
          durationMonths: 120,
        })
      ).toThrow(FinanceOverflowError);

      try {
        calculateFinance({
          principalPaise: 1000000000,
          rateBps: 10000,
          ratePeriod: 'month',
          method: 'compound_monthly',
          durationMonths: 120,
        });
      } catch (err) {
        expect(err).toBeInstanceOf(FinanceOverflowError);
        expect((err as FinanceOverflowError).code).toBe('E_OVERFLOW');
      }
    });

    it('₹1 crore @ 100%/year compound 120mo is large but valid safe integer', () => {
      const result = calculateFinance({
        principalPaise: 1000000000,
        rateBps: 10000,
        ratePeriod: 'year',
        method: 'compound_monthly',
        durationMonths: 120,
      });
      expect(Number.isSafeInteger(result.totalPaise)).toBe(true);
      expect(Number.isSafeInteger(result.interestPaise)).toBe(true);
      expect(result.totalPaise).toBeGreaterThan(1000000000);
    });

    it('Maximum simple interest case returns exact integer results', () => {
      const result = calculateFinance({
        principalPaise: 1000000000, // ₹1 crore
        rateBps: 10000, // 100% per month
        ratePeriod: 'month',
        method: 'simple',
        durationMonths: 120,
      });
      expect(result.interestPaise).toBe(120000000000);
      expect(result.totalPaise).toBe(121000000000);
      expect(Number.isSafeInteger(result.totalPaise)).toBe(true);
    });
  });

  describe('Properties and Validation', () => {
    it('Compound total >= simple total for same inputs', () => {
      const inputSimple: FinanceInput = {
        principalPaise: 5000000,
        rateBps: 250,
        ratePeriod: 'month',
        method: 'simple',
        durationMonths: 12,
      };
      const inputCompound: FinanceInput = {
        ...inputSimple,
        method: 'compound_monthly',
      };
      const simpleRes = calculateFinance(inputSimple);
      const compoundRes = calculateFinance(inputCompound);
      expect(compoundRes.totalPaise).toBeGreaterThanOrEqual(simpleRes.totalPaise);
    });

    it('Total never decreases when duration increases for rate > 0', () => {
      const res6 = calculateFinance({
        principalPaise: 2000000,
        rateBps: 200,
        ratePeriod: 'month',
        method: 'simple',
        durationMonths: 6,
      });
      const res12 = calculateFinance({
        principalPaise: 2000000,
        rateBps: 200,
        ratePeriod: 'month',
        method: 'simple',
        durationMonths: 12,
      });
      expect(res12.totalPaise).toBeGreaterThan(res6.totalPaise);
    });

    it('Zero interest duration changes do not change total', () => {
      const res1 = calculateFinance({
        principalPaise: 500000,
        rateBps: 0,
        ratePeriod: 'none',
        method: 'none',
        durationMonths: 1,
      });
      const res12 = calculateFinance({
        principalPaise: 500000,
        rateBps: 0,
        ratePeriod: 'none',
        method: 'none',
        durationMonths: 12,
      });
      expect(res1.totalPaise).toBe(res12.totalPaise);
    });

    it('Rejects out-of-range principal, rate, and duration', () => {
      // Principal below 10,000 paise (₹100)
      expect(() =>
        calculateFinance({
          principalPaise: 9999,
          rateBps: 100,
          ratePeriod: 'month',
          method: 'simple',
          durationMonths: 12,
        })
      ).toThrow(FinanceValidationError);

      // Principal above ₹1 crore (1,000,000,000 paise)
      expect(() =>
        calculateFinance({
          principalPaise: 1000000001,
          rateBps: 100,
          ratePeriod: 'month',
          method: 'simple',
          durationMonths: 12,
        })
      ).toThrow(FinanceValidationError);

      // Rate below 0 or above 10000 bps
      expect(() =>
        calculateFinance({
          principalPaise: 100000,
          rateBps: -1,
          ratePeriod: 'month',
          method: 'simple',
          durationMonths: 12,
        })
      ).toThrow(FinanceValidationError);

      expect(() =>
        calculateFinance({
          principalPaise: 100000,
          rateBps: 10001,
          ratePeriod: 'month',
          method: 'simple',
          durationMonths: 12,
        })
      ).toThrow(FinanceValidationError);

      // Duration below 1 or above 120
      expect(() =>
        calculateFinance({
          principalPaise: 100000,
          rateBps: 100,
          ratePeriod: 'month',
          method: 'simple',
          durationMonths: 0,
        })
      ).toThrow(FinanceValidationError);

      expect(() =>
        calculateFinance({
          principalPaise: 100000,
          rateBps: 100,
          ratePeriod: 'month',
          method: 'simple',
          durationMonths: 121,
        })
      ).toThrow(FinanceValidationError);

      // Non-integer inputs
      expect(() =>
        calculateFinance({
          principalPaise: 100000.5,
          rateBps: 100,
          ratePeriod: 'month',
          method: 'simple',
          durationMonths: 12,
        })
      ).toThrow(FinanceValidationError);
    });

    it('Enforces zero-interest rule: rateBps=0 requires ratePeriod=none and method=none', () => {
      expect(() =>
        calculateFinance({
          principalPaise: 100000,
          rateBps: 0,
          ratePeriod: 'month',
          method: 'simple',
          durationMonths: 12,
        })
      ).toThrow(FinanceValidationError);

      expect(() =>
        calculateFinance({
          principalPaise: 100000,
          rateBps: 100,
          ratePeriod: 'none',
          method: 'none',
          durationMonths: 12,
        })
      ).toThrow(FinanceValidationError);
    });
  });
});
