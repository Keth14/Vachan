import { describe, it, expect } from 'vitest';
import { extractTerms } from '../../src/engines/language/terms';

describe('Term Classification and Semantic Extraction (SPEC 8.2 & 8.3)', () => {
  describe('A. Rate Extraction & Missing Period Detection (P1, P3, P4)', () => {
    it('extracts "2 percent per month" -> 200 bps, month', () => {
      const res = extractTerms('2 percent per month');
      expect(res.rateBps).toBe(200);
      expect(res.ratePeriod).toBe('month');
    });

    it('extracts "do rupaye saikda" -> 200 bps with EXPLICIT period missing (P3)', () => {
      const res = extractTerms('do rupaye saikda');
      expect(res.rateBps).toBe(200);
      expect(res.ratePeriod).toBe('missing');
    });

    it('extracts "2 rupaye saikda har mahine" -> 200 bps, month', () => {
      const res = extractTerms('2 rupaye saikda har mahine');
      expect(res.rateBps).toBe(200);
      expect(res.ratePeriod).toBe('month');
    });

    it('extracts "3% monthly" -> 300 bps, month', () => {
      const res = extractTerms('3% monthly');
      expect(res.rateBps).toBe(300);
      expect(res.ratePeriod).toBe('month');
    });

    it('extracts "24 percent per year" -> 2400 bps, year', () => {
      const res = extractTerms('24 percent per year');
      expect(res.rateBps).toBe(2400);
      expect(res.ratePeriod).toBe('year');
    });

    it('extracts "12 percent saalana" -> 1200 bps, year', () => {
      const res = extractTerms('12 percent saalana');
      expect(res.rateBps).toBe(1200);
      expect(res.ratePeriod).toBe('year');
    });

    it('extracts "1.75% monthly" -> 175 bps, month', () => {
      const res = extractTerms('1.75% monthly');
      expect(res.rateBps).toBe(175);
      expect(res.ratePeriod).toBe('month');
    });

    it('extracts "dedh percent" -> 150 bps, period missing', () => {
      const res = extractTerms('dedh percent');
      expect(res.rateBps).toBe(150);
      expect(res.ratePeriod).toBe('missing');
    });

    it('extracts "dedh rupaye saikda" -> 150 bps, period missing', () => {
      const res = extractTerms('dedh rupaye saikda');
      expect(res.rateBps).toBe(150);
      expect(res.ratePeriod).toBe('missing');
    });

    it('extracts "paanch rupaye per hundred per month" -> 500 bps, month', () => {
      const res = extractTerms('paanch rupaye per hundred per month');
      expect(res.rateBps).toBe(500);
      expect(res.ratePeriod).toBe('month');
    });

    it('treats "5 rupees per month" as money + monthly, NEVER a percentage rate (P4)', () => {
      const res = extractTerms('5 rupees per month');
      expect(res.rateBps).toBeUndefined();
      expect(res.principalPaise).toBe(500); // 5 rupees = 500 paise
    });

    it('extracts zero interest: "zero interest" / "byaj nahi" -> rate 0, period none, method none', () => {
      const res1 = extractTerms('zero interest');
      expect(res1.rateBps).toBe(0);
      expect(res1.ratePeriod).toBe('none');
      expect(res1.method).toBe('none');

      const res2 = extractTerms('byaj nahi');
      expect(res2.rateBps).toBe(0);
      expect(res2.ratePeriod).toBe('none');
      expect(res2.method).toBe('none');

      const res3 = extractTerms('बिना ब्याज');
      expect(res3.rateBps).toBe(0);
      expect(res3.ratePeriod).toBe('none');
      expect(res3.method).toBe('none');
    });

    it('rejects unsupported precision: "1.755 percent"', () => {
      const res = extractTerms('1.755 percent');
      expect(res.rateBps).toBeUndefined();
      expect(res.errors.some((e) => e.code === 'UNSUPPORTED_PRECISION')).toBe(true);
    });

    it('rejects out of range rate: "150 percent per month"', () => {
      const res = extractTerms('150 percent per month');
      expect(res.rateBps).toBeUndefined();
      expect(res.errors.some((e) => e.code === 'OUT_OF_RANGE')).toBe(true);
    });
  });

  describe('B. Duration Extraction & Refusal of Unsupported Units (P1, P5)', () => {
    it('extracts whole months: "12 months" -> 12', () => {
      expect(extractTerms('12 months').durationMonths).toBe(12);
    });

    it('extracts Hindi months: "barah mahine" -> 12', () => {
      expect(extractTerms('barah mahine').durationMonths).toBe(12);
    });

    it('extracts years converted to months: "ek saal" / "1 year" -> 12', () => {
      expect(extractTerms('ek saal').durationMonths).toBe(12);
      expect(extractTerms('1 year').durationMonths).toBe(12);
    });

    it('extracts multi-year: "do saal" -> 24', () => {
      expect(extractTerms('do saal').durationMonths).toBe(24);
    });

    it('extracts fractional year: "dedh saal" -> 18', () => {
      expect(extractTerms('dedh saal').durationMonths).toBe(18);
    });

    it('extracts year and month combo: "ek saal chhe mahine" -> 18', () => {
      expect(extractTerms('ek saal chhe mahine').durationMonths).toBe(18);
    });

    it('refuses days: "30 days" -> unsupported duration unit (P5)', () => {
      const res = extractTerms('30 days');
      expect(res.durationMonths).toBeUndefined();
      expect(res.unsupportedUnits.some((u) => u.unit === 'days')).toBe(true);
    });

    it('refuses calendar dates: "December mein" -> unsupported calendar date (P5)', () => {
      const res = extractTerms('December mein');
      expect(res.durationMonths).toBeUndefined();
      expect(res.unsupportedUnits.some((u) => u.unit === 'calendar_date')).toBe(true);
    });

    it('refuses weeks: "two weeks" -> unsupported duration unit (P5)', () => {
      const res = extractTerms('two weeks');
      expect(res.durationMonths).toBeUndefined();
      expect(res.unsupportedUnits.some((u) => u.unit === 'weeks')).toBe(true);
    });
  });

  describe('C. Method Extraction', () => {
    it('extracts simple interest: "simple interest" / "sadha byaj"', () => {
      expect(extractTerms('simple interest').method).toBe('simple');
      expect(extractTerms('sadha byaj').method).toBe('simple');
      expect(extractTerms('साधारण ब्याज').method).toBe('simple');
    });

    it('extracts compound interest: "compound" / "byaj pe byaj"', () => {
      expect(extractTerms('compound').method).toBe('compound_monthly');
      expect(extractTerms('byaj pe byaj').method).toBe('compound_monthly');
      expect(extractTerms('चक्रवृद्धि').method).toBe('compound_monthly');
    });
  });

  describe('D. Multi-term Natural Utterance Extraction', () => {
    it('extracts rate period and repayment duration cleanly from single utterance', () => {
      const res = extractTerms('2 percent per month for six months');
      expect(res.rateBps).toBe(200);
      expect(res.ratePeriod).toBe('month');
      expect(res.durationMonths).toBe(6);
    });

    it('extracts full deal: ₹50,000 at 2% monthly simple for 12 months', () => {
      const res = extractTerms(
        '50 hazaar rupaye 2 percent per month simple interest barah mahine ke liye'
      );
      expect(res.principalPaise).toBe(5000000);
      expect(res.rateBps).toBe(200);
      expect(res.ratePeriod).toBe('month');
      expect(res.method).toBe('simple');
      expect(res.durationMonths).toBe(12);
    });
  });

  describe('E. Context-Aware Classification (SPEC 8.2)', () => {
    it('leaves bare number unclassified when no expected field is supplied', () => {
      const res = extractTerms('10000');
      expect(res.principalPaise).toBeUndefined();
      expect(res.durationMonths).toBeUndefined();
      expect(res.unclassifiedNumbers).toHaveLength(1);
      expect(res.unclassifiedNumbers[0].value).toBe(10000);
    });

    it('interprets bare number as principal when expectedField is principal', () => {
      const res = extractTerms('10000', { expectedField: 'principal' });
      expect(res.principalPaise).toBe(1000000); // ₹10,000 = 1,000,000 paise
      expect(res.unclassifiedNumbers).toHaveLength(0);
    });

    it('interprets bare number as duration when expectedField is durationMonths', () => {
      const res = extractTerms('12', { expectedField: 'durationMonths' });
      expect(res.durationMonths).toBe(12);
      expect(res.unclassifiedNumbers).toHaveLength(0);
    });

    it('interprets bare number as rate (with missing period) when expectedField is rate', () => {
      const res = extractTerms('2', { expectedField: 'rate' });
      expect(res.rateBps).toBe(200);
      expect(res.ratePeriod).toBe('missing');
    });

    it('interprets period answer when expectedField is ratePeriod', () => {
      const resMonth = extractTerms('har mahine', { expectedField: 'ratePeriod' });
      expect(resMonth.ratePeriod).toBe('month');

      const resYear = extractTerms('saalana', { expectedField: 'ratePeriod' });
      expect(resYear.ratePeriod).toBe('year');
    });

    it('interprets method answer when expectedField is method', () => {
      const resSimple = extractTerms('sadha byaj', { expectedField: 'method' });
      expect(resSimple.method).toBe('simple');

      const resComp = extractTerms('byaj pe byaj', { expectedField: 'method' });
      expect(resComp.method).toBe('compound_monthly');
    });

    it('records error when expectedField principal input is invalid or out of range', () => {
      const res = extractTerms('fifty', { expectedField: 'principal' });
      expect(res.principalPaise).toBeUndefined();
      expect(res.errors.some((e) => e.code === 'BELOW_MINIMUM')).toBe(true);
    });

    it('records error when expectedField durationMonths input is out of range', () => {
      const res = extractTerms('200', { expectedField: 'durationMonths' });
      expect(res.durationMonths).toBeUndefined();
      expect(res.errors.some((e) => e.code === 'OUT_OF_RANGE')).toBe(true);
    });

    it('records error when rate expression has invalid number', () => {
      const res = extractTerms('kuchbhi percent');
      expect(res.rateBps).toBeUndefined();
      expect(res.errors.some((e) => e.field === 'rate')).toBe(true);
    });
  });
});
