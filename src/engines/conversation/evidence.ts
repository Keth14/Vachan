import { parseNumber } from '../language';
import type { DiscussionTurn } from './semantic';

/** Exact calendar-day counts, not an approximation of a calendar month. */
export function parseDayDuration(text: string): number | undefined {
  const clean=text.trim().replace(/[.!?।]+$/u,'').trim();
  const en=clean.match(/^(?:(?:in|after)\s+)?(.+?)\s+(days?|weeks?)$/iu);
  const hi=clean.match(/^(.+?)\s+(दिन|हफ्ते?|हफ़्ते?|सप्ताह|din|hafte?|hafton)(?:\s+(?:में|बाद|mein|me|baad))?$/iu);
  const m=en??hi;
  if(!m)return undefined;
  const raw=/^(?:a|an)$/iu.test(m[1])?'one':m[1];
  const n=parseNumber(raw);
  if(n.status!=='valid'||!Number.isSafeInteger(n.value)||n.value<1)return undefined;
  const count=n.value*(/^(?:weeks?|हफ्ते?|हफ़्ते?|सप्ताह|hafte?|hafton)$/iu.test(m[2])?7:1);
  return count<=3650?count:undefined;
}

/** Conservative corroboration for numeric amounts explicitly attached to lending
 * and repayment verbs. Do not resolve alternatives, conditions or negations.
 * This is a fallback for an omitted model fact, not a new general interpreter.
 */
export function explicitMoneyEvidence(turns: DiscussionTurn[]): { principal?: number; total?: number } {
  const text=turns.filter(t=>!t.question).map(t=>t.text).join(' ').replace(/^\s*no\s*,\s*(?=i\s+(?:will|can)\s+lend\b)/iu,'');
  if(/\b(?:no|not|never|or|maybe|might|unless|if|without|instead|don't|won't|can't|percent|percentage|per|every)\b|%|नहीं|या|प्रतिशत/iu.test(text))return {};
  const principal=new Set<number>(), total=new Set<number>();
  const amount='(₹?\\s*\\d+(?:,\\d+)*(?:\\.\\d{1,2})?)(?![\\d.,])';
  const collect=(pattern:RegExp,values:Set<number>)=>{
    for(const m of text.matchAll(pattern)){
      const n=parseNumber(m[1]);
      if(n.status==='valid'&&n.paise!==undefined&&n.paise>=10000)values.add(n.paise);
    }
  };
  collect(new RegExp('\\b(?:lend|loan|give|gave|borrow|borrowed|loaned)\\s+(?:(?:me|you|him|her)\\s+)?'+amount,'giu'),principal);
  collect(new RegExp('\\b(?:return|repay|pay\\s+back)\\s+(?:(?:me|you|him|her|back)\\s+)*'+amount,'giu'),total);
  return { ...(principal.size===1?{principal:[...principal][0]}:{}),...(total.size===1?{total:[...total][0]}:{}) };
}

/** Only take a short duration from a repayment statement or an answer to the
 * app's duration question. Multiple different durations remain unresolved. */
export function explicitDayEvidence(turns: DiscussionTurn[]): number | undefined {
  const values=new Set<number>();
  for(const t of turns){
    const text=t.text.trim();
    if(/\b(?:not|never|or|maybe|might|unless|if|every|each|per|within)\b|नहीं|या|हर/iu.test(text))continue;
    if(t.question){
      if(!/how (?:long|many (?:months|days|weeks))|when will .*(?:return|repay)|कितने|कब/iu.test(t.question))continue;
      const n=parseDayDuration(text);if(n!==undefined)values.add(n);
      continue;
    }
    // Restrict to an explicit return/repayment context, not any mention of a week.
    if(!/\b(?:return|repay|pay\s+back)\b|लौटा|वापस/iu.test(text))continue;
    for(const m of text.matchAll(/\b(?:in|after)\s+((?:a|an|one|two|three|four|five|six|seven|eight|nine|ten|eleven|twelve|fourteen|fifteen|twenty|thirty|\d+)\s+(?:days?|weeks?))\b/giu)){
      const n=parseDayDuration(m[1]);if(n!==undefined)values.add(n);
    }
    for(const m of text.matchAll(/([\p{L}\p{M}\d]+\s+(?:दिन|हफ्ते?|हफ़्ते?|सप्ताह)\s+(?:में|बाद))/gu)){
      const n=parseDayDuration(m[1]);if(n!==undefined)values.add(n);
    }
  }
  return values.size===1?[...values][0]:undefined;
}
