import { z } from 'zod';
import { exactRupeesToPaise, exactPercentToBps } from './formatting';
import { normalizeAndValidateName } from './reducer';
import { parseNumber, interpretConsent } from '../language';
import { explicitMoneyEvidence, explicitDayEvidence, parseDayDuration } from './evidence';
import { createEmptyUnderstanding, extractPartiesFromUtterance, type ConversationUnderstanding, type UnderstandingTarget } from './understanding';

export type InterpreterMode = 'basic' | 'local' | 'remote';
export interface DiscussionTurn { text: string; question?: string; speaker?: string }
const fact = z.object({ value: z.string().trim().min(1).max(400), quote: z.string().min(1).max(4000) }).strict().nullable().optional();
const responseSchema = z.object({ lender: fact, borrower: fact, principalRupees: fact, totalRupees: fact, extraRupees: fact, percent: fact, period: fact, method: fact, months: fact, days: fact, receipt: fact, issue: fact }).strict();

// Explicit yes/no receipt question: do not equate a promise or an ambiguous
// reply to an either/or question with the actual transfer of money.
function receiptAnswer(text: string): 'received_in_full' | 'not_yet_received' | undefined {
  const clean=text.trim().replace(/[.!?।]+$/u,'').trim();
  if (/^(?:not yet|not received|not received yet|अभी नहीं|अभी तक नहीं मिला|abhi nahi|abhi nahi mila)$/iu.test(clean)) return 'not_yet_received';
  if (/^(?:received|already received|full amount received|got it all|got all the money|all received|yes,? all of it|पूरा पैसा मिल गया|हाँ,? पूरा पैसा मिल गया|मिल गया|mil gaya|poora paisa mil gaya)$/iu.test(clean)) return 'received_in_full';
  const consent=interpretConsent(clean);
  return consent.intent==='yes'?'received_in_full':consent.intent==='no'?'not_yet_received':undefined;
}
function lastReceiptAnswer(turns: DiscussionTurn[]) {
  const last=turns.at(-1);
  if(!last?.question)return undefined;
  const q=last.question.trim();
  // Only an explicit yes/no question; never infer from "or not yet".
  if (!/^(?:has|have)\s+.+\breceived\b.+(?:full amount|in full|all the money)\??$/iu.test(q) && !/^क्या .+पूरा पैसा.+(?:मिल गया है|मिल चुका है|मिल चुका है\?|मिल गया\?)\??$/u.test(q)) return undefined;
  if (/\bor\b|(?:^|\s)या(?:\s|$)/u.test(q))return undefined;
  return receiptAnswer(last.text);
}
/** Provisional facts only. The model cannot invoke the reducer, consent or seal. */
export function decodeProposal(raw: unknown, turns: DiscussionTurn[]): ConversationUnderstanding {
  const data = responseSchema.parse(raw);
  const u = createEmptyUnderstanding();
  u.segments = turns.map(t => t.text);
  const get = (field: keyof typeof data) => {
    const f = data[field];
    if (!f) return undefined;
    if (!turns.some(t => t.text.includes(f.quote))) throw new Error('Evidence not found in conversation');
    return f.value;
  };
  const name = (key: 'lender' | 'borrower') => {
    const v = get(key);
    if (!v) return undefined;
    const n = normalizeAndValidateName(v);
    if (!n.valid || !/[\p{L}\p{M}]/u.test(v)) throw new Error('Invalid name');
    // A name must actually occur in the discussion; an unrelated valid quote is not enough.
    if (!turns.some(t=>t.text.normalize('NFC').toLocaleLowerCase().includes(n.normalized.toLocaleLowerCase()))) return undefined;
    return n.normalized;
  };
  const money = (key: 'principalRupees' | 'totalRupees' | 'extraRupees') => {
    const v = get(key);
    if (v === undefined) return undefined;
    if (!/^\d+(?:\.\d{1,2})?$/.test(v)) throw new Error('Invalid amount');
    const n = exactRupeesToPaise(v);
    if (n === null) throw new Error('Invalid amount');
    // Independent check when the quoted number itself is unambiguous. Complex contextual evidence remains provisional.
    const parsed = parseNumber(data[key]?.quote);
    if (parsed.status === 'valid' && parsed.paise !== undefined && parsed.paise !== n) return undefined;
    return n;
  };
  u.parties.lenderName = name('lender');
  u.parties.borrowerName = name('borrower');
  if (u.parties.lenderName && u.parties.borrowerName && u.parties.lenderName.toLowerCase() === u.parties.borrowerName.toLowerCase()) {
    u.parties = { roleConflict: true };
  }
  const corroborated=explicitMoneyEvidence(turns);
  const statedPrincipal=money('principalRupees');
  const statedTotal=money('totalRupees');
  const extra = money('extraRupees');
  const percent = get('percent');
  const principal=statedPrincipal ?? corroborated.principal;
  const total=statedTotal ?? (percent===undefined ? corroborated.total : undefined);
  if (principal !== undefined && principal >= 10000 && principal <= 1000000000) u.terms.principalPaise = principal;
  if (total !== undefined || extra !== undefined) {
    const amount = total ?? (u.terms.principalPaise !== undefined && extra !== undefined ? u.terms.principalPaise + extra : undefined);
    if (percent !== undefined || (total !== undefined && extra !== undefined && (u.terms.principalPaise === undefined || total !== u.terms.principalPaise + extra)) || amount === undefined || !Number.isSafeInteger(amount) || amount < 10000 || (u.terms.principalPaise !== undefined && amount < u.terms.principalPaise)) {
      u.repaymentUnresolved = true;
    } else {
      u.terms.fixedRepaymentPaise = amount;
      u.terms.rateBps = 0;
      u.terms.ratePeriod = 'none';
      u.terms.method = 'none';
    }
  } else if (percent !== undefined) {
    const bps = exactPercentToBps(percent);
    if (bps !== null) {
      u.terms.rateBps = bps;
      const period = get('period');
      const method = get('method');
      if (bps === 0) { u.terms.ratePeriod = 'none'; u.terms.method = 'none'; }
      else {
        if (period === 'month' || period === 'year') u.terms.ratePeriod = period;
        if (method === 'simple' || method === 'compound_monthly') u.terms.method = method;
      }
    }
  }
  const months = get('months');
  const days = get('days');
  const quotedDays = data.days?.quote ? parseDayDuration(data.days.quote) ?? explicitDayEvidence([{text: data.days.quote}]) : undefined;
  const explicitDays=explicitDayEvidence(turns);
  const dayCount=explicitDays ?? (days && /^\d+$/.test(days) && Number(days)===quotedDays ? quotedDays : undefined);
  if (dayCount!==undefined && u.terms.rateBps===0) {
    // A day-based fixed repayment is exact. Never use a guessed month equivalent.
    const monthQuote=data.months?.quote;
    if(monthQuote && /\bmonths?\b|महीन|mahine/iu.test(monthQuote)) {
      u.semanticIssue='Conflicting repayment periods. Please confirm the actual agreement.';
    } else {u.terms.durationMonths=0;u.terms.durationDays=dayCount;}
  } else if(dayCount!==undefined) {
    if(u.terms.rateBps!==undefined && u.terms.rateBps>0)u.semanticIssue='Day-based percentage interest is not supported; the agreement cannot be recorded unchanged.';
  } else if (months && /^\d+$/.test(months) && Number(months) >= 1 && Number(months) <= 120) u.terms.durationMonths = Number(months);
  const receipt = get('receipt');
  const explicitReceipt = lastReceiptAnswer(turns);
  if (receipt === 'received_in_full' || receipt === 'not_yet_received') {
    if (!explicitReceipt || explicitReceipt === receipt) u.disbursementStatus = receipt;
  } else if (explicitReceipt) {
    u.disbursementStatus = explicitReceipt;
  }
  const issue = get('issue');
  if (issue) u.semanticIssue = issue;
  // If a separately grounded amount disagrees with the model, ask rather than choose.
  if(statedPrincipal!==undefined && corroborated.principal!==undefined && statedPrincipal!==corroborated.principal){
    delete u.terms.principalPaise;
  }
  if(statedTotal!==undefined && corroborated.total!==undefined && statedTotal!==corroborated.total)u.repaymentUnresolved=true;
  return u;
}

export async function getInterpreterStatus(signal?: AbortSignal): Promise<{ mode: InterpreterMode; speech?: 'local' | 'remote'; tts?: boolean; speakerSeparation?:boolean; warming?: boolean }> {
  try {
    const deadline = AbortSignal.timeout(3500);
    const r = await fetch('/api/status', { signal: signal ? AbortSignal.any([signal, deadline]) : deadline, cache: 'no-store' });
    if (!r.ok) return { mode: 'basic' };
    const { mode, speech, tts, speakerSeparation, warming } = await r.json();
    return { mode: mode === 'local' || mode === 'remote' ? mode : 'basic', ...(speech === 'local' || speech === 'remote' ? { speech } : {}), ...(tts === true ? {tts:true} : {}),...(speakerSeparation===true?{speakerSeparation:true}:{}), ...(warming===true?{warming:true}:{}) };
  } catch { return { mode: 'basic' }; }
}
export async function getInterpreterMode(signal?: AbortSignal): Promise<InterpreterMode> {
  return (await getInterpreterStatus(signal)).mode;
}
export async function interpretDiscussion(turns: DiscussionTurn[], language: 'en' | 'hi', signal: AbortSignal): Promise<ConversationUnderstanding> {
  const r = await fetch('/api/interpret', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ turns, language }), signal: AbortSignal.any([signal, AbortSignal.timeout(110000)]) });
  if (!r.ok) { const data=await r.json().catch(()=>null);throw new Error(data?.error==='interpretation_invalid'?'interpretation_invalid':'Interpreter unavailable'); }
  return decodeProposal(await r.json(), turns);
}

/** A direct answer to a specific missing-field question needs no model round trip.
 * Only unambiguous, field-local answers are accepted. Everything else goes back
 * through the whole-discussion model. Never overwrite an established value here.
 */
export function applyDirectAnswer(u: ConversationUnderstanding, target: UnderstandingTarget | undefined, text: string): ConversationUnderstanding | null {
  if (u.semanticIssue || u.pendingConflict || u.parties.roleConflict || u.lastError) return null;
  let clean = text.trim().replace(/[.!?।]+$/u,'').trim();
  const next = { ...u, segments: [...u.segments,text], parties: {...u.parties}, terms: {...u.terms} };
  if (target === 'parties' || target === 'parties_lender' || target === 'parties_borrower') {
    // The app asks one role at a time in AI mode. A bare name is safe only as an answer to that question.
    const field = target === 'parties_borrower' ? 'borrowerName' : 'lenderName';
    // Whisper sometimes duplicates a short answer: 'Spade. Spade.'
    // Collapse only exact repetitions, never choose between different names.
    const repeated=clean.split(/[.,!?।]+/u).map(x=>x.trim()).filter(Boolean);
    if(repeated.length>1 && repeated.every(x=>x.toLocaleLowerCase()===repeated[0].toLocaleLowerCase()))clean=repeated[0];
    const self=clean.match(/^(?:my name is|i am|i'm|मेरा नाम)\s+(.+?)(?:\s+है)?$/iu);
    if(self)clean=self[1].trim();
    if (next.parties[field] || !/^[\p{L}\p{M}]+(?:[ '-][\p{L}\p{M}]+){0,1}$/u.test(clean) || /^(?:yes|no|okay|ok|sure|right|haan|han|nahi|nahin|हाँ|हां|नहीं|ठीक|पता नहीं|unknown|don't know|not sure)$/iu.test(clean)) return null;
    const p = extractPartiesFromUtterance(clean,field === 'lenderName' ? 'parties_lender' : 'parties_borrower');
    const name = p[field];
    if (!name || name.toLowerCase() === (field === 'lenderName' ? next.parties.borrowerName : next.parties.lenderName)?.toLowerCase()) return null;
    next.parties[field] = name;
    return next;
  }
  if (target === 'principal' && u.terms.principalPaise === undefined) {
    const p = parseNumber(clean,{expectedField:'principal'});
    if (p.status !== 'valid' || p.paise === undefined) return null;
    if (u.terms.fixedRepaymentPaise !== undefined && u.terms.fixedRepaymentPaise < p.paise) return null;
    next.terms.principalPaise = p.paise;
    return next;
  }
  if (target === 'rate' && (u.repaymentUnresolved || u.terms.rateBps === undefined || (u.terms.fixedRepaymentPaise !== undefined && u.terms.fixedRepaymentPaise < (u.terms.principalPaise ?? 0))) && u.terms.principalPaise !== undefined) {
    const p = parseNumber(clean);
    const sameAmount=/^(?:no (?:extra )?interest|same amount|the same amount|बिना ब्याज|कोई ब्याज नहीं|bina byaj)$/iu.test(clean);
    if (!sameAmount && (p.status !== 'valid' || p.paise === undefined || p.paise < u.terms.principalPaise)) return null;
    const total=sameAmount?u.terms.principalPaise:p.status==='valid'?p.paise!:0;
    next.terms.fixedRepaymentPaise = total;
    next.repaymentUnresolved = false;
    next.terms.rateBps = 0;
    next.terms.ratePeriod = 'none';
    next.terms.method = 'none';
    return next;
  }
  if (target === 'durationMonths' && u.terms.durationMonths === undefined) {
    const days=parseDayDuration(clean);
    if(days!==undefined){if(u.terms.rateBps!==0)return null;next.terms.durationMonths=0;next.terms.durationDays=days;return next;}
    // A number without a unit is not a repayment period. Never default to months.
    const monthAnswer=clean.match(/^(.*?)\s+(?:months?|महीने|महीना|mahine|mahina)$/iu);
    if(!monthAnswer)return null;
    const p = parseNumber(monthAnswer[1],{expectedField:'durationMonths'});
    if(p.status !== 'valid')return null;
    next.terms.durationMonths=p.value;
    return next;
  }
  // AI mode asks a yes/no receipt question, not a choice between two alternatives.
  if(target === 'disbursement' && u.disbursementStatus === undefined) {
    const receipt=receiptAnswer(clean);
    if(!receipt)return null;
    next.disbursementStatus=receipt;
    return next;
  }
  return null;
}

/** Model re-extraction during a clarification may omit facts already collected.
 * Preserve omissions, never silently overwrite conflicting facts. An explicit
 * correction of the reviewed agreement still uses the fresh model proposal.
 */
export function retainClarifiedFacts(previous: ConversationUnderstanding, proposal: ConversationUnderstanding): ConversationUnderstanding {
  const next={...proposal,parties:{...previous.parties,...proposal.parties},terms:{...previous.terms,...proposal.terms}};
  for(const role of ['lenderName','borrowerName'] as const){
    const before=previous.parties[role], after=proposal.parties[role];
    if(!after)next.parties[role]=before;
    else if(before&&before.toLocaleLowerCase()!==after.toLocaleLowerCase())delete next.parties[role];
  }
  if(next.parties.lenderName&&next.parties.borrowerName&&next.parties.lenderName.toLocaleLowerCase()===next.parties.borrowerName.toLocaleLowerCase())next.parties.roleConflict=true;
  if(!next.disbursementStatus)next.disbursementStatus=previous.disbursementStatus;
  else if(previous.disbursementStatus&&previous.disbursementStatus!==next.disbursementStatus)delete next.disbursementStatus;
  // A new rate/fixed-total arrangement cannot be combined with an old one.
  if((previous.terms.fixedRepaymentPaise!==undefined&&proposal.terms.rateBps!==undefined&&proposal.terms.rateBps>0)||(proposal.terms.fixedRepaymentPaise!==undefined&&previous.terms.rateBps!==undefined&&previous.terms.rateBps>0)){
    next.repaymentUnresolved=true;
  }
  for(const field of ['principalPaise','fixedRepaymentPaise','rateBps','ratePeriod','method'] as const){
    const before=previous.terms[field],after=proposal.terms[field];
    if(before!==undefined&&after!==undefined&&before!==after){
      next.pendingConflict??={field,existingValue:before,proposedValue:after};
      Object.assign(next.terms,{[field]:before});
    }
  }
  const beforeMonths=previous.terms.durationMonths,afterMonths=proposal.terms.durationMonths;
  if(beforeMonths!==undefined&&afterMonths!==undefined&&(beforeMonths!==afterMonths||previous.terms.durationDays!==proposal.terms.durationDays)){
    delete next.terms.durationMonths;delete next.terms.durationDays;
  }
  if(previous.semanticIssue&&!proposal.semanticIssue)next.semanticIssue=previous.semanticIssue;
  if(previous.repaymentUnresolved&&proposal.terms.fixedRepaymentPaise===undefined&&proposal.terms.rateBps===undefined)next.repaymentUnresolved=true;
  return next;
}

/** Fast, deliberately narrow path: the entire discussion must match an
 * uncomplicated fixed-total exchange. Any extra condition or ambiguity goes
 * to the general semantic interpreter. Never infer missing receipt or names. */
export function tryPlainFixedExchange(turns: DiscussionTurn[], confirmedIndianRupees=false): ConversationUnderstanding | null {
  if (!turns.length || turns.some(t=>t.question)) return null;
  let text=turns.map(t=>t.text).join(' ').trim().replace(/[’]/g,"'").replace(/\s+/g,' ');
  // Only after explicit INR confirmation, correct a transcription currency symbol;
  // no currency conversion, and the original transcript stays in the discussion.
  if(confirmedIndianRupees)text=text.replace(/\$(?=\s*\d)/g,'₹');
  if (/[$€£]|\b(?:dollars?|euros?|pounds?|usd|eur|gbp)\b/iu.test(text)) return null;
  const money='(₹?\\s*\\d+(?:,\\d{2,3})*(?:\\.\\d{1,2})?)(?:\\s+rupees?)?';
  const period='((?:a|an|one|two|three|four|five|six|seven|eight|nine|ten|eleven|twelve|\\d+)\\s+(?:days?|weeks?|months?))';
  const introduction="(?:(?:fine|okay|ok),?\\s+)?i\\s+(?:will|can)\\s+(?:lend|give)\\s+you\\s+";
  const direct=new RegExp("^"+introduction+money+"(?:\\s+(?:and|then)\\s+|\\s*[.!;,]\\s*)you\\s+(?:will\\s+)?(?:return|repay|pay\\s+back)\\s+(?:me\\s+)?(?:back\\s+)?"+money+"\\s+(?:in|after)\\s+"+period+"[.!]?$","iu");
  const exchange=new RegExp("^"+introduction+money+"\\s*[,;]?\\s+but\\s+i\\s+want\\s+"+money+"\\s+(?:in return|when you return)[.!]\\s*(?:okay|ok|fine)[,.]?\\s+i\\s+(?:will|'ll)\\s+(?:return|give(?:\\s+you)?(?:\\s+back)?|pay\\s+back)\\s+(?:you\\s+)?(?:(₹?\\s*\\d+(?:,\\d{2,3})*(?:\\.\\d{1,2})?)(?:\\s+rupees?)?|your ask)\\s+(?:in|after)\\s+"+period+"[.!?]?$","iu");
  // A common recognizer output omits punctuation and renders "in return"
  // as "and return". A calendar-relative deadline is deliberately left open.
  const calendarExchange=new RegExp("^"+introduction+money+"\\s*[,;]?\\s+but\\s+i\\s+want\\s+"+money+"\\s+(?:in return|and return|when you return)[.!]?\\s*(?:okay|ok|fine)[,.]?\\s+i\\s+(?:will|'ll)\\s+(?:return|give(?:\\s+you)?(?:\\s+back)?|pay\\s+back)\\s+(?:you\\s+)?"+money+"\\s+by\\s+(?:the\\s+)?end\\s+of\\s+(?:the|this|next)\\s+week[.!?]?$","iu");
  const m=direct.exec(text), e=m?null:exchange.exec(text), c=m||e?null:calendarExchange.exec(text);
  if(!m&&!e&&!c)return null;
  const amount=(raw:string)=>{const p=parseNumber(raw);return p.status==='valid'?p.paise:undefined;};
  const principal=amount((m??e??c)![1]), total=amount((m??e??c)![2]);
  if(principal===undefined||total===undefined||principal<10000||principal>1000000000||total<principal)return null;
  if((e?.[3] && amount(e[3])!==total)||(c?.[3]&&amount(c[3])!==total))return null;
  if(c){
    const u=createEmptyUnderstanding();
    u.segments=turns.map(t=>t.text);
    u.terms={principalPaise:principal,fixedRepaymentPaise:total,rateBps:0,ratePeriod:'none',method:'none'};
    u.durationHint='end_of_week';
    return u;
  }
  const duration=(m?m[3]:e![4]);
  const days=parseDayDuration(duration);
  const months=days===undefined?parseNumber(duration.replace(/\s+months?$/iu,''),{expectedField:'durationMonths'}):undefined;
  if(days===undefined && months?.status!=='valid')return null;
  const u=createEmptyUnderstanding();
  u.segments=turns.map(t=>t.text);
  u.terms={principalPaise:principal,fixedRepaymentPaise:total,rateBps:0,ratePeriod:'none',method:'none',durationMonths:months?.status==='valid'?months.value:0,...(days!==undefined?{durationDays:days}:{})};
  return u;
}

export function hasForeignCurrency(text:string):boolean {
  return /[$€£¥]|\b(?:dollars?|euros?|pounds?|usd|eur|gbp|yen)\b/iu.test(text);
}

/** Extract candidate amounts, NOT settled terms. A person must explicitly
 * confirm this proposed pair of amounts and absence of other conditions
 * before it can enter the agreement. Never guess relative calendar dates. */
export function proposeFixedAmounts(turns: DiscussionTurn[]): ConversationUnderstanding | null {
  if (!turns.length || turns.some(t=>t.question)) return null;
  const text=turns.map(t=>t.text).join(' ').replace(/[’]/g,"'").replace(/\s+/g,' ').trim();
  if(hasForeignCurrency(text)||/\b(?:not|never|or|maybe|might|unless|if|every|each|per|percent|percentage|instalments?|installments?|collateral|pledge|instead|don't|won't|can't|half)\b|%|नहीं|या|प्रतिशत/iu.test(text))return null;
  // Bound the capture to the words that the number engine actually accepts.
  // A context anchor must immediately precede a number; no first-number-wins.
  const numbersAfter=(pattern:RegExp):number[]=>{
    const result:number[]=[];
    for(const m of text.matchAll(pattern)){
      const rest=text.slice(m.index!+m[0].length).trim();
      const words=rest.split(/\s+/u).slice(0,12);
      let best:number|undefined;
      for(let n=1;n<=words.length;n++){
        const raw=words.slice(0,n).join(' ').replace(/[.!?;:।]+$/u,'').replace(/,$/u,'');
        const p=parseNumber(raw);
        if(p.status==='valid'&&p.paise!==undefined)best=p.paise;
      }
      if(best!==undefined)result.push(best);
    }
    return result;
  };
  // Only use a first-person offer followed by a repayment demand; any
  // additional repayment amount must agree. Other wording goes to the model.
  const offer=/\bi(?:\s+(?:will|can)|'ll)\s+(?:give|lend)\s+you\s+(?:the\s+)?/giu;
  const demand=/\b(?:but\s+)?i\s+(?:want|need|expect)\s+/giu;
  const principals=numbersAfter(offer), demands=numbersAfter(demand);
  const repayments=numbersAfter(/\bi(?:\s+(?:will|can)|'ll)\s+(?:return|repay|pay\s+back)\s+(?:you\s+|back\s+)*/giu);
  const explicitReturn=/\bi(?:\s+(?:will|can)|'ll)\s+(?:return|repay|pay\s+back)\s+(?:in|after)\s+/iu.test(text);
  if(!principals.length||demands.length!==1||(principals.length<2&&!repayments.length&&!explicitReturn))return null;
  const principal=principals[0],total=demands[0];
  if([...principals.slice(1),...repayments].some(v=>v!==total)||principal<10000||principal>1000000000||total<principal)return null;
  const u=createEmptyUnderstanding();
  u.segments=turns.map(t=>t.text);
  u.terms={principalPaise:principal,fixedRepaymentPaise:total,rateBps:0,ratePeriod:'none',method:'none'};
  // Preserve only an explicit, consistent duration. A calendar deadline still needs clarification.
  const days=explicitDayEvidence(turns);
  if(days!==undefined){u.terms.durationMonths=0;u.terms.durationDays=days;}
  if(/\b(?:by\s+next\s+week|by\s+(?:the\s+)?end\s+of\s+(?:the|this|next)\s+week)\b/iu.test(text)){delete u.terms.durationMonths;delete u.terms.durationDays;u.durationHint='end_of_week';}
  return u;
}


/** An uncertain ASR transcript can still contain a useful candidate. This is
 * never an accepted fact: the guided prompt must read BOTH amounts and the
 * duration back and obtain an explicit answer before using it. Restrict to
 * exactly two distinct numeric monetary candidates and an explicit repayment
 * cue; ambiguous, conditional and unsupported terms go to full interpretation. */
export function proposeUncertainFixedExchange(turns: DiscussionTurn[]): ConversationUnderstanding | null {
  if (!turns.length || turns.some(t=>t.question)) return null;
  const text=turns.map(t=>t.text).join(' ').replace(/[’]/g,"'").trim();
  if(hasForeignCurrency(text)||/[?%]|\b(?:no|not|never|or|maybe|might|unless|if|every|each|per|percent|percentage|interest|instalments?|installments?|collateral|pledge|instead|don't|won't|can't|half|partial|within|except|fee|fees|penalty|penalties|late)\b|नहीं|या|प्रतिशत/iu.test(text))return null;
  // Remove the explicit time expression before counting monetary candidates.
  // Other numbers (dates, competing offers, additional costs) block this path.
  const durationMatches=[...text.matchAll(/\b(?:in|after)\s+((?:a|an|one|two|three|four|five|six|seven|eight|nine|ten|eleven|twelve|\d+)\s+(?:days?|weeks?))\b/giu)];
  if(durationMatches.length!==1)return null;
  const duration=durationMatches[0];
  const days=parseDayDuration(duration[1]);
  if(days===undefined)return null;
  const moneyText=text.slice(0,duration.index)+text.slice(duration.index!+duration[0].length);
  const amounts=[...moneyText.matchAll(/(?<![\d.,])(?:₹\s*)?(\d+(?:,\d{2,3})*(?:\.\d{1,2})?)(?![\d.,])/gu)];
  if(amounts.length!==2)return null;
  const [first,second]=amounts;
  const between=moneyText.slice(first.index!+first[0].length,second.index);
  const after=moneyText.slice(second.index!+second[0].length);
  // The second number must be associated with a repayment, not merely another
  // amount. The first may be mistranscribed: ask rather than silently repair.
  if(!/\b(?:return|repay|pay\s+back|want|need|expect)\b/iu.test(between)&&!/\bback\b/iu.test(after))return null;
  if(!/\b(?:you|me|loan|borrow|lend|give|money|rupees)\b/iu.test(moneyText))return null;
  const p=parseNumber(first[1]), t=parseNumber(second[1]);
  if(p.status!=='valid'||t.status!=='valid'||p.paise===undefined||t.paise===undefined||p.paise<10000||p.paise>1000000000||t.paise<p.paise)return null;
  const u=createEmptyUnderstanding();
  u.segments=turns.map(t=>t.text);
  u.terms={principalPaise:p.paise,fixedRepaymentPaise:t.paise,rateBps:0,ratePeriod:'none',method:'none',durationMonths:0,durationDays:days};
  return u;
}
