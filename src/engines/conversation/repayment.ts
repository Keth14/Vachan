import { parseNumber } from '../language';

/** Explicit monetary repayment phrases. Never infer a percentage from a bare amount. */
export function readRepayment(text: string, expected: boolean, principal?: number): {
  total?: number; rest: string; error?: string;
} {
  const clean = text.trim().replace(/’/g, "'");
  const invalid = /(?:^|[^\p{L}\p{M}])(?:not|no|nahi|nahin|nhi|nah|nope|nai|naahi|never|wrong|ghalat|galat|cancel|cancelled|canceled|ignore|forget|scrap|mistake|dont|don't|doesn't|isn't|without|except|or|ya|नहीं|नही|नहि|नहिं|मत|गलत|या)(?=$|[^\p{L}\p{M}])/iu;
  const amount = (raw: string) => {
    const p = parseNumber(raw.replace(/[.!?।]+$/u, '').trim());
    return p.status === 'valid' && p.paise !== undefined && p.paise >= 0 ? p.paise : undefined;
  };
  if (/%|\b(?:percent|percentage|per\s+(?:month|year|hundred)|saikda|saikra)\b|प्रतिशत|सैकड़ा/iu.test(clean)) {
    return { rest: text };
  }
  if (/\b(?:extra|additional)\b/i.test(clean) && /\b(?:every|each|per)\s+(?:month|year|week|day)\b/i.test(clean)) {
    return { rest: text, error: 'Please confirm the total repayment, rather than a recurring charge.' };
  }
  const patterns: [RegExp, boolean][] = [
    [/(?:\b(?:return|repay|pay\s+back|(?:give|gave)\s+(?:me|you|him|her)\s+back)\s+(?:me\s+|you\s+|a\s+total\s+of\s+|total\s+of\s+|exactly\s+)?|\btotal\s+(?:repayment\s+)?(?:is\s+|of\s+)?)([^;!?।]+?)(?=\s+(?:in|after|within|by|for|at|and\s+(?:i|you|he|she|we|they))\b|[;,](?!\d)|[.!?।]?$)/giu, false],
    [/\b(?:extra|additional)\s+([^;!?।]+?)(?=\s+(?:in|after|within|by|for|at)\b|[;,](?!\d)|[.!?।]?$)/giu, true],
    [/([^;!?।]+?)\s+(?:extra|additional)\s*[.!?।]?$/giu, true],
    [/(?:^|[;,]\s*|\s)([\p{L}\p{M}\p{N}₹.,\s]+?)\s+(?:वापस\s+(?:दूँगा|दूंगा|देना|करूँगा|करूंगा)|(?:wapas|vapas)\s+(?:dunga|doonga|dena))(?=$|[.!?।;,\s])/giu, false],
  ];
  const matches: { value: number; extra: boolean; start: number; end: number }[] = [];
  for (const [pattern, extra] of patterns) {
    for (const m of clean.matchAll(pattern)) {
      const raw = m[1].trim();
      // A return phrase without an amount is not a repayment proposal.
      if (/^(?:it|the\s+money|the\s+loan|the\s+amount|money|what\s+i\s+borrowed)$/i.test(raw)) continue;
      const value = amount(raw);
      if (value !== undefined) matches.push({ value, extra, start: m.index!, end: m.index! + m[0].length });
    }
  }
  if (!matches.length && expected) {
    const value = amount(clean);
    if (value !== undefined) matches.push({ value, extra: false, start: 0, end: clean.length });
  }
  if (!matches.length) {
    if (invalid.test(clean) && /\b(?:return|repay|pay\s+back|extra|total)\b/i.test(clean) && /\d/.test(clean)) return { rest: text, error: 'Which total amount should be returned?' };
    return { rest: text };
  }
  if (invalid.test(clean) || matches.length !== 1) return { rest: text, error: 'Which total amount should be returned?' };
  const m = matches[0];
  if (m.extra && principal === undefined) return { rest: text, error: 'How much was borrowed before the extra amount?' };
  const total = m.extra ? principal! + m.value : m.value;
  if (!Number.isSafeInteger(total) || total < 10000 || (principal !== undefined && total < principal)) {
    return { rest: text, error: 'Please confirm the total to return. It must be at least the amount borrowed.' };
  }
  return { total, rest: `${clean.slice(0, m.start)} ${clean.slice(m.end)}`.trim() };
}

/** Recognize explicit principal phrases without taking a repayment as principal. */
export function readBarePrincipal(text: string): number | undefined {
  if (/\b(?:not|no|nahi|or|ya)\b|नहीं|या/iu.test(text)) return undefined;
  const amounts = new Set<number>();
  for (const m of text.matchAll(/\b(?:gave|give|lend|lending|borrow|borrowed|loaned)\s+(?:me\s+|you\s+|him\s+|her\s+)?(?!back\b)([^;!?।]+?)(?=\s+(?:in|after|within|by|for|at|and\s+(?:i|you|he|she|we|they))\b|[;,](?!\d)|[.!?।]?$)/giu)) {
    const p = parseNumber(m[1].trim(), { expectedField: 'principal' });
    if (p.status === 'valid' && p.paise !== undefined) amounts.add(p.paise);
  }
  return amounts.size === 1 ? [...amounts][0] : undefined;
}
