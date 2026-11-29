import { describe, expect, it } from 'vitest';
import { calculateFinance } from '../../src/engines/finance/finance';
import { createEmptyUnderstanding, processConversationSegment, getNextClarificationQuestion } from '../../src/engines/conversation/understanding';
import { createInitialState, conversationReducer } from '../../src/engines/conversation/reducer';
import { sealReviewedAgreement } from '../../src/engines/conversation/sealing';
import { verifyPackage } from '../../src/engines/trust/verify';
import type { ConversationAction } from '../../src/engines/conversation/types';

const parties = { lenderName: 'Ram', borrowerName: 'Krishna' };
const at = '2026-11-29T14:00:00.000Z';
const id = '12345678-1234-4234-8234-123456789abc';

describe('Fixed repayment is money, not a percentage', () => {
  it('reads the spoken Hindi amount and extra rupees', () => {
    let u = processConversationSegment(createEmptyUnderstanding(), 'do hajar', 'principal');
    u = processConversationSegment(u, 'extra 500', 'rate');
    expect(u.terms.principalPaise).toBe(200000);
    expect(u.terms.fixedRepaymentPaise).toBe(250000);
  });

  it('extracts the principal and repayment from one ordinary statement', () => {
    const u = processConversationSegment(createEmptyUnderstanding(), 'I gave you 2,000, you give me back 2,200');
    expect(u.terms.principalPaise).toBe(200000);
    expect(u.terms.fixedRepaymentPaise).toBe(220000);
  });

  it('clarifies alternatives instead of choosing a total', () => {
    let u = processConversationSegment(createEmptyUnderstanding(), '2000', 'principal');
    u = processConversationSegment(u, 'return 2500 or 3000', 'rate');
    expect(u.terms.fixedRepaymentPaise).toBeUndefined();
    expect(u.repaymentUnresolved).toBe(true);
  });

  it('calculates, signs and independently verifies a versioned fixed agreement', () => {
    let u = processConversationSegment(createEmptyUnderstanding(), 'Ram is lending the money and Krishna is borrowing the money');
    for (const text of ['I gave you 2,000, you give me back 2,200', '6 months', "I've received the money"]) u = processConversationSegment(u, text);
    expect(getNextClarificationQuestion(u, 'en')).toBeNull();
    let state = createInitialState('en-IN', 'live');
    const dispatch = (action: ConversationAction) => { state = conversationReducer(state, action); };
    dispatch({type:'START_RECOVERY_CONSENT', parties, acceptedTerms:u.terms, disbursementStatus:'received_in_full',language:'en-IN',inputMode:'voice'});
    dispatch({type:'CONSENT_BORROWER'}); dispatch({type:'CONSENT_LENDER'}); dispatch({type:'PROCEED_FROM_CONSENT',inputMode:'voice'});
    expect(state.step).toBe('REVIEW');
    expect(calculateFinance(state.reviewSnapshot!.terms).totalPaise).toBe(220000);
    const revision = state.reviewRevision;
    dispatch({type:'PROCEED_TO_BORROWER_HANDOFF',revision}); dispatch({type:'CONFIRM_BORROWER_HANDOFF',revision});
    dispatch({type:'SUBMIT_COMPREHENSION',revision,answerPaise:220000});
    dispatch({type:'SUBMIT_BORROWER_CONFIRMATION',revision,decision:'utterance',text:'yes',via:'voice',at});
    dispatch({type:'CONFIRM_LENDER_HANDOFF',revision});
    dispatch({type:'SUBMIT_LENDER_CONFIRMATION',revision,decision:'utterance',text:'yes',via:'voice',at});
    dispatch({type:'BEGIN_SEALING',revision,agreementId:id});
    const result = sealReviewedAgreement(state,id,at);
    expect(result.ok).toBe(true);
    if (!result.ok) throw new Error(result.error);
    expect(result.pkg.record.schema).toBe('vachan.agreement/0.2');
    expect(result.pkg.record.computed.interestPaise).toBe(20000);
    expect(verifyPackage(JSON.stringify(result.pkg)).valid).toBe(true);
    const copy = structuredClone(result.pkg); copy.record.terms.fixedRepaymentPaise! += 100;
    expect(verifyPackage(JSON.stringify(copy)).valid).toBe(false);
  });
});
