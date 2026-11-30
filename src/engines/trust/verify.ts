import { sha256 } from '@noble/hashes/sha256';
import { hexToBytes, bytesToHex } from '@noble/hashes/utils';
import { calculateFinance, FinanceOverflowError } from '../finance/finance';
import { canonicalizeToBytes } from './canonical';
import {
  computeTermsHash,
  verifySignature,
  formatAgreementFingerprint,
  formatSignerKeyId,
} from './crypto';
import {
  AgreementRecordSchema,
  EnvelopeSchema,
  type AgreementRecord,
  type ExportPackage,
} from './schema';

export type { AgreementRecord, ExportPackage };

export type VerifyErrorCode =
  | 'E_TOO_LARGE'
  | 'E_FORMAT'
  | 'E_SCHEMA'
  | 'E_SCHEMA_VERSION'
  | 'E_HASH_MISMATCH'
  | 'E_SIGNATURE_INVALID'
  | 'E_COMPUTE_MISMATCH'
  | 'E_CONFIRMATIONS_INVALID';

export interface AgreementRecordDetails {
  record: AgreementRecord;
  termsHash: string;
  recordHash: string;
  agreementFingerprint: string;
  signerKeyId: string;
}

export type VerifyResult =
  | {
      valid: true;
      details: AgreementRecordDetails;
    }
  | {
      valid: false;
      code: VerifyErrorCode;
      message: string;
    };

const MAX_INPUT_BYTES = 204800; // 200 KiB
const SUPPORTED_SCHEMA = 'vachan.agreement/0.1';

/**
 * Verify an export package according to SPEC 11.5 contract.
 * Never throws on any input.
 * Runs 9 checks in strict sequence.
 */
export function verifyPackage(input: unknown): VerifyResult {
  try {
    // Check 1: Byte size limit (at most 204,800 bytes measured on UTF-8 bytes)
    let rawBytes: Uint8Array;
    if (typeof input === 'string') {
      rawBytes = new TextEncoder().encode(input);
    } else if (
      input instanceof Uint8Array ||
      (input && (input as any).constructor?.name === 'Uint8Array')
    ) {
      rawBytes = input as Uint8Array;
    } else {
      return {
        valid: false,
        code: 'E_FORMAT',
        message: 'Input must be a JSON string or Uint8Array',
      };
    }

    if (rawBytes.length > MAX_INPUT_BYTES) {
      return {
        valid: false,
        code: 'E_TOO_LARGE',
        message: `Package size (${rawBytes.length} bytes) exceeds maximum limit of ${MAX_INPUT_BYTES} bytes`,
      };
    }

    // Check 2: Strict UTF-8 decode & JSON parse
    let jsonStr: string;
    try {
      jsonStr = new TextDecoder('utf-8', { fatal: true }).decode(rawBytes);
    } catch {
      return {
        valid: false,
        code: 'E_FORMAT',
        message: 'Invalid UTF-8 byte sequence in input',
      };
    }

    let parsed: any;
    try {
      parsed = JSON.parse(jsonStr);
    } catch {
      return {
        valid: false,
        code: 'E_FORMAT',
        message: 'Malformed JSON syntax',
      };
    }

    if (typeof parsed !== 'object' || parsed === null || Array.isArray(parsed)) {
      return {
        valid: false,
        code: 'E_FORMAT',
        message: 'Root JSON value must be an object',
      };
    }

    // Check 3: Envelope schema (strict at top level)
    const envelopeResult = EnvelopeSchema.safeParse(parsed);
    if (!envelopeResult.success) {
      return {
        valid: false,
        code: 'E_SCHEMA',
        message: `Envelope schema violation: ${envelopeResult.error.issues[0]?.message || 'Invalid envelope structure'}`,
      };
    }

    // Check 4: Supported schema version (checked BEFORE strict record schema)
    if (parsed.record.schema !== SUPPORTED_SCHEMA && parsed.record.schema !== 'vachan.agreement/0.2' && parsed.record.schema !== 'vachan.agreement/0.3') {
      return {
        valid: false,
        code: 'E_SCHEMA_VERSION',
        message: `Unsupported schema version: '${parsed.record.schema}'. Expected '${SUPPORTED_SCHEMA}', 'vachan.agreement/0.2' or 'vachan.agreement/0.3'`,
      };
    }

    // Check 5: Strict record schema
    const recordResult = AgreementRecordSchema.safeParse(parsed.record);
    if (!recordResult.success) {
      return {
        valid: false,
        code: 'E_SCHEMA',
        message: `Record schema violation: ${recordResult.error.issues[0]?.message || 'Invalid record schema'}`,
      };
    }
    const record: AgreementRecord = recordResult.data;

    // Check 6: Record hash verification
    let canonicalBytes: Uint8Array;
    try {
      canonicalBytes = canonicalizeToBytes(record);
    } catch (err: any) {
      return {
        valid: false,
        code: 'E_SCHEMA',
        message: `Failed canonicalizing record: ${err?.message || 'Invalid canonical structure'}`,
      };
    }

    const digest = sha256(canonicalBytes);
    const expectedRecordHash = bytesToHex(digest);
    if (expectedRecordHash !== parsed.recordHash) {
      return {
        valid: false,
        code: 'E_HASH_MISMATCH',
        message: `Record hash mismatch. Expected ${expectedRecordHash}, received ${parsed.recordHash}`,
      };
    }

    // Check 7: Signature verification
    const pubKeyBytes = hexToBytes(parsed.signature.publicKey);
    const isSigValid = verifySignature(parsed.signature.value, digest, pubKeyBytes);
    if (!isSigValid) {
      return {
        valid: false,
        code: 'E_SIGNATURE_INVALID',
        message: 'Cryptographic signature is invalid or non-canonical (must be low-S P-256)',
      };
    }

    // Check 8: Independent financial recomputation
    let financeResult: ReturnType<typeof calculateFinance>;
    try {
      financeResult = calculateFinance(record.terms);
    } catch (err) {
      if (err instanceof FinanceOverflowError) {
        return {
          valid: false,
          code: 'E_COMPUTE_MISMATCH',
          message: 'Financial calculation overflowed during verification recomputation',
        };
      }
      return {
        valid: false,
        code: 'E_COMPUTE_MISMATCH',
        message: `Financial calculation error during recomputation: ${(err as Error).message}`,
      };
    }

    if (
      record.computed.totalPaise !== financeResult.totalPaise ||
      record.computed.interestPaise !== financeResult.interestPaise
    ) {
      return {
        valid: false,
        code: 'E_COMPUTE_MISMATCH',
        message: `Financial mismatch: recorded total=${record.computed.totalPaise}, interest=${record.computed.interestPaise}; recomputed total=${financeResult.totalPaise}, interest=${financeResult.interestPaise}`,
      };
    }

    // Check 9: Participant confirmation count, roles and terms-hash validation
    if (record.confirmations.length !== 2) {
      return {
        valid: false,
        code: 'E_CONFIRMATIONS_INVALID',
        message: `Expected exactly 2 confirmations (borrower and lender), found ${record.confirmations.length}`,
      };
    }

    const borrowerConf = record.confirmations.find((c) => c.role === 'borrower');
    const lenderConf = record.confirmations.find((c) => c.role === 'lender');

    if (!borrowerConf || !lenderConf) {
      return {
        valid: false,
        code: 'E_CONFIRMATIONS_INVALID',
        message: 'Confirmations must include exactly one borrower and one lender confirmation',
      };
    }

    const expectedTermsHash = computeTermsHash(record);
    if (
      borrowerConf.termsHash !== expectedTermsHash ||
      lenderConf.termsHash !== expectedTermsHash
    ) {
      return {
        valid: false,
        code: 'E_CONFIRMATIONS_INVALID',
        message: 'Confirmation termsHash does not match recomputed termsHash',
      };
    }

    // All 9 checks passed!
    return {
      valid: true,
      details: {
        record,
        termsHash: expectedTermsHash,
        recordHash: parsed.recordHash,
        agreementFingerprint: formatAgreementFingerprint(parsed.recordHash),
        signerKeyId: formatSignerKeyId(parsed.signature.publicKey),
      },
    };
  } catch (err: any) {
    // verifyPackage must NEVER throw on any input
    return {
      valid: false,
      code: 'E_FORMAT',
      message: `Unexpected verification processing failure: ${err?.message || 'unknown'}`,
    };
  }
}
