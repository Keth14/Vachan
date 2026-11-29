import { describe, it, expect, vi, afterEach } from 'vitest';
import { interpretSemanticResult, SemanticSchema, getSemanticStatus, extractSemantic, type SemanticTurn } from '../../src/engines/conversation/semantic';
import { getNextClarificationQuestion } from '../../src/engines/conversation/understanding';
const empty=()=>({lenderName:null,borrowerName:null,principalRupees:null,repaymentKind:null,repaymentRupees:null,ratePercent:null,ratePeriod:null,method:null,durationMonths:null,receipt:null,unsupported:null});
const fact=<T>(value:T,quote:string)=>({value,quote});
const turns:SemanticTurn[]=[
  {text:'Ram is lending Krishna two thousand rupees.'},
  {text:'I will return two thousand two hundred in six months.'},
  {text:'I already got the full amount.'},
];
const fixed=()=>({...empty(),lenderName:fact('Ram','Ram is lending'),borrowerName:fact('Krishna','lending Krishna'),principalRupees:fact('2000','two thousand rupees'),repaymentKind:fact('fixed_total','return two thousand two hundred'),repaymentRupees:fact('2200','two thousand two hundred'),durationMonths:fact(6,'six months'),receipt:fact('received_in_full','got the full amount')});
describe('Model interpretation boundary',()=>{
  afterEach(()=>vi.unstubAllGlobals());
  it('validates evidence and maps fixed total without invented interest terms',()=>{
    const u=interpretSemanticResult(fixed(),turns);
    expect(u.terms).toEqual({principalPaise:200000,fixedRepaymentPaise:220000,rateBps:0,ratePeriod:'none',method:'none',durationMonths:6});
    expect(u.parties).toEqual({lenderName:'Ram',borrowerName:'Krishna'});
    expect(getNextClarificationQuestion(u,'en')).toBeNull();
  });
  it('does not accept names or money supported only by a question or fabricated quote',()=>{
    const input=[{text:'Yes',question:'Is Ram lending Krishna 2000?'}];
    const u=interpretSemanticResult({...fixed(),lenderName:fact('Ram','Ram'),borrowerName:fact('Krishna','Krishna'),principalRupees:fact('2000','2000')},input);
    expect(u.parties.lenderName).toBeUndefined();expect(u.terms.principalPaise).toBeUndefined();
    expect(u.repaymentUnresolved).toBe(true);
  });
  it('rejects extra keys and invalid schemas',()=>{
    expect(SemanticSchema.safeParse({...fixed(),approved:true}).success).toBe(false);
    expect(()=>interpretSemanticResult({principalRupees:'2000'},turns)).toThrow();
  });
  it('does not turn a nameless phrase into a name, nor equal names into two identities',()=>{
    const t=[{text:'Ram and Krishna'}];
    const u=interpretSemanticResult({...empty(),lenderName:fact('Unknown','Ram'),borrowerName:fact('Krishna','Krishna')},t);
    expect(u.parties.lenderName).toBeUndefined();
    const same=interpretSemanticResult({...empty(),lenderName:fact('Ram','Ram'),borrowerName:fact('Ram','Ram')},t);
    expect(same.parties.roleConflict).toBe(true);
  });
  it('derives the exact Hindi amount from grounded numeric evidence rather than model arithmetic',()=>{
    const t=[{text:'राम कृष्ण को दो हजार रुपये देता है। कृष्ण कुल ढाई हजार रुपये वापस देगा।'}];
    const u=interpretSemanticResult({...empty(),principalRupees:fact('2000','दो हजार रुपये'),repaymentKind:fact('fixed_total','ढाई हजार रुपये वापस देगा'),repaymentRupees:fact('1500','कुल ढाई हजार रुपये')},t);
    expect(u.terms.principalPaise).toBe(200000);expect(u.terms.fixedRepaymentPaise).toBe(250000);
    const invalid=interpretSemanticResult({...empty(),principalRupees:fact('2000','राम कृष्ण')},t);
    expect(invalid.terms.principalPaise).toBeUndefined();
  });
  it('computes an explicit extra amount with integer paise',()=>{
    const t=[{text:'Two thousand rupees with extra 500.'}];
    const u=interpretSemanticResult({...empty(),principalRupees:fact('2000','Two thousand rupees'),repaymentKind:fact('extra_amount','extra 500'),repaymentRupees:fact('500','500')},t);
    expect(u.terms.fixedRepaymentPaise).toBe(250000);
    const missing=interpretSemanticResult({...empty(),repaymentKind:fact('extra_amount','extra 500'),repaymentRupees:fact('500','500')},t);
    expect(missing.repaymentUnresolved).toBe(true);
  });
  it('leaves contradictory, undersized and out-of-range money unresolved',()=>{
    const t=[{text:'2000, 1900, 2 percent, 1 crore, 99999999999999999'}];
    const proposal={...empty(),principalRupees:fact('2000','2000'),repaymentKind:fact('fixed_total','1900'),repaymentRupees:fact('1900','1900')};
    expect(interpretSemanticResult(proposal,t).repaymentUnresolved).toBe(true);
    expect(interpretSemanticResult({...proposal,ratePercent:fact('2','2 percent')},t).terms.fixedRepaymentPaise).toBeUndefined();
    expect(interpretSemanticResult({...proposal,principalRupees:fact('99999999999999999','99999999999999999')},t).terms.principalPaise).toBeUndefined();
  });
  it('supports explicit no interest and percentage with unknown method',()=>{
    const t=[{text:'no extra interest, 2 percent every month, 0 percent, 101 percent'}];
    const zero=interpretSemanticResult({...empty(),repaymentKind:fact('no_interest','no extra interest')},t);
    expect(zero.terms).toEqual({rateBps:0,method:'none',ratePeriod:'none'});
    const rate=interpretSemanticResult({...empty(),repaymentKind:fact('percentage','2 percent'),ratePercent:fact('2','2 percent'),ratePeriod:fact('month','every month')},t);
    expect(rate.terms.rateBps).toBe(200);expect(rate.terms.ratePeriod).toBe('month');expect(rate.terms.method).toBeUndefined();
    expect(interpretSemanticResult({...empty(),repaymentKind:fact('percentage','0 percent'),ratePercent:fact('0','0 percent')},t).terms.method).toBe('none');
    expect(interpretSemanticResult({...empty(),repaymentKind:fact('percentage','101 percent'),ratePercent:fact('101','101 percent')},t).repaymentUnresolved).toBe(true);
  });
  it('blocks an unsupported agreement instead of silently changing its terms',()=>{
    const u=interpretSemanticResult({...fixed(),unsupported:fact('installments','three installments')},[...turns,{text:'three installments'}]);
    expect(getNextClarificationQuestion(u,'en')?.target).toBe('semantic');
    expect(getNextClarificationQuestion(u,'hi')?.text).toContain('समर्थित नहीं');
  });
  it('checks status, sends only the in-memory turns, and handles unavailable service',async()=>{
    const mock=vi.fn().mockResolvedValueOnce({ok:true,json:async()=>({mode:'local',ready:true,speech:'local',speechReady:true})})
      .mockResolvedValueOnce({ok:true,json:async()=>fixed()})
      .mockResolvedValueOnce({ok:false})
      .mockResolvedValueOnce({ok:true,json:async()=>({mode:'invalid'})})
      .mockRejectedValueOnce(new Error('offline'))
      .mockResolvedValueOnce({ok:false});
    vi.stubGlobal('fetch',mock);
    expect((await getSemanticStatus()).mode).toBe('local');
    const signal=new AbortController().signal;
    expect((await extractSemantic(turns,'en',signal)).terms.fixedRepaymentPaise).toBe(220000);
    expect(JSON.parse(mock.mock.calls[1][1].body)).toEqual({language:'en',turns});
    expect((await getSemanticStatus()).ready).toBe(false);
    expect((await getSemanticStatus()).ready).toBe(false);
    expect((await getSemanticStatus()).ready).toBe(false);
    await expect(extractSemantic(turns,'en',signal)).rejects.toThrow();
    expect((await extractSemantic([],'en',signal)).segments).toEqual([]);
  });
});
