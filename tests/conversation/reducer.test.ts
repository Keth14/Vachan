import { describe, it, expect } from 'vitest';
import {
  createInitialState,
  conversationReducer,
  normalizeAndValidateName,
  sealReviewedAgreement,
  formatINR,
  amountToWords,
  digitsSpoken,
  exactRupeesToPaise,
  exactPercentToBps,
  getAppendixAStrings,
} from '../../src/engines/conversation';
import { verifyPackage } from '../../src/engines/trust/verify';
import { computeTermsHash } from '../../src/engines/trust/crypto';

const FIXED_TIME = '2026-11-29T10:00:00.000Z';
const FIXED_UUID = '11111111-1111-4111-8111-111111111111';

describe('Pure Conversation Reducer (Task 1 & Task 18)', () => {
  describe('A. Complete Happy Path', () => {
    it('completes full agreement from HOME -> SEALED and verifies with verifyPackage', () => {
      let state = createInitialState('en-IN');
      expect(state.step).toBe('HOME');

      // 1. Start & Consent (two separate taps)
      state = conversationReducer(state, { type: 'START_AGREEMENT' });
      expect(state.step).toBe('CONSENT');

      state = conversationReducer(state, { type: 'CONSENT_BORROWER' });
      expect(state.consent.borrowerConsented).toBe(true);
      expect(state.consent.lenderConsented).toBe(false);

      state = conversationReducer(state, { type: 'CONSENT_LENDER' });
      expect(state.consent.lenderConsented).toBe(true);

      state = conversationReducer(state, { type: 'PROCEED_FROM_CONSENT', inputMode: 'typed' });
      expect(state.step).toBe('PARTIES');

      // 2. Parties
      state = conversationReducer(state, {
        type: 'SUBMIT_PARTIES',
        lenderName: 'Test Lender',
        borrowerName: 'Test Borrower',
      });
      expect(state.step).toBe('COLLECT');
      expect(state.parties.lenderName).toBe('Test Lender');
      expect(state.parties.borrowerName).toBe('Test Borrower');

      // 3. Collect partial terms (missing rate period -> CLARIFY)
      state = conversationReducer(state, {
        type: 'SUBMIT_COLLECT_UTTERANCE',
        text: '10000 rupees, do rupaye saikda, simple interest',
        via: 'typed',
      });
      expect(state.step).toBe('CLARIFY');
      expect(state.clarifyField).toBe('ratePeriod');

      // 4. Clarify ratePeriod -> durationMonths
      state = conversationReducer(state, {
        type: 'SUBMIT_CLARIFY_STRUCTURED',
        field: 'ratePeriod',
        value: 'month',
      });
      expect(state.step).toBe('CLARIFY');
      expect(state.clarifyField).toBe('durationMonths');

      state = conversationReducer(state, {
        type: 'SUBMIT_CLARIFY_TEXT',
        text: '12 months',
        via: 'typed',
      });
      expect(state.step).toBe('DISBURSEMENT');

      // 5. Disbursement
      state = conversationReducer(state, {
        type: 'SUBMIT_DISBURSEMENT',
        status: 'received_in_full',
      });
      expect(state.step).toBe('REVIEW');
      expect(state.reviewSnapshot?.computed.totalPaise).toBe(1240000);
      expect(state.reviewSnapshot?.computed.interestPaise).toBe(240000);

      const rev = state.reviewRevision;

      // 6. Handoff Borrower -> Comprehension -> Confirm Borrower
      state = conversationReducer(state, { type: 'PROCEED_TO_BORROWER_HANDOFF', revision: rev });
      expect(state.step).toBe('HANDOFF_BORROWER');

      state = conversationReducer(state, { type: 'CONFIRM_BORROWER_HANDOFF', revision: rev });
      expect(state.step).toBe('COMPREHENSION');

      state = conversationReducer(state, {
        type: 'SUBMIT_COMPREHENSION',
        answerPaise: 1240000,
        revision: rev,
      });
      expect(state.step).toBe('CONFIRM_BORROWER');
      expect(state.comprehension.result).toBe('correct');
      expect(state.comprehension.attempts).toBe(1);

      state = conversationReducer(state, {
        type: 'SUBMIT_BORROWER_CONFIRMATION',
        decision: 'tap_agree',
        at: FIXED_TIME,
        via: 'tap',
        revision: rev,
      });
      expect(state.step).toBe('HANDOFF_LENDER');
      expect(state.confirmations.borrower?.role).toBe('borrower');
      expect(state.confirmations.borrower?.termsHash).toBe(state.reviewSnapshot?.termsHash);

      // 7. Handoff Lender -> Confirm Lender -> Sealing -> SEALED
      state = conversationReducer(state, { type: 'CONFIRM_LENDER_HANDOFF', revision: rev });
      expect(state.step).toBe('CONFIRM_LENDER');

      state = conversationReducer(state, {
        type: 'SUBMIT_LENDER_CONFIRMATION',
        decision: 'utterance',
        text: 'theek hai',
        at: FIXED_TIME,
        via: 'typed',
        revision: rev,
      });
      expect(state.confirmations.lender?.role).toBe('lender');
      expect(state.confirmations.lender?.via).toBe('typed');

      state = conversationReducer(state, { type: 'BEGIN_SEALING', revision: rev });
      expect(state.step).toBe('SEALING');

      const sealRes = sealReviewedAgreement(state, FIXED_UUID, FIXED_TIME);
      expect(sealRes.ok).toBe(true);
      if (sealRes.ok) {
        state = conversationReducer(state, {
          type: 'SEALING_SUCCEEDED',
          pkg: sealRes.pkg,
          revision: rev,
        });
        expect(state.step).toBe('SEALED');
        expect(state.sealedPackage).toBeDefined();

        const ver = verifyPackage(JSON.stringify(sealRes.pkg));
        expect(ver.valid).toBe(true);
      }
    });
  });

  describe('B. Invalid Transitions & Guards', () => {
    it('blocks consent bypass and missing party names', () => {
      let state = createInitialState('en-IN');
      state = conversationReducer(state, { type: 'START_AGREEMENT' });

      // Only borrower consents
      state = conversationReducer(state, { type: 'CONSENT_BORROWER' });
      const bypassed = conversationReducer(state, { type: 'PROCEED_FROM_CONSENT' });
      expect(bypassed.step).toBe('CONSENT');
      expect(bypassed.lastError).toBeDefined();

      // Both consent -> PARTIES
      state = conversationReducer(state, { type: 'CONSENT_LENDER' });
      state = conversationReducer(state, { type: 'PROCEED_FROM_CONSENT' });
      expect(state.step).toBe('PARTIES');

      // Empty or >40 code point names rejected without silent truncation
      const emptyNames = conversationReducer(state, {
        type: 'SUBMIT_PARTIES',
        lenderName: '   ',
        borrowerName: 'Test Borrower',
      });
      expect(emptyNames.step).toBe('PARTIES');
      expect(emptyNames.lastError).toBeDefined();

      const tooLong = 'A'.repeat(41);
      const longNames = conversationReducer(state, {
        type: 'SUBMIT_PARTIES',
        lenderName: tooLong,
        borrowerName: 'Test Borrower',
      });
      expect(longNames.step).toBe('PARTIES');
      expect(longNames.lastError).toBeDefined();
    });

    it('normalizes names and counts Unicode code points accurately', () => {
      const n1 = normalizeAndValidateName('  Test   Lender \u0007 ');
      expect(n1.valid).toBe(true);
      if (n1.valid) expect(n1.normalized).toBe('Test Lender');

      // 40 emoji = 40 code points (valid), 41 emoji = 41 code points (rejected)
      const emoji40 = '😀'.repeat(40);
      expect(normalizeAndValidateName(emoji40).valid).toBe(true);
      expect(normalizeAndValidateName('😀'.repeat(41)).valid).toBe(false);
    });

    it('blocks review without disbursement, confirmation before handoff, lender before borrower, and duplicate confirmations', () => {
      let state = createInitialState('en-IN');
      state = conversationReducer(state, { type: 'START_AGREEMENT' });
      state = conversationReducer(state, { type: 'CONSENT_BORROWER' });
      state = conversationReducer(state, { type: 'CONSENT_LENDER' });
      state = conversationReducer(state, { type: 'PROCEED_FROM_CONSENT' });
      state = conversationReducer(state, {
        type: 'SUBMIT_PARTIES',
        lenderName: 'Test Lender',
        borrowerName: 'Test Borrower',
      });
      state = conversationReducer(state, {
        type: 'SUBMIT_COLLECT_UTTERANCE',
        text: '10000 rupees at 2 percent per month simple interest for 12 months',
      });
      expect(state.step).toBe('DISBURSEMENT');

      // Cannot jump straight to borrower handoff without disbursement
      const noDisb = conversationReducer(state, { type: 'PROCEED_TO_BORROWER_HANDOFF', revision: state.reviewRevision });
      expect(noDisb.step).toBe('DISBURSEMENT');
      expect(noDisb.lastError).toBeDefined();

      // Partial disbursement rejected
      const partial = conversationReducer(state, { type: 'REJECT_PARTIAL_DISBURSEMENT' });
      expect(partial.step).toBe('DISBURSEMENT');
      expect(partial.lastError).toBeDefined();

      // Complete disbursement -> REVIEW
      state = conversationReducer(state, { type: 'SUBMIT_DISBURSEMENT', status: 'received_in_full' });
      expect(state.step).toBe('REVIEW');
      const rev = state.reviewRevision;

      // Cannot confirm borrower before handoff
      const preHandoff = conversationReducer(state, {
        type: 'SUBMIT_BORROWER_CONFIRMATION',
        decision: 'tap_agree',
        at: FIXED_TIME,
        via: 'tap',
        revision: rev,
      });
      expect(preHandoff.step).toBe('REVIEW');
      expect(preHandoff.lastError).toBeDefined();

      // Cannot confirm lender before borrower
      const lenderFirst = conversationReducer(state, {
        type: 'SUBMIT_LENDER_CONFIRMATION',
        decision: 'tap_agree',
        at: FIXED_TIME,
        via: 'tap',
        revision: rev,
      });
      expect(lenderFirst.step).toBe('REVIEW');
      expect(lenderFirst.lastError).toBeDefined();

      // Cannot seal before both confirmations
      const earlySeal = conversationReducer(state, { type: 'BEGIN_SEALING', revision: rev });
      expect(earlySeal.step).toBe('REVIEW');
      expect(earlySeal.lastError).toBeDefined();
    });

    it('blocks stale revision actions and sealing after rejection or cancellation', () => {
      let state = createInitialState('en-IN');
      state = conversationReducer(state, { type: 'START_AGREEMENT' });
      state = conversationReducer(state, { type: 'CONSENT_BORROWER' });
      state = conversationReducer(state, { type: 'CONSENT_LENDER' });
      state = conversationReducer(state, { type: 'PROCEED_FROM_CONSENT' });
      state = conversationReducer(state, {
        type: 'SUBMIT_PARTIES',
        lenderName: 'Test Lender',
        borrowerName: 'Test Borrower',
      });
      state = conversationReducer(state, {
        type: 'SUBMIT_COLLECT_UTTERANCE',
        text: '5000 rupees zero interest for 6 months',
      });
      state = conversationReducer(state, { type: 'SUBMIT_DISBURSEMENT', status: 'not_yet_received' });
      const oldRev = state.reviewRevision;

      // Change principal -> increments revision
      state = conversationReducer(state, {
        type: 'EDIT_FROM_REVIEW',
        target: 'principal',
        value: 600000,
      });
      expect(state.reviewRevision).toBe(oldRev + 1);

      // Stale revision action ignored
      const stale = conversationReducer(state, { type: 'PROCEED_TO_BORROWER_HANDOFF', revision: oldRev });
      expect(stale.step).toBe('REVIEW');
      expect(stale.lastError).toBeDefined();

      // Reject at borrower confirmation -> REJECTED -> cannot seal
      const curRev = state.reviewRevision;
      state = conversationReducer(state, { type: 'PROCEED_TO_BORROWER_HANDOFF', revision: curRev });
      state = conversationReducer(state, { type: 'CONFIRM_BORROWER_HANDOFF', revision: curRev });
      state = conversationReducer(state, { type: 'SKIP_COMPREHENSION', revision: curRev });
      state = conversationReducer(state, {
        type: 'SUBMIT_BORROWER_CONFIRMATION',
        decision: 'tap_reject',
        at: FIXED_TIME,
        via: 'tap',
        revision: curRev,
      });
      expect(state.step).toBe('REJECTED');

      const sealRejected = conversationReducer(state, { type: 'BEGIN_SEALING', revision: curRev });
      expect(sealRejected.step).toBe('REJECTED');
      expect(sealRejected.lastError).toBeDefined();

      // Cancel -> CANCELLED -> cannot seal
      state = conversationReducer(state, { type: 'CANCEL_AGREEMENT' });
      expect(state.step).toBe('CANCELLED');
      const sealCancelled = conversationReducer(state, { type: 'BEGIN_SEALING', revision: curRev });
      expect(sealCancelled.step).toBe('CANCELLED');
      expect(sealCancelled.lastError).toBeDefined();
    });
  });

  describe('C. Financial Safety & Zero-Interest Skip', () => {
    it('skips period and method for zero-interest and blocks parser errors/ambiguities', () => {
      let state = createInitialState('en-IN');
      state = conversationReducer(state, { type: 'START_AGREEMENT' });
      state = conversationReducer(state, { type: 'CONSENT_BORROWER' });
      state = conversationReducer(state, { type: 'CONSENT_LENDER' });
      state = conversationReducer(state, { type: 'PROCEED_FROM_CONSENT' });
      state = conversationReducer(state, {
        type: 'SUBMIT_PARTIES',
        lenderName: 'Test Lender',
        borrowerName: 'Test Borrower',
      });

      // Unsafe parser input must NOT commit anything
      state = conversationReducer(state, {
        type: 'SUBMIT_COLLECT_UTTERANCE',
        text: 'not 10000 rupees',
      });
      expect(state.step).toBe('COLLECT');
      expect(state.acceptedTerms.principalPaise).toBeUndefined();
      expect(state.lastError).toBeDefined();

      // Ambiguous rate must NOT commit
      state = conversationReducer(state, {
        type: 'SUBMIT_COLLECT_UTTERANCE',
        text: '2 percent or 3 percent',
      });
      expect(state.acceptedTerms.rateBps).toBeUndefined();

      // Zero interest skips period & method, goes straight to durationMonths
      state = conversationReducer(state, {
        type: 'SUBMIT_COLLECT_UTTERANCE',
        text: '5000 rupees zero interest',
      });
      expect(state.step).toBe('CLARIFY');
      expect(state.clarifyField).toBe('durationMonths');
      expect(state.acceptedTerms.rateBps).toBe(0);
      expect(state.acceptedTerms.ratePeriod).toBe('none');
      expect(state.acceptedTerms.method).toBe('none');

      // Unsupported duration increments attempts and keeps field
      state = conversationReducer(state, {
        type: 'SUBMIT_CLARIFY_TEXT',
        text: '30 days',
      });
      expect(state.step).toBe('CLARIFY');
      expect(state.clarifyField).toBe('durationMonths');
      expect(state.clarifyAttempts.durationMonths).toBe(1);
    });

    it('detects FinanceOverflowError on Review without capping and blocks handoff', () => {
      let state = createInitialState('en-IN');
      state = conversationReducer(state, { type: 'START_AGREEMENT' });
      state = conversationReducer(state, { type: 'CONSENT_BORROWER' });
      state = conversationReducer(state, { type: 'CONSENT_LENDER' });
      state = conversationReducer(state, { type: 'PROCEED_FROM_CONSENT' });
      state = conversationReducer(state, {
        type: 'SUBMIT_PARTIES',
        lenderName: 'Test Lender',
        borrowerName: 'Test Borrower',
      });
      state = conversationReducer(state, {
        type: 'SUBMIT_COLLECT_UTTERANCE',
        text: '1 crore rupees 100 percent per month compound 120 months',
      });
      state = conversationReducer(state, { type: 'SUBMIT_DISBURSEMENT', status: 'received_in_full' });
      expect(state.step).toBe('REVIEW');
      expect(state.overflowError).toBe(true);

      const blocked = conversationReducer(state, {
        type: 'PROCEED_TO_BORROWER_HANDOFF',
        revision: state.reviewRevision,
      });
      expect(blocked.step).toBe('REVIEW');
      expect(blocked.lastError).toBeDefined();
    });
  });

  describe('D. Reset Invariants (Task 8)', () => {
    const setupConfirmedBorrower = () => {
      let state = createInitialState('en-IN');
      state = conversationReducer(state, { type: 'START_AGREEMENT' });
      state = conversationReducer(state, { type: 'CONSENT_BORROWER' });
      state = conversationReducer(state, { type: 'CONSENT_LENDER' });
      state = conversationReducer(state, { type: 'PROCEED_FROM_CONSENT' });
      state = conversationReducer(state, {
        type: 'SUBMIT_PARTIES',
        lenderName: 'Test Lender',
        borrowerName: 'Test Borrower',
      });
      state = conversationReducer(state, {
        type: 'SUBMIT_COLLECT_UTTERANCE',
        text: '10000 rupees 2 percent per month simple interest 12 months',
      });
      state = conversationReducer(state, { type: 'SUBMIT_DISBURSEMENT', status: 'received_in_full' });
      const rev = state.reviewRevision;
      state = conversationReducer(state, { type: 'PROCEED_TO_BORROWER_HANDOFF', revision: rev });
      state = conversationReducer(state, { type: 'CONFIRM_BORROWER_HANDOFF', revision: rev });
      state = conversationReducer(state, { type: 'SUBMIT_COMPREHENSION', answerPaise: 1240000, revision: rev });
      state = conversationReducer(state, {
        type: 'SUBMIT_BORROWER_CONFIRMATION',
        decision: 'tap_agree',
        at: FIXED_TIME,
        via: 'tap',
        revision: rev,
      });
      return state;
    };

    const editTargets: Array<{
      name: string;
      action: Parameters<typeof conversationReducer>[1];
    }> = [
      {
        name: 'parties',
        action: { type: 'EDIT_FROM_REVIEW', target: 'parties', parties: { lenderName: 'Other Lender', borrowerName: 'Test Borrower' } },
      },
      { name: 'principal', action: { type: 'EDIT_FROM_REVIEW', target: 'principal', value: 2000000 } },
      { name: 'rate', action: { type: 'EDIT_FROM_REVIEW', target: 'rate', value: 300 } },
      { name: 'ratePeriod', action: { type: 'EDIT_FROM_REVIEW', target: 'ratePeriod', value: 'year' } },
      { name: 'method', action: { type: 'EDIT_FROM_REVIEW', target: 'method', value: 'compound_monthly' } },
      { name: 'durationMonths', action: { type: 'EDIT_FROM_REVIEW', target: 'durationMonths', value: 6 } },
      { name: 'disbursement', action: { type: 'EDIT_FROM_REVIEW', target: 'disbursement', value: 'not_yet_received' } },
    ];

    for (const t of editTargets) {
      it(`clears borrower confirmation and comprehension when ${t.name} changes`, () => {
        let state = setupConfirmedBorrower();
        expect(state.confirmations.borrower).toBeDefined();
        expect(state.comprehension.result).toBe('correct');

        state = conversationReducer(state, t.action);
        expect(state.step).toBe('REVIEW');
        expect(state.confirmations.borrower).toBeUndefined();
        expect(state.confirmations.lender).toBeUndefined();
        expect(state.comprehension.result).toBeUndefined();
        expect(state.comprehension.attempts).toBe(0);
      });
    }
  });

  describe('E. Comprehension Boundaries (Task 10)', () => {
    const setupComprehension = () => {
      let state = createInitialState('en-IN');
      state = conversationReducer(state, { type: 'START_AGREEMENT' });
      state = conversationReducer(state, { type: 'CONSENT_BORROWER' });
      state = conversationReducer(state, { type: 'CONSENT_LENDER' });
      state = conversationReducer(state, { type: 'PROCEED_FROM_CONSENT' });
      state = conversationReducer(state, {
        type: 'SUBMIT_PARTIES',
        lenderName: 'Test Lender',
        borrowerName: 'Test Borrower',
      });
      state = conversationReducer(state, {
        type: 'SUBMIT_COLLECT_UTTERANCE',
        text: '10000 rupees 2 percent per month compound 12 months',
      });
      state = conversationReducer(state, { type: 'SUBMIT_DISBURSEMENT', status: 'received_in_full' });
      // True total: 1268242 paise (₹12,682.42)
      const rev = state.reviewRevision;
      state = conversationReducer(state, { type: 'PROCEED_TO_BORROWER_HANDOFF', revision: rev });
      state = conversationReducer(state, { type: 'CONFIRM_BORROWER_HANDOFF', revision: rev });
      return state;
    };

    it('accepts within ₹1 (100 paise) and rejects outside ₹1', () => {
      let s1 = setupComprehension();
      const rev = s1.reviewRevision;
      // 1268200 is 42 paise off -> correct
      s1 = conversationReducer(s1, { type: 'SUBMIT_COMPREHENSION', answerPaise: 1268200, revision: rev });
      expect(s1.comprehension.result).toBe('correct');
      expect(s1.step).toBe('CONFIRM_BORROWER');

      // 1268000 is 242 paise off -> incorrect, stays in COMPREHENSION for retry
      let s2 = setupComprehension();
      s2 = conversationReducer(s2, { type: 'SUBMIT_COMPREHENSION', answerPaise: 1268000, revision: rev });
      expect(s2.step).toBe('COMPREHENSION');
      expect(s2.comprehension.attempts).toBe(1);

      // Wrong 2nd attempt -> still COMPREHENSION
      s2 = conversationReducer(s2, { type: 'SUBMIT_COMPREHENSION', answerPaise: 1268000, revision: rev });
      expect(s2.step).toBe('COMPREHENSION');
      expect(s2.comprehension.attempts).toBe(2);

      // Wrong 3rd attempt -> proceeds with incorrect_after_explanation
      s2 = conversationReducer(s2, { type: 'SUBMIT_COMPREHENSION', answerPaise: 1268000, revision: rev });
      expect(s2.step).toBe('CONFIRM_BORROWER');
      expect(s2.comprehension.result).toBe('incorrect_after_explanation');
      expect(s2.comprehension.attempts).toBe(3);
    });
  });

  describe('F. Confirmation Consent & Unclear Attempts (Task 11)', () => {
    it('tracks unclear consent phrases without advancing and moves to REJECTED on negative phrase', () => {
      let state = createInitialState('en-IN');
      state = conversationReducer(state, { type: 'START_AGREEMENT' });
      state = conversationReducer(state, { type: 'CONSENT_BORROWER' });
      state = conversationReducer(state, { type: 'CONSENT_LENDER' });
      state = conversationReducer(state, { type: 'PROCEED_FROM_CONSENT' });
      state = conversationReducer(state, {
        type: 'SUBMIT_PARTIES',
        lenderName: 'Test Lender',
        borrowerName: 'Test Borrower',
      });
      state = conversationReducer(state, {
        type: 'SUBMIT_COLLECT_UTTERANCE',
        text: '5000 rupees zero interest 6 months',
      });
      state = conversationReducer(state, { type: 'SUBMIT_DISBURSEMENT', status: 'received_in_full' });
      const rev = state.reviewRevision;
      state = conversationReducer(state, { type: 'PROCEED_TO_BORROWER_HANDOFF', revision: rev });
      state = conversationReducer(state, { type: 'CONFIRM_BORROWER_HANDOFF', revision: rev });
      state = conversationReducer(state, { type: 'SKIP_COMPREHENSION', revision: rev });

      // Unclear phrase: "haan lekin"
      state = conversationReducer(state, {
        type: 'SUBMIT_BORROWER_CONFIRMATION',
        decision: 'utterance',
        text: 'haan lekin',
        at: FIXED_TIME,
        via: 'typed',
        revision: rev,
      });
      expect(state.step).toBe('CONFIRM_BORROWER');
      expect(state.confirmations.borrowerUnclearAttempts).toBe(1);
      expect(state.confirmations.borrower).toBeUndefined();

      // Empty utterance
      state = conversationReducer(state, {
        type: 'SUBMIT_BORROWER_CONFIRMATION',
        decision: 'utterance',
        text: '',
        at: FIXED_TIME,
        via: 'typed',
        revision: rev,
      });
      expect(state.step).toBe('CONFIRM_BORROWER');
      expect(state.confirmations.borrowerUnclearAttempts).toBe(2);

      // Negated affirmative: "sahi nahi hai" -> REJECTED
      state = conversationReducer(state, {
        type: 'SUBMIT_BORROWER_CONFIRMATION',
        decision: 'utterance',
        text: 'sahi nahi hai',
        at: FIXED_TIME,
        via: 'typed',
        revision: rev,
      });
      expect(state.step).toBe('REJECTED');
      expect(state.rejectionSource).toBe('borrower');
    });
  });

  describe('G. Sealing Idempotency & Security (Task 13)', () => {
    it('seals idempotently, rejects mismatched hashes, and never exposes private key', () => {
      let state = createInitialState('en-IN');
      state = conversationReducer(state, { type: 'START_AGREEMENT' });
      state = conversationReducer(state, { type: 'CONSENT_BORROWER' });
      state = conversationReducer(state, { type: 'CONSENT_LENDER' });
      state = conversationReducer(state, { type: 'PROCEED_FROM_CONSENT' });
      state = conversationReducer(state, {
        type: 'SUBMIT_PARTIES',
        lenderName: 'Test Lender',
        borrowerName: 'Test Borrower',
      });
      state = conversationReducer(state, {
        type: 'SUBMIT_COLLECT_UTTERANCE',
        text: '5000 rupees zero interest 6 months',
      });
      state = conversationReducer(state, { type: 'SUBMIT_DISBURSEMENT', status: 'received_in_full' });
      const rev = state.reviewRevision;
      state = conversationReducer(state, { type: 'PROCEED_TO_BORROWER_HANDOFF', revision: rev });
      state = conversationReducer(state, { type: 'CONFIRM_BORROWER_HANDOFF', revision: rev });
      state = conversationReducer(state, { type: 'SKIP_COMPREHENSION', revision: rev });
      state = conversationReducer(state, {
        type: 'SUBMIT_BORROWER_CONFIRMATION',
        decision: 'tap_agree',
        at: FIXED_TIME,
        via: 'tap',
        revision: rev,
      });
      state = conversationReducer(state, { type: 'CONFIRM_LENDER_HANDOFF', revision: rev });
      state = conversationReducer(state, {
        type: 'SUBMIT_LENDER_CONFIRMATION',
        decision: 'tap_agree',
        at: FIXED_TIME,
        via: 'tap',
        revision: rev,
      });
      state = conversationReducer(state, { type: 'BEGIN_SEALING', revision: rev });

      const sealRes = sealReviewedAgreement(state, FIXED_UUID, FIXED_TIME);
      expect(sealRes.ok).toBe(true);
      if (sealRes.ok) {
        expect(computeTermsHash(sealRes.pkg.record)).toBe(state.reviewSnapshot?.termsHash);
        const s1 = conversationReducer(state, { type: 'SEALING_SUCCEEDED', pkg: sealRes.pkg, revision: rev });
        // Repeated SEALING_SUCCEEDED keeps exact same package (idempotent)
        const s2 = conversationReducer(s1, { type: 'SEALING_SUCCEEDED', pkg: sealRes.pkg, revision: rev });
        expect(s2.sealedPackage).toBe(s1.sealedPackage);
        // No private key in serialized state
        expect(JSON.stringify(s1)).not.toContain('privateKey');
      }
    });
  });

  describe('H. Formatting, Appendix A Strings, Sealing Guards & Edge Paths', () => {
    it('formats Indian currency, words, spoken digits, and exact conversions', () => {
      expect(formatINR(-1268242)).toBe('-₹12,682.42');
      expect(amountToWords(0, 'en')).toBe('zero rupees');
      expect(amountToWords(10105050, 'en')).toContain('lakh');
      expect(amountToWords(1000000000, 'en')).toContain('crore');
      expect(amountToWords(1268242, 'hi')).toContain('42 पैसे');
      expect(digitsSpoken(1240000)).toBe('1 2 4 0 0');
      expect(exactRupeesToPaise('abc')).toBeNull();
      expect(exactPercentToBps('abc')).toBeNull();
      expect(exactPercentToBps('1.75')).toBe(175);
    });

    it('renders all Appendix A strings in both English and Hindi', () => {
      for (const lang of ['en', 'hi'] as const) {
        const s = getAppendixAStrings(lang);
        expect(s.comprehension(12).length).toBeGreaterThan(10);
        expect(s.askDisbursement('Test Borrower')).toContain('Test Borrower');
        expect(s.durationStart(12, 'Test Borrower')).toContain('Test Borrower');
        expect(s.disbursementStatus('received_in_full').length).toBeGreaterThan(5);
        expect(s.disbursementStatus('not_yet_received').length).toBeGreaterThan(5);
        expect(s.comprehensionOutcome('correct').length).toBeGreaterThan(5);
        expect(s.comprehensionOutcome('incorrect_after_explanation').length).toBeGreaterThan(5);
        expect(s.comprehensionOutcome('skipped').length).toBeGreaterThan(5);
        expect(
          s.confirmBorrower({
            name: 'Test Borrower',
            principal: '₹10,000',
            rate: '2%',
            method: 'simple',
            total: '₹12,400',
            n: 12,
            borrower: 'Test Borrower',
            disbursementStatus: 'not_yet_received',
          })
        ).toContain('Test Borrower');
        expect(
          s.confirmLender({
            name: 'Test Lender',
            principal: '₹10,000',
            rate: '2%',
            method: 'simple',
            total: '₹12,400',
            n: 12,
            borrower: 'Test Borrower',
            disbursementStatus: 'received_in_full',
          })
        ).toContain('Test Lender');
      }
    });

    it('handles SET_LANGUAGE, RESET_TO_HOME, RETURN_TO_REVIEW_FROM_REJECTED, and zero-to-nonzero rate edit', () => {
      let state = createInitialState('en-IN');
      state = conversationReducer(state, { type: 'SET_LANGUAGE', language: 'hi-IN' });
      expect(state.language).toBe('hi-IN');

      state = conversationReducer(state, { type: 'START_AGREEMENT' });
      state = conversationReducer(state, { type: 'CONSENT_BORROWER' });
      state = conversationReducer(state, { type: 'CONSENT_LENDER' });
      state = conversationReducer(state, { type: 'PROCEED_FROM_CONSENT' });
      state = conversationReducer(state, {
        type: 'SUBMIT_PARTIES',
        lenderName: 'Test Lender',
        borrowerName: 'Test Borrower',
      });
      state = conversationReducer(state, {
        type: 'SUBMIT_COLLECT_UTTERANCE',
        text: '5000 rupees zero interest 6 months',
      });
      state = conversationReducer(state, { type: 'SUBMIT_DISBURSEMENT', status: 'received_in_full' });
      expect(state.step).toBe('REVIEW');

      // Edit rate from 0 to 200 -> must route back to CLARIFY for ratePeriod!
      state = conversationReducer(state, { type: 'EDIT_FROM_REVIEW', target: 'rate', value: 200 });
      expect(state.step).toBe('CLARIFY');
      expect(state.clarifyField).toBe('ratePeriod');

      // Clarify via text
      state = conversationReducer(state, { type: 'SUBMIT_CLARIFY_TEXT', text: 'monthly' });
      expect(state.clarifyField).toBe('method');
      state = conversationReducer(state, { type: 'SUBMIT_CLARIFY_TEXT', text: 'simple' });
      expect(state.step).toBe('DISBURSEMENT');

      state = conversationReducer(state, { type: 'SUBMIT_DISBURSEMENT', status: 'received_in_full' });
      const rev = state.reviewRevision;
      state = conversationReducer(state, { type: 'PROCEED_TO_BORROWER_HANDOFF', revision: rev });
      state = conversationReducer(state, { type: 'CONFIRM_BORROWER_HANDOFF', revision: rev });
      state = conversationReducer(state, { type: 'SKIP_COMPREHENSION', revision: rev });
      state = conversationReducer(state, {
        type: 'SUBMIT_BORROWER_CONFIRMATION',
        decision: 'tap_reject',
        at: FIXED_TIME,
        via: 'tap',
        revision: rev,
      });
      expect(state.step).toBe('REJECTED');

      state = conversationReducer(state, { type: 'RETURN_TO_REVIEW_FROM_REJECTED' });
      expect(state.step).toBe('REVIEW');

      state = conversationReducer(state, { type: 'RESET_TO_HOME' });
      expect(state.step).toBe('HOME');
    });

    it('rejects invalid sealing states and handles SEALING_FAILED recovery', () => {
      const init = createInitialState('en-IN');
      expect(sealReviewedAgreement(init, FIXED_UUID, FIXED_TIME).ok).toBe(false);

      let state = createInitialState('en-IN');
      state = conversationReducer(state, { type: 'START_AGREEMENT' });
      state = conversationReducer(state, { type: 'CONSENT_BORROWER' });
      state = conversationReducer(state, { type: 'CONSENT_LENDER' });
      state = conversationReducer(state, { type: 'PROCEED_FROM_CONSENT' });
      state = conversationReducer(state, {
        type: 'SUBMIT_PARTIES',
        lenderName: 'Test Lender',
        borrowerName: 'Test Borrower',
      });
      state = conversationReducer(state, {
        type: 'SUBMIT_COLLECT_UTTERANCE',
        text: '5000 rupees zero interest 6 months',
      });
      state = conversationReducer(state, { type: 'SUBMIT_DISBURSEMENT', status: 'received_in_full' });
      const rev = state.reviewRevision;
      state = conversationReducer(state, { type: 'PROCEED_TO_BORROWER_HANDOFF', revision: rev });
      state = conversationReducer(state, { type: 'CONFIRM_BORROWER_HANDOFF', revision: rev });
      state = conversationReducer(state, { type: 'SKIP_COMPREHENSION', revision: rev });
      state = conversationReducer(state, {
        type: 'SUBMIT_BORROWER_CONFIRMATION',
        decision: 'tap_agree',
        at: FIXED_TIME,
        via: 'tap',
        revision: rev,
      });
      state = conversationReducer(state, { type: 'CONFIRM_LENDER_HANDOFF', revision: rev });
      state = conversationReducer(state, {
        type: 'SUBMIT_LENDER_CONFIRMATION',
        decision: 'utterance',
        text: 'maybe',
        at: FIXED_TIME,
        via: 'typed',
        revision: rev,
      });
      expect(state.confirmations.lenderUnclearAttempts).toBe(1);
      state = conversationReducer(state, {
        type: 'SUBMIT_LENDER_CONFIRMATION',
        decision: 'tap_agree',
        at: FIXED_TIME,
        via: 'tap',
        revision: rev,
      });
      state = conversationReducer(state, { type: 'BEGIN_SEALING', revision: rev });

      // SEALING_FAILED returns to CONFIRM_LENDER with error and no package
      const failed = conversationReducer(state, {
        type: 'SEALING_FAILED',
        error: 'Simulated failure',
        revision: rev,
      });
      expect(failed.step).toBe('CONFIRM_LENDER');
      expect(failed.sealingError).toBe('Simulated failure');
      expect(failed.sealedPackage).toBeUndefined();
    });

    it('resolves pending conflicts in CLARIFY and handles text clarification for principal and rate', () => {
      let state = createInitialState('en-IN');
      state = conversationReducer(state, { type: 'START_AGREEMENT' });
      state = conversationReducer(state, { type: 'CONSENT_BORROWER' });
      state = conversationReducer(state, { type: 'CONSENT_LENDER' });
      state = conversationReducer(state, { type: 'PROCEED_FROM_CONSENT' });
      state = conversationReducer(state, {
        type: 'SUBMIT_PARTIES',
        lenderName: 'Test Lender',
        borrowerName: 'Test Borrower',
      });
      state = conversationReducer(state, { type: 'SKIP_COLLECT' });
      expect(state.clarifyField).toBe('principal');

      state = conversationReducer(state, { type: 'SUBMIT_CLARIFY_TEXT', text: '10000' });
      expect(state.clarifyField).toBe('rate');
      state = conversationReducer(state, { type: 'SUBMIT_CLARIFY_TEXT', text: '2' });
      expect(state.clarifyField).toBe('ratePeriod');

      // Contradiction during clarify: propose 20000 principal while 10000 already set
      state = conversationReducer(state, { type: 'SUBMIT_CLARIFY_TEXT', text: '20000 rupees' });
      expect(state.pendingConflict?.field).toBe('principalPaise');
      state = conversationReducer(state, { type: 'RESOLVE_CONFLICT', choice: 'use_proposed' });
      expect(state.acceptedTerms.principalPaise).toBe(2000000);
      expect(state.pendingConflict).toBeUndefined();
    });
  });

  describe('Pass 5 Part A regression fixes (A1–A3)', () => {
    it('A1: resolves 0% -> positive rate conflict without retaining ratePeriod/method as none', () => {
      let state = createInitialState('en-IN');
      state = conversationReducer(state, { type: 'START_AGREEMENT' });
      state = conversationReducer(state, { type: 'CONSENT_BORROWER' });
      state = conversationReducer(state, { type: 'CONSENT_LENDER' });
      state = conversationReducer(state, { type: 'PROCEED_FROM_CONSENT' });
      state = conversationReducer(state, {
        type: 'SUBMIT_PARTIES',
        lenderName: 'Test Lender',
        borrowerName: 'Test Borrower',
      });

      // 1. Collect "1000 rupees at 0%"
      state = conversationReducer(state, {
        type: 'SUBMIT_COLLECT_UTTERANCE',
        text: '1000 rupees at 0%',
      });
      expect(state.step).toBe('CLARIFY');
      expect(state.clarifyField).toBe('durationMonths');
      expect(state.acceptedTerms.ratePeriod).toBe('none');
      expect(state.acceptedTerms.method).toBe('none');

      // 2. At duration clarification, enter "2% per month simple for 6 months"
      state = conversationReducer(state, {
        type: 'SUBMIT_CLARIFY_TEXT',
        text: '2% per month simple for 6 months',
      });
      expect(state.pendingConflict?.field).toBe('rateBps');
      expect(state.pendingConflict?.proposedValue).toBe(200);

      // 3. Choose use_proposed for conflicting rate
      state = conversationReducer(state, {
        type: 'RESOLVE_CONFLICT',
        choice: 'use_proposed',
      });
      expect(state.acceptedTerms.rateBps).toBe(200);
      expect(state.acceptedTerms.ratePeriod).toBeUndefined();
      expect(state.acceptedTerms.method).toBeUndefined();
      expect(state.step).toBe('CLARIFY');
      expect(state.clarifyField).toBe('ratePeriod');

      // 4. Complete missing fields explicitly
      state = conversationReducer(state, {
        type: 'SUBMIT_CLARIFY_STRUCTURED',
        field: 'ratePeriod',
        value: 'month',
      });
      expect(state.clarifyField).toBe('method');

      state = conversationReducer(state, {
        type: 'SUBMIT_CLARIFY_STRUCTURED',
        field: 'method',
        value: 'simple',
      });
      expect(state.clarifyField).toBe('durationMonths');

      state = conversationReducer(state, {
        type: 'SUBMIT_CLARIFY_STRUCTURED',
        field: 'durationMonths',
        value: 6,
      });
      expect(state.step).toBe('DISBURSEMENT');

      // 5. Submit disbursement -> REVIEW without FinanceValidationError crash
      state = conversationReducer(state, {
        type: 'SUBMIT_DISBURSEMENT',
        status: 'received_in_full',
      });
      expect(state.step).toBe('REVIEW');
      expect(state.reviewSnapshot?.computed.totalPaise).toBe(112000);
    });

    it('A1: guards RESOLVE_CONFLICT against invalid steps', () => {
      const state = createInitialState('en-IN');
      const next = conversationReducer(state, {
        type: 'RESOLVE_CONFLICT',
        choice: 'keep_existing',
      });
      expect(next.lastError).toBeDefined();
      expect(next.step).toBe('HOME');
    });

    it('A2 & A3: rejects tampered/mismatched SEALING_SUCCEEDED and keeps reviewSnapshot.revision synced on RETURN_TO_REVIEW_FROM_REJECTED', () => {
      let state = createInitialState('en-IN');
      state = conversationReducer(state, { type: 'START_AGREEMENT', mode: 'live' });
      state = conversationReducer(state, { type: 'CONSENT_BORROWER' });
      state = conversationReducer(state, { type: 'CONSENT_LENDER' });
      state = conversationReducer(state, { type: 'PROCEED_FROM_CONSENT' });
      state = conversationReducer(state, {
        type: 'SUBMIT_PARTIES',
        lenderName: 'Test Lender',
        borrowerName: 'Test Borrower',
      });
      state = conversationReducer(state, {
        type: 'SUBMIT_COLLECT_UTTERANCE',
        text: '10000 rupees 2% per month 6 months simple',
      });
      state = conversationReducer(state, {
        type: 'SUBMIT_DISBURSEMENT',
        status: 'received_in_full',
      });
      const rev1 = state.reviewRevision;
      state = conversationReducer(state, { type: 'PROCEED_TO_BORROWER_HANDOFF', revision: rev1 });
      state = conversationReducer(state, { type: 'CONFIRM_BORROWER_HANDOFF', revision: rev1 });
      state = conversationReducer(state, { type: 'SUBMIT_COMPREHENSION', answerPaise: 1120000, revision: rev1 });
      state = conversationReducer(state, {
        type: 'SUBMIT_BORROWER_CONFIRMATION',
        decision: 'tap_reject',
        at: '2026-11-29T12:00:00Z',
        via: 'tap',
        revision: rev1,
      });
      expect(state.step).toBe('REJECTED');

      // A3: RETURN_TO_REVIEW_FROM_REJECTED syncs reviewSnapshot.revision
      state = conversationReducer(state, { type: 'RETURN_TO_REVIEW_FROM_REJECTED' });
      expect(state.step).toBe('REVIEW');
      expect(state.reviewSnapshot?.revision).toBe(state.reviewRevision);

      const rev2 = state.reviewRevision;
      state = conversationReducer(state, { type: 'PROCEED_TO_BORROWER_HANDOFF', revision: rev2 });
      state = conversationReducer(state, { type: 'CONFIRM_BORROWER_HANDOFF', revision: rev2 });
      state = conversationReducer(state, { type: 'SUBMIT_COMPREHENSION', answerPaise: 1120000, revision: rev2 });
      state = conversationReducer(state, {
        type: 'SUBMIT_BORROWER_CONFIRMATION',
        decision: 'tap_agree',
        at: '2026-11-29T12:01:00Z',
        via: 'tap',
        revision: rev2,
      });
      state = conversationReducer(state, { type: 'CONFIRM_LENDER_HANDOFF', revision: rev2 });
      state = conversationReducer(state, {
        type: 'SUBMIT_LENDER_CONFIRMATION',
        decision: 'tap_agree',
        at: '2026-11-29T12:02:00Z',
        via: 'tap',
        revision: rev2,
      });

      const agreementId = '11111111-1111-4111-8111-111111111111';
      state = conversationReducer(state, {
        type: 'BEGIN_SEALING',
        revision: rev2,
        agreementId,
      });
      expect(state.step).toBe('SEALING');

      // Seal valid package first
      const sealed = sealReviewedAgreement(state, agreementId, '2026-11-29T12:03:00Z');
      expect(sealed.ok).toBe(true);
      if (!sealed.ok) return;

      // A2: Tampered package rejected by SEALING_SUCCEEDED
      const tampered = structuredClone(sealed.pkg);
      tampered.record.terms.principalPaise = 9999900;
      const afterTamper = conversationReducer(state, {
        type: 'SEALING_SUCCEEDED',
        pkg: tampered,
        revision: rev2,
      });
      expect(afterTamper.step).toBe('SEALING');
      expect(afterTamper.lastError).toBeDefined();

      // A2: Stale attempt rejected
      const afterStaleAttempt = conversationReducer(state, {
        type: 'SEALING_SUCCEEDED',
        pkg: sealed.pkg,
        revision: rev2,
        attempt: (state.sealingAttempt ?? 1) + 99,
      });
      expect(afterStaleAttempt.step).toBe('SEALING');
      expect(afterStaleAttempt.lastError).toContain('Stale sealing attempt');

      // A2: Valid package accepted
      const afterValid = conversationReducer(state, {
        type: 'SEALING_SUCCEEDED',
        pkg: sealed.pkg,
        revision: rev2,
        attempt: state.sealingAttempt,
      });
      expect(afterValid.step).toBe('SEALED');
      expect(afterValid.sealedPackage?.record.agreementId).toBe(agreementId);

      // A2: Idempotent for same agreementId, rejected for different agreementId
      const idempotent = conversationReducer(afterValid, {
        type: 'SEALING_SUCCEEDED',
        pkg: sealed.pkg,
        revision: rev2,
      });
      expect(idempotent).toBe(afterValid);

      const diffIdPkg = structuredClone(sealed.pkg);
      diffIdPkg.record.agreementId = '22222222-2222-4222-8222-222222222222';
      const rejectedDiffId = conversationReducer(afterValid, {
        type: 'SEALING_SUCCEEDED',
        pkg: diffIdPkg,
        revision: rev2,
      });
      expect(rejectedDiffId.lastError).toContain('different package');

      // A2: Rejects mode, agreementId, and confirmation mismatches on SEALING state
      const stateDemoMode = { ...state, mode: 'demo' as const };
      expect(
        conversationReducer(stateDemoMode, {
          type: 'SEALING_SUCCEEDED',
          pkg: sealed.pkg,
          revision: rev2,
        }).lastError
      ).toContain('mode');

      const stateDiffId = {
        ...state,
        activeAgreementId: '33333333-3333-4333-8333-333333333333',
      };
      expect(
        conversationReducer(stateDiffId, {
          type: 'SEALING_SUCCEEDED',
          pkg: sealed.pkg,
          revision: rev2,
        }).lastError
      ).toContain('agreementId');

      const stateDiffParty = {
        ...state,
        reviewSnapshot: {
          ...state.reviewSnapshot!,
          parties: { lender: { name: 'Other' }, borrower: { name: 'Test Borrower' } },
        },
      };
      expect(
        conversationReducer(stateDiffParty, {
          type: 'SEALING_SUCCEEDED',
          pkg: sealed.pkg,
          revision: rev2,
        }).lastError
      ).toContain('parties');

      const stateDiffConf = {
        ...state,
        confirmations: {
          ...state.confirmations,
          borrower: { ...state.confirmations.borrower!, via: 'voice' as const },
        },
      };
      expect(
        conversationReducer(stateDiffConf, {
          type: 'SEALING_SUCCEEDED',
          pkg: sealed.pkg,
          revision: rev2,
        }).lastError
      ).toContain('confirmations');
    });

    it('S14 & A1: handles START_RECOVERY_CONSENT routing and FinanceValidationError fallback safely', () => {
      // Recovery to REVIEW
      let state = createInitialState('en-IN');
      state = conversationReducer(state, {
        type: 'START_RECOVERY_CONSENT',
        parties: { lenderName: 'Ramesh', borrowerName: 'Suresh' },
        acceptedTerms: {
          principalPaise: 1000000,
          rateBps: 200,
          ratePeriod: 'month',
          method: 'simple',
          durationMonths: 6,
        },
        disbursementStatus: 'received_in_full',
        language: 'en-IN',
        inputMode: 'typed',
      });
      state = conversationReducer(state, { type: 'CONSENT_BORROWER' });
      state = conversationReducer(state, { type: 'CONSENT_LENDER' });
      state = conversationReducer(state, { type: 'PROCEED_FROM_CONSENT' });
      expect(state.step).toBe('REVIEW');
      expect(state.reviewSnapshot?.computed.totalPaise).toBe(1120000);

      // Corrupted draft with positive rate and 'none' period recovers safely to CLARIFY
      let badState = createInitialState('en-IN');
      badState = conversationReducer(badState, {
        type: 'START_RECOVERY_CONSENT',
        parties: { lenderName: 'Ramesh', borrowerName: 'Suresh' },
        acceptedTerms: {
          principalPaise: 1000000,
          rateBps: 200,
          ratePeriod: 'none',
          method: 'none',
          durationMonths: 6,
        },
        disbursementStatus: 'received_in_full',
        language: 'en-IN',
        inputMode: 'typed',
      });
      badState = conversationReducer(badState, { type: 'CONSENT_BORROWER' });
      badState = conversationReducer(badState, { type: 'CONSENT_LENDER' });
      badState = conversationReducer(badState, { type: 'PROCEED_FROM_CONSENT' });
      expect(badState.step).toBe('CLARIFY');
      expect(badState.clarifyField).toBe('ratePeriod');

      // Sealing guard coverage
      expect(sealReviewedAgreement(state, '11111111-1111-4111-8111-111111111111', '2026-11-29T12:00:00Z').ok).toBe(false);
      const fakeSealing = { ...state, step: 'SEALING' as const };
      expect(sealReviewedAgreement(fakeSealing, '11111111-1111-4111-8111-111111111111', '2026-11-29T12:00:00Z').ok).toBe(false);

      // Overflow in SUBMIT_DISBURSEMENT and SET_LANGUAGE, plus REJECT_PARTIAL_DISBURSEMENT, SEALING_FAILED, CANCEL_AGREEMENT, RESET_TO_HOME
      let ov = createInitialState('en-IN');
      ov = conversationReducer(ov, { type: 'START_AGREEMENT' });
      ov = conversationReducer(ov, { type: 'CONSENT_BORROWER' });
      ov = conversationReducer(ov, { type: 'CONSENT_LENDER' });
      ov = conversationReducer(ov, { type: 'PROCEED_FROM_CONSENT' });
      ov = conversationReducer(ov, { type: 'SUBMIT_PARTIES', lenderName: 'Ramesh', borrowerName: 'Suresh' });
      ov = conversationReducer(ov, { type: 'SKIP_COLLECT' });
      ov = conversationReducer(ov, { type: 'SUBMIT_CLARIFY_STRUCTURED', field: 'principal', value: 1000000000 });
      ov = conversationReducer(ov, { type: 'SUBMIT_CLARIFY_STRUCTURED', field: 'rate', value: 10000 });
      ov = conversationReducer(ov, { type: 'SUBMIT_CLARIFY_STRUCTURED', field: 'ratePeriod', value: 'month' });
      ov = conversationReducer(ov, { type: 'SUBMIT_CLARIFY_STRUCTURED', field: 'method', value: 'compound_monthly' });
      ov = conversationReducer(ov, { type: 'SUBMIT_CLARIFY_STRUCTURED', field: 'durationMonths', value: 120 });
      ov = conversationReducer(ov, { type: 'REJECT_PARTIAL_DISBURSEMENT' });
      expect(ov.lastError).toContain('Partial disbursement');
      ov = conversationReducer(ov, { type: 'SUBMIT_DISBURSEMENT', status: 'received_in_full' });
      expect(ov.overflowError).toBe(true);
      ov = conversationReducer(ov, { type: 'SET_LANGUAGE', language: 'hi-IN' });
      expect(ov.overflowError).toBe(true);
      ov = conversationReducer(ov, { type: 'CANCEL_AGREEMENT' });
      expect(ov.step).toBe('CANCELLED');
      ov = conversationReducer(ov, { type: 'RESET_TO_HOME' });
      expect(ov.step).toBe('HOME');

      // Name validation error paths and SEALING_FAILED recovery
      expect(normalizeAndValidateName('').valid).toBe(false);
      expect(normalizeAndValidateName('a'.repeat(45)).valid).toBe(false);
      expect(normalizeAndValidateName('\uD800').valid).toBe(false);

      let sf = createInitialState('en-IN');
      sf = conversationReducer(sf, { type: 'START_AGREEMENT' });
      sf = conversationReducer(sf, { type: 'CONSENT_BORROWER' });
      sf = conversationReducer(sf, { type: 'CONSENT_LENDER' });
      sf = conversationReducer(sf, { type: 'PROCEED_FROM_CONSENT' });
      sf = conversationReducer(sf, { type: 'SUBMIT_PARTIES', lenderName: 'Ramesh', borrowerName: 'Suresh' });
      sf = conversationReducer(sf, { type: 'SUBMIT_COLLECT_UTTERANCE', text: '10000 rupees 2% per month 6 months simple' });
      sf = conversationReducer(sf, { type: 'SUBMIT_DISBURSEMENT', status: 'received_in_full' });
      const r = sf.reviewRevision;
      sf = conversationReducer(sf, { type: 'PROCEED_TO_BORROWER_HANDOFF', revision: r });
      sf = conversationReducer(sf, { type: 'CONFIRM_BORROWER_HANDOFF', revision: r });
      sf = conversationReducer(sf, { type: 'SKIP_COMPREHENSION', revision: r });
      sf = conversationReducer(sf, { type: 'SUBMIT_BORROWER_CONFIRMATION', decision: 'tap_agree', at: '2026-11-29T12:00:00Z', via: 'tap', revision: r });
      sf = conversationReducer(sf, { type: 'CONFIRM_LENDER_HANDOFF', revision: r });
      sf = conversationReducer(sf, { type: 'SUBMIT_LENDER_CONFIRMATION', decision: 'tap_agree', at: '2026-11-29T12:01:00Z', via: 'tap', revision: r });
      sf = conversationReducer(sf, { type: 'BEGIN_SEALING', revision: r });
      sf = conversationReducer(sf, { type: 'SEALING_FAILED', error: 'Test failure', revision: r });
      expect(sf.step).toBe('CONFIRM_LENDER');
      expect(sf.sealingError).toBe('Test failure');

      // Utterance confirmations (unclear, reject), comprehension wrong-answer explanation, and EDIT_FROM_REVIEW
      let cu = createInitialState('en-IN');
      cu = conversationReducer(cu, { type: 'START_AGREEMENT' });
      cu = conversationReducer(cu, { type: 'CONSENT_BORROWER' });
      cu = conversationReducer(cu, { type: 'CONSENT_LENDER' });
      cu = conversationReducer(cu, { type: 'PROCEED_FROM_CONSENT' });
      cu = conversationReducer(cu, { type: 'SUBMIT_PARTIES', lenderName: 'Ramesh', borrowerName: 'Suresh' });
      cu = conversationReducer(cu, { type: 'SUBMIT_COLLECT_UTTERANCE', text: '10000 rupees 2% per month 6 months simple' });
      cu = conversationReducer(cu, { type: 'SUBMIT_DISBURSEMENT', status: 'received_in_full' });
      cu = conversationReducer(cu, { type: 'EDIT_FROM_REVIEW', target: 'parties', parties: { lenderName: 'Amit', borrowerName: 'Sumit' } });
      cu = conversationReducer(cu, { type: 'EDIT_FROM_REVIEW', target: 'disbursement', value: 'not_yet_received' });
      const cr = cu.reviewRevision;
      cu = conversationReducer(cu, { type: 'PROCEED_TO_BORROWER_HANDOFF', revision: cr });
      cu = conversationReducer(cu, { type: 'CONFIRM_BORROWER_HANDOFF', revision: cr });
      cu = conversationReducer(cu, { type: 'SUBMIT_COMPREHENSION', answerPaise: 999900, revision: cr });
      expect(cu.comprehension.attempts).toBe(1);
      cu = conversationReducer(cu, { type: 'SUBMIT_COMPREHENSION', answerPaise: 999900, revision: cr });
      cu = conversationReducer(cu, { type: 'SUBMIT_COMPREHENSION', answerPaise: 999900, revision: cr });
      expect(cu.comprehension.result).toBe('incorrect_after_explanation');
      expect(cu.step).toBe('CONFIRM_BORROWER');
      cu = conversationReducer(cu, { type: 'SUBMIT_BORROWER_CONFIRMATION', decision: 'utterance', text: 'maybe', at: '2026-11-29T12:00:00Z', via: 'voice', revision: cr });
      expect(cu.confirmations.borrowerUnclearAttempts).toBe(1);
      cu = conversationReducer(cu, { type: 'SUBMIT_BORROWER_CONFIRMATION', decision: 'utterance', text: 'haan', at: '2026-11-29T12:01:00Z', via: 'voice', revision: cr });
      expect(cu.step).toBe('HANDOFF_LENDER');
      cu = conversationReducer(cu, { type: 'CONFIRM_LENDER_HANDOFF', revision: cr });
      cu = conversationReducer(cu, { type: 'SUBMIT_LENDER_CONFIRMATION', decision: 'utterance', text: 'maybe', at: '2026-11-29T12:02:00Z', via: 'voice', revision: cr });
      expect(cu.confirmations.lenderUnclearAttempts).toBe(1);
      cu = conversationReducer(cu, { type: 'SUBMIT_LENDER_CONFIRMATION', decision: 'utterance', text: 'nahi', at: '2026-11-29T12:03:00Z', via: 'voice', revision: cr });
      expect(cu.step).toBe('REJECTED');
      expect(cu.rejectionSource).toBe('lender');

      // Recovery with incomplete terms routes to CLARIFY, and empty clarify text increments attempts
      let rec = createInitialState('en-IN');
      rec = conversationReducer(rec, {
        type: 'START_RECOVERY_CONSENT',
        parties: { lenderName: 'Ramesh', borrowerName: 'Suresh' },
        acceptedTerms: { principalPaise: 1000000 },
        language: 'en-IN',
        inputMode: 'typed',
      });
      rec = conversationReducer(rec, { type: 'CONSENT_BORROWER' });
      rec = conversationReducer(rec, { type: 'CONSENT_LENDER' });
      rec = conversationReducer(rec, { type: 'PROCEED_FROM_CONSENT' });
      expect(rec.step).toBe('CLARIFY');
      rec = conversationReducer(rec, { type: 'SUBMIT_CLARIFY_TEXT', text: 'hello world' });
      expect(rec.clarifyAttempts.rate).toBe(1);
    });
  });
});
