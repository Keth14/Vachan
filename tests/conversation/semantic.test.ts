import { afterEach, describe, expect, it, vi } from 'vitest';
import { decodeProposal, getInterpreterMode, interpretDiscussion, applyDirectAnswer, retainClarifiedFacts, tryPlainFixedExchange, proposeFixedAmounts, proposeUncertainFixedExchange, hasForeignCurrency, type DiscussionTurn } from '../../src/engines/conversation/semantic';
import { getNextClarificationQuestion } from '../../src/engines/conversation/understanding';
import { calculateFinance } from '../../src/engines/finance/finance';

const turns: DiscussionTurn[] = [
  { text: 'Arun bhai, two thousand is enough for my seeds.' },
  { text: 'Theek hai Ravi, take it now.' },
  { text: 'After six months, I will give you two hundred more.' },
  { text: 'Yes, I got the full amount.', question: 'Did you get all the money?' },
];
const f = (value: string, quote: string) => ({ value, quote });
const raw = { lender: f('Arun', 'Arun bhai'), borrower: f('Ravi', 'Ravi'), principalRupees: f('2000', 'two thousand'), extraRupees: f('200', 'two hundred more'), months: f('6', 'six months'), receipt: f('received_in_full', 'Yes, I got the full amount.') };
afterEach(() => vi.unstubAllGlobals());
describe('Model interpretation is provisional, contextual, and validated', () => {
  it('accepts evidence from across speakers and turns without inventing a percentage', () => {
    const u = decodeProposal(raw, turns);
    expect(u.parties.lenderName).toBe('Arun');
    expect(u.parties.borrowerName).toBe('Ravi');
    expect(getNextClarificationQuestion(u, 'en')).toBeNull();
    expect(calculateFinance(u.terms as Parameters<typeof calculateFinance>[0]).totalPaise).toBe(220000);
    expect(u.segments).toEqual(turns.map(t => t.text));
  });
  it('does not accept quotes from assistant questions, forged quotes or unexpected fields', () => {
    expect(() => decodeProposal({ ...raw, principalRupees: f('9000', 'nine thousand') }, turns)).toThrow();
    expect(() => decodeProposal({ ...raw, receipt: f('received_in_full', 'Did you get all the money?') }, turns)).toThrow();
    expect(() => decodeProposal({ ...raw, confirmed: true }, turns)).toThrow();
  });
  it('rejects invalid values, duplicate roles, conflicting repayment types and fractional durations', () => {
    expect(() => decodeProposal({ ...raw, principalRupees: f('2e3', 'two thousand') }, turns)).toThrow();
    expect(decodeProposal({ ...raw, borrower: f('Arun', 'Arun bhai') }, turns).parties.roleConflict).toBe(true);
    expect(decodeProposal({ ...raw, totalRupees: f('500', 'two hundred more') }, turns).repaymentUnresolved).toBe(true);
    expect(decodeProposal({ ...raw, percent: f('2', 'two hundred more') }, turns).repaymentUnresolved).toBe(true);
    expect(decodeProposal({ ...raw, months: f('0.5', 'six months') }, turns).terms.durationMonths).toBeUndefined();
    expect(decodeProposal({ ...raw, lender: null, borrower: null }, turns).parties).toEqual({ lenderName: undefined, borrowerName: undefined });
  });
  it('supports explicitly stated percentage and no-interest terms only', () => {
    const t = [...turns, {text: '2 percent each month on the original amount only'}, {text:'no interest'}];
    const u = decodeProposal({ ...raw, extraRupees: null, percent:f('2','2 percent'), period:f('month','each month'), method:f('simple','original amount only') }, t);
    expect(u.terms).toMatchObject({ rateBps:200,ratePeriod:'month',method:'simple' });
    expect(u.terms.fixedRepaymentPaise).toBeUndefined();
    expect(decodeProposal({ ...raw, extraRupees:null, percent:f('0','no interest') },t).terms).toMatchObject({rateBps:0,ratePeriod:'none',method:'none'});
  });
  it('preserves unsupported conditions as a blocker and does not auto-complete', () => {
    const t = [...turns, { text: 'I will repay every week in instalments.' }];
    expect(decodeProposal({ ...raw, issue:f('Instalments are not supported. What is the single final repayment?', 'every week in instalments') }, t).semanticIssue).toContain('Instalments');
  });
  it('discovers configuration, forwards whole discussion and rejects failed service calls', async () => {
    const fetcher = vi.fn().mockResolvedValueOnce({ok:true,json:async()=>({mode:'remote'})}).mockResolvedValueOnce({ok:true,json:async()=>raw}).mockResolvedValueOnce({ok:false}).mockRejectedValueOnce(new Error('offline'));
    vi.stubGlobal('fetch', fetcher);
    expect(await getInterpreterMode()).toBe('remote');
    const signal = new AbortController().signal;
    expect((await interpretDiscussion(turns,'en',signal)).terms.fixedRepaymentPaise).toBe(220000);
    expect(JSON.parse(fetcher.mock.calls[1][1].body)).toEqual({turns,language:'en'});
    await expect(interpretDiscussion(turns,'en',signal)).rejects.toThrow();
    expect(await getInterpreterMode()).toBe('basic');
  });
});

describe('Fast explicit clarification answers',()=>{
  it('fills only missing terms and does not reinterpret monetary answers as rates',()=>{
    let u = {segments:[],parties:{},terms:{}};
    const first = applyDirectAnswer(u,'parties','Ram')!;
    expect(first.parties.lenderName).toBe('Ram');
    const second = applyDirectAnswer(first,'parties_borrower','Krishna')!;
    expect(second.parties.borrowerName).toBe('Krishna');
    const amount = applyDirectAnswer(second,'principal','do hajar')!;
    expect(amount.terms.principalPaise).toBe(200000);
    const repayment = applyDirectAnswer(amount,'rate','2200')!;
    expect(repayment.terms.fixedRepaymentPaise).toBe(220000);
    expect(repayment.terms.rateBps).toBe(0);
    const duration = applyDirectAnswer(repayment,'durationMonths','six months')!;
    expect(duration.terms.durationMonths).toBe(6);
    expect(applyDirectAnswer(duration,'disbursement','received')?.disbursementStatus).toBe('received_in_full');
    expect(applyDirectAnswer(duration,'disbursement','not yet')?.disbursementStatus).toBe('not_yet_received');
    expect(applyDirectAnswer(duration,'disbursement','yes')?.disbursementStatus).toBe('received_in_full');
    expect(applyDirectAnswer(duration,'disbursement','maybe')).toBeNull();
    expect(applyDirectAnswer(duration,'principal','3000')).toBeNull();
    expect(applyDirectAnswer(first,'parties_borrower','Ram')).toBeNull();
    expect(applyDirectAnswer(first,'parties_borrower','I do not know')).toBeNull();
    expect(applyDirectAnswer(amount,'rate','1900')).toBeNull();
    expect(applyDirectAnswer(amount,'rate','2 percent')).toBeNull();
    expect(applyDirectAnswer({...amount,semanticIssue:'instalments?'},'rate','2200')).toBeNull();
  });
});

describe('Receipt uses unambiguous question context',()=>{
  it('accepts an explicit receipt answer even when a local model emits yes instead of its canonical enum',()=>{
    const q=[...turns.slice(0,-1),{question:'Has Ravi received the money in full?',text:'Yes, all of it.'}];
    expect(decodeProposal({...raw,receipt:f('yes','Yes, all of it.')},q).disbursementStatus).toBe('received_in_full');
    expect(decodeProposal({...raw,receipt:f('not_yet_received','Yes, all of it.')},q).disbursementStatus).toBeUndefined();
    expect(decodeProposal({...raw,receipt:null},q).disbursementStatus).toBe('received_in_full');
    const ambiguous=[...turns.slice(0,-1),{question:'Has Ravi received the money in full, or not yet?',text:'yes'}];
    expect(decodeProposal({...raw,receipt:null},ambiguous).disbursementStatus).toBeUndefined();
  });
});

it('recognizes Hindi explicit receipt questions, and never invents a participant name',()=>{
  const hi=[{text:'राम कृष्ण को दो हजार रुपये दे रहा है।'},{question:'क्या कृष्ण को पूरा पैसा मिल चुका है?',text:'हाँ, पूरा पैसा मिल गया।'}];
  const proposal={lender:f('राम','राम'),borrower:f('कृष्ण','कृष्ण'),principalRupees:f('2000','दो हजार'),receipt:f('हाँ','हाँ')};
  expect(decodeProposal(proposal,hi).disbursementStatus).toBe('received_in_full');
  expect(decodeProposal({...proposal,lender:f('रवि','राम')},hi).parties.lenderName).toBeUndefined();
  expect(decodeProposal({...proposal,receipt:null},[{...hi[0]},{question:'क्या कृष्ण को पूरा पैसा मिल चुका है या अभी नहीं?',text:'हाँ'}]).disbursementStatus).toBeUndefined();
});

it('keeps names and duration while resolving an ambiguous repayment from real speech',()=>{
  const t=[{text:'Ram is ending Krishna 2,000 rupees. Krishna will return 2,200 rupees after six months. Krishna has received all the money. Both agree.'}];
  const q='Krishna will return 2,200 rupees after six months.';
  const u=decodeProposal({lender:f('Ram','Ram is ending Krishna 2,000 rupees.'),borrower:f('Krishna',q),principalRupees:null,totalRupees:f('2200',q),extraRupees:f('200',q),percent:f('10.0',q),period:f('6 months','after six months.'),method:f('simple','after six months.'),months:f('6','after six months.'),receipt:f('received_in_full','Krishna has received all the money.')},t);
  expect(u.repaymentUnresolved).toBe(true);
  expect(getNextClarificationQuestion(u,'en')?.target).toBe('principal');
  const withPrincipal=applyDirectAnswer(u,'principal','2000 rupees')!;
  expect(withPrincipal.terms.principalPaise).toBe(200000);
  expect(getNextClarificationQuestion(withPrincipal,'en')?.target).toBe('rate');
  const resolved=applyDirectAnswer(withPrincipal,'rate','2200 rupees')!;
  expect(resolved.repaymentUnresolved).toBe(false);
  expect(resolved.parties).toEqual({lenderName:'Ram',borrowerName:'Krishna'});
  expect(resolved.terms.durationMonths).toBe(6);
  expect(getNextClarificationQuestion(resolved,'en')).toBeNull();
  expect(calculateFinance(resolved.terms as Parameters<typeof calculateFinance>[0]).totalPaise).toBe(220000);
});

describe('Regression from the November 30 real-user recording',()=>{
  const discussion=[{text:"No, I will lend you 2,500 rupees and you return me back 3,000 Okay, I'll return back 3,000 in a week"}];
  it('recovers the explicit principal, repeated fixed repayment and exact week even when the model omitted them',()=>{
    let u=decodeProposal({},discussion);
    expect(u.terms).toMatchObject({principalPaise:250000,fixedRepaymentPaise:300000,rateBps:0,durationMonths:0,durationDays:7});
    expect(getNextClarificationQuestion(u,'en')?.target).toBe('parties');
    u=applyDirectAnswer(u,'parties','Philip')!;
    u=applyDirectAnswer(u,'parties_borrower','Kiran')!;
    expect(getNextClarificationQuestion(u,'en')?.target).toBe('disbursement');
    u=applyDirectAnswer(u,'disbursement','yes')!;
    expect(getNextClarificationQuestion(u,'en')).toBeNull();
    expect(calculateFinance(u.terms as Parameters<typeof calculateFinance>[0]).totalPaise).toBe(300000);
  });
  it('does not drop previously clarified names or financial terms when another extraction omits them',()=>{
    let u=decodeProposal({},discussion);
    u=applyDirectAnswer(u,'parties','Philip')!;
    u=applyDirectAnswer(u,'parties_borrower','Kiran')!;
    const after=retainClarifiedFacts(u,decodeProposal({},[{text:'2,500, what the fuck'}]));
    expect(after.parties).toMatchObject({lenderName:'Philip',borrowerName:'Kiran'});
    expect(after.terms).toEqual(u.terms);
    expect(getNextClarificationQuestion(after,'en')?.target).toBe('disbursement');
  });
  it('does not infer alternative or negated amounts',()=>{
    for(const text of ['I will lend you 2500 or 3500.','I will not lend you 2500.','If I lend you 2500, you return 3000.']){
      expect(decodeProposal({},[{text}]).terms.principalPaise).toBeUndefined();
    }
  });
  it('accepts exact days or weeks from direct duration answers, not approximate months',()=>{
    const u=decodeProposal({},[{text:'I will lend you 2500 and you will return 3000'}]);
    expect(applyDirectAnswer(u,'durationMonths','one week')?.terms.durationDays).toBe(7);
    expect(applyDirectAnswer(u,'durationMonths','2 weeks')?.terms.durationDays).toBe(14);
    expect(applyDirectAnswer(u,'durationMonths','एक हफ्ते में')?.terms.durationDays).toBe(7);
    expect(applyDirectAnswer(u,'durationMonths','3 days')?.terms.durationDays).toBe(3);
    expect(applyDirectAnswer(u,'durationMonths','next week')).toBeNull();
    expect(applyDirectAnswer(u,'durationMonths','a few days')).toBeNull();
  });
  it('forces an explicit resolution of incompatible principal or participant facts',()=>{
    const previous=decodeProposal({},discussion);
    const after=retainClarifiedFacts(previous,decodeProposal({principalRupees:{value:'2600',quote:'2600'}},[{text:'2600'}]));
    expect(after.pendingConflict).toMatchObject({field:'principalPaise',existingValue:250000,proposedValue:260000});
    expect(after.terms.principalPaise).toBe(250000);
  });
});

describe('Quick fixed exchange without speculative AI latency',()=>{
  it('accepts an entirely understood short exchange and keeps unknown names and receipt unknown',()=>{
    const u=tryPlainFixedExchange([{text:'I will give you 2000 but i want 3000 when you return. ok i will give back your ask in a week'}])!;
    expect(u.terms).toMatchObject({principalPaise:200000,fixedRepaymentPaise:300000,durationMonths:0,durationDays:7});
    expect(u.parties).toEqual({});
    expect(u.disbursementStatus).toBeUndefined();
    expect(tryPlainFixedExchange([{text:'I will lend you 2500 rupees and you return 3000 after one week'}])?.terms.durationDays).toBe(7);
  });
  it('does not fast-path extra conditions, different amounts, foreign currency, or conditional proposals',()=>{
    for(const text of ['I will lend you 2500 and you return 3000 in a week if you miss work','I will lend you 2500 but I want 3000 in return. Okay, I will give you 3200 after a week.','I will lend you $2500 and you return $3000 in a week','Maybe I will lend you 2500 and you return 3000 in a week','I will lend you 2500 and you return 3000 in a week. You must pledge your bike.']) expect(tryPlainFixedExchange([{text}])).toBeNull();
    expect(hasForeignCurrency('$2500')).toBe(true);
    expect(hasForeignCurrency('2500 dollars')).toBe(true);
    expect(hasForeignCurrency('₹2500')).toBe(false);
  });
  it('accepts exactly repeated names without a model call, not two distinct names',()=>{
    const u={segments:[],parties:{lenderName:'Kate'},terms:{}};
    expect(applyDirectAnswer(u,'parties_borrower','Spade. Spade.')?.parties.borrowerName).toBe('Spade');
    expect(applyDirectAnswer(u,'parties_borrower','Spade. Sam.')).toBeNull();
  });
});

it('uses an explicitly confirmed INR correction without altering the original transcript',()=>{
  const t=[{text:'Fine, I will lend you $2500, but I want $3000 in return. Okay, I will give you $3000 after a week.'}];
  expect(tryPlainFixedExchange(t)).toBeNull();
  const u=tryPlainFixedExchange(t,true);
  expect(u?.terms).toMatchObject({principalPaise:250000,fixedRepaymentPaise:300000,durationDays:7});
  expect(u?.segments).toEqual([t[0].text]);
});

it('keeps both exact amounts from the unpunctuated screen-recording transcript without guessing the week-end deadline',()=>{
  const t=[{text:'I will lend you 2,000 but I want 3,000 and return Okay I will give you 3,000 by the end of the week'}];
  const u=tryPlainFixedExchange(t);
  expect(u?.terms).toMatchObject({principalPaise:200000,fixedRepaymentPaise:300000,rateBps:0});
  expect(u?.terms.durationMonths).toBeUndefined();
  expect(u?.terms.durationDays).toBeUndefined();
  expect(u?.durationHint).toBe('end_of_week');
  expect(tryPlainFixedExchange([{text:t[0].text+' if you work for me'}])).toBeNull();
  expect(tryPlainFixedExchange([{text:t[0].text.replace('give you 3,000','give you 3,500')}])).toBeNull();
});

describe('Provisional amount recovery from spoken words',()=>{
  it('recognizes the two amounts from a noisy transcript without guessing a date',()=>{
    const t=[{text:"case and so I'll give you the two thousand you've asked for but I want three thousand in return. Okay, I will give you three thousand by next week."}];
    const p=proposeFixedAmounts(t);
    expect(p?.terms).toMatchObject({principalPaise:200000,fixedRepaymentPaise:300000,rateBps:0});
    expect(p?.durationHint).toBe('end_of_week');
    expect(p?.terms.durationDays).toBeUndefined();
    expect(p?.parties).toEqual({});
  });
  it('does not propose conflicting, conditional or foreign-currency amounts',()=>{
    for(const text of ["I'll give you two thousand but I want three thousand in return. I will give you four thousand next week.","I'll give you two thousand but I want three thousand in return if you work for me. I will give you three thousand.","I'll give you two thousand dollars but I want three thousand in return. I will give you three thousand."])expect(proposeFixedAmounts([{text}])).toBeNull();
  });
});

it('keeps one week from an implied repayment rather than asking for the amount or defaulting to seven months',()=>{
  const u=proposeFixedAmounts([{text:'I will lend you 2,000 but I want 3,000 in return I will return after a week'}]);
  expect(u?.terms).toMatchObject({principalPaise:200000,fixedRepaymentPaise:300000,durationMonths:0,durationDays:7});
  const incomplete={segments:[],parties:{},terms:{principalPaise:200000,fixedRepaymentPaise:300000,rateBps:0,ratePeriod:'none' as const,method:'none' as const}};
  expect(applyDirectAnswer(incomplete,'durationMonths','7')).toBeNull();
  expect(applyDirectAnswer(incomplete,'durationMonths','7 days')?.terms.durationDays).toBe(7);
  expect(applyDirectAnswer(incomplete,'durationMonths','7 months')?.terms.durationMonths).toBe(7);
});

describe('Natural sentence boundaries in a fixed loan offer', () => {
  it.each([
    [['I will lend you 2500 rupees. You return me 3000 in a week.']],
    [['I will lend you 2500 rupees.', 'You return me 3000 in a week.']],
    [['I will lend you 2500 rupees; you return me back 3000 in a week.']],
  ])('keeps all stated terms without asking for them again', (segments: string[]) => {
    const u = tryPlainFixedExchange(segments.map(text => ({ text })))!;
    expect(u.terms).toMatchObject({principalPaise:250000,fixedRepaymentPaise:300000,durationMonths:0,durationDays:7});
    expect(u.disbursementStatus).toBeUndefined();
    const named = applyDirectAnswer(applyDirectAnswer(u,'parties','Philip')!,'parties_borrower','Kiran')!;
    expect(getNextClarificationQuestion(named,'en')?.target).toBe('disbursement');
  });
  it.each([
    'I will lend you 2500 rupees. You return me 3000 in a week if you work for me.',
    'I will lend you 2500 rupees. You return me 3000 in a week?',
    'I will lend you 2500 rupees. You return me 3000 in a week. Or 3500.',
    'I will lend you 2500 rupees. You return me 3000 in a week. Pledge your bike.',
  ])('does not fast-path ambiguous or additional terms: %s', text => {
    expect(tryPlainFixedExchange([{text}])).toBeNull();
  });
});

describe('Uncertain transcript candidates require explicit guided verification',()=>{
  it('recovers the two amounts and exact duration despite a mistranscribed lending verb',()=>{
    const text='So I learned you the 2100 you asked for but I would need 3000 back in a week.';
    const u=proposeUncertainFixedExchange([{text}]);
    expect(u?.terms).toMatchObject({principalPaise:210000,fixedRepaymentPaise:300000,durationMonths:0,durationDays:7});
    expect(u?.segments).toEqual([text]);
    expect(u?.parties).toEqual({});
    expect(u?.disbursementStatus).toBeUndefined();
  });
  it.each([
    'I give you 2100 but need 3000 back in a week or 3500.',
    'I give you 2100 but need 3000 back in a week if you work for me.',
    'I give you 2100 but need 3000 back in a week with collateral.',
    'I give you 2100 but need 3000 back in a week and a fee.',
    'I give you 2100 but need 3000 back in a week and 100 extra.',
    'I give you $2100 but need $3000 back in a week.',
    'I give you 2100 but need 3000 back by next week.',
  ])('does not propose ambiguous terms: %s',text=>expect(proposeUncertainFixedExchange([{text}])).toBeNull());
});
