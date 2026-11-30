import type { ExportPackage } from '../trust/schema';

export type ConversationStep =
  | 'HOME'
  | 'CONSENT'
  | 'PARTIES'
  | 'COLLECT'
  | 'CLARIFY'
  | 'DISBURSEMENT'
  | 'REVIEW'
  | 'HANDOFF_BORROWER'
  | 'COMPREHENSION'
  | 'CONFIRM_BORROWER'
  | 'HANDOFF_LENDER'
  | 'CONFIRM_LENDER'
  | 'SEALING'
  | 'SEALED'
  | 'REJECTED'
  | 'CANCELLED';

export type ClarifyField =
  | 'principal'
  | 'rate'
  | 'ratePeriod'
  | 'method'
  | 'durationMonths';

export type RatePeriod = 'month' | 'year' | 'none';
export type InterestMethod = 'simple' | 'compound_monthly' | 'none';
export type DisbursementStatus = 'received_in_full' | 'not_yet_received';
export type ComprehensionResultValue = 'correct' | 'incorrect_after_explanation' | 'skipped';

export interface DraftTerms {
  principalPaise?: number;
  fixedRepaymentPaise?: number;
  rateBps?: number;
  ratePeriod?: RatePeriod;
  method?: InterestMethod;
  durationMonths?: number;
  durationDays?: number;
}

export interface ConfirmationRecord {
  role: 'borrower' | 'lender';
  termsHash: string;
  at: string;
  via: 'voice' | 'tap' | 'typed';
}

export interface ReviewSnapshot {
  revision: number;
  parties: {
    lender: { name: string };
    borrower: { name: string };
  };
  terms: {
    principalPaise: number;
    fixedRepaymentPaise?: number;
    rateBps: number;
    ratePeriod: RatePeriod;
    method: InterestMethod;
    durationMonths: number;
    durationDays?: number;
    durationStartsOn: 'money_received';
    repayment: 'single_payment_at_end';
  };
  computed: {
    totalPaise: number;
    interestPaise: number;
    comparisons: {
      yearlySimplePercent: string;
      effectiveYearlyCompoundPercent: string;
    };
  };
  disbursement: {
    status: DisbursementStatus;
  };
  termsHash: string;
}

export interface PendingConflict {
  field: keyof DraftTerms;
  existingValue: number | string;
  proposedValue: number | string;
}

export interface AgreementState {
  step: ConversationStep;
  mode: 'live' | 'demo';
  language: 'hi-IN' | 'en-IN';
  inputMode: 'typed' | 'voice' | 'mixed';
  usedInputs: {
    typed: boolean;
    voice: boolean;
  };
  isRecoveringDraft?: boolean;
  consent: {
    borrowerConsented: boolean;
    lenderConsented: boolean;
  };
  parties: {
    lenderName: string;
    borrowerName: string;
  };
  provisionalTerms: DraftTerms;
  acceptedTerms: DraftTerms;
  pendingConflict?: PendingConflict;
  clarifyField?: ClarifyField;
  clarifyAttempts: Record<ClarifyField, number>;
  disbursementStatus?: DisbursementStatus;
  reviewSnapshot?: ReviewSnapshot;
  reviewRevision: number;
  overflowError: boolean;
  comprehension: {
    attempts: number;
    result?: ComprehensionResultValue;
    lastAnswerPaise?: number;
  };
  confirmations: {
    borrower?: ConfirmationRecord;
    lender?: ConfirmationRecord;
    borrowerUnclearAttempts: number;
    lenderUnclearAttempts: number;
  };
  rejectionSource?: 'borrower' | 'lender';
  activeAgreementId?: string;
  sealingAttempt?: number;
  sealingError?: string;
  sealedPackage?: ExportPackage;
  lastError?: string;
  lastNotice?: string;
}

export type ConversationAction =
  | { type: 'START_AGREEMENT'; mode?: 'live' | 'demo' }
  | {
      type: 'START_RECOVERY_CONSENT';
      parties: { lenderName: string; borrowerName: string };
      acceptedTerms: DraftTerms;
      disbursementStatus?: DisbursementStatus;
      language: 'hi-IN' | 'en-IN';
      inputMode: 'typed' | 'voice' | 'mixed';
    }
  | { type: 'SET_LANGUAGE'; language: 'hi-IN' | 'en-IN' }
  | { type: 'CONSENT_BORROWER' }
  | { type: 'CONSENT_LENDER' }
  | { type: 'PROCEED_FROM_CONSENT'; inputMode?: 'typed' | 'voice' }
  | { type: 'SUBMIT_PARTIES'; lenderName: string; borrowerName: string }
  | { type: 'SUBMIT_COLLECT_UTTERANCE'; text: string; via?: 'typed' | 'voice' }
  | { type: 'SKIP_COLLECT' }
  | { type: 'SUBMIT_CLARIFY_TEXT'; text: string; via?: 'typed' | 'voice' }
  | { type: 'SUBMIT_CLARIFY_STRUCTURED'; field: ClarifyField; value: number | string }
  | { type: 'RESOLVE_CONFLICT'; choice: 'keep_existing' | 'use_proposed' }
  | { type: 'SUBMIT_DISBURSEMENT'; status: DisbursementStatus }
  | { type: 'REJECT_PARTIAL_DISBURSEMENT' }
  | {
      type: 'EDIT_FROM_REVIEW';
      target: 'parties' | ClarifyField | 'disbursement';
      value?: number | string;
      parties?: { lenderName: string; borrowerName: string };
    }
  | { type: 'PROCEED_TO_BORROWER_HANDOFF'; revision: number }
  | { type: 'CONFIRM_BORROWER_HANDOFF'; revision: number }
  | { type: 'SUBMIT_COMPREHENSION'; answerPaise: number; revision: number }
  | { type: 'SKIP_COMPREHENSION'; revision: number }
  | {
      type: 'SUBMIT_BORROWER_CONFIRMATION';
      decision: 'tap_agree' | 'tap_reject' | 'utterance';
      text?: string;
      at: string;
      via: 'tap' | 'typed' | 'voice';
      revision: number;
    }
  | { type: 'CONFIRM_LENDER_HANDOFF'; revision: number }
  | {
      type: 'SUBMIT_LENDER_CONFIRMATION';
      decision: 'tap_agree' | 'tap_reject' | 'utterance';
      text?: string;
      at: string;
      via: 'tap' | 'typed' | 'voice';
      revision: number;
    }
  | { type: 'BEGIN_SEALING'; revision: number; agreementId?: string }
  | { type: 'SEALING_SUCCEEDED'; pkg: ExportPackage; revision: number; attempt?: number }
  | { type: 'SEALING_FAILED'; error: string; revision: number }
  | { type: 'RETURN_TO_REVIEW_FROM_REJECTED' }
  | { type: 'CANCEL_AGREEMENT' }
  | { type: 'RESET_TO_HOME' };
