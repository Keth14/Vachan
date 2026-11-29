import { describe, it, expect } from 'vitest';
import {
  AgreementRecordSchema,
  EnvelopeSchema,
  isCanonicalString,
} from '../../src/engines/trust/schema';
import fixtures from '../fixtures/crypto-fixtures.json';

describe('Schema Strictness (SPEC 6.3, 6.4)', () => {
  const goldenRecord = fixtures.goldenPackage.record as any;

  it('validates a valid record successfully', () => {
    const parseRes = AgreementRecordSchema.safeParse(goldenRecord);
    expect(parseRes.success).toBe(true);
  });

  it('detects canonical string edge cases', () => {
    expect(isCanonicalString('valid string')).toBe(true);
    expect(isCanonicalString('  leading space')).toBe(false);
    expect(isCanonicalString('trailing space  ')).toBe(false);
    expect(isCanonicalString('double  space')).toBe(false);
    expect(isCanonicalString('control\u007Fchar')).toBe(false);
  });

  it('rejects rateBps 0 with ratePeriod or method not none', () => {
    const invalidRate1 = {
      ...goldenRecord,
      terms: {
        ...goldenRecord.terms,
        rateBps: 0,
        ratePeriod: 'month',
        method: 'none',
      },
    };
    const res1 = AgreementRecordSchema.safeParse(invalidRate1);
    expect(res1.success).toBe(false);

    const invalidRate2 = {
      ...goldenRecord,
      terms: {
        ...goldenRecord.terms,
        rateBps: 0,
        ratePeriod: 'none',
        method: 'simple',
      },
    };
    const res2 = AgreementRecordSchema.safeParse(invalidRate2);
    expect(res2.success).toBe(false);
  });

  it('rejects positive rate with ratePeriod none or method none', () => {
    const invalidRate3 = {
      ...goldenRecord,
      terms: {
        ...goldenRecord.terms,
        rateBps: 200,
        ratePeriod: 'none',
        method: 'simple',
      },
    };
    const res3 = AgreementRecordSchema.safeParse(invalidRate3);
    expect(res3.success).toBe(false);

    const invalidRate4 = {
      ...goldenRecord,
      terms: {
        ...goldenRecord.terms,
        rateBps: 200,
        ratePeriod: 'month',
        method: 'none',
      },
    };
    const res4 = AgreementRecordSchema.safeParse(invalidRate4);
    expect(res4.success).toBe(false);
  });

  it('rejects invalid names', () => {
    const emptyName = {
      ...goldenRecord,
      parties: {
        ...goldenRecord.parties,
        lender: { name: '' },
      },
    };
    expect(AgreementRecordSchema.safeParse(emptyName).success).toBe(false);

    const longName = {
      ...goldenRecord,
      parties: {
        ...goldenRecord.parties,
        lender: { name: 'A'.repeat(41) },
      },
    };
    expect(AgreementRecordSchema.safeParse(longName).success).toBe(false);
  });

  it('validates envelope schema rejection of non-hex recordHash and signature', () => {
    const badEnvelope = {
      record: { schema: 'vachan.agreement/0.1' },
      recordHash: 'not-hex',
      signature: {
        alg: 'ECDSA-P256-SHA256',
        publicKey: '04' + '0'.repeat(128),
        value: '0'.repeat(128),
      },
    };
    expect(EnvelopeSchema.safeParse(badEnvelope).success).toBe(false);
  });
});
