import { sha256 } from '@noble/hashes/sha256';
import { bytesToHex } from '@noble/hashes/utils';

export class CanonicalizationError extends Error {
  readonly code = 'E_CANONICALIZATION';
  constructor(message: string) {
    super(message);
    this.name = 'CanonicalizationError';
  }
}

const FORBIDDEN_CONTROL_CHARS = /[\u007F-\u009F]/;
const LONE_SURROGATES = /[\uD800-\uDBFF](?![\uDC00-\uDFFF])|(?<![\uD800-\uDBFF])[\uDC00-\uDFFF]/;

export function validateCanonicalString(s: string, context: string = 'string'): void {
  // Check well-formed Unicode (reject lone surrogates)
  if (typeof (s as any).isWellFormed === 'function') {
    if (!(s as any).isWellFormed()) {
      throw new CanonicalizationError(`Malformed Unicode (unpaired surrogate) in ${context}`);
    }
  } else if (LONE_SURROGATES.test(s)) {
    throw new CanonicalizationError(`Malformed Unicode (unpaired surrogate) in ${context}`);
  }

  // Check Unicode NFC normalization
  if (s.normalize('NFC') !== s) {
    throw new CanonicalizationError(`String not in Unicode NFC normalization in ${context}`);
  }

  // Reject U+007F and U+0080 to U+009F
  if (FORBIDDEN_CONTROL_CHARS.test(s)) {
    throw new CanonicalizationError(
      `String contains forbidden control character (U+007F or U+0080..U+009F) in ${context}`
    );
  }
}

function canonicalizeString(s: string, context: string = 'string'): string {
  validateCanonicalString(s, context);
  return JSON.stringify(s);
}

function canonicalizeValue(val: unknown, seen: Set<object>): string {
  if (val === null) {
    throw new CanonicalizationError('Null values are not permitted in canonical JSON');
  }
  if (val === undefined) {
    throw new CanonicalizationError('Undefined values are not permitted in canonical JSON');
  }

  const type = typeof val;

  if (type === 'boolean') {
    return val ? 'true' : 'false';
  }

  if (type === 'number') {
    const num = val as number;
    if (Object.is(num, -0)) {
      throw new CanonicalizationError('Negative zero (-0) is not permitted in canonical JSON');
    }
    if (!Number.isFinite(num)) {
      throw new CanonicalizationError('Non-finite numbers (NaN/Infinity) are not permitted');
    }
    if (!Number.isSafeInteger(num)) {
      throw new CanonicalizationError(`Non-safe or floating-point integer: ${num}`);
    }
    return num.toString(10);
  }

  if (type === 'string') {
    return canonicalizeString(val as string);
  }

  if (type === 'bigint' || type === 'symbol' || type === 'function') {
    throw new CanonicalizationError(`Unsupported data type: ${type}`);
  }

  if (type === 'object') {
    const obj = val as object;

    if (seen.has(obj)) {
      throw new CanonicalizationError('Cyclic structure detected in canonicalization');
    }
    seen.add(obj);

    try {
      // Reject any object with symbol-keyed properties
      if (Object.getOwnPropertySymbols(obj).length > 0) {
        throw new CanonicalizationError('Symbol-keyed properties are not supported in canonical JSON');
      }

      const descriptors = Object.getOwnPropertyDescriptors(obj);

      // Check for accessor properties (getters/setters) across all objects and arrays
      for (const [propName, desc] of Object.entries(descriptors)) {
        if (desc.get || desc.set) {
          throw new CanonicalizationError(
            `Accessor property (getter/setter) '${propName}' is not supported in canonical JSON`
          );
        }
      }

      if (Array.isArray(obj)) {
        // For arrays, ensure no additional non-index properties or non-enumerable properties
        const propNames = Object.getOwnPropertyNames(obj);
        if (propNames.length !== obj.length + 1) {
          throw new CanonicalizationError(
            'Arrays with additional, negative, or named properties are not supported in canonical JSON'
          );
        }

        // Check for non-enumerable properties on array (other than 'length')
        for (const [propName, desc] of Object.entries(descriptors)) {
          if (propName !== 'length' && !desc.enumerable) {
            throw new CanonicalizationError(
              `Non-enumerable property '${propName}' on array is not supported in canonical JSON`
            );
          }
        }

        // Check for sparse array holes
        const parts: string[] = [];
        for (let i = 0; i < obj.length; i++) {
          if (!(i in obj)) {
            throw new CanonicalizationError('Sparse arrays are not supported in canonical JSON');
          }
          parts.push(canonicalizeValue(obj[i], seen));
        }
        return `[${parts.join(',')}]`;
      }

      // Check plain object
      const proto = Object.getPrototypeOf(obj);
      if (proto !== Object.prototype && proto !== null) {
        throw new CanonicalizationError(
          `Non-plain object type rejected: ${obj.constructor?.name ?? 'Unknown'}`
        );
      }

      // Check for non-enumerable properties on plain object
      for (const [propName, desc] of Object.entries(descriptors)) {
        if (!desc.enumerable) {
          throw new CanonicalizationError(
            `Non-enumerable property '${propName}' is not supported in canonical JSON`
          );
        }
      }

      // Plain object: sort keys lexicographically (UTF-16 code unit ordering)
      const keys = Object.keys(obj).sort();
      const parts: string[] = [];
      for (const key of keys) {
        // Keys must also be canonical strings!
        const escapedKey = canonicalizeString(key, `object key '${key}'`);
        const valStr = canonicalizeValue((obj as any)[key], seen);
        parts.push(`${escapedKey}:${valStr}`);
      }
      return `{${parts.join(',')}}`;
    } finally {
      seen.delete(obj);
    }
  }

  throw new CanonicalizationError(`Unexpected type: ${type}`);
}

export function canonicalize(value: unknown): string {
  const seen = new Set<object>();
  return canonicalizeValue(value, seen);
}

const textEncoder = new TextEncoder();

export function canonicalizeToBytes(value: unknown): Uint8Array {
  const canonicalStr = canonicalize(value);
  return textEncoder.encode(canonicalStr);
}

export function hashCanonical(value: unknown): string {
  const bytes = canonicalizeToBytes(value);
  return bytesToHex(sha256(bytes));
}
