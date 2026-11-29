import { describe, it, expect } from 'vitest';
import * as LanguageEngine from '../../src/engines/language/index';

describe('Language Engine Public API Exports', () => {
  it('exports all core language engine functions and constants', () => {
    expect(LanguageEngine.normalizeInput).toBeDefined();
    expect(LanguageEngine.parseNumber).toBeDefined();
    expect(LanguageEngine.extractTerms).toBeDefined();
    expect(LanguageEngine.interpretConsent).toBeDefined();
    expect(LanguageEngine.detectContradictions).toBeDefined();
    expect(LanguageEngine.NUMBER_LEXICON).toBeDefined();
    expect(LanguageEngine.lookupNumberWord).toBeDefined();
    expect(LanguageEngine.ENGLISH_NUMBERS_1_TO_100).toBeDefined();
    expect(LanguageEngine.HINDI_DEVANAGARI_NUMBERS_1_TO_100).toBeDefined();
    expect(LanguageEngine.HINDI_ROMAN_NUMBERS_1_TO_100).toBeDefined();
  });
});
