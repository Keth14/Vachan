import { describe, it, expect } from 'vitest';
import { interpretConsent } from '../../src/engines/language/consent';

describe('Strict Whole-Utterance Consent Engine (SPEC 8.4, Acceptance P7)', () => {
  describe('A. Approved Affirmative Phrases (YES)', () => {
    const yesPhrases = [
      'haan',
      'ha',
      'haan ji',
      'ji haan',
      'yes',
      'yeah',
      'yes i agree',
      'i agree',
      'agree',
      'sahi hai',
      'theek hai',
      'main sahmat hoon',
      'हाँ',
      'हां',
      'हाँ जी',
      'ठीक है',
      'सही है',
      'मैं सहमत हूँ',
    ];

    for (const phrase of yesPhrases) {
      it(`interprets "${phrase}" as YES`, () => {
        const res = interpretConsent(phrase);
        expect(res.intent).toBe('yes');
        expect(res.matchedPhrase).toBeDefined();
      });
    }
  });

  describe('B. Approved Negative Phrases (NO)', () => {
    const noPhrases = [
      'nahi',
      'nahin',
      'no',
      'i do not agree',
      "i don't agree",
      'not agree',
      'galat',
      'sahi nahi hai',
      'theek nahi hai',
      'main sahmat nahi hoon',
      'नहीं',
      'गलत',
      'सही नहीं है',
      'ठीक नहीं है',
      'मैं सहमत नहीं हूँ',
    ];

    for (const phrase of noPhrases) {
      it(`interprets "${phrase}" as NO`, () => {
        const res = interpretConsent(phrase);
        expect(res.intent).toBe('no');
        expect(res.matchedPhrase).toBeDefined();
      });
    }
  });

  describe('C. Required Ambiguous & Unclear Phrases (UNCLEAR)', () => {
    const unclearPhrases = [
      'haan nahi',
      'nahi haan',
      'yes but',
      'yes no',
      'no problem',
      'not sure',
      'maybe',
      'haan lekin',
      'haan par kitna',
      'yes please explain',
      "I don't think no",
      'noise',
      'kuch bhi',
      'shayad',
    ];

    for (const phrase of unclearPhrases) {
      it(`interprets "${phrase}" as UNCLEAR (never consent)`, () => {
        const res = interpretConsent(phrase);
        expect(res.intent).toBe('unclear');
      });
    }
  });

  describe('D. Negation Precedence (Negation Always Trumps Affirmation)', () => {
    it('"sahi nahi hai" is NO, never YES', () => {
      const res = interpretConsent('sahi nahi hai');
      expect(res.intent).toBe('no');
    });

    it('"theek nahi hai" is NO, never YES', () => {
      const res = interpretConsent('theek nahi hai');
      expect(res.intent).toBe('no');
    });

    it('"main sahmat nahi hoon" is NO, never YES', () => {
      const res = interpretConsent('main sahmat nahi hoon');
      expect(res.intent).toBe('no');
    });

    it('"सही नहीं है" is NO, never YES', () => {
      const res = interpretConsent('सही नहीं है');
      expect(res.intent).toBe('no');
    });
  });

  describe('E. Silence, Empty, and Length Guardrails', () => {
    it('empty string is UNCLEAR', () => {
      const res = interpretConsent('');
      expect(res.intent).toBe('unclear');
      expect(res.isSilence).toBe(true);
    });

    it('whitespace-only is UNCLEAR', () => {
      const res = interpretConsent('    ');
      expect(res.intent).toBe('unclear');
      expect(res.isSilence).toBe(true);
    });

    it('any utterance longer than eight words is UNCLEAR', () => {
      const longUtterance = 'yes i agree to everything you said here today my friend';
      const res = interpretConsent(longUtterance);
      expect(res.intent).toBe('unclear');
      expect(res.wordCount).toBeGreaterThan(8);
      expect(res.reason).toContain('longer than 8 words');
    });
  });

  describe('F. Filler Normalization (ji, please)', () => {
    it('strips peripheral filler "ji" when combined with yes', () => {
      expect(interpretConsent('yes ji').intent).toBe('yes');
      expect(interpretConsent('ji yes').intent).toBe('yes');
    });

    it('strips peripheral filler "please" when combined with yes', () => {
      expect(interpretConsent('yes please').intent).toBe('yes');
      expect(interpretConsent('please yes').intent).toBe('yes');
    });

    it('strips surrounding punctuation', () => {
      expect(interpretConsent('yes!').intent).toBe('yes');
      expect(interpretConsent('"haan."').intent).toBe('yes');
      expect(interpretConsent('theek hai?').intent).toBe('yes');
    });
  });
});
