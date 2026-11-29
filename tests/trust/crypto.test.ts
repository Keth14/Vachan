import { describe, it, expect } from 'vitest';
import fixtures from '../fixtures/crypto-fixtures.json';
import {
  generateKeyPair,
  buildPackage,
  verifySignature,
  computeTermsHash,
  computeRecordHash,
  formatAgreementFingerprint,
  formatSignerKeyId,
} from '../../src/engines/trust/crypto';
import { canonicalizeToBytes } from '../../src/engines/trust/canonical';
import { hexToBytes } from '@noble/hashes/utils';
import { sha256 } from '@noble/hashes/sha256';

describe('Cryptographic Operations and Fixtures (Task 6, SPEC 11.2 & Appendix C)', () => {
  describe('Independent Known-Answer Fixture', () => {
    it('verifies the independent low-S signature over the known message', () => {
      const { messageSha256, publicKeyUncompressedHex, signatureCompactLowS } =
        fixtures.knownAnswer;
      const digest = hexToBytes(messageSha256);
      const pubKey = hexToBytes(publicKeyUncompressedHex);

      const isValid = verifySignature(signatureCompactLowS, digest, pubKey);
      expect(isValid).toBe(true);
    });

    it('rejects the independent high-S signature under low-S policy', () => {
      const { messageSha256, publicKeyUncompressedHex, signatureCompactHighS } =
        fixtures.knownAnswer;
      const digest = hexToBytes(messageSha256);
      const pubKey = hexToBytes(publicKeyUncompressedHex);

      const isValid = verifySignature(signatureCompactHighS, digest, pubKey);
      expect(isValid).toBe(false);
    });

    it('rejects double-hashed signature', () => {
      const { messageSha256, publicKeyUncompressedHex, signatureCompactLowS } =
        fixtures.knownAnswer;
      const singleHash = hexToBytes(messageSha256);
      const doubleHash = sha256(singleHash);
      const pubKey = hexToBytes(publicKeyUncompressedHex);

      const isValid = verifySignature(signatureCompactLowS, doubleHash, pubKey);
      expect(isValid).toBe(false);
    });
  });

  describe('Golden Package Expected Values and Verification', () => {
    it('reproduces exact termsHash, recordHash, agreementFingerprint, signerKeyId', () => {
      const record = structuredClone(fixtures.goldenPackage.record) as any;

      const termsHash = computeTermsHash(record);
      expect(termsHash).toBe(fixtures.goldenExpected.termsHash);

      const recordHash = computeRecordHash(record);
      expect(recordHash).toBe(fixtures.goldenExpected.recordHash);

      const fingerprint = formatAgreementFingerprint(recordHash);
      expect(fingerprint).toBe(fixtures.goldenExpected.agreementFingerprint);

      const signerKeyId = formatSignerKeyId(fixtures.goldenPackage.signature.publicKey);
      expect(signerKeyId).toBe(fixtures.goldenExpected.signerKeyId);
    });

    it('verifies the golden package signature', () => {
      const record = structuredClone(fixtures.goldenPackage.record) as any;
      const recordBytes = canonicalizeToBytes(record);
      const digest = sha256(recordBytes);
      const pubKey = hexToBytes(fixtures.goldenPackage.signature.publicKey);

      const isValid = verifySignature(
        fixtures.goldenPackage.signature.value,
        digest,
        pubKey
      );
      expect(isValid).toBe(true);
    });
  });

  describe('Sign-then-verify and High-S Twin', () => {
    it('generates a fresh key pair, signs a record, and verifies successfully', () => {
      const keyPair = generateKeyPair();
      expect(keyPair.privateKey.length).toBe(32);
      expect(keyPair.publicKeyHex.length).toBe(130);
      expect(keyPair.publicKeyHex.startsWith('04')).toBe(true);

      const record = structuredClone(fixtures.goldenPackage.record) as any;
      const pkg = buildPackage(record, keyPair.privateKey);

      expect(pkg.recordHash).toBe(fixtures.goldenExpected.recordHash);
      expect(pkg.signature.alg).toBe('ECDSA-P256-SHA256');
      expect(pkg.signature.publicKey).toBe(keyPair.publicKeyHex);
      expect(pkg.signature.value.length).toBe(128);

      const digest = hexToBytes(pkg.recordHash);
      const pubKeyBytes = hexToBytes(keyPair.publicKeyHex);
      expect(verifySignature(pkg.signature.value, digest, pubKeyBytes)).toBe(true);
    });

    it('constructs and rejects a genuine high-S twin of a valid signature', () => {
      const keyPair = generateKeyPair();
      const record = structuredClone(fixtures.goldenPackage.record) as any;
      const pkg = buildPackage(record, keyPair.privateKey);

      // Low-S signature compact hex is 64 bytes (128 hex chars): r (64 hex) || s (64 hex)
      const rHex = pkg.signature.value.slice(0, 64);
      const sHex = pkg.signature.value.slice(64, 128);

      // In secp256r1 (P-256), curve order n is:
      const CURVE_ORDER_N = BigInt(
        '0xffffffff00000000ffffffffffffffffbce6faada7179e84f3b9cac2fc632551'
      );
      const sBig = BigInt('0x' + sHex);
      const highSBig = CURVE_ORDER_N - sBig;
      const highSHex = highSBig.toString(16).padStart(64, '0');
      const highSTwinHex = rHex + highSHex;

      const digest = hexToBytes(pkg.recordHash);
      const pubKeyBytes = hexToBytes(keyPair.publicKeyHex);

      // Under low-S policy, the high-S twin MUST be rejected!
      expect(verifySignature(highSTwinHex, digest, pubKeyBytes)).toBe(false);
    });
  });
});
