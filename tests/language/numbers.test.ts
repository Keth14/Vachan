import { describe, it, expect } from 'vitest';
import { parseNumber } from '../../src/engines/language/numbers';

describe('Exact Number Parsing Engine (SPEC 8.1 & 8.3, Acceptance P1 & P2)', () => {
  describe('A. SPEC 8.3 Number Vectors', () => {
    const vectors: Array<[string, number]> = [
      ['10,000', 10000],
      ['₹10000', 10000],
      ['Rs. 1,00,000', 100000],
      ['ten thousand rupees', 10000],
      ['das hazaar rupaye', 10000],
      ['दस हज़ार रुपये', 10000],
      ['bees hazaar rupaye', 20000],
      ['fifty hazaar', 50000],
      ['pachas hazaar', 50000],
      ['dedh sau', 150],
      ['dedh lakh', 150000],
      ['dhai hazaar', 2500],
      ['sawa lakh', 125000],
      ['sadhe teen hazaar', 3500],
      ['pachis sau', 2500],
      ['ek hazaar paanch sau', 1500],
      ['ten thousand five hundred', 10500],
      ['1.5 lakh', 150000],
      ['2 lakh 50 hazaar', 250000],
      ['१०,०००', 10000],
      ['ek crore', 10000000],
    ];

    for (const [input, expected] of vectors) {
      it(`parses vector "${input}" -> ${expected}`, () => {
        const res = parseNumber(input);
        expect(res.status).toBe('valid');
        if (res.status === 'valid') {
          expect(res.value).toBe(expected);
        }
      });
    }
  });

  describe('B. Ambiguity Detection (SPEC 8.3 & 8.5)', () => {
    it('detects alternative numbers as ambiguous ("das ya bees hazaar")', () => {
      const res = parseNumber('das ya bees hazaar');
      expect(res.status).toBe('ambiguous');
      if (res.status === 'ambiguous') {
        expect(res.candidates).toEqual([10000, 20000]);
      }
    });

    it('detects digit alternative numbers as ambiguous ("10,000 or 20,000")', () => {
      const res = parseNumber('10,000 or 20,000');
      expect(res.status).toBe('ambiguous');
      if (res.status === 'ambiguous') {
        expect(res.candidates).toEqual([10000, 20000]);
      }
    });

    it('detects 3-way disjunction ("ten or twenty or thirty thousand")', () => {
      const res = parseNumber('ten or twenty or thirty thousand');
      expect(res.status).toBe('ambiguous');
      if (res.status === 'ambiguous') {
        expect(res.candidates).toEqual([10000, 20000, 30000]);
      }
    });

    it('detects Devanagari disjunction ("दस या बीस हज़ार")', () => {
      const res = parseNumber('दस या बीस हज़ार');
      expect(res.status).toBe('ambiguous');
      if (res.status === 'ambiguous') {
        expect(res.candidates).toEqual([10000, 20000]);
      }
    });
  });

  describe('E. Strict Grammar & Malformed Input Regression Cases', () => {
    it('rejects "10000 not 20000" instead of skipping "not" and summing', () => {
      const res = parseNumber('10000 not 20000');
      expect(res.status).toBe('error');
      if (res.status === 'error') {
        expect(res.code).toBe('UNRECOGNIZED');
      }
    });

    it('rejects adjacent unrelated numbers "10000 20000"', () => {
      const res = parseNumber('10000 20000');
      expect(res.status).toBe('error');
      if (res.status === 'error') {
        expect(res.code).toBe('UNRECOGNIZED');
      }
    });

    it('rejects currency-prefixed negative "₹-10000"', () => {
      const res = parseNumber('₹-10000');
      expect(res.status).toBe('error');
      if (res.status === 'error') {
        expect(res.code).toBe('NEGATIVE_NOT_ALLOWED');
      }
    });

    it('rejects oversized digit strings without returning unsafe integers or Infinity', () => {
      const res = parseNumber('99999999999999999999');
      expect(res.status).toBe('error');
      if (res.status === 'error') {
        expect(res.code).toBe('OUT_OF_RANGE');
      }
    });

    it('rejects malformed decimal expressions ("1.2.3", "1..5", ".5", "1.")', () => {
      for (const bad of ['1.2.3', '1..5', '.5', '1.']) {
        const res = parseNumber(bad);
        expect(res.status, `Expected error for "${bad}"`).toBe('error');
      }
    });

    it('rejects repeated or invalid multiplier sequences', () => {
      for (const bad of ['lakh lakh', 'hazaar hazaar', 'ek lakh lakh', 'ek lakh do crore']) {
        const res = parseNumber(bad);
        expect(res.status, `Expected error for "${bad}"`).toBe('error');
      }
    });

    it('parses unhyphenated English compound tens ("twenty five") and "two hundred thousand"', () => {
      const r1 = parseNumber('twenty five');
      expect(r1.status).toBe('valid');
      if (r1.status === 'valid') expect(r1.value).toBe(25);

      const r2 = parseNumber('two hundred thousand');
      expect(r2.status).toBe('valid');
      if (r2.status === 'valid') expect(r2.value).toBe(200000);
    });

    it('rejects incomplete "sadhe", standalone "sawa", and malformed disjunctions', () => {
      for (const bad of ['sadhe', 'sadhe abc', 'sawa', 'or 10000', '10000 or']) {
        const res = parseNumber(bad);
        expect(res.status, `Expected error for "${bad}"`).toBe('error');
      }
    });

    it('rejects oversized multiplier expressions exceeding MAX_SAFE_INTEGER', () => {
      const res = parseNumber('100000000000 crore');
      expect(res.status).toBe('error');
      if (res.status === 'error') {
        expect(res.code).toBe('OUT_OF_RANGE');
      }
    });
  });

  describe('C. Decimal Precision & Validation', () => {
    it('supports up to 2 decimal places in rates/numbers (e.g., 1.75)', () => {
      const res = parseNumber('1.75');
      expect(res.status).toBe('valid');
      if (res.status === 'valid') {
        expect(res.value).toBe(1.75);
        expect(res.decimalPlaces).toBe(2);
      }
    });

    it('rejects unsupported decimal precision (>2 decimal places, e.g. 1.755)', () => {
      const res = parseNumber('1.755');
      expect(res.status).toBe('error');
      if (res.status === 'error') {
        expect(res.code).toBe('UNSUPPORTED_PRECISION');
      }
    });

    it('rejects negative numbers', () => {
      const res = parseNumber('-10000');
      expect(res.status).toBe('error');
      if (res.status === 'error') {
        expect(res.code).toBe('NEGATIVE_NOT_ALLOWED');
      }
    });

    it('rejects malformed digit groupings', () => {
      const res = parseNumber('1,000,00');
      expect(res.status).toBe('error');
      if (res.status === 'error') {
        expect(res.code).toBe('MALFORMED_GROUPING');
      }
    });
  });

  describe('D. Bounds & Limits Validation in Context', () => {
    it('identifies values below principal minimum (₹100) when context is principal', () => {
      const res = parseNumber('fifty', { expectedField: 'principal' });
      expect(res.status).toBe('error');
      if (res.status === 'error') {
        expect(res.code).toBe('BELOW_MINIMUM');
      }
    });

    it('identifies values above principal maximum (₹1 crore) when context is principal', () => {
      const res = parseNumber('do crore', { expectedField: 'principal' });
      expect(res.status).toBe('error');
      if (res.status === 'error') {
        expect(res.code).toBe('OUT_OF_RANGE');
      }
    });

    it('identifies duration values outside bounds (1-120 months) when context is duration', () => {
      const resHigh = parseNumber('200', { expectedField: 'durationMonths' });
      expect(resHigh.status).toBe('error');
      if (resHigh.status === 'error') {
        expect(resHigh.code).toBe('OUT_OF_RANGE');
      }

      const resLow = parseNumber('0', { expectedField: 'durationMonths' });
      expect(resLow.status).toBe('error');
      if (resLow.status === 'error') {
        expect(resLow.code).toBe('OUT_OF_RANGE');
      }
    });

    it('returns error when input contains only currency markers without numbers', () => {
      const res = parseNumber('rupaye');
      expect(res.status).toBe('error');
      if (res.status === 'error') {
        expect(res.code).toBe('UNRECOGNIZED');
      }
    });

    it('returns error when input contains completely unrecognized words', () => {
      const res = parseNumber('kuchbhi anjaana');
      expect(res.status).toBe('error');
      if (res.status === 'error') {
        expect(res.code).toBe('UNRECOGNIZED');
      }
    });
  });
});
