import { z } from 'zod';
import {
  getNextMissingField,
  normalizeAndValidateName,
} from '../conversation/reducer';
import type {
  AgreementState,
  ClarifyField,
  DraftTerms,
} from '../conversation/types';

export const DRAFT_STORAGE_KEY = 'vachan.draft.v1';
export const DRAFT_SCHEMA_VERSION = 'vachan.draft.v1';
export const DRAFT_TTL_MS = 24 * 60 * 60 * 1000; // 24 hours

const DraftTermsSchema = z
  .object({
    principalPaise: z.number().int().min(10000).max(1000000000).optional(),
    fixedRepaymentPaise: z.number().int().min(10000).max(Number.MAX_SAFE_INTEGER).optional(),
    rateBps: z.number().int().min(0).max(10000).optional(),
    ratePeriod: z.enum(['month', 'year', 'none']).optional(),
    method: z.enum(['simple', 'compound_monthly', 'none']).optional(),
    durationMonths: z.number().int().min(0).max(120).optional(),
    durationDays: z.number().int().min(1).max(3650).optional(),
  })
  .strict()
  .superRefine((t, ctx) => {
    if (t.durationDays !== undefined ? (t.durationMonths !== 0 || t.rateBps !== 0 || t.ratePeriod !== 'none' || t.method !== 'none') : t.durationMonths === 0) {
      ctx.addIssue({ code: z.ZodIssueCode.custom, message: 'Invalid exact-day repayment draft' });
    }
    if (t.fixedRepaymentPaise !== undefined && (t.principalPaise === undefined || t.fixedRepaymentPaise < t.principalPaise || t.rateBps !== 0 || t.method !== 'none' || t.ratePeriod !== 'none')) {
      ctx.addIssue({ code: z.ZodIssueCode.custom, message: 'Invalid fixed repayment draft' });
    }
    if (t.rateBps === 0) {
      if (t.ratePeriod !== undefined && t.ratePeriod !== 'none') {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          message: 'Zero rate requires ratePeriod "none"',
        });
      }
      if (t.method !== undefined && t.method !== 'none') {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          message: 'Zero rate requires method "none"',
        });
      }
    } else if (t.rateBps !== undefined && t.rateBps > 0) {
      if (t.ratePeriod === 'none') {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          message: 'Positive rate cannot have ratePeriod "none"',
        });
      }
      if (t.method === 'none') {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          message: 'Positive rate cannot have method "none"',
        });
      }
    }
  });

export const DraftSchema = z
  .object({
    schema: z.literal(DRAFT_SCHEMA_VERSION),
    savedAtMs: z.number().int().nonnegative(),
    step: z.enum([
      'HOME',
      'CONSENT',
      'PARTIES',
      'COLLECT',
      'CLARIFY',
      'DISBURSEMENT',
      'REVIEW',
      'HANDOFF_BORROWER',
      'COMPREHENSION',
      'CONFIRM_BORROWER',
      'HANDOFF_LENDER',
      'CONFIRM_LENDER',
      'SEALING',
      'SEALED',
      'REJECTED',
      'CANCELLED',
    ]),
    language: z.enum(['hi-IN', 'en-IN']),
    inputMode: z.enum(['typed', 'voice', 'mixed']),
    mode: z.literal('live'),
    parties: z
      .object({
        lenderName: z.string().max(200),
        borrowerName: z.string().max(200),
      })
      .strict(),
    acceptedTerms: DraftTermsSchema,
    disbursementStatus: z.enum(['received_in_full', 'not_yet_received']).optional(),
  })
  .strict();

export type PersistedDraft = z.infer<typeof DraftSchema>;

export type ResumeTarget =
  | { step: 'PARTIES' }
  | { step: 'CLARIFY'; field: ClarifyField }
  | { step: 'DISBURSEMENT' }
  | { step: 'REVIEW' };

/**
 * Pure recovery target calculator (SPEC Section 12, Pass 4 §12).
 * Never restores confirmations or comprehension state.
 */
export function resumeTarget(draft: PersistedDraft): ResumeTarget {
  const lenderOk = normalizeAndValidateName(draft.parties.lenderName).valid;
  const borrowerOk = normalizeAndValidateName(draft.parties.borrowerName).valid;
  if (!lenderOk || !borrowerOk) {
    return { step: 'PARTIES' };
  }

  const normalizedTerms: DraftTerms = { ...draft.acceptedTerms };
  if (normalizedTerms.rateBps === 0) {
    normalizedTerms.ratePeriod = 'none';
    normalizedTerms.method = 'none';
  }

  const missingField = getNextMissingField(normalizedTerms);
  if (missingField) {
    return { step: 'CLARIFY', field: missingField };
  }

  if (!draft.disbursementStatus) {
    return { step: 'DISBURSEMENT' };
  }

  return { step: 'REVIEW' };
}

/**
 * Extract only the strictly allowlisted fields from AgreementState for persistence.
 */
export function buildDraftFromState(
  state: AgreementState,
  nowMs: number = Date.now()
): PersistedDraft | null {
  if (state.mode !== 'live') return null;
  if (
    state.step === 'HOME' ||
    state.step === 'CONSENT' ||
    state.step === 'SEALED' ||
    state.step === 'CANCELLED'
  ) {
    return null;
  }

  const draft: PersistedDraft = {
    schema: DRAFT_SCHEMA_VERSION,
    savedAtMs: Math.floor(nowMs),
    step: state.step,
    language: state.language,
    inputMode: state.inputMode,
    mode: 'live',
    parties: {
      lenderName: state.parties.lenderName,
      borrowerName: state.parties.borrowerName,
    },
    acceptedTerms: {
      ...(state.acceptedTerms.fixedRepaymentPaise !== undefined ? { fixedRepaymentPaise: state.acceptedTerms.fixedRepaymentPaise } : {}),
      ...(state.acceptedTerms.principalPaise !== undefined
        ? { principalPaise: state.acceptedTerms.principalPaise }
        : {}),
      ...(state.acceptedTerms.rateBps !== undefined
        ? { rateBps: state.acceptedTerms.rateBps }
        : {}),
      ...(state.acceptedTerms.ratePeriod !== undefined
        ? { ratePeriod: state.acceptedTerms.ratePeriod }
        : {}),
      ...(state.acceptedTerms.method !== undefined
        ? { method: state.acceptedTerms.method }
        : {}),
      ...(state.acceptedTerms.durationDays !== undefined ? { durationDays: state.acceptedTerms.durationDays } : {}),
      ...(state.acceptedTerms.durationMonths !== undefined
        ? { durationMonths: state.acceptedTerms.durationMonths }
        : {}),
    },
    ...(state.disbursementStatus ? { disbursementStatus: state.disbursementStatus } : {}),
  };

  return draft;
}

export function saveDraft(
  state: AgreementState,
  nowMs: number = Date.now()
): void {
  if (state.mode !== 'live') return;
  const draft = buildDraftFromState(state, nowMs);
  if (!draft) return;

  try {
    if (typeof window !== 'undefined' && window.localStorage) {
      window.localStorage.setItem(DRAFT_STORAGE_KEY, JSON.stringify(draft));
    }
  } catch {
    // Ignore storage errors (private mode / quota) per SPEC Section 5
  }
}

export function loadValidDraft(
  nowMs: number = Date.now()
): PersistedDraft | null {
  try {
    if (typeof window === 'undefined' || !window.localStorage) return null;
    const raw = window.localStorage.getItem(DRAFT_STORAGE_KEY);
    if (!raw) return null;

    const parsed = JSON.parse(raw);
    const validated = DraftSchema.safeParse(parsed);
    if (!validated.success) {
      clearDraft();
      return null;
    }

    const draft = validated.data;
    if (nowMs - draft.savedAtMs > DRAFT_TTL_MS || nowMs < draft.savedAtMs) {
      clearDraft();
      return null;
    }

    const lenderRes = normalizeAndValidateName(draft.parties.lenderName);
    const borrowerRes = normalizeAndValidateName(draft.parties.borrowerName);
    return {
      ...draft,
      parties: {
        lenderName: lenderRes.valid ? lenderRes.normalized : '',
        borrowerName: borrowerRes.valid ? borrowerRes.normalized : '',
      },
    };
  } catch {
    clearDraft();
    return null;
  }
}

export function clearDraft(): void {
  try {
    if (typeof window !== 'undefined' && window.localStorage) {
      window.localStorage.removeItem(DRAFT_STORAGE_KEY);
    }
  } catch {
    // Ignore storage errors
  }
}
