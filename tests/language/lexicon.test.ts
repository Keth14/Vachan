import { describe, it, expect } from 'vitest';
import {
  HINDI_ROMAN_NUMBERS_1_TO_100,
  HINDI_DEVANAGARI_NUMBERS_1_TO_100,
  ENGLISH_NUMBERS_1_TO_100,
  NUMBER_LEXICON,
  lookupNumberWord,
} from '../../src/engines/language/lexicon';

describe('Number Lexicons (SPEC 8.1, Acceptance Criteria P2)', () => {
  describe('A. English 1 to 100 Coverage', () => {
    it('contains exact representations for every number from 1 to 100', () => {
      for (let i = 1; i <= 100; i++) {
        const word = ENGLISH_NUMBERS_1_TO_100[i];
        expect(word, `Missing English word for ${i}`).toBeDefined();
        const found = lookupNumberWord(word);
        expect(found?.value).toBe(i);
      }
    });

    it('contains zero', () => {
      expect(lookupNumberWord('zero')?.value).toBe(0);
    });
  });

  describe('B. Hindi Devanagari 1 to 100 Coverage', () => {
    it('contains exact Devanagari representations for every number from 1 to 100', () => {
      for (let i = 1; i <= 100; i++) {
        const deva = HINDI_DEVANAGARI_NUMBERS_1_TO_100[i];
        expect(deva, `Missing Devanagari word for ${i}`).toBeDefined();
        const found = lookupNumberWord(deva);
        expect(found?.value, `Devanagari word ${deva} should equal ${i}`).toBe(i);
      }
    });

    it('contains Devanagari zero (शून्य)', () => {
      expect(lookupNumberWord('शून्य')?.value).toBe(0);
    });
  });

  describe('C. Hindi Romanized 1 to 100 Coverage & Common Variants', () => {
    it('contains Romanized Hindi representations for every number from 1 to 100', () => {
      for (let i = 1; i <= 100; i++) {
        const roman = HINDI_ROMAN_NUMBERS_1_TO_100[i];
        expect(roman, `Missing Romanized Hindi word for ${i}`).toBeDefined();
        const found = lookupNumberWord(roman[0]); // primary spelling
        expect(found?.value, `Romanized word ${roman[0]} should equal ${i}`).toBe(i);
      }
    });

    it('handles common Romanized spelling variants', () => {
      // 10: das, dus
      expect(lookupNumberWord('das')?.value).toBe(10);
      expect(lookupNumberWord('dus')?.value).toBe(10);

      // 15: pandrah, pandra
      expect(lookupNumberWord('pandrah')?.value).toBe(15);
      expect(lookupNumberWord('pandra')?.value).toBe(15);

      // 20: bees, bis
      expect(lookupNumberWord('bees')?.value).toBe(20);
      expect(lookupNumberWord('bis')?.value).toBe(20);

      // 25: pachis, pachhis, pachees
      expect(lookupNumberWord('pachis')?.value).toBe(25);
      expect(lookupNumberWord('pachees')?.value).toBe(25);

      // 50: pachas, pachaas
      expect(lookupNumberWord('pachas')?.value).toBe(50);
      expect(lookupNumberWord('pachaas')?.value).toBe(50);
    });

    it('handles Romanized zero (shunya, zero)', () => {
      expect(lookupNumberWord('shunya')?.value).toBe(0);
    });
  });

  describe('D. Multipliers and Fractional Forms', () => {
    it('recognizes multipliers in English, Roman Hindi and Devanagari', () => {
      expect(lookupNumberWord('hundred')?.multiplier).toBe(100);
      expect(lookupNumberWord('sau')?.multiplier).toBe(100);
      expect(lookupNumberWord('सौ')?.multiplier).toBe(100);

      expect(lookupNumberWord('thousand')?.multiplier).toBe(1000);
      expect(lookupNumberWord('hazaar')?.multiplier).toBe(1000);
      expect(lookupNumberWord('hazar')?.multiplier).toBe(1000);
      expect(lookupNumberWord('हज़ार')?.multiplier).toBe(1000);
      expect(lookupNumberWord('हजार')?.multiplier).toBe(1000);

      expect(lookupNumberWord('lakh')?.multiplier).toBe(100000);
      expect(lookupNumberWord('lac')?.multiplier).toBe(100000);
      expect(lookupNumberWord('लाख')?.multiplier).toBe(100000);

      expect(lookupNumberWord('crore')?.multiplier).toBe(10000000);
      expect(lookupNumberWord('karod')?.multiplier).toBe(10000000);
      expect(lookupNumberWord('करोड़')?.multiplier).toBe(10000000);
      expect(lookupNumberWord('करोड')?.multiplier).toBe(10000000);
    });

    it('recognizes special Hindi fractional forms (dedh=1.5, dhai=2.5, sawa=1.25, sadhe=+0.5)', () => {
      expect(lookupNumberWord('dedh')?.specialFraction).toBe(1.5);
      expect(lookupNumberWord('डेढ़')?.specialFraction).toBe(1.5);

      expect(lookupNumberWord('dhai')?.specialFraction).toBe(2.5);
      expect(lookupNumberWord('ढाई')?.specialFraction).toBe(2.5);

      expect(lookupNumberWord('sawa')?.specialFraction).toBe(1.25);
      expect(lookupNumberWord('सवा')?.specialFraction).toBe(1.25);

      expect(lookupNumberWord('sadhe')?.isSadheOffset).toBe(true);
      expect(lookupNumberWord('साढ़े')?.isSadheOffset).toBe(true);
    });
  });

  describe('E. Lexicon Export Structure for External Review', () => {
    it('exports complete inspectable data structure for Gemini / linguistic validation', () => {
      expect(NUMBER_LEXICON).toBeDefined();
      expect(typeof NUMBER_LEXICON).toBe('object');
      expect(Object.keys(NUMBER_LEXICON).length).toBeGreaterThan(300);
    });
  });
});
