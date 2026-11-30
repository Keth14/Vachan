import { describe, expect, it } from 'vitest';
import { calculateFinance } from '../../src/engines/finance/finance';
import { createEmptyUnderstanding, processConversationSegment, getNextClarificationQuestion, resolveUnderstandingConflict } from '../../src/engines/conversation/understanding';
import { createInitialState, conversationReducer } from '../../src/engines/conversation/reducer';
import { sealReviewedAgreement } from '../../src/engines/conversation/sealing';
import { verifyPackage } from '../../src/engines/trust/verify';
import { readRepayment } from '../../src/engines/conversation/repayment';
import { repaymentDuration } from '../../src/engines/conversation/formatting';
import { buildSpokenAgreementSummary } from '../../src/engines/conversation/understanding';
import { AgreementRecordSchema } from '../../src/engines/trust/schema';
import { DraftSchema } from '../../src/engines/draft/draft';
import fixtures from '../fixtures/crypto-fixtures.json';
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

describe('Fixed repayment safety boundaries', () => {
  it('does not convert a recurring extra charge or an unresolved extra amount into a fixed total', () => {
    expect(readRepayment('extra 500 every month', true, 200000).error).toBeTruthy();
    expect(readRepayment('extra 500', true).error).toBeTruthy();
    expect(readRepayment('return 1900', true, 200000).error).toBeTruthy();
    expect(readRepayment('2 percent', true, 200000).total).toBeUndefined();
  });
  it('rejects invalid money values and incompatible percentage terms', () => {
    const terms = { principalPaise: 200000, rateBps: 0, ratePeriod: 'none', method: 'none', durationMonths: 6 } as const;
    for (const fixedRepaymentPaise of [199999, 220000.5, Infinity, NaN, Number.MAX_SAFE_INTEGER + 1]) {
      expect(() => calculateFinance({ ...terms, fixedRepaymentPaise })).toThrow();
    }
    expect(() => calculateFinance({ ...terms, fixedRepaymentPaise: 220000, rateBps: 200, ratePeriod: 'month', method: 'simple' })).toThrow();
  });
  it('requires explicit resolution of changed totals and switches between fixed and percentage arrangements', () => {
    let u = processConversationSegment(createEmptyUnderstanding(), '2000', 'principal');
    u = processConversationSegment(u, '2200', 'rate');
    const changed = processConversationSegment(u, 'return 2500', 'rate');
    expect(changed.pendingConflict?.field).toBe('fixedRepaymentPaise');
    expect(changed.terms.fixedRepaymentPaise).toBe(220000);
    expect(resolveUnderstandingConflict(changed, 'use_proposed').terms.fixedRepaymentPaise).toBe(250000);
    const percentage = processConversationSegment(u, '2 percent per month simple interest', 'rate');
    expect(percentage.repaymentUnresolved).toBe(true);
    const resolved = processConversationSegment(percentage, '2 percent per month simple interest', 'rate');
    expect(resolved.terms.fixedRepaymentPaise).toBeUndefined();
    expect(resolved.terms.rateBps).toBe(200);
    expect(resolved.terms.ratePeriod).toBe('month');
    expect(resolved.terms.method).toBe('simple');
  });
  it('enforces version and money invariants in agreement and draft schemas', () => {
    const golden = structuredClone(fixtures.goldenPackage.record);
    const terms = { ...golden.terms, principalPaise: 200000, fixedRepaymentPaise: 220000, rateBps: 0, ratePeriod: 'none', method: 'none' };
    const record = { ...golden, schema: 'vachan.agreement/0.2', terms };
    expect(AgreementRecordSchema.safeParse(record).success).toBe(true);
    expect(AgreementRecordSchema.safeParse({ ...record, schema: 'vachan.agreement/0.1' }).success).toBe(false);
    expect(AgreementRecordSchema.safeParse({ ...record, terms: { ...terms, fixedRepaymentPaise: 190000 } }).success).toBe(false);
    const draft = { schema: 'vachan.draft.v1', savedAtMs: 1000, step: 'REVIEW', language: 'en-IN', inputMode: 'voice', mode: 'live', parties, disbursementStatus: 'received_in_full', acceptedTerms: { principalPaise: 200000, fixedRepaymentPaise: 220000, rateBps: 0, ratePeriod: 'none', method: 'none', durationMonths: 6 } };
    expect(DraftSchema.safeParse(draft).success).toBe(true);
    expect(DraftSchema.safeParse({ ...draft, acceptedTerms: { ...draft.acceptedTerms, fixedRepaymentPaise: 190000 } }).success).toBe(false);
  });
});

describe('Exact day-based fixed repayments (version 0.3)',()=>{
  const terms={principalPaise:250000,fixedRepaymentPaise:300000,rateBps:0,ratePeriod:'none',method:'none',durationMonths:0,durationDays:7} as const;
  it('computes and seals a seven-day loan without treating it as a month',()=>{
    expect(calculateFinance(terms).totalPaise).toBe(300000);
    expect(calculateFinance(terms).interestPaise).toBe(50000);
    let state=createInitialState('en-IN','live');
    const dispatch=(action:ConversationAction)=>{state=conversationReducer(state,action);};
    dispatch({type:'START_RECOVERY_CONSENT',parties,acceptedTerms:terms,disbursementStatus:'received_in_full',language:'en-IN',inputMode:'voice'});
    dispatch({type:'CONSENT_BORROWER'});dispatch({type:'CONSENT_LENDER'});dispatch({type:'PROCEED_FROM_CONSENT',inputMode:'voice'});
    expect(state.step).toBe('REVIEW');
    expect(state.reviewSnapshot?.terms.durationDays).toBe(7);
    const revision=state.reviewRevision;
    dispatch({type:'PROCEED_TO_BORROWER_HANDOFF',revision});dispatch({type:'CONFIRM_BORROWER_HANDOFF',revision});
    dispatch({type:'SUBMIT_COMPREHENSION',revision,answerPaise:300000});
    dispatch({type:'SUBMIT_BORROWER_CONFIRMATION',revision,decision:'utterance',text:'yes',via:'voice',at});
    dispatch({type:'CONFIRM_LENDER_HANDOFF',revision});dispatch({type:'SUBMIT_LENDER_CONFIRMATION',revision,decision:'utterance',text:'yes',via:'voice',at});
    dispatch({type:'BEGIN_SEALING',revision,agreementId:id});
    const result=sealReviewedAgreement(state,id,at);
    if(!result.ok)throw new Error(result.error);
    expect(result.pkg.record.schema).toBe('vachan.agreement/0.3');
    expect(result.pkg.record.terms.durationDays).toBe(7);
    expect(verifyPackage(JSON.stringify(result.pkg)).valid).toBe(true);
    const copy=structuredClone(result.pkg);copy.record.terms.durationDays=8;
    expect(verifyPackage(JSON.stringify(copy)).valid).toBe(false);
    expect(AgreementRecordSchema.safeParse({...result.pkg.record,schema:'vachan.agreement/0.2'}).success).toBe(false);
    expect(repaymentDuration(0,7,'en')).toBe('7 days');
    expect(repaymentDuration(0,7,'hi')).toBe('7 दिन');
    expect(buildSpokenAgreementSummary({...terms,lang:'en',lenderName:'Ram',borrowerName:'Krishna',totalPaise:300000,disbursementStatus:'received_in_full'})).toContain('after 7 days');
  });
  it('rejects fractional, negative, mixed-unit and rate-based day terms',()=>{
    for(const durationDays of [0,1.5,-1,3651])expect(()=>calculateFinance({...terms,durationDays})).toThrow();
    expect(()=>calculateFinance({...terms,durationMonths:1})).toThrow();
    expect(()=>calculateFinance({...terms,durationDays:undefined})).toThrow();
    expect(()=>calculateFinance({...terms,rateBps:200,ratePeriod:'month',method:'simple'})).toThrow();
  });
});
