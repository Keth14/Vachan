import { z } from 'zod';
import { exactRupeesToPaise, exactPercentToBps } from './formatting';
import { normalizeAndValidateName } from './reducer';
import { parseNumber } from '../language';
import { createEmptyUnderstanding, type ConversationUnderstanding } from './understanding';

export type InterpreterMode = 'basic' | 'local' | 'remote';
export interface DiscussionTurn { text: string; question?: string }
const fact = z.object({ value: z.string().trim().min(1).max(400), quote: z.string().min(1).max(4000) }).strict().nullable().optional();
const responseSchema = z.object({ lender: fact, borrower: fact, principalRupees: fact, totalRupees: fact, extraRupees: fact, percent: fact, period: fact, method: fact, months: fact, receipt: fact, issue: fact }).strict();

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
  const principal = money('principalRupees');
  const total = money('totalRupees');
  const extra = money('extraRupees');
  const percent = get('percent');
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
  if (months && /^\d+$/.test(months) && Number(months) >= 1 && Number(months) <= 120) u.terms.durationMonths = Number(months);
  const receipt = get('receipt');
  if (receipt === 'received_in_full' || receipt === 'not_yet_received') u.disbursementStatus = receipt;
  const issue = get('issue');
  if (issue) u.semanticIssue = issue;
  return u;
}

export async function getInterpreterStatus(signal?: AbortSignal): Promise<{ mode: InterpreterMode; speech?: 'local' | 'remote' }> {
  try {
    const deadline = AbortSignal.timeout(3500);
    const r = await fetch('/api/status', { signal: signal ? AbortSignal.any([signal, deadline]) : deadline, cache: 'no-store' });
    if (!r.ok) return { mode: 'basic' };
    const { mode, speech } = await r.json();
    return { mode: mode === 'local' || mode === 'remote' ? mode : 'basic', ...(speech === 'local' || speech === 'remote' ? { speech } : {}) };
  } catch { return { mode: 'basic' }; }
}
export async function getInterpreterMode(signal?: AbortSignal): Promise<InterpreterMode> {
  return (await getInterpreterStatus(signal)).mode;
}
export async function interpretDiscussion(turns: DiscussionTurn[], language: 'en' | 'hi', signal: AbortSignal): Promise<ConversationUnderstanding> {
  const r = await fetch('/api/interpret', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ turns, language }), signal: AbortSignal.any([signal, AbortSignal.timeout(110000)]) });
  if (!r.ok) throw new Error('Interpreter unavailable');
  return decodeProposal(await r.json(), turns);
}
