import { describe, it, expect } from 'vitest';
import fixtures from '../fixtures/crypto-fixtures.json';
import {
  verifyPackage,
  type AgreementRecord,
  type ExportPackage,
} from '../../src/engines/trust/verify';
import {
  generateKeyPair,
  buildPackage,
  computeTermsHash,
  computeRecordHash,
  formatSignerKeyId,
} from '../../src/engines/trust/crypto';
import { generateAgreementId } from '../../src/engines/trust/id';

describe('Independent Verification Contract (Task 6 & 7, SPEC 11.5)', () => {
  const getGoldenPkg = (): ExportPackage =>
    structuredClone(fixtures.goldenPackage) as unknown as ExportPackage;

  describe('1. Sign-then-verify and Golden Package', () => {
    it('verifies the independently supplied golden package', () => {
      const goldenPkg = getGoldenPkg();
      const result = verifyPackage(JSON.stringify(goldenPkg));
      expect(result.valid).toBe(true);
      if (result.valid) {
        expect(result.details.termsHash).toBe(fixtures.goldenExpected.termsHash);
        expect(result.details.recordHash).toBe(fixtures.goldenExpected.recordHash);
        expect(result.details.agreementFingerprint).toBe(
          fixtures.goldenExpected.agreementFingerprint
        );
        expect(result.details.signerKeyId).toBe(fixtures.goldenExpected.signerKeyId);
        expect(result.details.record.mode).toBe('demo');
      }
    });

    it('fresh sign-then-verify succeeds', () => {
      const goldenPkg = getGoldenPkg();
      const keyPair = generateKeyPair();
      const pkg = buildPackage(goldenPkg.record, keyPair.privateKey);
      const result = verifyPackage(JSON.stringify(pkg));
      expect(result.valid).toBe(true);
    });

    it('works with both string and Uint8Array inputs', () => {
      const goldenPkg = getGoldenPkg();
      const jsonStr = JSON.stringify(goldenPkg);
      const bytes = new TextEncoder().encode(jsonStr);

      const resStr = verifyPackage(jsonStr);
      const resBytes = verifyPackage(bytes);

      expect(resStr.valid).toBe(true);
      expect(resBytes.valid).toBe(true);
    });

    it('harmless JSON formatting and property order changes preserve validity', () => {
      const goldenPkg = getGoldenPkg();
      // Re-ordered top-level keys and indented
      const reordered = {
        signature: goldenPkg.signature,
        recordHash: goldenPkg.recordHash,
        record: goldenPkg.record,
      };
      const indentedStr = JSON.stringify(reordered, null, 4);
      const result = verifyPackage(indentedStr);
      expect(result.valid).toBe(true);
    });
  });

  describe('2. Tamper and Forged Key Negative Tests', () => {
    it('changing a signed financial amount fails with E_HASH_MISMATCH', () => {
      const tampered = getGoldenPkg();
      tampered.record.terms.principalPaise = 2000000;
      const res = verifyPackage(JSON.stringify(tampered));
      expect(res.valid).toBe(false);
      if (!res.valid) expect(res.code).toBe('E_HASH_MISMATCH');
    });

    it('changing a signed name fails with E_HASH_MISMATCH', () => {
      const tampered = getGoldenPkg();
      tampered.record.parties.lender.name = 'Forged Lender';
      const res = verifyPackage(JSON.stringify(tampered));
      expect(res.valid).toBe(false);
      if (!res.valid) expect(res.code).toBe('E_HASH_MISMATCH');
    });

    it('changing disbursement status fails with E_HASH_MISMATCH', () => {
      const tampered = getGoldenPkg();
      tampered.record.disbursement.status = 'not_yet_received';
      const res = verifyPackage(JSON.stringify(tampered));
      expect(res.valid).toBe(false);
      if (!res.valid) expect(res.code).toBe('E_HASH_MISMATCH');
    });

    it('changing a confirmation fails with E_HASH_MISMATCH', () => {
      const tampered = getGoldenPkg();
      tampered.record.confirmations[0].via = 'voice';
      const res = verifyPackage(JSON.stringify(tampered));
      expect(res.valid).toBe(false);
      if (!res.valid) expect(res.code).toBe('E_HASH_MISMATCH');
    });

    it('changing a value and recomputing recordHash fails with E_SIGNATURE_INVALID', () => {
      const tampered = getGoldenPkg();
      tampered.record.terms.principalPaise = 5000000;
      tampered.record.computed.totalPaise = 6200000;
      tampered.record.computed.interestPaise = 1200000;
      // Recompute record hash to fool check 6
      tampered.recordHash = computeRecordHash(tampered.record);

      const res = verifyPackage(JSON.stringify(tampered));
      expect(res.valid).toBe(false);
      if (!res.valid) expect(res.code).toBe('E_SIGNATURE_INVALID');
    });

    it('an independently re-signed record verifies under its new key with a different signer key ID', () => {
      const goldenPkg = getGoldenPkg();
      const newKeyPair = generateKeyPair();
      const reSignedPkg = buildPackage(goldenPkg.record, newKeyPair.privateKey);

      const res = verifyPackage(JSON.stringify(reSignedPkg));
      expect(res.valid).toBe(true);
      if (res.valid) {
        expect(res.details.signerKeyId).not.toBe(fixtures.goldenExpected.signerKeyId);
        expect(res.details.signerKeyId).toBe(formatSignerKeyId(newKeyPair.publicKeyHex));
      }
    });
  });

  describe('3. Structural and Schema Failures', () => {
    it('extra top-level fields are rejected with E_SCHEMA', () => {
      const tampered: any = getGoldenPkg();
      tampered.extraField = 'malicious';
      const res = verifyPackage(JSON.stringify(tampered));
      expect(res.valid).toBe(false);
      if (!res.valid) expect(res.code).toBe('E_SCHEMA');
    });

    it('missing top-level fields are rejected with E_SCHEMA', () => {
      const tampered: any = getGoldenPkg();
      delete tampered.recordHash;
      const res = verifyPackage(JSON.stringify(tampered));
      expect(res.valid).toBe(false);
      if (!res.valid) expect(res.code).toBe('E_SCHEMA');
    });

    it('extra fields in record are rejected with E_SCHEMA', () => {
      const tampered = getGoldenPkg();
      (tampered.record.terms as any).extra = 'unexpected';
      const res = verifyPackage(JSON.stringify(tampered));
      expect(res.valid).toBe(false);
      if (!res.valid) expect(res.code).toBe('E_SCHEMA');
    });

    it('incorrect field types are rejected with E_SCHEMA', () => {
      const tampered = getGoldenPkg();
      (tampered.record.terms as any).principalPaise = '1000000'; // string instead of number
      const res = verifyPackage(JSON.stringify(tampered));
      expect(res.valid).toBe(false);
      if (!res.valid) expect(res.code).toBe('E_SCHEMA');
    });

    it('non-canonical strings (e.g. decomposed Unicode) are rejected with E_SCHEMA', () => {
      const tampered = getGoldenPkg();
      tampered.record.parties.lender.name = 'Test\u0065\u0301 Lender'; // decomposed é
      const res = verifyPackage(JSON.stringify(tampered));
      expect(res.valid).toBe(false);
      if (!res.valid) expect(res.code).toBe('E_SCHEMA');
    });

    it('unsupported schema version returns E_SCHEMA_VERSION', () => {
      const tampered = getGoldenPkg();
      tampered.record.schema = 'vachan.agreement/9.9' as any;
      const res = verifyPackage(JSON.stringify(tampered));
      expect(res.valid).toBe(false);
      if (!res.valid) expect(res.code).toBe('E_SCHEMA_VERSION');
    });
  });

  describe('4. Size, UTF-8 and JSON Format Checks', () => {
    it('invalid JSON returns E_FORMAT', () => {
      const res = verifyPackage('{ invalid json');
      expect(res.valid).toBe(false);
      if (!res.valid) expect(res.code).toBe('E_FORMAT');
    });

    it('invalid UTF-8 bytes returns E_FORMAT', () => {
      const invalidUtf8 = new Uint8Array([0xff, 0xfe, 0xfd]);
      const res = verifyPackage(invalidUtf8);
      expect(res.valid).toBe(false);
      if (!res.valid) expect(res.code).toBe('E_FORMAT');
    });

    it('non-object JSON returns E_FORMAT', () => {
      expect(verifyPackage('"just a string"')).toEqual({
        valid: false,
        code: 'E_FORMAT',
        message: expect.any(String),
      });
      expect(verifyPackage('[1, 2, 3]')).toEqual({
        valid: false,
        code: 'E_FORMAT',
        message: expect.any(String),
      });
      expect(verifyPackage(null as any)).toEqual({
        valid: false,
        code: 'E_FORMAT',
        message: expect.any(String),
      });
    });

    it('exactly 204,800 bytes passes size gate', () => {
      // Build package with padded whitespace in JSON so total bytes is exactly 204,800
      const goldenPkg = getGoldenPkg();
      const baseStr = JSON.stringify(goldenPkg);
      const baseLen = new TextEncoder().encode(baseStr).length;
      const padding = ' '.repeat(204800 - baseLen);
      const paddedStr = baseStr.slice(0, -1) + padding + '}';
      expect(new TextEncoder().encode(paddedStr).length).toBe(204800);

      const res = verifyPackage(paddedStr);
      // It passes size gate and succeeds
      expect(res.valid).toBe(true);
    });

    it('exactly 204,801 bytes fails size gate with E_TOO_LARGE', () => {
      const goldenPkg = getGoldenPkg();
      const baseStr = JSON.stringify(goldenPkg);
      const baseLen = new TextEncoder().encode(baseStr).length;
      const padding = ' '.repeat(204801 - baseLen);
      const paddedStr = baseStr.slice(0, -1) + padding + '}';
      expect(new TextEncoder().encode(paddedStr).length).toBe(204801);

      const res = verifyPackage(paddedStr);
      expect(res.valid).toBe(false);
      if (!res.valid) expect(res.code).toBe('E_TOO_LARGE');
    });

    it('multibyte characters are measured in bytes, not character count', () => {
      // 3-byte Hindi character: 'व' is 3 bytes (E0 A4 B5)
      // 70,000 chars of 'व' is 210,000 bytes > 204,800 bytes, though char length 70,000 < 204,800
      const hindiChars = 'व'.repeat(70000);
      expect(hindiChars.length).toBe(70000);
      expect(new TextEncoder().encode(hindiChars).length).toBe(210000);

      const res = verifyPackage(hindiChars);
      expect(res.valid).toBe(false);
      if (!res.valid) expect(res.code).toBe('E_TOO_LARGE');
    });
  });

  describe('5. Semantic Verification (Compute and Confirmations)', () => {
    it('signed incorrect computed values return E_COMPUTE_MISMATCH', () => {
      const goldenPkg = getGoldenPkg();
      const keyPair = generateKeyPair();
      const rec = goldenPkg.record;
      rec.computed.totalPaise = 9999999; // Incorrect computed total
      const termsHash = computeTermsHash(rec);
      rec.confirmations[0].termsHash = termsHash;
      rec.confirmations[1].termsHash = termsHash;
      const pkg = buildPackage(rec, keyPair.privateKey);

      const res = verifyPackage(JSON.stringify(pkg));
      expect(res.valid).toBe(false);
      if (!res.valid) expect(res.code).toBe('E_COMPUTE_MISMATCH');
    });

    it('overflow during financial recomputation returns E_COMPUTE_MISMATCH', () => {
      const goldenPkg = getGoldenPkg();
      const keyPair = generateKeyPair();
      const rec = goldenPkg.record;
      rec.terms.principalPaise = 1000000000;
      rec.terms.rateBps = 10000;
      rec.terms.ratePeriod = 'month';
      rec.terms.method = 'compound_monthly';
      rec.terms.durationMonths = 120;
      // terms will overflow during recomputation
      const termsHash = computeTermsHash(rec);
      rec.confirmations[0].termsHash = termsHash;
      rec.confirmations[1].termsHash = termsHash;
      const pkg = buildPackage(rec, keyPair.privateKey);

      const res = verifyPackage(JSON.stringify(pkg));
      expect(res.valid).toBe(false);
      if (!res.valid) expect(res.code).toBe('E_COMPUTE_MISMATCH');
    });

    it('incorrect confirmation termsHash returns E_CONFIRMATIONS_INVALID', () => {
      const goldenPkg = getGoldenPkg();
      const keyPair = generateKeyPair();
      const rec = goldenPkg.record;
      rec.confirmations[0].termsHash = '0000000000000000000000000000000000000000000000000000000000000000';
      const pkg = buildPackage(rec, keyPair.privateKey);

      const res = verifyPackage(JSON.stringify(pkg));
      expect(res.valid).toBe(false);
      if (!res.valid) expect(res.code).toBe('E_CONFIRMATIONS_INVALID');
    });

    it('only one confirmation returns E_CONFIRMATIONS_INVALID, not E_SCHEMA', () => {
      const goldenPkg = getGoldenPkg();
      const keyPair = generateKeyPair();
      const rec = goldenPkg.record;
      rec.confirmations = [rec.confirmations[0]]; // valid schema, only 1 item
      const pkg = buildPackage(rec, keyPair.privateKey);

      const res = verifyPackage(JSON.stringify(pkg));
      expect(res.valid).toBe(false);
      if (!res.valid) expect(res.code).toBe('E_CONFIRMATIONS_INVALID');
    });

    it('duplicate borrower confirmation without lender returns E_CONFIRMATIONS_INVALID', () => {
      const goldenPkg = getGoldenPkg();
      const keyPair = generateKeyPair();
      const rec = goldenPkg.record;
      rec.confirmations = [rec.confirmations[0], rec.confirmations[0]];
      const pkg = buildPackage(rec, keyPair.privateKey);

      const res = verifyPackage(JSON.stringify(pkg));
      expect(res.valid).toBe(false);
      if (!res.valid) expect(res.code).toBe('E_CONFIRMATIONS_INVALID');
    });
  });

  describe('6. Error Ordering Tests (SPEC 11.5 Reachability)', () => {
    it('(a) oversized input with invalid JSON returns E_TOO_LARGE, not E_FORMAT', () => {
      const oversizedBadJson = '{ not json ' + 'a'.repeat(210000);
      const res = verifyPackage(oversizedBadJson);
      expect(res.valid).toBe(false);
      if (!res.valid) expect(res.code).toBe('E_TOO_LARGE');
    });

    it('(b) unsupported schema version with otherwise invalid fields returns E_SCHEMA_VERSION, not E_SCHEMA', () => {
      const tampered = getGoldenPkg();
      tampered.record.schema = 'vachan.agreement/9.9' as any;
      (tampered.record.terms as any).invalidField = 'garbage'; // would fail strict record schema
      const res = verifyPackage(JSON.stringify(tampered));
      expect(res.valid).toBe(false);
      if (!res.valid) expect(res.code).toBe('E_SCHEMA_VERSION');
    });

    it('(c) package with 1 confirmation returns E_CONFIRMATIONS_INVALID, not E_SCHEMA', () => {
      const goldenPkg = getGoldenPkg();
      const keyPair = generateKeyPair();
      const rec = goldenPkg.record;
      rec.confirmations = [rec.confirmations[0]];
      const pkg = buildPackage(rec, keyPair.privateKey);

      const res = verifyPackage(JSON.stringify(pkg));
      expect(res.valid).toBe(false);
      if (!res.valid) expect(res.code).toBe('E_CONFIRMATIONS_INVALID');
    });

    it('(d) package with bad hash and bad signature returns E_HASH_MISMATCH', () => {
      const tampered = getGoldenPkg();
      tampered.recordHash = '0000000000000000000000000000000000000000000000000000000000000000';
      tampered.signature.value =
        '00000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000';
      const res = verifyPackage(JSON.stringify(tampered));
      expect(res.valid).toBe(false);
      if (!res.valid) expect(res.code).toBe('E_HASH_MISMATCH');
    });
  });

  describe('7. Hostile Environment Compatibility (Task 10)', () => {
    it('executes full trust flow with crypto.subtle and crypto.randomUUID stubbed to undefined', () => {
      const goldenPkg = getGoldenPkg();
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

        // 1. UUID generation
        const id = generateAgreementId();
        expect(id).toBeDefined();

        // 2. Key generation
        const keyPair = generateKeyPair();
        expect(keyPair.publicKeyHex).toBeDefined();

        // 3. Signing
        const rec: AgreementRecord = {
          ...goldenPkg.record,
          agreementId: id,
        };
        const termsHash = computeTermsHash(rec);
        rec.confirmations[0].termsHash = termsHash;
        rec.confirmations[1].termsHash = termsHash;

        const pkg = buildPackage(rec, keyPair.privateKey);

        // 4. Verification
        const res = verifyPackage(JSON.stringify(pkg));
        expect(res.valid).toBe(true);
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
});
