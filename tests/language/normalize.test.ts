import { describe, it, expect } from 'vitest';
import { normalizeInput } from '../../src/engines/language/normalize';

describe('Input Normalization Engine (SPEC 8.1)', () => {
  it('converts Latin characters to lowercase and applies Unicode NFC', () => {
    const res = normalizeInput('RS. 10000 RUPEES');
    expect(res.normalized).toBe('rs. 10000 rupees');
    expect(res.normalized.normalize('NFC')).toBe(res.normalized);
  });

  it('converts Devanagari numerals (०-९) to ASCII digits (0-9)', () => {
    const res = normalizeInput('१०,००० रुपये');
    expect(res.normalized).toContain('10000');
    expect(res.hasMalformedGrouping).toBe(false);
  });

  it('strips zero-width characters (ZWSP, ZWNJ, ZWJ, BOM)', () => {
    // \u200B (ZWSP), \u200C (ZWNJ), \u200D (ZWJ), \uFEFF (BOM)
    const dirty = '\uFEFFdas\u200B \u200Chazaar\u200D rupaye';
    const res = normalizeInput(dirty);
    expect(res.normalized).toBe('das hazaar rupaye');
  });

  it('collapses internal whitespace and trims outer whitespace', () => {
    const res = normalizeInput('   ek    hazaar   paanch   sau   ');
    expect(res.normalized).toBe('ek hazaar paanch sau');
  });

  it('normalizes valid Indian digit groupings without altering semantics', () => {
    expect(normalizeInput('1,00,000').normalized).toBe('100000');
    expect(normalizeInput('10,000').normalized).toBe('10000');
    expect(normalizeInput('1,00,00,000').normalized).toBe('10000000');
    expect(normalizeInput('1,00,000').hasMalformedGrouping).toBe(false);
  });

  it('normalizes valid international 3-digit groupings', () => {
    expect(normalizeInput('100,000').normalized).toBe('100000');
    expect(normalizeInput('1,000,000').normalized).toBe('1000000');
    expect(normalizeInput('100,000').hasMalformedGrouping).toBe(false);
  });

  it('detects and flags malformed digit grouping as malformed', () => {
    const bad1 = normalizeInput('1,000,00');
    expect(bad1.hasMalformedGrouping).toBe(true);

    const bad2 = normalizeInput('10,00');
    expect(bad2.hasMalformedGrouping).toBe(true);

    const bad3 = normalizeInput('1,2,345');
    expect(bad3.hasMalformedGrouping).toBe(true);
  });

  it('preserves distinct decimal points and separates words', () => {
    const res = normalizeInput('1.5 lakh');
    expect(res.normalized).toBe('1.5 lakh');
    expect(res.tokens).toEqual(['1.5', 'lakh']);
  });

  it('never calls user-controlled toString() or Symbol.toPrimitive on hostile non-string objects', () => {
    let called = false;
    const hostileObj = {
      toString() {
        called = true;
        throw new Error('Hostile toString invoked!');
      },
      [Symbol.toPrimitive]() {
        called = true;
        throw new Error('Hostile Symbol.toPrimitive invoked!');
      },
    };
    const res = normalizeInput(hostileObj);
    expect(called).toBe(false);
    expect(res.normalized).toBe('');
    expect(res.raw).toBe('');
  });

  it('does not silently concatenate distinct numeric values separated by zero-width characters', () => {
    const res = normalizeInput('10\u200B20');
    expect(res.normalized).toBe('10 20');
    expect(res.tokens).toEqual(['10', '20']);
  });
});
