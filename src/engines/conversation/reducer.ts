import {
  calculateFinance,
  FinanceOverflowError,
  FinanceValidationError,
} from '../finance/finance';
import { extractTerms, interpretConsent, detectContradictions } from '../language';
import { computeTermsHash } from '../trust/crypto';
import { verifyPackage } from '../trust/verify';
import type {
  AgreementState,
  ClarifyField,
  ConversationAction,
  DisbursementStatus,
  DraftTerms,
  InterestMethod,
  RatePeriod,
  ReviewSnapshot,
} from './types';

const CONTROL_CHARS = /[\u0000-\u001F\u007F-\u009F]/g;
const LONE_SURROGATES = /[\uD800-\uDBFF](?![\uDC00-\uDFFF])|(?<![\uD800-\uDBFF])[\uDC00-\uDFFF]/;

export function normalizeAndValidateName(
  raw: string
): { valid: true; normalized: string } | { valid: false; error: string } {
  if (typeof raw !== 'string') {
    return { valid: false, error: 'Name must be text' };
  }
  if (typeof (raw as any).isWellFormed === 'function') {
    if (!(raw as any).isWellFormed()) {
      return { valid: false, error: 'Name contains malformed Unicode characters' };
    }
  } else if (LONE_SURROGATES.test(raw)) {
    return { valid: false, error: 'Name contains malformed Unicode characters' };
  }

  const normalized = raw
    .normalize('NFC')
    .replace(CONTROL_CHARS, '')
    .replace(/\s+/g, ' ')
    .trim();

  const codePointLen = [...normalized].length;
  if (codePointLen < 1) {
    return { valid: false, error: 'Please enter a name (at least 1 character)' };
  }
  if (codePointLen > 40) {
    return {
      valid: false,
      error: `Name is too long (${codePointLen} characters). Please keep it within 40 characters.`,
    };
  }

  return { valid: true, normalized };
}

export function createInitialState(
  language: 'hi-IN' | 'en-IN' = 'en-IN',
  mode: 'live' | 'demo' = 'live'
): AgreementState {
  return {
    step: 'HOME',
    mode,
    language,
    inputMode: 'typed',
    usedInputs: {
      typed: false,
      voice: false,
    },
    consent: {
      borrowerConsented: false,
      lenderConsented: false,
    },
    parties: {
      lenderName: '',
      borrowerName: '',
    },
    provisionalTerms: {},
    acceptedTerms: {},
    clarifyAttempts: {
      principal: 0,
      rate: 0,
      ratePeriod: 0,
      method: 0,
      durationMonths: 0,
    },
    reviewRevision: 0,
    overflowError: false,
    comprehension: {
      attempts: 0,
    },
    confirmations: {
      borrowerUnclearAttempts: 0,
      lenderUnclearAttempts: 0,
    },
  };
}

export function getNextMissingField(terms: DraftTerms): ClarifyField | null {
  if (terms.principalPaise === undefined) return 'principal';
  if (terms.rateBps === undefined) return 'rate';
  if (terms.rateBps !== 0 && terms.ratePeriod === undefined) return 'ratePeriod';
  if (terms.rateBps !== 0 && terms.method === undefined) return 'method';
  if (terms.durationMonths === undefined) return 'durationMonths';
  return null;
}

/**
 * Centrally enforces rate <-> ratePeriod/method invariants:
 * - Zero interest forces ratePeriod: 'none' and method: 'none'.
 * - Positive interest clears incompatible 'none' values so CLARIFY asks explicitly.
 */
function normalizeRateTermInvariants(terms: DraftTerms): DraftTerms {
  const out: DraftTerms = { ...terms };
  if (out.rateBps === 0) {
    out.ratePeriod = 'none';
    out.method = 'none';
  } else if (out.rateBps !== undefined && out.rateBps > 0) {
    if (out.ratePeriod === 'none') {
      delete out.ratePeriod;
    }
    if (out.method === 'none') {
      delete out.method;
    }
  }
  return out;
}

type BuildSnapshotResult =
  | { overflow: true; validationError?: undefined }
  | { overflow: false; validationError: string }
  | { overflow: false; validationError?: undefined; snapshot: ReviewSnapshot };

function buildReviewSnapshot(
  revision: number,
  lenderName: string,
  borrowerName: string,
  terms: DraftTerms,
  disbursementStatus: DisbursementStatus
): BuildSnapshotResult {
  if (
    terms.principalPaise === undefined ||
    terms.rateBps === undefined ||
    terms.ratePeriod === undefined ||
    terms.method === undefined ||
    terms.durationMonths === undefined
  ) {
    return { overflow: false, validationError: 'Required loan terms are incomplete.' };
  }

  try {
    const fin = calculateFinance({
      principalPaise: terms.principalPaise,
      ...(terms.fixedRepaymentPaise !== undefined ? { fixedRepaymentPaise: terms.fixedRepaymentPaise } : {}),
      rateBps: terms.rateBps,
      ratePeriod: terms.ratePeriod,
      method: terms.method,
      durationMonths: terms.durationMonths,
      ...(terms.durationDays !== undefined ? { durationDays: terms.durationDays } : {}),
    });

    const parties = {
      lender: { name: lenderName },
      borrower: { name: borrowerName },
    };
    const fullTerms = {
      principalPaise: terms.principalPaise,
      ...(terms.fixedRepaymentPaise !== undefined ? { fixedRepaymentPaise: terms.fixedRepaymentPaise } : {}),
      rateBps: terms.rateBps,
      ratePeriod: terms.ratePeriod,
      method: terms.method,
      durationMonths: terms.durationMonths,
      ...(terms.durationDays !== undefined ? { durationDays: terms.durationDays } : {}),
      durationStartsOn: 'money_received' as const,
      repayment: 'single_payment_at_end' as const,
    };
    const computed = {
      totalPaise: fin.totalPaise,
      interestPaise: fin.interestPaise,
    };
    const disbursement = {
      status: disbursementStatus,
    };

    const termsHash = computeTermsHash({
      parties,
      terms: fullTerms,
      computed,
      disbursement,
    });

    return {
      overflow: false,
      snapshot: {
        revision,
        parties,
        terms: fullTerms,
        computed: {
          ...computed,
          comparisons: fin.comparisons,
        },
        disbursement,
        termsHash,
      },
    };
  } catch (err) {
    if (err instanceof FinanceOverflowError) {
      return { overflow: true };
    }
    if (err instanceof FinanceValidationError) {
      return { overflow: false, validationError: err.message };
    }
    return {
      overflow: false,
      validationError: err instanceof Error ? err.message : 'Unable to compute loan summary.',
    };
  }
}

function invalidTransition(state: AgreementState, reason: string): AgreementState {
  return {
    ...state,
    lastError: reason,
  };
}

function applyStructuredFieldValue(
  terms: DraftTerms,
  field: ClarifyField,
  value: number | string
): { ok: true; updated: DraftTerms } | { ok: false; error: string } {
  const updated = { ...terms };

  if (field === 'principal') {
    if (typeof value !== 'number' || !Number.isSafeInteger(value) || value < 10000 || value > 1000000000) {
      return { ok: false, error: 'Principal must be between ₹100 and ₹1,00,00,000' };
    }
    updated.principalPaise = value;
    return { ok: true, updated };
  }

  if (field === 'rate') {
    if (typeof value !== 'number' || !Number.isSafeInteger(value) || value < 0 || value > 10000) {
      return { ok: false, error: 'Interest rate must be between 0% and 100%' };
    }
    delete updated.fixedRepaymentPaise;
    const prevRate = terms.rateBps;
    updated.rateBps = value;
    if (value === 0) {
      updated.ratePeriod = 'none';
      updated.method = 'none';
    } else if (prevRate === 0) {
      // Changing from zero to nonzero requires re-clarifying period and method
      updated.ratePeriod = undefined;
      updated.method = undefined;
    }
    return { ok: true, updated };
  }

  if (field === 'ratePeriod') {
    if (value !== 'month' && value !== 'year') {
      return { ok: false, error: 'Interest period must be monthly or yearly' };
    }
    updated.ratePeriod = value as RatePeriod;
    return { ok: true, updated };
  }

  if (field === 'method') {
    if (value !== 'simple' && value !== 'compound_monthly') {
      return { ok: false, error: 'Interest method must be simple or compound monthly' };
    }
    updated.method = value as InterestMethod;
    return { ok: true, updated };
  }

  if (field === 'durationMonths') {
    if (typeof value !== 'number' || !Number.isSafeInteger(value) || value < 1 || value > 120) {
      return { ok: false, error: 'Duration must be a whole number of months between 1 and 120' };
    }
    updated.durationMonths = value;
    delete updated.durationDays;
    return { ok: true, updated };
  }

  return { ok: false, error: 'Unknown field' };
}

function recordInputProvenance(
  usedInputs: { typed: boolean; voice: boolean },
  via?: 'typed' | 'voice' | 'tap'
): { usedInputs: { typed: boolean; voice: boolean }; inputMode: 'typed' | 'voice' | 'mixed' } {
  const next = {
    typed: usedInputs.typed || via === 'typed' || via === 'tap',
    voice: usedInputs.voice || via === 'voice',
  };
  let inputMode: 'typed' | 'voice' | 'mixed' = 'typed';
  if (next.voice && next.typed) inputMode = 'mixed';
  else if (next.voice) inputMode = 'voice';
  return { usedInputs: next, inputMode };
}

export function conversationReducer(
  state: AgreementState,
  action: ConversationAction
): AgreementState {
  // Language switch safety (Pass 4 §8):
  // - Blocked during SEALING / SEALED
  // - At REVIEW or later unsealed stages: clears comprehension & both confirmations, bumps reviewRevision, returns to REVIEW
  if (action.type === 'SET_LANGUAGE') {
    if (state.step === 'SEALING' || state.step === 'SEALED') {
      return invalidTransition(state, 'Cannot change language during or after sealing');
    }
    if (state.language === action.language) {
      return state;
    }

    const postReviewSteps = [
      'REVIEW',
      'HANDOFF_BORROWER',
      'COMPREHENSION',
      'CONFIRM_BORROWER',
      'HANDOFF_LENDER',
      'CONFIRM_LENDER',
      'REJECTED',
    ];

    if (postReviewSteps.includes(state.step) && state.disbursementStatus) {
      const newRevision = state.reviewRevision + 1;
      const snapRes = buildReviewSnapshot(
        newRevision,
        state.parties.lenderName,
        state.parties.borrowerName,
        state.acceptedTerms,
        state.disbursementStatus
      );
      if (snapRes.validationError) {
        return {
          ...state,
          language: action.language,
          step: 'CLARIFY',
          clarifyField: getNextMissingField(normalizeRateTermInvariants(state.acceptedTerms)) ?? 'ratePeriod',
          reviewRevision: newRevision,
          reviewSnapshot: undefined,
          overflowError: false,
          comprehension: { attempts: 0 },
          confirmations: {
            borrower: undefined,
            lender: undefined,
            borrowerUnclearAttempts: 0,
            lenderUnclearAttempts: 0,
          },
          rejectionSource: undefined,
          sealingError: undefined,
          lastError: snapRes.validationError,
        };
      }
      return {
        ...state,
        language: action.language,
        step: 'REVIEW',
        reviewRevision: newRevision,
        reviewSnapshot: 'snapshot' in snapRes ? snapRes.snapshot : undefined,
        overflowError: snapRes.overflow,
        comprehension: { attempts: 0 },
        confirmations: {
          borrower: undefined,
          lender: undefined,
          borrowerUnclearAttempts: 0,
          lenderUnclearAttempts: 0,
        },
        rejectionSource: undefined,
        sealingError: undefined,
        lastError: undefined,
      };
    }

    return {
      ...state,
      language: action.language,
      lastError: undefined,
    };
  }

  if (action.type === 'RESET_TO_HOME') {
    return createInitialState(state.language);
  }

  if (action.type === 'CANCEL_AGREEMENT') {
    if (state.step === 'SEALING' || state.step === 'SEALED') {
      return invalidTransition(state, 'Cannot cancel an agreement that is sealing or already sealed');
    }
    return {
      ...createInitialState(state.language, state.mode),
      step: 'CANCELLED',
    };
  }

  switch (action.type) {
    case 'START_AGREEMENT': {
      if (state.step !== 'HOME' && state.step !== 'CANCELLED') {
        return invalidTransition(state, 'Agreement already in progress');
      }
      return {
        ...createInitialState(state.language, action.mode ?? 'live'),
        step: 'CONSENT',
      };
    }

    case 'START_RECOVERY_CONSENT': {
      const lenderRes = normalizeAndValidateName(action.parties.lenderName);
      const borrowerRes = normalizeAndValidateName(action.parties.borrowerName);
      return {
        ...createInitialState(action.language, 'live'),
        step: 'CONSENT',
        isRecoveringDraft: true,
        inputMode: action.inputMode,
        usedInputs: {
          typed: action.inputMode === 'typed' || action.inputMode === 'mixed',
          voice: action.inputMode === 'voice' || action.inputMode === 'mixed',
        },
        parties: {
          lenderName: lenderRes.valid ? lenderRes.normalized : '',
          borrowerName: borrowerRes.valid ? borrowerRes.normalized : '',
        },
        acceptedTerms: action.acceptedTerms,
        disbursementStatus: action.disbursementStatus,
      };
    }

    case 'CONSENT_BORROWER': {
      if (state.step !== 'CONSENT') {
        return invalidTransition(state, 'Consent action only valid in CONSENT step');
      }
      return {
        ...state,
        consent: { ...state.consent, borrowerConsented: true },
        lastError: undefined,
      };
    }

    case 'CONSENT_LENDER': {
      if (state.step !== 'CONSENT') {
        return invalidTransition(state, 'Consent action only valid in CONSENT step');
      }
      return {
        ...state,
        consent: { ...state.consent, lenderConsented: true },
        lastError: undefined,
      };
    }

    case 'PROCEED_FROM_CONSENT': {
      if (state.step !== 'CONSENT') {
        return invalidTransition(state, 'Cannot proceed from consent outside CONSENT step');
      }
      if (!state.consent.borrowerConsented || !state.consent.lenderConsented) {
        return invalidTransition(state, 'Both participants must consent separately before continuing');
      }

      if (state.isRecoveringDraft) {
        const lValid = normalizeAndValidateName(state.parties.lenderName).valid;
        const bValid = normalizeAndValidateName(state.parties.borrowerName).valid;
        if (!lValid || !bValid) {
          return { ...state, step: 'PARTIES', isRecoveringDraft: false, lastError: undefined };
        }
        const missing = getNextMissingField(state.acceptedTerms);
        if (missing) {
          return {
            ...state,
            step: 'CLARIFY',
            clarifyField: missing,
            isRecoveringDraft: false,
            lastError: undefined,
          };
        }
        if (!state.disbursementStatus) {
          return { ...state, step: 'DISBURSEMENT', isRecoveringDraft: false, lastError: undefined };
        }
        const newRevision = state.reviewRevision + 1;
        const snapRes = buildReviewSnapshot(
          newRevision,
          state.parties.lenderName,
          state.parties.borrowerName,
          state.acceptedTerms,
          state.disbursementStatus
        );
        if (snapRes.validationError) {
          const normalized = normalizeRateTermInvariants(state.acceptedTerms);
          return {
            ...state,
            acceptedTerms: normalized,
            step: 'CLARIFY',
            clarifyField: getNextMissingField(normalized) ?? 'ratePeriod',
            isRecoveringDraft: false,
            reviewRevision: newRevision,
            reviewSnapshot: undefined,
            overflowError: false,
            lastError: snapRes.validationError,
          };
        }
        return {
          ...state,
          step: 'REVIEW',
          isRecoveringDraft: false,
          reviewRevision: newRevision,
          reviewSnapshot: 'snapshot' in snapRes ? snapRes.snapshot : undefined,
          overflowError: snapRes.overflow,
          lastError: undefined,
        };
      }

      return {
        ...state,
        step: 'PARTIES',
        inputMode: action.inputMode ?? state.inputMode,
        lastError: undefined,
      };
    }

    case 'SUBMIT_PARTIES': {
      if (state.step !== 'PARTIES') {
        return invalidTransition(state, 'Participant names can only be submitted in PARTIES step');
      }
      const lenderRes = normalizeAndValidateName(action.lenderName);
      if (!lenderRes.valid) {
        return invalidTransition(state, `Lender name: ${lenderRes.error}`);
      }
      const borrowerRes = normalizeAndValidateName(action.borrowerName);
      if (!borrowerRes.valid) {
        return invalidTransition(state, `Borrower name: ${borrowerRes.error}`);
      }
      return {
        ...state,
        parties: {
          lenderName: lenderRes.normalized,
          borrowerName: borrowerRes.normalized,
        },
        step: 'COLLECT',
        lastError: undefined,
      };
    }

    case 'SKIP_COLLECT': {
      if (state.step !== 'COLLECT') {
        return invalidTransition(state, 'Can only proceed to clarification from COLLECT');
      }
      const next = getNextMissingField(state.acceptedTerms);
      if (!next) {
        return { ...state, step: 'DISBURSEMENT', lastError: undefined };
      }
      return {
        ...state,
        step: 'CLARIFY',
        clarifyField: next,
        lastError: undefined,
      };
    }

    case 'SUBMIT_COLLECT_UTTERANCE': {
      if (state.step !== 'COLLECT') {
        return invalidTransition(state, 'Free collection utterance only accepted in COLLECT step');
      }
      const trimmed = action.text.trim();
      if (!trimmed) {
        return invalidTransition(state, 'Please describe the loan terms or continue step-by-step.');
      }

      const extracted = extractTerms(trimmed);

      // Safety contract: block on ANY error, ambiguity, or unsupported unit
      if (
        extracted.errors.length > 0 ||
        extracted.ambiguities.length > 0 ||
        extracted.unsupportedUnits.length > 0
      ) {
        const msg =
          extracted.errors[0]?.message ||
          extracted.ambiguities[0]?.reason ||
          (extracted.unsupportedUnits[0]
            ? `Unsupported duration unit "${extracted.unsupportedUnits[0].raw}". Vachan v0.1 works in months.`
            : 'Could not clearly understand those terms. Please clarify.');
        return {
          ...state,
          lastError: msg,
        };
      }

      // Check contradictions against any already-accepted terms
      const contradiction = detectContradictions(state.acceptedTerms, extracted);
      if (contradiction.hasContradiction) {
        return {
          ...state,
          lastError: contradiction.contradictions[0].reason,
        };
      }

      const updated: DraftTerms = { ...state.acceptedTerms };
      if (extracted.principalPaise !== undefined) updated.principalPaise = extracted.principalPaise;
      if (extracted.rateBps !== undefined) updated.rateBps = extracted.rateBps;
      if (extracted.ratePeriod !== undefined && extracted.ratePeriod !== 'missing') {
        updated.ratePeriod = extracted.ratePeriod;
      }
      if (extracted.method !== undefined) updated.method = extracted.method;
      if (extracted.durationMonths !== undefined) updated.durationMonths = extracted.durationMonths;

      if (updated.rateBps === 0) {
        updated.ratePeriod = 'none';
        updated.method = 'none';
      }

      const prov = recordInputProvenance(state.usedInputs, action.via ?? 'typed');
      const nextMissing = getNextMissingField(updated);
      if (!nextMissing) {
        return {
          ...state,
          ...prov,
          acceptedTerms: updated,
          step: 'DISBURSEMENT',
          lastError: undefined,
          lastNotice: undefined,
        };
      }

      const notice =
        extracted.ratePeriod === 'missing'
          ? 'Rate recognized, but whether it is monthly or yearly was not stated.'
          : undefined;

      return {
        ...state,
        ...prov,
        acceptedTerms: updated,
        step: 'CLARIFY',
        clarifyField: nextMissing,
        lastError: undefined,
        lastNotice: notice,
      };
    }

    case 'SUBMIT_CLARIFY_TEXT': {
      if (state.step !== 'CLARIFY' || !state.clarifyField) {
        return invalidTransition(state, 'Clarification text only accepted in CLARIFY step');
      }
      const field = state.clarifyField;
      const extracted = extractTerms(action.text, { expectedField: field });

      if (
        extracted.errors.length > 0 ||
        extracted.ambiguities.length > 0 ||
        extracted.unsupportedUnits.length > 0
      ) {
        const msg =
          extracted.errors[0]?.message ||
          extracted.ambiguities[0]?.reason ||
          `Unsupported unit "${extracted.unsupportedUnits[0]?.raw}". Please answer in months.`;
        return {
          ...state,
          clarifyAttempts: {
            ...state.clarifyAttempts,
            [field]: state.clarifyAttempts[field] + 1,
          },
          lastError: msg,
        };
      }

      const contradiction = detectContradictions(state.acceptedTerms, extracted);
      if (contradiction.hasContradiction) {
        const c = contradiction.contradictions[0];
        return {
          ...state,
          pendingConflict: {
            field: c.field,
            existingValue: c.existingValue,
            proposedValue: c.proposedValue,
          },
          lastError: c.reason,
        };
      }

      let valueFound = false;
      const updated = { ...state.acceptedTerms };

      if (field === 'principal' && extracted.principalPaise !== undefined) {
        updated.principalPaise = extracted.principalPaise;
        valueFound = true;
      } else if (field === 'rate' && extracted.rateBps !== undefined) {
        updated.rateBps = extracted.rateBps;
        if (extracted.rateBps === 0) {
          updated.ratePeriod = 'none';
          updated.method = 'none';
        } else if (extracted.ratePeriod && extracted.ratePeriod !== 'missing') {
          updated.ratePeriod = extracted.ratePeriod;
        }
        valueFound = true;
      } else if (field === 'ratePeriod' && extracted.ratePeriod && extracted.ratePeriod !== 'missing' && extracted.ratePeriod !== 'none') {
        updated.ratePeriod = extracted.ratePeriod;
        valueFound = true;
      } else if (field === 'method' && extracted.method && extracted.method !== 'none') {
        updated.method = extracted.method;
        valueFound = true;
      } else if (field === 'durationMonths' && extracted.durationMonths !== undefined) {
        updated.durationMonths = extracted.durationMonths;
        valueFound = true;
      }

      if (!valueFound) {
        return {
          ...state,
          clarifyAttempts: {
            ...state.clarifyAttempts,
            [field]: state.clarifyAttempts[field] + 1,
          },
          lastError: 'Could not recognize a valid answer for this field. Please try again or use the structured input below.',
        };
      }

      const prov = recordInputProvenance(state.usedInputs, action.via ?? 'typed');
      const nextMissing = getNextMissingField(updated);
      if (!nextMissing) {
        return {
          ...state,
          ...prov,
          acceptedTerms: updated,
          step: 'DISBURSEMENT',
          clarifyField: undefined,
          lastError: undefined,
          lastNotice: undefined,
        };
      }

      return {
        ...state,
        ...prov,
        acceptedTerms: updated,
        clarifyField: nextMissing,
        lastError: undefined,
        lastNotice: undefined,
      };
    }

    case 'SUBMIT_CLARIFY_STRUCTURED': {
      if (state.step !== 'CLARIFY') {
        return invalidTransition(state, 'Structured clarification only accepted in CLARIFY step');
      }
      const res = applyStructuredFieldValue(state.acceptedTerms, action.field, action.value);
      if (!res.ok) {
        return invalidTransition(state, res.error);
      }
      const prov = recordInputProvenance(state.usedInputs, 'typed');
      const nextMissing = getNextMissingField(res.updated);
      if (!nextMissing) {
        return {
          ...state,
          ...prov,
          acceptedTerms: res.updated,
          pendingConflict: undefined,
          step: 'DISBURSEMENT',
          clarifyField: undefined,
          lastError: undefined,
          lastNotice: undefined,
        };
      }
      return {
        ...state,
        ...prov,
        acceptedTerms: res.updated,
        pendingConflict: undefined,
        clarifyField: nextMissing,
        lastError: undefined,
        lastNotice: undefined,
      };
    }

    case 'RESOLVE_CONFLICT': {
      if (state.step !== 'COLLECT' && state.step !== 'CLARIFY') {
        return invalidTransition(state, 'Conflict resolution only valid during collection or clarification');
      }
      if (!state.pendingConflict) {
        return invalidTransition(state, 'No pending conflict to resolve');
      }
      let updated: DraftTerms = { ...state.acceptedTerms };
      if (action.choice === 'use_proposed') {
        (updated as any)[state.pendingConflict.field] = state.pendingConflict.proposedValue;
      }
      updated = normalizeRateTermInvariants(updated);
      const nextMissing = getNextMissingField(updated);
      return {
        ...state,
        acceptedTerms: updated,
        pendingConflict: undefined,
        clarifyField: nextMissing ?? undefined,
        step: nextMissing ? 'CLARIFY' : 'DISBURSEMENT',
        lastError: undefined,
      };
    }

    case 'REJECT_PARTIAL_DISBURSEMENT': {
      if (state.step !== 'DISBURSEMENT') {
        return invalidTransition(state, 'Disbursement check only valid in DISBURSEMENT step');
      }
      return {
        ...state,
        lastError: 'Partial disbursement is not supported in Vachan v0.1. Please choose either received in full or not yet received.',
      };
    }

    case 'SUBMIT_DISBURSEMENT': {
      if (state.step !== 'DISBURSEMENT') {
        return invalidTransition(state, 'Disbursement status only accepted in DISBURSEMENT step');
      }
      if (getNextMissingField(state.acceptedTerms) !== null) {
        return invalidTransition(state, 'Cannot proceed to Review with missing terms');
      }
      const newRevision = state.reviewRevision + 1;
      const snapRes = buildReviewSnapshot(
        newRevision,
        state.parties.lenderName,
        state.parties.borrowerName,
        state.acceptedTerms,
        action.status
      );

      if (snapRes.overflow) {
        return {
          ...state,
          disbursementStatus: action.status,
          step: 'REVIEW',
          reviewRevision: newRevision,
          reviewSnapshot: undefined,
          overflowError: true,
          lastError: undefined,
        };
      }

      if (snapRes.validationError) {
        const normalized = normalizeRateTermInvariants(state.acceptedTerms);
        const missing = getNextMissingField(normalized);
        return {
          ...state,
          acceptedTerms: normalized,
          disbursementStatus: action.status,
          step: 'CLARIFY',
          clarifyField: missing ?? 'ratePeriod',
          reviewRevision: newRevision,
          reviewSnapshot: undefined,
          overflowError: false,
          lastError: snapRes.validationError,
        };
      }

      if (!('snapshot' in snapRes)) {
        return {
          ...state,
          disbursementStatus: action.status,
          step: 'REVIEW',
          reviewRevision: newRevision,
          reviewSnapshot: undefined,
          overflowError: true,
          lastError: undefined,
        };
      }

      return {
        ...state,
        disbursementStatus: action.status,
        step: 'REVIEW',
        reviewRevision: newRevision,
        reviewSnapshot: snapRes.snapshot,
        overflowError: false,
        lastError: undefined,
      };
    }

    case 'EDIT_FROM_REVIEW': {
      const editableSteps = [
        'REVIEW',
        'HANDOFF_BORROWER',
        'COMPREHENSION',
        'CONFIRM_BORROWER',
        'HANDOFF_LENDER',
        'CONFIRM_LENDER',
        'REJECTED',
      ];
      if (!editableSteps.includes(state.step)) {
        return invalidTransition(state, 'Cannot edit terms in the current step');
      }

      let nextParties = { ...state.parties };
      let nextTerms = { ...state.acceptedTerms };
      let nextDisbursement = state.disbursementStatus;

      if (action.target === 'parties') {
        if (!action.parties) {
          return invalidTransition(state, 'Parties payload required');
        }
        const lRes = normalizeAndValidateName(action.parties.lenderName);
        if (!lRes.valid) return invalidTransition(state, `Lender name: ${lRes.error}`);
        const bRes = normalizeAndValidateName(action.parties.borrowerName);
        if (!bRes.valid) return invalidTransition(state, `Borrower name: ${bRes.error}`);
        nextParties = { lenderName: lRes.normalized, borrowerName: bRes.normalized };
      } else if (action.target === 'disbursement') {
        if (action.value !== 'received_in_full' && action.value !== 'not_yet_received') {
          return invalidTransition(state, 'Invalid disbursement status');
        }
        nextDisbursement = action.value;
      } else {
        if (action.value === undefined) {
          return invalidTransition(state, 'Updated value required');
        }
        const fieldRes = applyStructuredFieldValue(nextTerms, action.target, action.value);
        if (!fieldRes.ok) {
          return invalidTransition(state, fieldRes.error);
        }
        nextTerms = fieldRes.updated;
      }

      // Reset invariants (SPEC 9.4): invalidate comprehension & BOTH confirmations, bump revision
      const prov = recordInputProvenance(state.usedInputs, 'typed');
      const newRevision = state.reviewRevision + 1;
      const baseReset: AgreementState = {
        ...state,
        ...prov,
        parties: nextParties,
        acceptedTerms: nextTerms,
        disbursementStatus: nextDisbursement,
        reviewRevision: newRevision,
        comprehension: { attempts: 0 },
        confirmations: {
          borrower: undefined,
          lender: undefined,
          borrowerUnclearAttempts: 0,
          lenderUnclearAttempts: 0,
        },
        rejectionSource: undefined,
        sealingError: undefined,
        lastError: undefined,
      };

      // If rate changed from 0 to nonzero, period/method must be clarified again
      const missing = getNextMissingField(nextTerms);
      if (missing) {
        return {
          ...baseReset,
          step: 'CLARIFY',
          clarifyField: missing,
          reviewSnapshot: undefined,
          overflowError: false,
        };
      }

      if (!nextDisbursement) {
        return {
          ...baseReset,
          step: 'DISBURSEMENT',
          reviewSnapshot: undefined,
          overflowError: false,
        };
      }

      const snapRes = buildReviewSnapshot(
        newRevision,
        nextParties.lenderName,
        nextParties.borrowerName,
        nextTerms,
        nextDisbursement
      );

      if (snapRes.overflow) {
        return {
          ...baseReset,
          step: 'REVIEW',
          reviewSnapshot: undefined,
          overflowError: true,
        };
      }

      if (snapRes.validationError) {
        const normalized = normalizeRateTermInvariants(nextTerms);
        const missing = getNextMissingField(normalized);
        return {
          ...baseReset,
          acceptedTerms: normalized,
          step: 'CLARIFY',
          clarifyField: missing ?? 'ratePeriod',
          reviewSnapshot: undefined,
          overflowError: false,
          lastError: snapRes.validationError,
        };
      }

      if (!('snapshot' in snapRes)) {
        return {
          ...baseReset,
          step: 'REVIEW',
          reviewSnapshot: undefined,
          overflowError: true,
        };
      }

      return {
        ...baseReset,
        step: 'REVIEW',
        reviewSnapshot: snapRes.snapshot,
        overflowError: false,
      };
    }

    case 'PROCEED_TO_BORROWER_HANDOFF': {
      if (state.step !== 'REVIEW') {
        return invalidTransition(state, 'Can only proceed to borrower handoff from REVIEW');
      }
      if (action.revision !== state.reviewRevision) {
        return invalidTransition(state, 'Stale action: review terms have changed');
      }
      if (state.overflowError || !state.reviewSnapshot) {
        return invalidTransition(state, 'Cannot proceed while financial overflow or incomplete terms exist');
      }
      return {
        ...state,
        step: 'HANDOFF_BORROWER',
        lastError: undefined,
      };
    }

    case 'CONFIRM_BORROWER_HANDOFF': {
      if (state.step !== 'HANDOFF_BORROWER') {
        return invalidTransition(state, 'Borrower handoff tap only valid in HANDOFF_BORROWER');
      }
      if (action.revision !== state.reviewRevision) {
        return invalidTransition(state, 'Stale action: review terms have changed');
      }
      return {
        ...state,
        step: 'COMPREHENSION',
        lastError: undefined,
      };
    }

    case 'SUBMIT_COMPREHENSION': {
      if (state.step !== 'COMPREHENSION' || !state.reviewSnapshot) {
        return invalidTransition(state, 'Comprehension answer only valid in COMPREHENSION step');
      }
      if (action.revision !== state.reviewRevision) {
        return invalidTransition(state, 'Stale action: review terms have changed');
      }
      if (!Number.isSafeInteger(action.answerPaise) || action.answerPaise < 0) {
        return invalidTransition(state, 'Please enter a valid non-negative rupee amount');
      }

      const attempts = state.comprehension.attempts + 1;
      const diff = Math.abs(action.answerPaise - state.reviewSnapshot.computed.totalPaise);

      // Within ₹1 (100 paise) is correct (SPEC 9.3)
      if (diff <= 100) {
        return {
          ...state,
          step: 'CONFIRM_BORROWER',
          comprehension: {
            attempts,
            result: 'correct',
            lastAnswerPaise: action.answerPaise,
          },
          lastError: undefined,
        };
      }

      // Initial + up to 2 retries = 3 total attempts (SPEC 9.3)
      if (attempts < 3) {
        return {
          ...state,
          comprehension: {
            attempts,
            lastAnswerPaise: action.answerPaise,
          },
          lastError: 'That is not quite the exact repayment total. Please review the explanation and try again.',
        };
      }

      return {
        ...state,
        step: 'CONFIRM_BORROWER',
        comprehension: {
          attempts,
          result: 'incorrect_after_explanation',
          lastAnswerPaise: action.answerPaise,
        },
        lastError: undefined,
      };
    }

    case 'SKIP_COMPREHENSION': {
      if (state.step !== 'COMPREHENSION') {
        return invalidTransition(state, 'Can only skip comprehension in COMPREHENSION step');
      }
      if (action.revision !== state.reviewRevision) {
        return invalidTransition(state, 'Stale action: review terms have changed');
      }
      return {
        ...state,
        step: 'CONFIRM_BORROWER',
        comprehension: {
          attempts: Math.max(1, state.comprehension.attempts),
          result: 'skipped',
        },
        lastError: undefined,
      };
    }

    case 'SUBMIT_BORROWER_CONFIRMATION': {
      if (state.step !== 'CONFIRM_BORROWER' || !state.reviewSnapshot) {
        return invalidTransition(state, 'Borrower confirmation only valid in CONFIRM_BORROWER step');
      }
      if (action.revision !== state.reviewRevision) {
        return invalidTransition(state, 'Stale action: review terms have changed');
      }
      if (state.confirmations.borrower) {
        return invalidTransition(state, 'Borrower confirmation already recorded');
      }

      if (action.decision === 'tap_reject') {
        return {
          ...state,
          step: 'REJECTED',
          rejectionSource: 'borrower',
          lastError: undefined,
        };
      }

      if (action.decision === 'tap_agree') {
        const prov = recordInputProvenance(state.usedInputs, action.via);
        return {
          ...state,
          ...prov,
          step: 'HANDOFF_LENDER',
          confirmations: {
            ...state.confirmations,
            borrower: {
              role: 'borrower',
              termsHash: state.reviewSnapshot.termsHash,
              at: action.at,
              via: action.via,
            },
          },
          lastError: undefined,
        };
      }

      // Utterance path (strict consent classifier SPEC 8.4)
      const consent = interpretConsent(action.text ?? '');
      if (consent.intent === 'yes') {
        const prov = recordInputProvenance(state.usedInputs, action.via);
        return {
          ...state,
          ...prov,
          step: 'HANDOFF_LENDER',
          confirmations: {
            ...state.confirmations,
            borrower: {
              role: 'borrower',
              termsHash: state.reviewSnapshot.termsHash,
              at: action.at,
              via: action.via,
            },
          },
          lastError: undefined,
        };
      }
      if (consent.intent === 'no') {
        return {
          ...state,
          step: 'REJECTED',
          rejectionSource: 'borrower',
          lastError: undefined,
        };
      }

      return {
        ...state,
        confirmations: {
          ...state.confirmations,
          borrowerUnclearAttempts: state.confirmations.borrowerUnclearAttempts + 1,
        },
        lastError: 'Your response was unclear. Please state "yes"/"haan" or tap Agree / Do not agree.',
      };
    }

    case 'CONFIRM_LENDER_HANDOFF': {
      if (state.step !== 'HANDOFF_LENDER') {
        return invalidTransition(state, 'Lender handoff tap only valid in HANDOFF_LENDER');
      }
      if (action.revision !== state.reviewRevision) {
        return invalidTransition(state, 'Stale action: review terms have changed');
      }
      if (!state.confirmations.borrower) {
        return invalidTransition(state, 'Borrower confirmation must precede lender handoff');
      }
      return {
        ...state,
        step: 'CONFIRM_LENDER',
        lastError: undefined,
      };
    }

    case 'SUBMIT_LENDER_CONFIRMATION': {
      if (state.step !== 'CONFIRM_LENDER' || !state.reviewSnapshot) {
        return invalidTransition(state, 'Lender confirmation only valid in CONFIRM_LENDER step');
      }
      if (action.revision !== state.reviewRevision) {
        return invalidTransition(state, 'Stale action: review terms have changed');
      }
      if (!state.confirmations.borrower) {
        return invalidTransition(state, 'Borrower must confirm before lender');
      }
      if (state.confirmations.lender) {
        return invalidTransition(state, 'Lender confirmation already recorded');
      }

      if (action.decision === 'tap_reject') {
        return {
          ...state,
          step: 'REJECTED',
          rejectionSource: 'lender',
          lastError: undefined,
        };
      }

      const approvedVia = action.decision === 'tap_agree' ? action.via : null;
      let finalIntent: 'yes' | 'no' | 'unclear' = approvedVia ? 'yes' : 'unclear';
      if (action.decision === 'utterance') {
        finalIntent = interpretConsent(action.text ?? '').intent;
      }

      if (finalIntent === 'yes') {
        const prov = recordInputProvenance(state.usedInputs, action.via);
        return {
          ...state,
          ...prov,
          confirmations: {
            ...state.confirmations,
            lender: {
              role: 'lender',
              termsHash: state.reviewSnapshot.termsHash,
              at: action.at,
              via: action.via,
            },
          },
          lastError: undefined,
        };
      }

      if (finalIntent === 'no') {
        return {
          ...state,
          step: 'REJECTED',
          rejectionSource: 'lender',
          lastError: undefined,
        };
      }

      return {
        ...state,
        confirmations: {
          ...state.confirmations,
          lenderUnclearAttempts: state.confirmations.lenderUnclearAttempts + 1,
        },
        lastError: 'Your response was unclear. Please state "yes"/"haan" or tap Agree / Do not agree.',
      };
    }

    case 'BEGIN_SEALING': {
      if (state.step !== 'CONFIRM_LENDER' || !state.reviewSnapshot) {
        return invalidTransition(state, 'Cannot seal outside CONFIRM_LENDER step');
      }
      if (action.revision !== state.reviewRevision) {
        return invalidTransition(state, 'Stale action: review terms have changed');
      }
      const { borrower, lender } = state.confirmations;
      if (!borrower || !lender) {
        return invalidTransition(state, 'Both borrower and lender confirmations are required before sealing');
      }
      if (
        borrower.termsHash !== state.reviewSnapshot.termsHash ||
        lender.termsHash !== state.reviewSnapshot.termsHash
      ) {
        return invalidTransition(state, 'Confirmation hash mismatch');
      }
      return {
        ...state,
        step: 'SEALING',
        activeAgreementId: action.agreementId ?? state.activeAgreementId,
        sealingAttempt: (state.sealingAttempt ?? 0) + 1,
        sealingError: undefined,
        lastError: undefined,
      };
    }

    case 'SEALING_SUCCEEDED': {
      // Idempotent only if already sealed with the exact same agreementId
      if (state.step === 'SEALED' && state.sealedPackage) {
        if (action.pkg?.record?.agreementId === state.sealedPackage.record.agreementId) {
          return state;
        }
        return invalidTransition(state, 'Agreement is already sealed with a different package');
      }
      if (state.step !== 'SEALING' || !state.reviewSnapshot) {
        return invalidTransition(state, 'SEALING_SUCCEEDED only valid from SEALING');
      }
      if (action.revision !== state.reviewRevision) {
        return invalidTransition(state, 'Stale action: review terms have changed');
      }
      if (action.attempt !== undefined && action.attempt !== state.sealingAttempt) {
        return invalidTransition(state, 'Stale sealing attempt');
      }

      // Independently verify package integrity, schema, and signatures
      let verifyRes;
      try {
        verifyRes = verifyPackage(JSON.stringify(action.pkg));
      } catch {
        return invalidTransition(state, 'Sealed package could not be serialized for verification');
      }
      if (!verifyRes.valid) {
        return invalidTransition(state, `Sealed package failed verification (${verifyRes.code}): ${verifyRes.message}`);
      }

      const rec = action.pkg.record;
      const snap = state.reviewSnapshot;
      const { borrower, lender } = state.confirmations;

      if (rec.mode !== state.mode) {
        return invalidTransition(state, 'Sealed package mode does not match session mode');
      }
      if (state.activeAgreementId && rec.agreementId !== state.activeAgreementId) {
        return invalidTransition(state, 'Sealed package agreementId does not match active agreement');
      }
      if (
        rec.parties.lender.name !== snap.parties.lender.name ||
        rec.parties.borrower.name !== snap.parties.borrower.name
      ) {
        return invalidTransition(state, 'Sealed package parties do not match finalized review snapshot');
      }
      if (!borrower || !lender) {
        return invalidTransition(state, 'Active confirmations missing during sealing');
      }

      const [c0, c1] = rec.confirmations;
      const recBorrower = c0.role === 'borrower' ? c0 : c1.role === 'borrower' ? c1 : undefined;
      const recLender = c0.role === 'lender' ? c0 : c1.role === 'lender' ? c1 : undefined;
      if (
        !recBorrower ||
        !recLender ||
        recBorrower.termsHash !== snap.termsHash ||
        recLender.termsHash !== snap.termsHash ||
        recBorrower.at !== borrower.at ||
        recBorrower.via !== borrower.via ||
        recLender.at !== lender.at ||
        recLender.via !== lender.via
      ) {
        return invalidTransition(state, 'Sealed package confirmations do not match finalized confirmations');
      }

      return {
        ...state,
        step: 'SEALED',
        sealedPackage: action.pkg,
        sealingError: undefined,
        lastError: undefined,
      };
    }

    case 'SEALING_FAILED': {
      if (state.step !== 'SEALING') {
        return invalidTransition(state, 'SEALING_FAILED only valid from SEALING');
      }
      if (action.revision !== state.reviewRevision) {
        return invalidTransition(state, 'Stale action: review terms have changed');
      }
      return {
        ...state,
        step: 'CONFIRM_LENDER',
        sealedPackage: undefined,
        sealingError: action.error,
        lastError: action.error,
      };
    }

    case 'RETURN_TO_REVIEW_FROM_REJECTED': {
      if (state.step !== 'REJECTED') {
        return invalidTransition(state, 'Can only return to Review from REJECTED');
      }
      const nextRevision = state.reviewRevision + 1;
      return {
        ...state,
        step: 'REVIEW',
        reviewRevision: nextRevision,
        reviewSnapshot: state.reviewSnapshot
          ? { ...state.reviewSnapshot, revision: nextRevision }
          : undefined,
        comprehension: { attempts: 0 },
        confirmations: {
          borrower: undefined,
          lender: undefined,
          borrowerUnclearAttempts: 0,
          lenderUnclearAttempts: 0,
        },
        rejectionSource: undefined,
        lastError: undefined,
      };
    }

    default:
      return state;
  }
}
