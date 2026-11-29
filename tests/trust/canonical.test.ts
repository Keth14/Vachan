import { describe, it, expect } from 'vitest';
import {
  canonicalize,
  canonicalizeToBytes,
  hashCanonical,
  CanonicalizationError,
} from '../../src/engines/trust/canonical';

describe('Canonical JSON and SHA-256 (SPEC 11.1)', () => {
  describe('Known Answer Hash Vector', () => {
    it('matches the known-answer SHA-256 hash for {"a":1}', () => {
      const obj = { a: 1 };
      const canonicalStr = canonicalize(obj);
      expect(canonicalStr).toBe('{"a":1}');

      const hash = hashCanonical(obj);
      expect(hash).toBe('015abd7f5cc57a2dd94b7590f04ad8084273905ee33ec5cebeae62276a97f862');
    });
  });

  describe('Key Order Independence and Determinism', () => {
    it('sorts keys lexicographically regardless of insertion order', () => {
      const obj1 = { z: 1, a: 2, m: 3 };
      const obj2 = { a: 2, m: 3, z: 1 };
      const obj3 = { m: 3, z: 1, a: 2 };

      const s1 = canonicalize(obj1);
      const s2 = canonicalize(obj2);
      const s3 = canonicalize(obj3);

      expect(s1).toBe('{"a":2,"m":3,"z":1}');
      expect(s1).toBe(s2);
      expect(s2).toBe(s3);
      expect(hashCanonical(obj1)).toBe(hashCanonical(obj2));
    });

    it('sorts nested object keys deterministically', () => {
      const nested1 = { b: { y: 1, x: 2 }, a: [3, 2, 1] };
      const nested2 = { a: [3, 2, 1], b: { x: 2, y: 1 } };

      expect(canonicalize(nested1)).toBe('{"a":[3,2,1],"b":{"x":2,"y":1}}');
      expect(canonicalize(nested1)).toBe(canonicalize(nested2));
    });

    it('preserves array ordering strictly', () => {
      const arr1 = { list: [1, 2, 3] };
      const arr2 = { list: [3, 2, 1] };
      expect(canonicalize(arr1)).toBe('{"list":[1,2,3]}');
      expect(canonicalize(arr2)).toBe('{"list":[3,2,1]}');
      expect(canonicalize(arr1)).not.toBe(canonicalize(arr2));
    });
  });

  describe('Round-trip Equivalence', () => {
    it('parses back to an equivalent object', () => {
      const sample = {
        name: 'Test Borrower',
        terms: {
          amount: 1000000,
          months: 12,
        },
        items: [10, 20, 30],
        verified: true,
      };

      const canon = canonicalize(sample);
      const parsed = JSON.parse(canon);
      expect(parsed).toEqual(sample);
    });
  });

  describe('Rejection Categories (Strictness)', () => {
    it('rejects decomposed Unicode (e followed by U+0301)', () => {
      const decomposed = 'e\u0301'; // é in NFD
      expect(() => canonicalize({ name: decomposed })).toThrow(CanonicalizationError);
      expect(() => canonicalize({ [decomposed]: 1 })).toThrow(CanonicalizationError);
    });

    it('accepts precomposed NFC Unicode', () => {
      const precomposed = 'é'; // U+00E9 in NFC
      expect(canonicalize({ name: precomposed })).toBe('{"name":"é"}');
    });

    it('rejects lone surrogates (malformed Unicode)', () => {
      const loneHigh = 'test\uD800world';
      const loneLow = 'test\uDC00world';
      expect(() => canonicalize({ str: loneHigh })).toThrow(CanonicalizationError);
      expect(() => canonicalize({ str: loneLow })).toThrow(CanonicalizationError);
    });

    it('rejects unsupported control characters (U+007F and U+0080 to U+009F)', () => {
      expect(() => canonicalize({ str: 'hello\u007Fworld' })).toThrow(CanonicalizationError);
      expect(() => canonicalize({ str: 'hello\u0080world' })).toThrow(CanonicalizationError);
      expect(() => canonicalize({ str: 'hello\u009Fworld' })).toThrow(CanonicalizationError);
    });

    it('rejects negative zero (-0)', () => {
      expect(() => canonicalize({ zero: -0 })).toThrow(CanonicalizationError);
    });

    it('rejects floating-point numbers', () => {
      expect(() => canonicalize({ rate: 12.5 })).toThrow(CanonicalizationError);
    });

    it('rejects NaN and Infinity', () => {
      expect(() => canonicalize({ num: NaN })).toThrow(CanonicalizationError);
      expect(() => canonicalize({ num: Infinity })).toThrow(CanonicalizationError);
      expect(() => canonicalize({ num: -Infinity })).toThrow(CanonicalizationError);
    });

    it('rejects unsafe integers', () => {
      expect(() => canonicalize({ big: Number.MAX_SAFE_INTEGER + 1 })).toThrow(
        CanonicalizationError
      );
    });

    it('rejects null and undefined', () => {
      expect(() => canonicalize({ field: null })).toThrow(CanonicalizationError);
      expect(() => canonicalize({ field: undefined })).toThrow(CanonicalizationError);
      expect(() => canonicalize([1, null, 2])).toThrow(CanonicalizationError);
    });

    it('rejects bigint, symbol, function values', () => {
      expect(() => canonicalize({ big: BigInt(123) })).toThrow(CanonicalizationError);
      expect(() => canonicalize({ sym: Symbol('test') })).toThrow(CanonicalizationError);
      expect(() => canonicalize({ fn: () => {} })).toThrow(CanonicalizationError);
    });

    it('rejects non-plain objects (Date, Map, Set, RegExp, classes)', () => {
      expect(() => canonicalize({ date: new Date() })).toThrow(CanonicalizationError);
      expect(() => canonicalize({ map: new Map() })).toThrow(CanonicalizationError);
      expect(() => canonicalize({ set: new Set() })).toThrow(CanonicalizationError);
      expect(() => canonicalize({ reg: /abc/ })).toThrow(CanonicalizationError);
      expect(() => canonicalize({ uint: new Uint8Array([1, 2, 3]) })).toThrow(
        CanonicalizationError
      );

      class Custom {}
      expect(() => canonicalize({ custom: new Custom() })).toThrow(CanonicalizationError);
    });

    it('rejects cyclic structures', () => {
      const cycle: any = { a: 1 };
      cycle.self = cycle;
      expect(() => canonicalize(cycle)).toThrow(CanonicalizationError);
    });

    it('rejects symbol-keyed properties on plain objects and arrays', () => {
      const sym = Symbol('secret');
      const objWithSym = { a: 1, [sym]: 'hidden' };
      expect(() => canonicalize(objWithSym)).toThrow(CanonicalizationError);

      const arrWithSym: any = [1, 2, 3];
      arrWithSym[sym] = 'hidden';
      expect(() => canonicalize(arrWithSym)).toThrow(CanonicalizationError);
    });

    it('rejects non-enumerable properties on plain objects', () => {
      const obj: any = { a: 1 };
      Object.defineProperty(obj, 'hidden', {
        value: 'secret',
        enumerable: false,
        configurable: true,
      });
      expect(() => canonicalize(obj)).toThrow(CanonicalizationError);
    });

    it('rejects accessor properties (getters and setters)', () => {
      const objWithGetter = {
        a: 1,
        get b() {
          return 2;
        },
      };
      expect(() => canonicalize(objWithGetter)).toThrow(CanonicalizationError);

      const objWithSetter = {
        a: 1,
        set b(_val: any) {},
      };
      expect(() => canonicalize(objWithSetter)).toThrow(CanonicalizationError);
    });

    it('rejects arrays containing additional or named properties', () => {
      const arrWithProp: any = [1, 2, 3];
      arrWithProp.extra = 'malicious';
      expect(() => canonicalize(arrWithProp)).toThrow(CanonicalizationError);

      const arrWithNegative: any = [1, 2, 3];
      arrWithNegative['-1'] = 'malicious';
      expect(() => canonicalize(arrWithNegative)).toThrow(CanonicalizationError);
    });

    it('rejects sparse arrays with holes', () => {
      const sparseArr = new Array(3);
      sparseArr[0] = 1;
      sparseArr[2] = 3;
      // index 1 is a hole
      expect(() => canonicalize(sparseArr)).toThrow(CanonicalizationError);
    });
  });

  describe('canonicalizeToBytes', () => {
    it('returns valid UTF-8 Uint8Array', () => {
      const bytes = canonicalizeToBytes({ a: 1 });
      expect(bytes.constructor.name).toBe('Uint8Array');
      const text = new TextDecoder('utf-8', { fatal: true }).decode(bytes);
      expect(text).toBe('{"a":1}');
    });
  });
});
