import { describe, it, expect } from 'vitest';
import {
  parseNumber,
  extractTerms,
  interpretConsent,
  lookupNumberWord,
} from '../../src/engines/language';

describe('Final Pass 2 Consolidated Regression Corpus', () => {
  describe('Section 2: Number Grammar Regression Tests', () => {
    it('parses hierarchical English and Indian numbers correctly', () => {
      expect(parseNumber('hundred thousand')).toMatchObject({ status: 'valid', value: 100000 });
      expect(parseNumber('one hundred thousand')).toMatchObject({ status: 'valid', value: 100000 });
      expect(parseNumber('two hundred fifty thousand')).toMatchObject({ status: 'valid', value: 250000 });
      expect(parseNumber('tirsath hazaar')).toMatchObject({ status: 'valid', value: 63000 });
      expect(parseNumber('sarsath hazaar')).toMatchObject({ status: 'valid', value: 67000 });
      expect(parseNumber('ek lakh pachaas hazaar paanch sau')).toMatchObject({ status: 'valid', value: 150500 });
    });

    it('safely rejects malformed or unimplemented decimal/word numbers without silent wrong values', () => {
      expect(parseNumber('one point five lakh').status).toBe('error');
      expect(parseNumber('.5 lakh').status).toBe('error');
      expect(parseNumber('5. lakh').status).toBe('error');
      expect(parseNumber('10000 not 20000').status).toBe('error');
      expect(parseNumber('10000 20000').status).toBe('error');
      expect(parseNumber('ek do hazaar').status).toBe('error');
      expect(parseNumber('5 6 hazaar').status).toBe('error');
      expect(parseNumber('ten lakh crore').status).toBe('error');
      expect(parseNumber('lakh lakh').status).toBe('error');
    });
  });

  describe('Section 3: Ambiguous Lexical Collisions', () => {
    it('removes colliding variants "no", "so", "che", "tera" from lexicon while keeping "nau", "sau", 63/67/79', () => {
      expect(lookupNumberWord('no')).toBeUndefined();
      expect(lookupNumberWord('so')).toBeUndefined();
      expect(lookupNumberWord('che')).toBeUndefined();
      expect(lookupNumberWord('tera')).toBeUndefined();
      expect(lookupNumberWord('nau')?.value).toBe(9);
      expect(lookupNumberWord('sau')?.value).toBe(100);
      expect(lookupNumberWord('tirsath')?.value).toBe(63);
      expect(lookupNumberWord('sarsath')?.value).toBe(67);
      expect(lookupNumberWord('unyaasi')?.value).toBe(79);
    });

    it('never turns "no" or "so" into 9 or 100 in context', () => {
      const noRate = extractTerms('no', { expectedField: 'rate' });
      expect(noRate.rateBps).toBeUndefined();

      const noDur = extractTerms('no', { expectedField: 'durationMonths' });
      expect(noDur.durationMonths).toBeUndefined();

      const soRate = extractTerms('so', { expectedField: 'rate' });
      expect(soRate.rateBps).toBeUndefined();

      const soDur = extractTerms('so', { expectedField: 'durationMonths' });
      expect(soDur.durationMonths).toBeUndefined();
    });

    it('handles "no interest", "so 10000 rupees", "no 10000 rupees", "I do 10000 rupees" safely', () => {
      const noInt = extractTerms('no interest');
      expect(noInt.rateBps).not.toBe(900);

      const soMoney = extractTerms('so 10000 rupees');
      expect(soMoney.principalPaise).toBe(1000000); // never 10100 * 100

      const noMoney = extractTerms('no 10000 rupees');
      expect(noMoney.principalPaise).toBeUndefined();
      expect(noMoney.errors.some((e) => e.code === 'NEGATED_VALUE')).toBe(true);

      const noMoneyCtx = extractTerms('no 10000 rupees', { expectedField: 'principal' });
      expect(noMoneyCtx.principalPaise).toBeUndefined();
      expect(noMoneyCtx.errors.some((e) => e.code === 'NEGATED_VALUE')).toBe(true);

      const iDoMoney = extractTerms('I do 10000 rupees');
      expect(iDoMoney.principalPaise).toBe(1000000); // never 10002 * 100
    });
  });

  describe('Section 4: Negation and Qualified Financial Terms', () => {
    it('never treats negated methods as affirmative or infers the opposite method', () => {
      for (const phrase of [
        'byaj pe byaj nahi',
        'sadha byaj nahi',
        'simple nahi compound',
        'not simple interest',
        'non compound',
        'compound interest nahi',
      ]) {
        const res = extractTerms(phrase);
        expect(res.method, `Method must be undefined for "${phrase}"`).toBeUndefined();
        expect(res.rateBps, `Rate must not be set for "${phrase}"`).toBeUndefined();
      }
    });

    it('surfaces ambiguity/conflict for "byaj nahi 2 percent", "zero interest or 2%", and "2 percent nahi 3 percent"', () => {
      const r1 = extractTerms('byaj nahi 2 percent');
      expect(r1.rateBps).toBeUndefined();
      expect(r1.ambiguities.some((a) => a.field === 'rateBps')).toBe(true);

      const r2 = extractTerms('zero interest or 2%');
      expect(r2.rateBps).toBeUndefined();
      expect(r2.ambiguities.some((a) => a.field === 'rateBps')).toBe(true);

      const r3 = extractTerms('2 percent nahi 3 percent');
      expect(r3.rateBps).toBeUndefined();
      expect(r3.ambiguities.some((a) => a.field === 'rateBps')).toBe(true);
    });

    it('supports "zero percent" and "0 percent" as zero interest', () => {
      for (const phrase of ['zero percent', '0 percent', 'zero interest', 'byaj nahi', 'bina byaj', '0%']) {
        const res = extractTerms(phrase);
        expect(res.rateBps).toBe(0);
        expect(res.ratePeriod).toBe('none');
        expect(res.method).toBe('none');
      }
    });
  });

  describe('Section 5: Rate Spans and Unsupported Intervals', () => {
    it('rejects ".5%" and "-2%" without turning them into 500 bps or +200 bps', () => {
      const dot5 = extractTerms('.5%');
      expect(dot5.rateBps).toBeUndefined();
      expect(dot5.errors.length).toBeGreaterThan(0);

      const neg2 = extractTerms('-2%');
      expect(neg2.rateBps).toBeUndefined();
      expect(neg2.errors.some((e) => e.code === 'NEGATIVE_NOT_ALLOWED')).toBe(true);
    });

    it('rejects unsupported rate intervals without setting duration or missing-period prompt', () => {
      for (const phrase of [
        '2% per week',
        '2% per day',
        '2% quarterly',
        '5 percent every 3 months',
        '2 percent per 6 months',
      ]) {
        const res = extractTerms(phrase);
        expect(res.ratePeriod, `ratePeriod must not be 'missing' for "${phrase}"`).toBeUndefined();
        expect(res.durationMonths, `durationMonths must be undefined for "${phrase}"`).toBeUndefined();
        expect(res.errors.some((e) => e.code === 'UNSUPPORTED_RATE_PERIOD')).toBe(true);
      }

      const quarterWithDur = extractTerms('5 percent per quarter 12 months');
      expect(quarterWithDur.ratePeriod).toBeUndefined();
      expect(quarterWithDur.durationMonths).toBe(12);
      expect(quarterWithDur.errors.some((e) => e.code === 'UNSUPPORTED_RATE_PERIOD')).toBe(true);
    });
  });

  describe('Section 6: Semantic Role Separation', () => {
    it('extracts complete multi-term utterances accurately', () => {
      const u1 = extractTerms('2 percent per month 10000 rupees 12 months');
      expect(u1.rateBps).toBe(200);
      expect(u1.ratePeriod).toBe('month');
      expect(u1.principalPaise).toBe(1000000);
      expect(u1.durationMonths).toBe(12);

      const u2 = extractTerms('12 percent saalana 50000 rupees for 2 years');
      expect(u2.rateBps).toBe(1200);
      expect(u2.ratePeriod).toBe('year');
      expect(u2.principalPaise).toBe(5000000);
      expect(u2.durationMonths).toBe(24);
    });

    it('separates principal from interest charges, repayment amounts, and saikda rupees', () => {
      const rInt = extractTerms('10000 rupees interest 2000');
      expect(rInt.principalPaise).toBe(1000000);

      const rAmb = extractTerms('Rs 10000 Rs 20000');
      expect(rAmb.principalPaise).toBeUndefined();
      expect(rAmb.ambiguities.some((a) => a.field === 'principalPaise')).toBe(true);

      const rSaikda = extractTerms('2 rupaye saikda har mahine das hazaar rupaye');
      expect(rSaikda.rateBps).toBe(200);
      expect(rSaikda.ratePeriod).toBe('month');
      expect(rSaikda.principalPaise).toBe(1000000);

      const rPer100 = extractTerms('2 rs per 100 per month');
      expect(rPer100.rateBps).toBe(200);
      expect(rPer100.ratePeriod).toBe('month');
      expect(rPer100.principalPaise).toBeUndefined();

      const rRepay = extractTerms('10000 rupees and 12000 rupees repayment');
      expect(rRepay.principalPaise).toBe(1000000);

      const rTera = extractTerms('tera paisa main kal de dunga, pachaas hazaar hai');
      expect(rTera.principalPaise).toBeUndefined();
    });
  });

  describe('Section 7: Duration Correctness', () => {
    it('parses valid combined year + month durations', () => {
      expect(extractTerms('2 years 3 months').durationMonths).toBe(27);
      expect(extractTerms('one year and six months').durationMonths).toBe(18);
      expect(extractTerms('ek saal aur chhe mahine').durationMonths).toBe(18);
      expect(extractTerms('ek saal chhe mahine').durationMonths).toBe(18);
    });

    it('rejects fractional years/months, days, weeks, and calendar dates', () => {
      for (const bad of ['1.1 years', '1.3 years', 'dedh mahine']) {
        const res = extractTerms(bad);
        expect(res.durationMonths).toBeUndefined();
        expect(res.errors.some((e) => e.code === 'UNSUPPORTED_PRECISION')).toBe(true);
      }

      expect(extractTerms('1 day').unsupportedUnits.some((u) => u.unit === 'days')).toBe(true);
      expect(extractTerms('1 week').unsupportedUnits.some((u) => u.unit === 'weeks')).toBe(true);
      expect(extractTerms('30 days', { expectedField: 'durationMonths' }).durationMonths).toBeUndefined();
      expect(extractTerms('31 December 2026').unsupportedUnits.some((u) => u.unit === 'calendar_date')).toBe(true);
      expect(extractTerms('December mein').unsupportedUnits.some((u) => u.unit === 'calendar_date')).toBe(true);
    });

    it('does not classify ordinary English words "may" and "march" as calendar dates without calendar context', () => {
      const r1 = extractTerms('you may proceed');
      expect(r1.unsupportedUnits).toHaveLength(0);

      const r2 = extractTerms('in may');
      expect(r2.unsupportedUnits.some((u) => u.unit === 'calendar_date')).toBe(true);
    });
  });

  describe('Section 8: Gemini Linguistic Evaluation Cases', () => {
    it('extracts natural Devanagari and Romanized Hindi utterances accurately', () => {
      const g1 = extractTerms('मैं सुरेश को पचास हज़ार रुपये उधार दे रहा हूँ');
      expect(g1.principalPaise).toBe(5000000);

      const g2 = extractTerms('दो रुपये सैकड़ा ब्याज लगेगा');
      expect(g2.rateBps).toBe(200);
      expect(g2.ratePeriod).toBe('missing');

      const g3 = extractTerms('12 प्रतिशत सालाना ब्याज पर');
      expect(g3.rateBps).toBe(1200);
      expect(g3.ratePeriod).toBe('year');

      const g4 = extractTerms('पचास हज़ार रुपये, 2% प्रति माह, 6 महीने में वापसी');
      expect(g4.principalPaise).toBe(5000000);
      expect(g4.rateBps).toBe(200);
      expect(g4.ratePeriod).toBe('month');
      expect(g4.durationMonths).toBe(6);

      expect(extractTerms('nau hazaar rupaye').principalPaise).toBe(900000);
      expect(extractTerms('unchas hazaar rupaye').principalPaise).toBe(4900000);
      expect(extractTerms('satrah hazaar rupaye').principalPaise).toBe(1700000);
      expect(extractTerms('sattar hazaar rupaye').principalPaise).toBe(7000000);
    });

    it('does not auto-apply verbal self-corrections or unsupported fractions', () => {
      const selfCorr = extractTerms('no, pachaas hazaar nahi, chalis hazaar hai');
      expect(selfCorr.principalPaise).toBeUndefined();

      const paune = extractTerms('paune do lakh rupaye');
      expect(paune.principalPaise).toBeUndefined();
    });
  });

  describe('Section 9: Additional Consent Unclear Cases', () => {
    it('keeps qualified/hesitant consent phrases strictly unclear', () => {
      for (const phrase of [
        'haan, par byaj kam karo',
        'haan, lekin mahine ka nahi saal ka',
        'haan shayad, ruk jaiye',
        'yes, but change the amount',
        'yes please explain',
      ]) {
        expect(interpretConsent(phrase).intent, `Expected unclear for "${phrase}"`).toBe('unclear');
      }
    });
  });

  describe('Section 10: Mandatory Shared Negation Safeguard Regression Cases', () => {
    const assertAllFieldsUndefined = (res: ReturnType<typeof extractTerms>, input: string) => {
      expect(res.principalPaise, `principalPaise must be undefined for "${input}"`).toBeUndefined();
      expect(res.rateBps, `rateBps must be undefined for "${input}"`).toBeUndefined();
      expect(res.ratePeriod, `ratePeriod must be undefined for "${input}"`).toBeUndefined();
      expect(res.method, `method must be undefined for "${input}"`).toBeUndefined();
      expect(res.durationMonths, `durationMonths must be undefined for "${input}"`).toBeUndefined();
      const hasNegOrAmb =
        res.errors.some((e) => e.code === 'NEGATED_VALUE') || res.ambiguities.length > 0;
      expect(hasNegOrAmb, `Expected NEGATED_VALUE or ambiguity for "${input}"`).toBe(true);
    };

    it('rejects all negated PRINCIPAL inputs with and without expectedField', () => {
      const principalCases = [
        'no 10000 rupees',
        'no, 10000 rupees',
        'not 10000 rupees',
        'nahi 10000 rupees',
        'nahin 10000 rupees',
        '10000 rupees nahi',
        '10000 rupees no',
        '10000 rupees not',
        'galat 10000 rupees',
        'wrong 10000 rupees',
        'cancel 10000 rupees',
        'dont 10000 rupees',
        'without 10000 rupees',
        'never 10000 rupees',
        'I do not want 10000 rupees',
        '10 hazaar rupaye nahi chahiye',
        'mat 10000 rupees',
        'na 10000 rupees',
        'दस हज़ार रुपये नहीं',
        'नहीं दस हज़ार रुपये',
      ];
      for (const phrase of principalCases) {
        assertAllFieldsUndefined(extractTerms(phrase), phrase);
        assertAllFieldsUndefined(extractTerms(phrase, { expectedField: 'principal' }), `${phrase} [ctx:principal]`);
      }
    });

    it('rejects all negated RATE inputs with and without expectedField', () => {
      const rateCases = [
        'not 2 percent',
        '2 percent nahi',
        'nahi 2 percent',
        'no 2 percent per month',
        '2 प्रतिशत नहीं',
      ];
      for (const phrase of rateCases) {
        assertAllFieldsUndefined(extractTerms(phrase), phrase);
        assertAllFieldsUndefined(extractTerms(phrase, { expectedField: 'rate' }), `${phrase} [ctx:rate]`);
      }
    });

    it('rejects all negated DURATION inputs with and without expectedField', () => {
      const durationCases = [
        'not 6 months',
        '12 mahine nahi',
        'no 12 months',
        'nahi chahiye 12 months',
        'छह महीने नहीं',
      ];
      for (const phrase of durationCases) {
        assertAllFieldsUndefined(extractTerms(phrase), phrase);
        assertAllFieldsUndefined(extractTerms(phrase, { expectedField: 'durationMonths' }), `${phrase} [ctx:duration]`);
      }
    });

    it('rejects all negated PERIOD inputs with and without expectedField', () => {
      const periodCases = [
        'not monthly',
        'no monthly',
        'monthly nahi',
        'not yearly',
      ];
      for (const phrase of periodCases) {
        assertAllFieldsUndefined(extractTerms(phrase), phrase);
        assertAllFieldsUndefined(extractTerms(phrase, { expectedField: 'ratePeriod' }), `${phrase} [ctx:ratePeriod]`);
      }
    });

    it('rejects all negated METHOD inputs with and without expectedField', () => {
      const methodCases = [
        'no simple',
        'no compound',
        'not compound',
        'simple nahi',
        'compound nahi',
      ];
      for (const phrase of methodCases) {
        assertAllFieldsUndefined(extractTerms(phrase), phrase);
        assertAllFieldsUndefined(extractTerms(phrase, { expectedField: 'method' }), `${phrase} [ctx:method]`);
      }
    });

    it('rejects negated CORRECTIONS without silently selecting a replacement', () => {
      const correctionCases = [
        '10000 nahi 20000 rupees',
        '10000 rupees, not 20000 rupees, 12 months',
        '2 percent per month nahi per year',
      ];
      for (const phrase of correctionCases) {
        assertAllFieldsUndefined(extractTerms(phrase), phrase);
      }
      assertAllFieldsUndefined(extractTerms('10000 nahi 20000 rupees', { expectedField: 'principal' }), 'correction [ctx:principal]');
      assertAllFieldsUndefined(extractTerms('2 percent per month nahi per year', { expectedField: 'ratePeriod' }), 'correction [ctx:ratePeriod]');
    });

    it('does not trigger negation safeguard on unrelated words containing negation substrings (e.g. "saalana", "note")', () => {
      const r1 = extractTerms('12 percent saalana');
      expect(r1.rateBps).toBe(1200);
      expect(r1.ratePeriod).toBe('year');
      expect(r1.errors).toHaveLength(0);
    });
  });

  describe('Section 11: Final Pass 2 Patch (Danda, Expanded Markers, Conflicting Zero-Interest Methods)', () => {
    it('detects negation with Devanagari danda (।) and double danda (॥) punctuation', () => {
      const dandaCases = [
        'नहीं। दस हज़ार रुपये',
        'दस हज़ार रुपये नहीं।',
        'nahi। 10000 rupees',
        '10000 rupees nahi।',
        'नहीं॥ दस हज़ार रुपये',
        'दस हज़ार रुपये नहीं॥',
        'nahi॥ 10000 rupees',
        '10000 rupees nahi॥',
      ];
      for (const phrase of dandaCases) {
        const res = extractTerms(phrase);
        expect(res.principalPaise, `principalPaise must be undefined for "${phrase}"`).toBeUndefined();
        expect(res.errors.some((e) => e.code === 'NEGATED_VALUE'), `Expected NEGATED_VALUE for "${phrase}"`).toBe(true);
      }
    });

    it('rejects financial values combined with every expanded negation marker and curly apostrophe', () => {
      const expandedMarkers = [
        'nhi',
        'nah',
        'nope',
        'nai',
        'naahi',
        "isn't",
        'isn’t',
        'isnt',
        "doesn't",
        'doesn’t',
        'doesnt',
        "wasn't",
        'wasn’t',
        'wasnt',
        'don’t',
        'ghalat',
        'incorrect',
        'cancelled',
        'canceled',
        'forget',
        'ignore',
        'scrap',
        'mistake',
        'नहि',
        'नहिं',
      ];
      for (const marker of expandedMarkers) {
        const res = extractTerms(`${marker} 10000 rupees`);
        expect(res.principalPaise, `principalPaise must be undefined for "${marker} 10000 rupees"`).toBeUndefined();
        expect(res.errors.some((e) => e.code === 'NEGATED_VALUE'), `Expected NEGATED_VALUE for "${marker}"`).toBe(true);
      }
    });

    it('produces blocking ambiguity without accepted financial terms for conflicting zero-interest methods', () => {
      for (const phrase of [
        'byaj nahi simple',
        'byaj nahi compound',
        'zero interest compound',
      ]) {
        const res = extractTerms(phrase);
        expect(res.rateBps, `rateBps must be undefined for "${phrase}"`).toBeUndefined();
        expect(res.ratePeriod, `ratePeriod must be undefined for "${phrase}"`).toBeUndefined();
        expect(res.method, `method must be undefined for "${phrase}"`).toBeUndefined();
        expect(res.ambiguities.some((a) => a.field === 'method'), `Expected method ambiguity for "${phrase}"`).toBe(true);
      }
    });
  });
});
