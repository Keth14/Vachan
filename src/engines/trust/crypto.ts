import { p256 } from '@noble/curves/p256';
import { sha256 } from '@noble/hashes/sha256';
import { bytesToHex, hexToBytes } from '@noble/hashes/utils';
import { canonicalizeToBytes } from './canonical';
import type { AgreementRecord, ExportPackage } from './schema';

export interface KeyPair {
  privateKey: Uint8Array;
  publicKeyHex: string;
}

/**
 * Generate a fresh P-256 key pair using crypto.getRandomValues().
 * Private key is session-memory only and never persisted or exported.
 */
export function generateKeyPair(): KeyPair {
  let privKey = new Uint8Array(32);
  while (true) {
    crypto.getRandomValues(privKey);
    if (p256.utils.isValidPrivateKey(privKey)) {
      break;
    }
  }

  // 65-byte uncompressed public key: 0x04 || X || Y
  const pubKeyBytes = p256.getPublicKey(privKey, false);
  const publicKeyHex = bytesToHex(pubKeyBytes);

  return {
    privateKey: privKey,
    publicKeyHex,
  };
}

/**
 * termsHash = SHA-256 of canonical JSON of { parties, terms, computed, disbursement }.
 */
export function computeTermsHash(record: Pick<AgreementRecord, 'parties' | 'terms' | 'computed' | 'disbursement'>): string {
  const termsPayload = {
    parties: record.parties,
    terms: record.terms,
    computed: record.computed,
    disbursement: record.disbursement,
  };
  const canonicalBytes = canonicalizeToBytes(termsPayload);
  return bytesToHex(sha256(canonicalBytes));
}

/**
 * recordHash = SHA-256 of canonical JSON of the entire record.
 */
export function computeRecordHash(record: AgreementRecord): string {
  const canonicalBytes = canonicalizeToBytes(record);
  return bytesToHex(sha256(canonicalBytes));
}

/**
 * Format first 12 hex characters grouped as XXXX · XXXX · XXXX in uppercase.
 */
function formatGrouped12(hex12: string): string {
  const clean = hex12.slice(0, 12).toUpperCase();
  return `${clean.slice(0, 4)} · ${clean.slice(4, 8)} · ${clean.slice(8, 12)}`;
}

/**
 * Agreement fingerprint = first 12 hex characters of recordHash, uppercase grouped.
 */
export function formatAgreementFingerprint(recordHash: string): string {
  return formatGrouped12(recordHash);
}

/**
 * Signer key ID = first 12 hex characters of SHA-256 of public-key bytes, uppercase grouped.
 */
export function formatSignerKeyId(publicKeyHex: string): string {
  const pubKeyBytes = hexToBytes(publicKeyHex);
  const hash = bytesToHex(sha256(pubKeyBytes));
  return formatGrouped12(hash);
}

/**
 * Sign a record with ECDSA P-256 and SHA-256.
 * Digest is computed exactly once over canonical bytes.
 */
export function signRecord(record: AgreementRecord, privateKey: Uint8Array): {
  recordHash: string;
  signatureHex: string;
} {
  const canonicalBytes = canonicalizeToBytes(record);
  const digest = sha256(canonicalBytes);
  const recordHash = bytesToHex(digest);

  const sig = p256.sign(digest, privateKey, { lowS: true });
  // Compact 64-byte r || s encoding
  const signatureHex = bytesToHex(sig.toCompactRawBytes());

  return {
    recordHash,
    signatureHex,
  };
}

/**
 * Verify low-S ECDSA P-256 signature over an already-computed SHA-256 digest.
 */
export function verifySignature(
  signatureCompactHex: string,
  digestBytes: Uint8Array,
  publicKeyBytes: Uint8Array
): boolean {
  try {
    // Validate public key length (must be 65 bytes uncompressed: 0x04)
    if (publicKeyBytes.length !== 65 || publicKeyBytes[0] !== 0x04) {
      return false;
    }
    // Verify point is on curve
    p256.ProjectivePoint.fromHex(publicKeyBytes);

    // Validate signature length (compact 64 bytes = 128 hex chars)
    if (signatureCompactHex.length !== 128) {
      return false;
    }

    const sig = p256.Signature.fromCompact(signatureCompactHex);

    // Low-S verification
    return p256.verify(sig.toCompactRawBytes(), digestBytes, publicKeyBytes, { lowS: true });
  } catch {
    return false;
  }
}

/**
 * Construct export package according to SPEC 6.4.
 */
export function buildPackage(record: AgreementRecord, privateKey: Uint8Array): ExportPackage {
  const pubKeyBytes = p256.getPublicKey(privateKey, false);
  const publicKeyHex = bytesToHex(pubKeyBytes);

  const { recordHash, signatureHex } = signRecord(record, privateKey);

  return {
    record,
    recordHash,
    signature: {
      alg: 'ECDSA-P256-SHA256',
      publicKey: publicKeyHex,
      value: signatureHex,
    },
  };
}
