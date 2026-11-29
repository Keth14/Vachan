import { describe, it, expect } from 'vitest';
import {
  AgreementRecordSchema,
  EnvelopeSchema,
  isCanonicalString,
} from '../../src/engines/trust/schema';
import fixtures from '../fixtures/crypto-fixtures.json';

describe('Schema Strictness (SPEC 6.3, 6.4)', () => {
  const getGoldenRecord = () => structuredClone(fixtures.goldenPackage.record) as any;

  it('validates a valid record successfully', () => {
    const parseRes = AgreementRecordSchema.safeParse(getGoldenRecord());
    expect(parseRes.success).toBe(true);
  });

  it('detects canonical string edge cases', () => {
    expect(isCanonicalString('valid string')).toBe(true);
    expect(isCanonicalString('  leading space')).toBe(false);
    expect(isCanonicalString('trailing space  ')).toBe(false);
    expect(isCanonicalString('double  space')).toBe(false);
    expect(isCanonicalString('control\u007Fchar')).toBe(false);
    expect(isCanonicalString('control\u0000char')).toBe(false);
    expect(isCanonicalString('control\u001Fchar')).toBe(false);
  });

  it('counts name length using Unicode code points rather than UTF-16 code units', () => {
    const golden = getGoldenRecord();

    // 40 code points: Hindi characters
    const valid40CodePoints = 'अ'.repeat(40);
    expect([...valid40CodePoints].length).toBe(40);
    golden.parties.borrower.name = valid40CodePoints;
    expect(AgreementRecordSchema.safeParse(golden).success).toBe(true);

    // 41 code points
    const invalid41CodePoints = 'अ'.repeat(41);
    expect([...invalid41CodePoints].length).toBe(41);
    golden.parties.borrower.name = invalid41CodePoints;
    expect(AgreementRecordSchema.safeParse(golden).success).toBe(false);
  });

  it('enforces lowercase UUID v4 for agreementId', () => {
    const golden = getGoldenRecord();

    // Uppercase UUID must be rejected
    golden.agreementId = golden.agreementId.toUpperCase();
    expect(AgreementRecordSchema.safeParse(golden).success).toBe(false);

    // Non-v4 UUID (version 1) must be rejected
    golden.agreementId = '7b1e6c2a-4d3f-1a58-9c1b-2f6d8e0a4b11';
    expect(AgreementRecordSchema.safeParse(golden).success).toBe(false);
  });

  it('rejects rateBps 0 with ratePeriod or method not none', () => {
    const golden = getGoldenRecord();
    const invalidRate1 = {
      ...golden,
      terms: {
        ...golden.terms,
        rateBps: 0,
        ratePeriod: 'month',
        method: 'none',
      },
    };
    const res1 = AgreementRecordSchema.safeParse(invalidRate1);
    expect(res1.success).toBe(false);

    const invalidRate2 = {
      ...golden,
      terms: {
        ...golden.terms,
        rateBps: 0,
        ratePeriod: 'none',
        method: 'simple',
      },
    };
    const res2 = AgreementRecordSchema.safeParse(invalidRate2);
    expect(res2.success).toBe(false);
  });

  it('rejects positive rate with ratePeriod none or method none', () => {
    const golden = getGoldenRecord();
    const invalidRate3 = {
      ...golden,
      terms: {
        ...golden.terms,
        rateBps: 200,
        ratePeriod: 'none',
        method: 'simple',
      },
    };
    const res3 = AgreementRecordSchema.safeParse(invalidRate3);
    expect(res3.success).toBe(false);

    const invalidRate4 = {
      ...golden,
      terms: {
        ...golden.terms,
        rateBps: 200,
        ratePeriod: 'month',
        method: 'none',
      },
    };
    const res4 = AgreementRecordSchema.safeParse(invalidRate4);
    expect(res4.success).toBe(false);
  });

  it('rejects invalid names', () => {
    const golden = getGoldenRecord();
    const emptyName = {
      ...golden,
      parties: {
        ...golden.parties,
        lender: { name: '' },
      },
    };
    expect(AgreementRecordSchema.safeParse(emptyName).success).toBe(false);

    const longName = {
      ...golden,
      parties: {
        ...golden.parties,
        lender: { name: 'A'.repeat(41) },
      },
    };
    expect(AgreementRecordSchema.safeParse(longName).success).toBe(false);
  });

  it('validates envelope schema rejection of uppercase hex, non-hex, and bad format', () => {
    const goldenPkg = structuredClone(fixtures.goldenPackage) as any;

    // Uppercase signature must be rejected
    const uppercaseSig = {
      ...goldenPkg,
      signature: {
        ...goldenPkg.signature,
        value: goldenPkg.signature.value.toUpperCase(),
      },
    };
    expect(EnvelopeSchema.safeParse(uppercaseSig).success).toBe(false);

    // Uppercase publicKey must be rejected
    const uppercasePub = {
      ...goldenPkg,
      signature: {
        ...goldenPkg.signature,
        publicKey: goldenPkg.signature.publicKey.toUpperCase(),
      },
    };
    expect(EnvelopeSchema.safeParse(uppercasePub).success).toBe(false);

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

  describe('Approved Constants & Regression Tests', () => {
    it('rejects misleading identity disclaimer claims', () => {
      const golden = getGoldenRecord();
      const misleadingIdentity = {
        ...golden,
        disclaimers: {
          ...golden.disclaimers,
          identity: 'Identity verified with Aadhaar / Passport.',
        },
      };
      const res = AgreementRecordSchema.safeParse(misleadingIdentity);
      expect(res.success).toBe(false);
    });

    it('rejects misleading legal disclaimer claims', () => {
      const golden = getGoldenRecord();
      const misleadingLegal = {
        ...golden,
        disclaimers: {
          ...golden.disclaimers,
          legal: 'Legally binding personal loan contract under Indian Contract Act.',
        },
      };
      const res = AgreementRecordSchema.safeParse(misleadingLegal);
      expect(res.success).toBe(false);
    });

    it('rejects modified notRecorded text', () => {
      const golden = getGoldenRecord();
      const misleadingNotRecorded = {
        ...golden,
        notRecorded: 'This record covers all terms agreed orally including collateral.',
      };
      const res = AgreementRecordSchema.safeParse(misleadingNotRecorded);
      expect(res.success).toBe(false);
    });

    it('rejects control characters in participant names', () => {
      const golden = getGoldenRecord();
      const withNullChar = {
        ...golden,
        parties: {
          ...golden.parties,
          borrower: { name: 'Test\u0000Borrower' },
        },
      };
      expect(AgreementRecordSchema.safeParse(withNullChar).success).toBe(false);

      const withEscapeChar = {
        ...golden,
        parties: {
          ...golden.parties,
          borrower: { name: 'Test\u001BBorrower' },
        },
      };
      expect(AgreementRecordSchema.safeParse(withEscapeChar).success).toBe(false);

      const withBellChar = {
        ...golden,
        parties: {
          ...golden.parties,
          borrower: { name: 'Test\u0007Borrower' },
        },
      };
      expect(AgreementRecordSchema.safeParse(withBellChar).success).toBe(false);
    });

    it('accepts valid approved Hindi constants for hi-IN record', () => {
      const golden = getGoldenRecord();
      const hindiRecord = {
        ...golden,
        language: 'hi-IN',
        notRecorded:
          'यह रिकॉर्ड सिर्फ़ रकम, ब्याज, अवधि, अंत में एक भुगतान और पैसे मिलने की स्थिति दर्ज करता है। इसके अलावा जो भी तय हुआ है, वह दर्ज नहीं है।',
        disclaimers: {
          identity: 'नाम खुद बताए गए हैं, सत्यापित नहीं।',
          legal: 'यह सिर्फ़ बातचीत का रिकॉर्ड है। नाम खुद बताए गए हैं, सत्यापित नहीं। यह कानूनी सलाह नहीं है।',
          time: 'समय डिवाइस द्वारा दर्ज है।',
        },
      };
      expect(AgreementRecordSchema.safeParse(hindiRecord).success).toBe(true);
    });
  });
});
