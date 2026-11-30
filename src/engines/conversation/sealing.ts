import { calculateFinance } from '../finance/finance';
import {
  generateKeyPair,
  buildPackage,
  computeTermsHash,
} from '../trust/crypto';
import {
  AgreementRecordSchema,
  APPROVED_NOT_RECORDED_EN,
  APPROVED_NOT_RECORDED_HI,
  APPROVED_DISCLAIMER_IDENTITY_EN,
  APPROVED_DISCLAIMER_IDENTITY_HI,
  APPROVED_DISCLAIMER_LEGAL_EN,
  APPROVED_DISCLAIMER_LEGAL_HI,
  APPROVED_DISCLAIMER_TIME_EN,
  APPROVED_DISCLAIMER_TIME_HI,
  type AgreementRecord,
  type ExportPackage,
} from '../trust/schema';
import { verifyPackage } from '../trust/verify';
import type { AgreementState } from './types';

export type SealResult =
  | { ok: true; pkg: ExportPackage }
  | { ok: false; error: string };

/**
 * Isolated sealing orchestrator (Task 13, SPEC 11.3).
 * Performs independent pre-seal validation, ephemeral P-256 signing, and mandatory self-verification.
 */
export function sealReviewedAgreement(
  state: AgreementState,
  agreementId: string,
  createdAt: string
): SealResult {
  try {
    if (state.step !== 'SEALING' || !state.reviewSnapshot) {
      return { ok: false, error: 'Agreement is not in a sealable state' };
    }

    const snap = state.reviewSnapshot;
    const { borrower, lender } = state.confirmations;

    if (!borrower || !lender) {
      return { ok: false, error: 'Both borrower and lender confirmations are required' };
    }
    if (borrower.role !== 'borrower' || lender.role !== 'lender') {
      return { ok: false, error: 'Invalid confirmation roles' };
    }
    if (borrower.termsHash !== snap.termsHash || lender.termsHash !== snap.termsHash) {
      return { ok: false, error: 'Confirmation termsHash does not match finalized review snapshot' };
    }

    // Recompute finance independently
    const fin = calculateFinance({
      principalPaise: snap.terms.principalPaise,
      ...(snap.terms.fixedRepaymentPaise !== undefined ? { fixedRepaymentPaise: snap.terms.fixedRepaymentPaise } : {}),
      rateBps: snap.terms.rateBps,
      ratePeriod: snap.terms.ratePeriod,
      method: snap.terms.method,
      durationMonths: snap.terms.durationMonths,
      ...(snap.terms.durationDays !== undefined ? { durationDays: snap.terms.durationDays } : {}),
    });
    if (
      fin.totalPaise !== snap.computed.totalPaise ||
      fin.interestPaise !== snap.computed.interestPaise
    ) {
      return { ok: false, error: 'Financial recomputation mismatch' };
    }

    // Recompute termsHash independently
    const recomputedTermsHash = computeTermsHash({
      parties: snap.parties,
      terms: snap.terms,
      computed: {
        totalPaise: snap.computed.totalPaise,
        interestPaise: snap.computed.interestPaise,
      },
      disbursement: snap.disbursement,
    });
    if (recomputedTermsHash !== snap.termsHash) {
      return { ok: false, error: 'Terms hash recomputation mismatch' };
    }

    if (!state.comprehension.result) {
      return { ok: false, error: 'Comprehension result missing' };
    }

    const isHi = state.language === 'hi-IN';

    if (state.mode !== 'live' && state.mode !== 'demo') {
      return { ok: false, error: 'Invalid session mode' };
    }

    const record: AgreementRecord = {
      schema: snap.terms.durationDays !== undefined ? 'vachan.agreement/0.3' : snap.terms.fixedRepaymentPaise !== undefined ? 'vachan.agreement/0.2' : 'vachan.agreement/0.1',
      agreementId,
      mode: state.mode,
      createdAt,
      language: state.language,
      inputMode: state.inputMode,
      parties: snap.parties,
      terms: snap.terms,
      computed: {
        totalPaise: snap.computed.totalPaise,
        interestPaise: snap.computed.interestPaise,
      },
      disbursement: snap.disbursement,
      comprehension: {
        result: state.comprehension.result,
        attempts: state.comprehension.attempts,
      },
      confirmations: [borrower, lender],
      notRecorded: isHi ? APPROVED_NOT_RECORDED_HI : APPROVED_NOT_RECORDED_EN,
      disclaimers: {
        identity: isHi ? APPROVED_DISCLAIMER_IDENTITY_HI : APPROVED_DISCLAIMER_IDENTITY_EN,
        legal: isHi ? APPROVED_DISCLAIMER_LEGAL_HI : APPROVED_DISCLAIMER_LEGAL_EN,
        time: isHi ? APPROVED_DISCLAIMER_TIME_HI : APPROVED_DISCLAIMER_TIME_EN,
      },
    };

    const schemaRes = AgreementRecordSchema.safeParse(record);
    if (!schemaRes.success) {
      return {
        ok: false,
        error: `Schema validation failed: ${schemaRes.error.issues[0]?.message ?? 'unknown error'}`,
      };
    }

    // Ephemeral session-only P-256 key pair; privateKey is never persisted or returned
    const keyPair = generateKeyPair();
    let pkg: ExportPackage;
    try {
      pkg = buildPackage(record, keyPair.privateKey);
    } finally {
      keyPair.privateKey.fill(0);
    }

    // Self-verify via independent verifyPackage before exposing
    const verifyRes = verifyPackage(JSON.stringify(pkg));
    if (!verifyRes.valid) {
      return {
        ok: false,
        error: `Self-verification failed (${verifyRes.code}): ${verifyRes.message}`,
      };
    }

    return { ok: true, pkg };
  } catch (err) {
    return {
      ok: false,
      error: err instanceof Error ? err.message : 'Unexpected sealing failure',
    };
  }
}
