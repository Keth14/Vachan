import { z } from 'zod';
import { exactPercentToBps, exactRupeesToPaise } from './formatting';
import { normalizeAndValidateName } from './reducer';
import { parseNumber } from '../language';
import type { ConversationUnderstanding } from './understanding';

export type SemanticMode = 'local' | 'remote' | 'disabled' | 'unavailable';
export interface SemanticTurn { text: string; question?: string }
export interface SemanticStatus { mode: SemanticMode; ready: boolean; speech?: 'local' | 'remote' | 'browser'; speechReady?: boolean; tts?:boolean }
const money = z.string().regex(/^\d+(?:\.\d{1,2})?$/).max(18);
const fact = <T extends z.ZodTypeAny>(value:T) => z.object({value,quote:z.string().min(1).max(240)}).strict().nullable();
export const SemanticSchema = z.object({
  lenderName:fact(z.string().min(1).max(40)), borrowerName:fact(z.string().min(1).max(40)),
  principalRupees:fact(money), repaymentKind:fact(z.enum(['fixed_total','extra_amount','no_interest','percentage'])),
  repaymentRupees:fact(money), ratePercent:fact(money),
  ratePeriod:fact(z.enum(['month','year'])), method:fact(z.enum(['simple','compound_monthly'])),
  durationMonths:fact(z.number().int().min(1).max(120)),
  receipt:fact(z.enum(['received_in_full','not_yet_received'])),
  unsupported:fact(z.enum(['installments','partial_receipt','non_month_term','other'])),
}).strict();

const normalized=(s:string)=>s.normalize('NFC').toLocaleLowerCase().replace(/\s+/g,' ').trim();
/** Untrusted model results are proposals only. Validate shape, grounding, units, and money bounds. */
export function interpretSemanticResult(raw:unknown,turns:SemanticTurn[]):ConversationUnderstanding {
  const parsed=SemanticSchema.parse(raw);
  const texts=turns.map(t=>normalized(t.text));
  const grounded=<T>(f:{value:T;quote:string}|null):T|undefined=>{
    if(!f)return undefined;
    const q=normalized(f.quote);
    if(!q||!texts.some(t=>t.includes(q))) return undefined;
    return f.value;
  };
  const name=(f:typeof parsed.lenderName)=>{
    const n=grounded(f);
    if(n===undefined)return undefined;
    const checked=normalizeAndValidateName(n);
    if(!checked.valid||!normalized(f!.quote).includes(normalized(n))||!/[\p{L}]/u.test(n))return undefined;
    return checked.normalized;
  };
  const lenderName=name(parsed.lenderName),borrowerName=name(parsed.borrowerName);
  // The model identifies which spoken phrase expresses each term; the exact
  // multilingual number grammar, not the model's arithmetic, determines its value.
  // Only narrowly defined surrounding units/labels may be removed. Ambiguous or
  // unparseable evidence is not accepted, even when the model supplies a number.
  const numberFact=(f:typeof parsed.principalRupees)=>{
    if(grounded(f)===undefined)return undefined;
    const phrase=f!.quote.trim().replace(/^(?:a total of|total(?: of)?|extra|additional|कुल|अतिरिक्त|kul|extra)\s+/iu,'')
      .replace(/\s+(?:percent|per cent|प्रतिशत|फीसदी|feesadi|pratishat)\s*$/iu,'').replace(/\s*%\s*$/u,'');
    const check=parseNumber(phrase);
    return check.status==='valid'?String(check.value):undefined;
  };
  const principal=numberFact(parsed.principalRupees),repayment=numberFact(parsed.repaymentRupees),kind=grounded(parsed.repaymentKind);
  const rate=numberFact(parsed.ratePercent),period=grounded(parsed.ratePeriod),method=grounded(parsed.method);
  const duration=grounded(parsed.durationMonths),receipt=grounded(parsed.receipt),unsupported=grounded(parsed.unsupported);
  const terms:ConversationUnderstanding['terms']={};
  const u:ConversationUnderstanding={segments:turns.map(t=>t.text),parties:{lenderName,borrowerName},terms,disbursementStatus:receipt};
  if(lenderName&&borrowerName&&normalized(lenderName)===normalized(borrowerName))u.parties.roleConflict=true;
  if(principal!==undefined){
    const p=exactRupeesToPaise(principal);
    if(p!==null&&p>=10000&&p<=1000000000)terms.principalPaise=p;
  }
  if(duration!==undefined)terms.durationMonths=duration;
  if(kind==='no_interest'&&repayment===undefined&&rate===undefined){terms.rateBps=0;terms.ratePeriod='none';terms.method='none';}
  else if((kind==='fixed_total'||kind==='extra_amount')&&repayment!==undefined&&rate===undefined){
    const n=exactRupeesToPaise(repayment);
    const total=n===null?null:kind==='extra_amount'?(terms.principalPaise===undefined?null:terms.principalPaise+n):n;
    if(total!==null&&Number.isSafeInteger(total)&&total>=10000&&total>=(terms.principalPaise??0)){
      terms.fixedRepaymentPaise=total;terms.rateBps=0;terms.ratePeriod='none';terms.method='none';
    }else u.repaymentUnresolved=true;
  }else if(kind==='percentage'&&rate!==undefined&&repayment===undefined){
    const bps=exactPercentToBps(rate);
    if(bps!==null){terms.rateBps=bps;terms.ratePeriod=bps===0?'none':period;terms.method=bps===0?'none':method;}
    else u.repaymentUnresolved=true;
  }else u.repaymentUnresolved=true;
  if(unsupported)u.semanticBlock=unsupported;
  return u;
}
export async function getSemanticStatus(signal?:AbortSignal):Promise<SemanticStatus>{
  try{
    const r=await fetch('/api/semantic/status',{cache:'no-store',signal});
    if(!r.ok)return {mode:import.meta.env.DEV?'disabled':'unavailable',ready:false};
    const j=await r.json();
    if(!['local','remote','disabled'].includes(j.mode)||typeof j.ready!=='boolean')return {mode:import.meta.env.DEV?'disabled':'unavailable',ready:false};
    return j;
  }catch{return {mode:import.meta.env.DEV?'disabled':'unavailable',ready:false};}
}
export async function extractSemantic(turns:SemanticTurn[],language:'hi'|'en',signal:AbortSignal):Promise<ConversationUnderstanding>{
  if(!turns.length)return {segments:[],parties:{},terms:{}};
  const response=await fetch('/api/semantic/extract',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({language,turns}),signal,cache:'no-store'});
  if(!response.ok)throw new Error('interpreter_unavailable');
  return interpretSemanticResult(await response.json(),turns);
}
