import { readRepayment, readBarePrincipal } from './repayment';
import { extractTerms, detectContradictions } from '../language';
import { formatINR, amountToWords, repaymentDuration } from './formatting';
import { normalizeAndValidateName } from './reducer';
import type {
  ClarifyField,
  DisbursementStatus,
  DraftTerms,
} from './types';

export type UnderstandingTarget =
  | 'conflict'
  | 'parties'
  | 'parties_lender'
  | 'parties_borrower'
  | ClarifyField
  | 'disbursement';

export interface ConversationConflict {
  field: keyof DraftTerms;
  existingValue: number | string;
  proposedValue: number | string;
}

export interface ConversationUnderstanding {
  segments: string[];
  parties: {
    lenderName?: string;
    borrowerName?: string;
    pendingNames?: string[];
    roleConflict?: boolean;
  };
  terms: DraftTerms;
  disbursementStatus?: DisbursementStatus;
  pendingConflict?: ConversationConflict;
  lastError?: string;
  repaymentUnresolved?: boolean;
  semanticIssue?: string;
  durationHint?: 'end_of_week';
}

export function createEmptyUnderstanding(): ConversationUnderstanding {
  return {
    segments: [],
    parties: {},
    terms: {},
  };
}

const STOP_NAMES = new Set([
  'i', 'me', 'my', 'you', 'your', 'him', 'her', 'his', 'hers', 'it', 'its',
  'we', 'us', 'they', 'them', 'someone', 'anyone', 'money', 'rupees', 'rs',
  'inr', 'yes', 'no', 'ok', 'okay', 'fine', 'sure', 'haan', 'nahi', 'na',
  'the', 'a', 'an', 'some', 'much', 'many', 'twenty', 'ten', 'hundred',
  'thousand', 'lakh', 'crore', 'interest', 'months', 'month', 'years', 'year',
  'lend', 'lending', 'lends', 'borrow', 'borrowing', 'borrows', 'give', 'giving', 'return',
  'and', 'or', 'is', 'am', 'are', 'was', 'were', 'will', 'who', 'name',
]);

function cleanCandidateName(raw: string): string | undefined {
  const trimmed = raw.replace(/[.,!?;:।"']+$/g, '').trim();
  if (!trimmed) return undefined;
  const lower = trimmed.toLowerCase();
  if (STOP_NAMES.has(lower)) return undefined;
  if (/^\d+$/.test(trimmed)) return undefined;
  const res = normalizeAndValidateName(trimmed);
  return res.valid ? res.normalized : undefined;
}

/**
 * Extracts self-declared or addressed participant names & roles from natural conversation segments.
 * Never invents names or roles when ambiguous.
 */
export function extractPartiesFromUtterance(
  text: string,
  expectedTarget?: UnderstandingTarget
): {
  lenderName?: string;
  borrowerName?: string;
  pendingNames?: string[];
} {
  let lenderName: string | undefined;
  let borrowerName: string | undefined;
  let pendingNames: string[] | undefined;

  const s = text.trim();

  // 1. "My name is Ramesh. I'm lending (to) Suresh..." / "I am Ramesh ... lending Suresh"
  const selfLend = s.match(
    /(?:my\s+name\s+is|i\s+am|i'm)\s+([\p{L}\p{M}][\p{L}\p{M}\s]{0,30}?)[.,]?\s+(?:and\s+)?(?:i\s+am|i'm|i\s+will|i'll)\s+(?:lend|lending|give|giving)/iu
  );
  if (selfLend) {
    lenderName = cleanCandidateName(selfLend[1]);
  }

  // 2. "My name is Suresh. I'm borrowing from Ramesh"
  const selfBorrow = s.match(
    /(?:my\s+name\s+is|i\s+am|i'm)\s+([\p{L}\p{M}][\p{L}\p{M}\s]{0,30}?)[.,]?\s+(?:and\s+)?(?:i\s+am|i'm|i\s+will|i'll)\s+(?:borrow|borrowing|taking)/iu
  );
  if (selfBorrow) {
    borrowerName = cleanCandidateName(selfBorrow[1]);
  }

  // 3. "... lending (to) <Borrower>" (only when followed by a name, not "the money")
  const lendTo = s.match(
    /(?:lending|lend|giving)\s+(?:to\s+)?([\p{L}\p{M}]{2,25})(?=\s+(?:\d|ten|twenty|thirty|forty|fifty|sixty|seventy|eighty|ninety|one|two|three|four|five|six|seven|eight|nine|hundred|thousand|lakh|crore|rs|rupees|₹|$)|[.,!?]|$)/iu
  );
  if (lendTo && !borrowerName) {
    borrowerName = cleanCandidateName(lendTo[1]);
  }

  // 4. "<Lender> is lending (the money) (to <Borrower>)" / "<Lender> lends"
  const subjectLend = s.match(
    /\b([\p{L}\p{M}]{2,25})\s+(?:is\s+)?(?:lending|lends|giving|gives)(?:\s+to\s+([\p{L}\p{M}]{2,25}))?\b/iu
  );
  if (subjectLend) {
    const cLender = cleanCandidateName(subjectLend[1]);
    if (cLender) lenderName = lenderName ?? cLender;
    if (subjectLend[2]) {
      const cBor = cleanCandidateName(subjectLend[2]);
      if (cBor) borrowerName = borrowerName ?? cBor;
    }
  }

  // 5. "<Borrower> is borrowing (the money) (from <Lender>)" / "<Borrower> borrows"
  const subjectBorrow = s.match(
    /\b([\p{L}\p{M}]{2,25})\s+(?:is\s+)?(?:borrowing|borrows|taking)(?:\s+from\s+([\p{L}\p{M}]{2,25}))?\b/iu
  );
  if (subjectBorrow) {
    const cBor = cleanCandidateName(subjectBorrow[1]);
    if (cBor) borrowerName = borrowerName ?? cBor;
    if (subjectBorrow[2]) {
      const cLen = cleanCandidateName(subjectBorrow[2]);
      if (cLen) lenderName = lenderName ?? cLen;
    }
  }

  // 6. "<Lender>, can you lend me ..." (borrower addressing lender)
  const askLender = s.match(
    /^([\p{L}\p{M}]{2,25})\s*,\s*(?:can|could|will|would)\s+you\s+(?:please\s+)?lend\s+me\b/iu
  );
  if (askLender && !lenderName) {
    lenderName = cleanCandidateName(askLender[1]);
  }

  // 7. "Yes, <Borrower>. I'll give it to you" / "Sure, <Borrower>, I'll lend..."
  const replyBorrower = s.match(
    /^(?:yes|yeah|ok|okay|sure|fine|haan|ji)\s*,?\s*([\p{L}\p{M}]{2,25})\s*[.,!]\s*(?:i'll|i\s+will|i\s+can)\s+(?:give|lend)\b/iu
  );
  if (replyBorrower && !borrowerName) {
    borrowerName = cleanCandidateName(replyBorrower[1]);
  }

  // 8. "borrowing from <Lender>" / "taking from <Lender>"
  const borrowFrom = s.match(/(?:borrowing|borrow|taking)\s+from\s+([\p{L}\p{M}]{2,25})\b/iu);
  if (borrowFrom && !lenderName) {
    lenderName = cleanCandidateName(borrowFrom[1]);
  }

  // 9. Hindi: "मेरा नाम रमेश है ... सुरेश को दे" / "राम पैसे दे रहा है" / "कृष्ण उधार ले रहा है"
  const hiSelfLend = s.match(/मेरा\s+नाम\s+([\p{L}\p{M}]{2,25})\s+है/u);
  if (hiSelfLend && !lenderName && /(?:दे\s+रहा|दे\s+रही|उधार\s+दे)/u.test(s)) {
    lenderName = cleanCandidateName(hiSelfLend[1]);
  }
  const hiToBorrower = s.match(/([\p{L}\p{M}]{2,25})\s+को\s+(?:\d|रुपये|पैसे|उधार|दे)/u);
  if (hiToBorrower && !borrowerName) {
    borrowerName = cleanCandidateName(hiToBorrower[1]);
  }
  const hiLending = s.match(/([\p{L}\p{M}]{2,25})\s+(?:पैसे\s+|रुपये\s+)?दे\s+रहा/u);
  if (hiLending && !lenderName) {
    lenderName = cleanCandidateName(hiLending[1]);
  }
  const hiBorrowing = s.match(/([\p{L}\p{M}]{2,25})\s+(?:उधार\s+|पैसे\s+)?ले\s+रहा/u);
  if (hiBorrowing && !borrowerName) {
    borrowerName = cleanCandidateName(hiBorrowing[1]);
  }

  // 10. Two names without roles: "Ram and Krishna" / "राम और कृष्ण" -> store pendingNames, DO NOT guess roles!
  if (!lenderName && !borrowerName) {
    const twoNames = s.match(
      /^(?:names?\s+are\s+)?([\p{L}\p{M}]{2,25})\s+(?:and|&|और)\s+([\p{L}\p{M}]{2,25})[.!?।]*$/iu
    );
    if (twoNames) {
      const n1 = cleanCandidateName(twoNames[1]);
      const n2 = cleanCandidateName(twoNames[2]);
      if (n1 && n2 && n1.toLowerCase() !== n2.toLowerCase()) {
        pendingNames = [n1, n2];
      }
    }
  }

  // 11. Single bare name in direct answer to who is lending / who is borrowing
  if (!lenderName && !borrowerName && !pendingNames) {
    const bare = s.replace(/[.!?।]+$/g, '').trim();
    if (/^[\p{L}\p{M}]{2,25}(?:\s+[\p{L}\p{M}]{2,25})?$/u.test(bare)) {
      const candidate = cleanCandidateName(bare);
      if (candidate) {
        if (expectedTarget === 'parties_lender') {
          lenderName = candidate;
        } else if (expectedTarget === 'parties_borrower') {
          borrowerName = candidate;
        }
      }
    }
  }

  return { lenderName, borrowerName, pendingNames };
}

export function extractDisbursementFromUtterance(
  text: string
): { status?: DisbursementStatus; partialError?: string } {
  const lower = text.toLowerCase();
  if (
    /\b(partial|half|partly|some\s+of\s+the\s+money)\b/i.test(lower) ||
    /(आधा|कुछ\s+हिस्सा)/u.test(text)
  ) {
    return {
      partialError:
        'Partial disbursement is not supported in Vachan v0.1. Please state whether the full amount was received or not yet received.',
    };
  }
  if (
    /\b(not\s+yet|haven't\s+received|hasn't\s+received|not\s+received|will\s+receive\s+later)\b/i.test(
      lower
    ) ||
    /(अभी\s+नहीं\s+मिला|नहीं\s+मिला|बाद\s+में\s+मिलेगा)/u.test(text)
  ) {
    return { status: 'not_yet_received' };
  }
  if (
    /\b(i've\s+received|i\s+have\s+received|received\s+the\s+money|received\s+in\s+full|already\s+received|got\s+the\s+money|got\s+it)\b/i.test(
      lower
    ) ||
    /(मिल\s+गया|मिल\s+गए|पूरा\s+पैसा\s+मिल)/u.test(text)
  ) {
    return { status: 'received_in_full' };
  }
  return {};
}

const PURE_ACKNOWLEDGEMENT =
  /^(?:yes|yeah|yep|ok|okay|fine|sure|that's\s+fine|thats\s+fine|agreed|alright|right|haan|han|ji|theek\s+hai|thik\s+hai|sahi\s+hai|ठीक\s+है|हाँ|जी|जी\s+हाँ)[.!,\s]*$/iu;

function normalizeInvariants(terms: DraftTerms): DraftTerms {
  const out: DraftTerms = { ...terms };
  if (out.rateBps === 0) {
    out.ratePeriod = 'none';
    out.method = 'none';
  } else if (out.rateBps !== undefined && out.rateBps > 0) {
    if (out.ratePeriod === 'none') delete out.ratePeriod;
    if (out.method === 'none') delete out.method;
  }
  return out;
}

/**
 * Accumulates a single spoken/typed conversation segment into the provisional understanding.
 * Distinguishes acknowledgements, new terms, contradictions, and unsupported requests.
 */
export function processConversationSegment(
  current: ConversationUnderstanding,
  rawText: string,
  expectedTarget?: UnderstandingTarget
): ConversationUnderstanding {
  const text = rawText.trim();
  if (!text) return current;

  const next: ConversationUnderstanding = {
    segments: [...current.segments, text],
    parties: { ...current.parties },
    terms: { ...current.terms },
    disbursementStatus: current.disbursementStatus,
    pendingConflict: current.pendingConflict,
    lastError: undefined,
    repaymentUnresolved: current.repaymentUnresolved,
  };

  // Pure conversational acknowledgements ("That's fine", "Okay", "ठीक है") do not mutate terms
  if (PURE_ACKNOWLEDGEMENT.test(text)) {
    return next;
  }

  // 1. Extract participant names & roles
  const partiesFound = extractPartiesFromUtterance(text, expectedTarget);
  let extractedAnything = false;

  if (partiesFound.pendingNames) {
    next.parties.pendingNames = partiesFound.pendingNames;
    next.parties.roleConflict = false;
    extractedAnything = true;
  }
  if (partiesFound.lenderName) {
    if (
      next.parties.lenderName &&
      next.parties.lenderName.toLowerCase() !== partiesFound.lenderName.toLowerCase()
    ) {
      next.parties.roleConflict = true;
    } else {
      next.parties.lenderName = partiesFound.lenderName;
      next.parties.roleConflict = false;
    }
    extractedAnything = true;
  }
  if (partiesFound.borrowerName) {
    if (
      next.parties.borrowerName &&
      next.parties.borrowerName.toLowerCase() !== partiesFound.borrowerName.toLowerCase()
    ) {
      next.parties.roleConflict = true;
    } else {
      next.parties.borrowerName = partiesFound.borrowerName;
      next.parties.roleConflict = false;
    }
    extractedAnything = true;
  }

  // If 2 pendingNames were given and ONE role was just explicitly clarified, assign the other to the remaining role
  if (next.parties.pendingNames && next.parties.pendingNames.length === 2) {
    const [n1, n2] = next.parties.pendingNames;
    if (next.parties.lenderName && !next.parties.borrowerName) {
      const other = n1.toLowerCase() === next.parties.lenderName.toLowerCase() ? n2 : n2.toLowerCase() === next.parties.lenderName.toLowerCase() ? n1 : undefined;
      if (other) { next.parties.borrowerName = other; next.parties.pendingNames = undefined; }
    } else if (next.parties.borrowerName && !next.parties.lenderName) {
      const other = n1.toLowerCase() === next.parties.borrowerName.toLowerCase() ? n2 : n2.toLowerCase() === next.parties.borrowerName.toLowerCase() ? n1 : undefined;
      if (other) { next.parties.lenderName = other; next.parties.pendingNames = undefined; }
    }
  }

  // 2. Extract disbursement status
  const disbFound = extractDisbursementFromUtterance(text);
  if (disbFound.partialError) {
    next.lastError = disbFound.partialError;
    return next;
  }
  if (disbFound.status) {
    next.disbursementStatus = disbFound.status;
    extractedAnything = true;
  }

  // 3. Extract financial terms via frozen language engine
  const expectedField: ClarifyField | undefined =
    expectedTarget &&
    expectedTarget !== 'conflict' &&
    expectedTarget !== 'parties' &&
    expectedTarget !== 'parties_lender' &&
    expectedTarget !== 'parties_borrower' &&
    expectedTarget !== 'disbursement'
      ? expectedTarget
      : undefined;

  // Preserve decimal points and digit grouping. Treat a bare monetary response as a total, not a percentage.
  const barePrincipal = readBarePrincipal(text);
  const repayment = readRepayment(text, expectedTarget === 'rate', next.terms.principalPaise ?? barePrincipal);
  if (repayment.error) {
    next.repaymentUnresolved = true;
    next.lastError = repayment.error;
    return next;
  }
  let termInput = repayment.rest.replace(/[!?।]/g, ' ').replace(/(?<!\d)[.,]|[.,](?!\d)/g, ' ').replace(/\s+/g, ' ').trim();
  if (
    !/\d|\bpercent\b|%/i.test(termInput) &&
    /\b(?:no\s+(?:extra\s+|additional\s+)?interest|without\s+(?:any\s+)?interest|just\s+the\s+(?:money|amount)\s+borrowed|return\s+exactly\s+what\s+i\s+gave\s+you|return\s+the\s+same\s+amount)\b/i.test(
      termInput
    )
  ) {
    termInput = termInput.replace(
      /\b(?:no\s+(?:extra\s+|additional\s+)?interest|without\s+(?:any\s+)?interest|just\s+the\s+(?:money|amount)\s+borrowed|return\s+exactly\s+what\s+i\s+gave\s+you|return\s+the\s+same\s+amount)\b/gi,
      'zero interest'
    );
  }
  const extracted = extractTerms(termInput, { expectedField: repayment.total !== undefined || expectedField === 'rate' && !/%|percent|प्रतिशत|सैकड़ा|saikda|saikra/i.test(termInput) ? undefined : expectedField });
  if (barePrincipal !== undefined && extracted.principalPaise === undefined && !extracted.errors.length && !extracted.ambiguities.length) extracted.principalPaise = barePrincipal;

  if (extracted.unsupportedUnits.length > 0) {
    next.lastError =
      'Vachan v0.1 works in whole months only. Please state the duration in months.';
    return next;
  }
  if (extracted.errors.length > 0) {
    if (repayment.total !== undefined || expectedTarget === 'rate') next.repaymentUnresolved = true;
    next.lastError = extracted.errors[0].message;
    return next;
  }
  if (extracted.ambiguities.length > 0) {
    if (repayment.total !== undefined || expectedTarget === 'rate') next.repaymentUnresolved = true;
    next.lastError = extracted.ambiguities[0].reason;
    return next;
  }

  if (repayment.total !== undefined) {
    const principal = extracted.principalPaise ?? next.terms.principalPaise;
    if ((principal !== undefined && repayment.total < principal) || extracted.rateBps !== undefined ||
        (next.terms.rateBps !== undefined && next.terms.fixedRepaymentPaise === undefined && !next.repaymentUnresolved)) {
      next.repaymentUnresolved = true;
      next.lastError = 'Please state the final total to return, or the agreed percentage.';
      return next;
    }
    if (next.terms.fixedRepaymentPaise !== undefined && next.terms.fixedRepaymentPaise !== repayment.total && !next.repaymentUnresolved) {
      next.pendingConflict = { field: 'fixedRepaymentPaise', existingValue: next.terms.fixedRepaymentPaise, proposedValue: repayment.total };
      return next;
    }
  }
  if (extracted.rateBps !== undefined && next.terms.fixedRepaymentPaise !== undefined && !next.repaymentUnresolved) {
    next.repaymentUnresolved = true;
    next.lastError = 'Please state the final total to return, or the agreed percentage.';
    return next;
  }
  const comparisonTerms = next.repaymentUnresolved && extracted.rateBps !== undefined ? { ...next.terms, rateBps: undefined, ratePeriod: undefined, method: undefined } : next.terms;
  const contradictions = detectContradictions(comparisonTerms, extracted);
  if (contradictions.hasContradiction && contradictions.contradictions.length > 0) {
    const c = contradictions.contradictions[0];
    next.pendingConflict = {
      field: c.field,
      existingValue: c.existingValue,
      proposedValue: c.proposedValue,
    };
    return next;
  }

  if (extracted.principalPaise !== undefined) {
    next.terms.principalPaise = extracted.principalPaise;
    extractedAnything = true;
  }
  if (repayment.total !== undefined) {
    next.terms.fixedRepaymentPaise = repayment.total;
    next.terms.rateBps = 0;
    next.terms.ratePeriod = 'none';
    next.terms.method = 'none';
    next.repaymentUnresolved = false;
    extractedAnything = true;
  }
  if (extracted.rateBps !== undefined) {
    delete next.terms.fixedRepaymentPaise;
    if (next.repaymentUnresolved) {
      delete next.terms.ratePeriod;
      delete next.terms.method;
    }
    next.repaymentUnresolved = false;
    next.terms.rateBps = extracted.rateBps;
    extractedAnything = true;
  }
  if (extracted.ratePeriod !== undefined && extracted.ratePeriod !== 'missing') {
    next.terms.ratePeriod = extracted.ratePeriod;
    extractedAnything = true;
  }
  if (extracted.method !== undefined) {
    next.terms.method = extracted.method;
    extractedAnything = true;
  }
  if (extracted.durationMonths !== undefined) {
    next.terms.durationMonths = extracted.durationMonths;
    extractedAnything = true;
  }

  next.terms = normalizeInvariants(next.terms);

  if (expectedTarget && !extractedAnything) {
    next.lastError =
      'I could not understand that answer. Please try again clearly.';
  }
  return next;
}

export function resolveUnderstandingConflict(
  current: ConversationUnderstanding,
  choice: 'keep_existing' | 'use_proposed'
): ConversationUnderstanding {
  if (!current.pendingConflict) return current;
  let nextTerms = { ...current.terms };
  if (choice === 'use_proposed') {
    (nextTerms as any)[current.pendingConflict.field] = current.pendingConflict.proposedValue;
  }
  nextTerms = normalizeInvariants(nextTerms);
  return {
    ...current,
    terms: nextTerms,
    pendingConflict: undefined,
    lastError: undefined,
  };
}

export interface ClarificationPrompt {
  target: UnderstandingTarget;
  text: string;
}

/**
 * Inspects accumulated understanding and returns the next plain-language spoken question
 * for whatever remains missing, ambiguous, or conflicting (or null if complete).
 */
export function getNextClarificationQuestion(
  u: ConversationUnderstanding,
  lang: 'hi' | 'en'
): ClarificationPrompt | null {
  const isHi = lang === 'hi';

  if (u.pendingConflict) {
    const c = u.pendingConflict;
    let existingLabel = String(c.existingValue);
    let proposedLabel = String(c.proposedValue);
    if (c.field === 'principalPaise' || c.field === 'fixedRepaymentPaise') {
      existingLabel = formatINR(Number(c.existingValue));
      proposedLabel = formatINR(Number(c.proposedValue));
    } else if (c.field === 'rateBps') {
      existingLabel = `${Number(c.existingValue) / 100}%`;
      proposedLabel = `${Number(c.proposedValue) / 100}%`;
    }
    return {
      target: 'conflict',
      text: isHi
        ? `दो अलग बातें आई हैं: ${existingLabel} या ${proposedLabel}। कृपया साफ बताइए कौन-सा सही है?`
        : `Two different values were mentioned: ${existingLabel} or ${proposedLabel}. Which one should we use?`,
    };
  }

  if (u.parties.pendingNames && u.parties.pendingNames.length === 2 && !u.parties.lenderName) {
    const [n1, n2] = u.parties.pendingNames;
    return {
      target: 'parties_lender',
      text: isHi
        ? `पैसा कौन दे रहा है — ${n1} या ${n2}?`
        : `Who is lending the money — ${n1} or ${n2}?`,
    };
  }

  if (u.parties.roleConflict || (!u.parties.lenderName && !u.parties.borrowerName)) {
    return {
      target: 'parties',
      text: isHi
        ? 'कृपया साफ बताइए: पैसा कौन दे रहा है और कौन उधार ले रहा है?'
        : 'Who is lending the money, and who is borrowing it?',
    };
  }

  if (!u.parties.lenderName) {
    return {
      target: 'parties_lender',
      text: isHi ? 'पैसा कौन दे रहा है?' : 'Who is lending the money?',
    };
  }

  if (!u.parties.borrowerName) {
    return {
      target: 'parties_borrower',
      text: isHi ? 'पैसा कौन उधार ले रहा है?' : 'Who is borrowing the money?',
    };
  }

  if (u.terms.principalPaise === undefined) {
    return {
      target: 'principal',
      text: isHi
        ? 'कितने रुपये उधार दिए जा रहे हैं?'
        : 'How much money is being lent?',
    };
  }

  if (u.repaymentUnresolved || (u.terms.fixedRepaymentPaise !== undefined && u.terms.fixedRepaymentPaise < u.terms.principalPaise!) || u.terms.rateBps === undefined) {
    return {
      target: 'rate',
      text: isHi
        ? 'कुल कितने रुपये वापस देने हैं?'
        : 'How much will be returned in total, including any extra interest?',
    };
  }

  if (u.terms.rateBps > 0 && u.terms.ratePeriod === undefined) {
    return {
      target: 'ratePeriod',
      text: isHi
        ? 'यह ब्याज हर महीने लगेगा या हर साल?'
        : 'Does that interest apply every month, or every year?',
    };
  }

  if (u.terms.rateBps > 0 && u.terms.method === undefined) {
    return {
      target: 'method',
      text: isHi
        ? 'क्या ब्याज सिर्फ़ मूल रकम पर लगेगा (साधारण ब्याज), या हर महीने बचे ब्याज पर भी ब्याज जुड़ेगा (चक्रवृद्धि)?'
        : 'Is that simple interest on the original amount only, or compound interest where unpaid interest adds up each month?',
    };
  }

  if (u.terms.durationMonths === undefined) {
    return {
      target: 'durationMonths',
      text: isHi
        ? 'पैसे कितने महीनों में लौटाए जाएँगे?'
        : 'In how many months will the money be returned?',
    };
  }

  if (u.disbursementStatus === undefined) {
    return {
      target: 'disbursement',
      text: isHi
        ? `क्या ${u.parties.borrowerName} को पूरा पैसा पहले ही मिल चुका है, या अभी मिलना बाकी है?`
        : `Has ${u.parties.borrowerName} already received the money in full, or not yet?`,
    };
  }

  return null;
}

/**
 * Generates a plain-language spoken summary of the finalized agreement for Review.
 */
export function buildSpokenAgreementSummary(params: {
  lang: 'hi' | 'en';
  compact?: boolean;
  lenderName: string;
  borrowerName: string;
  principalPaise: number;
  totalPaise: number;
  fixedRepaymentPaise?: number;
  rateBps: number;
  ratePeriod: 'month' | 'year' | 'none';
  method: 'simple' | 'compound_monthly' | 'none';
  durationMonths: number;
  durationDays?: number;
  disbursementStatus: DisbursementStatus;
}): string {
  const {
    lang,
    lenderName,
    borrowerName,
    principalPaise,
    totalPaise,
    rateBps,
    ratePeriod,
    method,
    durationMonths,
    disbursementStatus,
  } = params;

  if(params.compact){
    const duration=repaymentDuration(durationMonths,params.durationDays,lang);
    const loan=amountToWords(principalPaise,lang), total=amountToWords(totalPaise,lang);
    const received=disbursementStatus==='received_in_full';
    if(lang==='hi'){
      const rate=params.fixedRepaymentPaise!==undefined?'वापसी की रकम तय है, अलग ब्याज दर नहीं।':rateBps===0?'ब्याज नहीं।':`ब्याज ${rateBps/100} प्रतिशत ${ratePeriod==='month'?'महीने':'साल'} का, ${method==='simple'?'साधारण':'मासिक चक्रवृद्धि'}।`;
      return `${lenderName} ने ${borrowerName} को ${loan} उधार देने पर सहमति दी है। पूरा पैसा मिलने के ${duration} बाद एक बार में ${total} लौटाने हैं। ${received?'पूरा पैसा मिल गया है।':'पैसा अभी नहीं मिला।'} ${rate}`;
    }
    const rate=params.fixedRepaymentPaise!==undefined?'Fixed total, no separate interest rate.':rateBps===0?'No interest.':`Interest is ${rateBps/100} percent per ${ratePeriod}, ${method==='simple'?'simple':'compounded monthly'}.`;
    return `${lenderName} lends ${borrowerName} ${loan}. Repay ${total} in one payment ${duration} after receiving the full amount. ${received?'Money received.':'Money not yet received.'} ${rate}`;
  }

  if (lang === 'hi') {
    const interestLine =
      params.fixedRepaymentPaise !== undefined ? 'वापसी की कुल रकम तय है। कोई अलग प्रतिशत तय नहीं हुआ है।' : rateBps === 0
        ? 'इस पर कोई अतिरिक्त ब्याज नहीं है।'
        : `ब्याज दर ${rateBps / 100} प्रतिशत ${ratePeriod === 'month' ? 'प्रति माह' : 'प्रति वर्ष'} (${method === 'simple' ? 'साधारण ब्याज' : 'चक्रवृद्धि मासिक'}) है।`;
    const disbLine =
      disbursementStatus === 'received_in_full'
        ? `${borrowerName} को पूरा पैसा मिल चुका है।`
        : `${borrowerName} को पैसा अभी मिलना बाकी है।`;
    return `${lenderName}, ${borrowerName} को ${amountToWords(principalPaise, 'hi')} दे रहे हैं। ${borrowerName} ${repaymentDuration(durationMonths, params.durationDays, 'hi')} बाद कुल ${amountToWords(totalPaise, 'hi')} लौटाएँगे। ${interestLine} ${disbLine} वापसी की अवधि पूरा पैसा मिलने के बाद शुरू होती है। क्या यह सारी जानकारी सही है?`;
  }

  const interestLine =
    params.fixedRepaymentPaise !== undefined ? 'The total repayment is fixed. No separate percentage was agreed.' : rateBps === 0
      ? 'There is no additional interest.'
      : `The interest is ${rateBps / 100} percent per ${ratePeriod} (${method === 'simple' ? 'simple interest' : 'compound monthly'}).`;
  const disbLine =
    disbursementStatus === 'received_in_full'
      ? `${borrowerName} has already received the money in full.`
      : `${borrowerName} has not yet received the money.`;
  return `${lenderName} is lending ${borrowerName} ${amountToWords(principalPaise, 'en')}. ${borrowerName} will return ${amountToWords(totalPaise, 'en')} after ${repaymentDuration(durationMonths, params.durationDays, 'en')}. ${interestLine} ${disbLine} The repayment period starts when the full amount is received. Is this information correct?`;
}
