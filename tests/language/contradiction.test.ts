import { describe, it, expect } from 'vitest';
import { detectContradictions } from '../../src/engines/language/contradiction';
import { ExistingTerms, ExtractedTerms } from '../../src/engines/language/types';

describe('Contradiction Detection Engine (SPEC 8.5 & Acceptance P6)', () => {
  it('detects contradictory principal amounts', () => {
    const existing: ExistingTerms = {
      principalPaise: 1000000, // ₹10,000
    };
    const extracted: ExtractedTerms = {
      principalPaise: 2000000, // ₹20,000
      unclassifiedNumbers: [],
      ambiguities: [],
      unsupportedUnits: [],
      errors: [],
    };

    const res = detectContradictions(existing, extracted);
    expect(res.hasContradiction).toBe(true);
    expect(res.contradictions).toHaveLength(1);
    expect(res.contradictions[0].field).toBe('principalPaise');
    expect(res.contradictions[0].existingValue).toBe(1000000);
    expect(res.contradictions[0].proposedValue).toBe(2000000);
  });

  it('detects contradictory interest rates and periods', () => {
    const existing: ExistingTerms = {
      rateBps: 200,
      ratePeriod: 'month',
    };
    const extracted: ExtractedTerms = {
      rateBps: 2400,
      ratePeriod: 'year',
      unclassifiedNumbers: [],
      ambiguities: [],
      unsupportedUnits: [],
      errors: [],
    };

    const res = detectContradictions(existing, extracted);
    expect(res.hasContradiction).toBe(true);
    expect(res.contradictions.some((c) => c.field === 'rateBps')).toBe(true);
    expect(res.contradictions.some((c) => c.field === 'ratePeriod')).toBe(true);
  });

  it('detects contradictory repayment duration', () => {
    const existing: ExistingTerms = {
      durationMonths: 12,
    };
    const extracted: ExtractedTerms = {
      durationMonths: 6,
      unclassifiedNumbers: [],
      ambiguities: [],
      unsupportedUnits: [],
      errors: [],
    };

    const res = detectContradictions(existing, extracted);
    expect(res.hasContradiction).toBe(true);
    expect(res.contradictions[0].field).toBe('durationMonths');
  });

  it('detects contradictory interest calculation method', () => {
    const existing: ExistingTerms = {
      method: 'simple',
    };
    const extracted: ExtractedTerms = {
      method: 'compound_monthly',
      unclassifiedNumbers: [],
      ambiguities: [],
      unsupportedUnits: [],
      errors: [],
    };

    const res = detectContradictions(existing, extracted);
    expect(res.hasContradiction).toBe(true);
    expect(res.contradictions[0].field).toBe('method');
  });

  it('does NOT flag contradiction when proposed value matches existing value', () => {
    const existing: ExistingTerms = {
      principalPaise: 1000000,
      durationMonths: 12,
    };
    const extracted: ExtractedTerms = {
      principalPaise: 1000000,
      durationMonths: 12,
      unclassifiedNumbers: [],
      ambiguities: [],
      unsupportedUnits: [],
      errors: [],
    };

    const res = detectContradictions(existing, extracted);
    expect(res.hasContradiction).toBe(false);
    expect(res.contradictions).toHaveLength(0);
  });

  it('does NOT flag contradiction when proposed value is for an unset field', () => {
    const existing: ExistingTerms = {
      principalPaise: 1000000,
    };
    const extracted: ExtractedTerms = {
      durationMonths: 12,
      unclassifiedNumbers: [],
      ambiguities: [],
      unsupportedUnits: [],
      errors: [],
    };

    const res = detectContradictions(existing, extracted);
    expect(res.hasContradiction).toBe(false);
  });
});
