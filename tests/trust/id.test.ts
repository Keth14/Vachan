import { describe, it, expect } from 'vitest';
import { generateAgreementId } from '../../src/engines/trust/id';

describe('UUID Generation (Task 7)', () => {
  it('generates a valid UUID v4 format', () => {
    const id = generateAgreementId();
    const uuidV4Regex = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;
    expect(uuidV4Regex.test(id)).toBe(true);
  });

  it('sets version bits to 4 and variant bits to 10xx', () => {
    for (let i = 0; i < 50; i++) {
      const id = generateAgreementId();
      const parts = id.split('-');
      // version is character at index 0 of third segment
      expect(parts[2][0]).toBe('4');
      // variant is character at index 0 of fourth segment (8, 9, a, or b)
      expect(['8', '9', 'a', 'b']).toContain(parts[3][0]);
    }
  });

  it('produces no duplicates in 10,000 generated IDs', () => {
    const set = new Set<string>();
    const count = 10000;
    for (let i = 0; i < count; i++) {
      const id = generateAgreementId();
      expect(set.has(id)).toBe(false);
      set.add(id);
    }
    expect(set.size).toBe(count);
  });

  it('works in hostile environment with crypto.subtle and crypto.randomUUID undefined', () => {
    const subtleDesc = Object.getOwnPropertyDescriptor(globalThis.crypto, 'subtle') ||
      Object.getOwnPropertyDescriptor(Object.getPrototypeOf(globalThis.crypto), 'subtle');
    const randomUUIDDesc = Object.getOwnPropertyDescriptor(globalThis.crypto, 'randomUUID') ||
      Object.getOwnPropertyDescriptor(Object.getPrototypeOf(globalThis.crypto), 'randomUUID');

    try {
      Object.defineProperty(globalThis.crypto, 'subtle', {
        value: undefined,
        configurable: true,
        writable: true,
      });
      Object.defineProperty(globalThis.crypto, 'randomUUID', {
        value: undefined,
        configurable: true,
        writable: true,
      });

      const id = generateAgreementId();
      const uuidV4Regex = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;
      expect(uuidV4Regex.test(id)).toBe(true);
    } finally {
      if (subtleDesc) {
        Object.defineProperty(globalThis.crypto, 'subtle', subtleDesc);
      }
      if (randomUUIDDesc) {
        Object.defineProperty(globalThis.crypto, 'randomUUID', randomUUIDDesc);
      }
    }
  });
});
