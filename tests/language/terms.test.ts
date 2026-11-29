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

    it('treats "5 rupees per month" as neither a rate nor an accepted principal (P4 & bounds)', () => {
      const res = extractTerms('5 rupees per month');
      expect(res.rateBps).toBeUndefined();
      expect(res.ratePeriod).toBeUndefined();
      expect(res.principalPaise).toBeUndefined();
      expect(res.errors.some((e) => e.code === 'BELOW_MINIMUM' && e.field === 'principal')).toBe(true);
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

  describe('F. All-Candidate Ambiguity Detection (Pass 2 Review §2)', () => {
    it('detects "2% or 3%" as ambiguous rate without setting rateBps', () => {
      const res = extractTerms('2% or 3%');
      expect(res.rateBps).toBeUndefined();
      expect(res.ratePeriod).toBeUndefined();
      expect(res.principalPaise).toBeUndefined();
      expect(res.ambiguities.some((a) => a.field === 'rateBps' && a.candidates.includes(200) && a.candidates.includes(300))).toBe(true);
    });

    it('detects "2% per month or per year" as ambiguous ratePeriod without setting ratePeriod', () => {
      const res = extractTerms('2% per month or per year');
      expect(res.rateBps).toBe(200);
      expect(res.ratePeriod).toBeUndefined();
      expect(res.durationMonths).toBeUndefined();
      expect(res.ambiguities.some((a) => a.field === 'ratePeriod' && a.candidates.includes('month') && a.candidates.includes('year'))).toBe(true);
    });

    it('detects "simple or compound" as ambiguous method without setting method', () => {
      const res = extractTerms('simple or compound');
      expect(res.method).toBeUndefined();
      expect(res.ambiguities.some((a) => a.field === 'method' && a.candidates.includes('simple') && a.candidates.includes('compound_monthly'))).toBe(true);
    });

    it('detects "zero interest or 2%" as ambiguous rate without setting rateBps/ratePeriod/method', () => {
      const res = extractTerms('zero interest or 2%');
      expect(res.rateBps).toBeUndefined();
      expect(res.ratePeriod).toBeUndefined();
      expect(res.method).toBeUndefined();
      expect(res.ambiguities.some((a) => a.field === 'rateBps' && a.candidates.includes(0) && a.candidates.includes(200))).toBe(true);
    });

    it('detects "₹10000 or ₹20000" as ambiguous principal without setting principalPaise', () => {
      const res = extractTerms('₹10000 or ₹20000');
      expect(res.principalPaise).toBeUndefined();
      expect(res.ambiguities.some((a) => a.field === 'principalPaise' && a.candidates.includes(1000000) && a.candidates.includes(2000000))).toBe(true);
    });

    it('detects "6 months or 12 months" as ambiguous duration without setting durationMonths', () => {
      const res = extractTerms('6 months or 12 months');
      expect(res.durationMonths).toBeUndefined();
      expect(res.ambiguities.some((a) => a.field === 'durationMonths' && a.candidates.includes(6) && a.candidates.includes(12))).toBe(true);
    });

    it('propagates number-parser ambiguity "das ya bees hazaar rupaye" into ambiguities', () => {
      const res = extractTerms('das ya bees hazaar rupaye');
      expect(res.principalPaise).toBeUndefined();
      expect(res.ambiguities.some((a) => a.field === 'principalPaise' && a.candidates.includes(1000000) && a.candidates.includes(2000000))).toBe(true);
    });
  });

  describe('G. Separate Semantic Spans & Principal Bounds (Pass 2 Review §1 & §3)', () => {
    it('"2% per year for six mahine" retains annual rate and 6-month duration', () => {
      const res = extractTerms('2% per year for six mahine');
      expect(res.rateBps).toBe(200);
      expect(res.ratePeriod).toBe('year');
      expect(res.durationMonths).toBe(6);
      expect(res.principalPaise).toBeUndefined();
      expect(res.ambiguities).toHaveLength(0);
    });

    it('"2% for six mahine" retains 200 bps rate with period missing and 6-month duration', () => {
      const res = extractTerms('2% for six mahine');
      expect(res.rateBps).toBe(200);
      expect(res.ratePeriod).toBe('missing');
      expect(res.durationMonths).toBe(6);
      expect(res.principalPaise).toBeUndefined();
    });

    it('"2% per month for six months" retains monthly rate and 6-month duration', () => {
      const res = extractTerms('2% per month for six months');
      expect(res.rateBps).toBe(200);
      expect(res.ratePeriod).toBe('month');
      expect(res.durationMonths).toBe(6);
      expect(res.principalPaise).toBeUndefined();
    });

    it('"do rupaye saikda har mahine" retains monthly rate and does NOT classify "do rupaye" as principal', () => {
      const res = extractTerms('do rupaye saikda har mahine');
      expect(res.rateBps).toBe(200);
      expect(res.ratePeriod).toBe('month');
      expect(res.principalPaise).toBeUndefined();
      expect(res.errors).toHaveLength(0);
    });

    it('enforces principal bounds on currency-prefixed and currency-suffixed amounts', () => {
      const tooLow = extractTerms('₹50');
      expect(tooLow.principalPaise).toBeUndefined();
      expect(tooLow.errors.some((e) => e.code === 'BELOW_MINIMUM')).toBe(true);

      const tooHigh = extractTerms('2 crore rupees');
      expect(tooHigh.principalPaise).toBeUndefined();
      expect(tooHigh.errors.some((e) => e.code === 'OUT_OF_RANGE')).toBe(true);
    });

    it('does not classify interest charges or repayment amounts as principal', () => {
      const resInt = extractTerms('interest 500 rupees');
      expect(resInt.principalPaise).toBeUndefined();

      const resRepay = extractTerms('repay 12000 rupees');
      expect(resRepay.principalPaise).toBeUndefined();
    });
  });

  describe('H. Context Fallback Safety & Exact Year-to-Month (Pass 2 Review §5)', () => {
    it('never overrides unsupported units when expectedField is supplied', () => {
      for (const bad of ['30 days', 'two weeks', 'December mein']) {
        const res = extractTerms(bad, { expectedField: 'durationMonths' });
        expect(res.durationMonths).toBeUndefined();
        expect(res.unsupportedUnits.length).toBeGreaterThan(0);
      }
    });

    it('never overrides ambiguity when expectedField is supplied', () => {
      const durAmb = extractTerms('6 months or 12 months', { expectedField: 'durationMonths' });
      expect(durAmb.durationMonths).toBeUndefined();
      expect(durAmb.ambiguities.length).toBeGreaterThan(0);

      const rateAmb = extractTerms('2% or 3%', { expectedField: 'rate' });
      expect(rateAmb.rateBps).toBeUndefined();
      expect(rateAmb.ambiguities.length).toBeGreaterThan(0);
    });

    it('never overrides invalid principal bounds when expectedField is supplied', () => {
      const res = extractTerms('₹50', { expectedField: 'principal' });
      expect(res.principalPaise).toBeUndefined();
      expect(res.errors.some((e) => e.code === 'BELOW_MINIMUM')).toBe(true);
    });

    it('never rounds non-integral year-to-month conversions (1.1 years must not become 13 months)', () => {
      const res = extractTerms('1.1 years');
      expect(res.durationMonths).toBeUndefined();
      expect(res.errors.some((e) => e.code === 'UNSUPPORTED_PRECISION' && e.field === 'durationMonths')).toBe(true);
    });

    it('rejects malformed grouping and empty inputs safely', () => {
      const mal = extractTerms('1,000,00', { expectedField: 'principal' });
      expect(mal.principalPaise).toBeUndefined();
      expect(mal.errors.some((e) => e.code === 'MALFORMED_GROUPING')).toBe(true);

      const empty = extractTerms('');
      expect(empty.principalPaise).toBeUndefined();
      expect(empty.errors).toHaveLength(0);
    });

    it('surfaces ambiguous unclassified bare numbers ("10000 or 20000")', () => {
      const res = extractTerms('10000 or 20000');
      expect(res.principalPaise).toBeUndefined();
      expect(res.ambiguities.some((a) => a.field === 'unclassified')).toBe(true);
    });

    it('rejects out-of-range durations (>120 months) in all duration formats', () => {
      for (const bad of ['150 months', '15 saal', '15 saal 1 mahine']) {
        const res = extractTerms(bad);
        expect(res.durationMonths).toBeUndefined();
        expect(res.errors.some((e) => e.code === 'OUT_OF_RANGE' && e.field === 'durationMonths')).toBe(true);
      }
    });

    it('rejects out-of-range and unsupported precision in saikda rates', () => {
      const prec = extractTerms('1.755 rupaye saikda');
      expect(prec.rateBps).toBeUndefined();
      expect(prec.errors.some((e) => e.code === 'UNSUPPORTED_PRECISION')).toBe(true);

      const oor = extractTerms('150 rupaye saikda');
      expect(oor.rateBps).toBeUndefined();
      expect(oor.errors.some((e) => e.code === 'OUT_OF_RANGE')).toBe(true);
    });

    it('handles contextual ambiguity and errors for rate, principal, and durationMonths', () => {
      const pAmb = extractTerms('10000 or 20000', { expectedField: 'principal' });
      expect(pAmb.principalPaise).toBeUndefined();
      expect(pAmb.ambiguities.some((a) => a.field === 'principalPaise')).toBe(true);

      const dAmb = extractTerms('6 or 12', { expectedField: 'durationMonths' });
      expect(dAmb.durationMonths).toBeUndefined();
      expect(dAmb.ambiguities.some((a) => a.field === 'durationMonths')).toBe(true);

      const rAmb = extractTerms('2 or 3', { expectedField: 'rate' });
      expect(rAmb.rateBps).toBeUndefined();
      expect(rAmb.ambiguities.some((a) => a.field === 'rateBps')).toBe(true);

      const rZero = extractTerms('0', { expectedField: 'rate' });
      expect(rZero.rateBps).toBe(0);
      expect(rZero.ratePeriod).toBe('none');

      const rPrec = extractTerms('1.755', { expectedField: 'rate' });
      expect(rPrec.rateBps).toBeUndefined();
      expect(rPrec.errors.some((e) => e.code === 'UNSUPPORTED_PRECISION')).toBe(true);

      const rOor = extractTerms('150', { expectedField: 'rate' });
      expect(rOor.rateBps).toBeUndefined();
      expect(rOor.errors.some((e) => e.code === 'OUT_OF_RANGE')).toBe(true);
    });
  });
});
