import { describe, it, expect } from 'vitest';
import {
  createEmptyUnderstanding,
  processConversationSegment,
  resolveUnderstandingConflict,
  getNextClarificationQuestion,
  buildSpokenAgreementSummary,
} from '../../src/engines/conversation/understanding';

describe('Conversation Understanding Layer (Multi-utterance & Spoken Q&A)', () => {
  it('completes the exact mandatory founder test conversation without typing', () => {
    let u = createEmptyUnderstanding();

    // Participant A: "My name is Ramesh. I'm lending Suresh twenty thousand rupees."
    u = processConversationSegment(
      u,
      "My name is Ramesh. I'm lending Suresh twenty thousand rupees."
    );
    expect(u.parties.lenderName).toBe('Ramesh');
    expect(u.parties.borrowerName).toBe('Suresh');
    expect(u.terms.principalPaise).toBe(2000000);

    // Participant B: "I'll return the money in six months."
    u = processConversationSegment(u, "I'll return the money in six months.");
    expect(u.terms.durationMonths).toBe(6);

    // Participant A: "That's fine."
    u = processConversationSegment(u, "That's fine.");
    expect(u.lastError).toBeUndefined();

    // Vachan asks verbally about missing interest
    const q1 = getNextClarificationQuestion(u, 'en');
    expect(q1?.target).toBe('rate');

    // Participant A: "No interest."
    u = processConversationSegment(u, 'No interest.', 'rate');
    expect(u.terms.rateBps).toBe(0);
    expect(u.terms.ratePeriod).toBe('none');
    expect(u.terms.method).toBe('none');

    // Vachan asks verbally about disbursement
    const q2 = getNextClarificationQuestion(u, 'en');
    expect(q2?.target).toBe('disbursement');

    // Participant B: "I've received the money."
    u = processConversationSegment(u, "I've received the money.", 'disbursement');
    expect(u.disbursementStatus).toBe('received_in_full');

    // All complete!
    expect(getNextClarificationQuestion(u, 'en')).toBeNull();

    const summary = buildSpokenAgreementSummary({
      lang: 'en',
      lenderName: u.parties.lenderName!,
      borrowerName: u.parties.borrowerName!,
      principalPaise: u.terms.principalPaise!,
      totalPaise: 2000000,
      rateBps: 0,
      ratePeriod: 'none',
      method: 'none',
      durationMonths: 6,
      disbursementStatus: 'received_in_full',
    });
    expect(summary).toContain('Ramesh is lending Suresh twenty thousand rupees');
    expect(summary).toContain('There is no additional interest');
  });

  it('accumulates contextual references across speakers in any order', () => {
    let u = createEmptyUnderstanding();
    u = processConversationSegment(u, 'Ramesh, can you lend me twenty thousand rupees?');
    expect(u.parties.lenderName).toBe('Ramesh');
    expect(u.terms.principalPaise).toBe(2000000);

    u = processConversationSegment(u, "Yes, Suresh. I'll give it to you.");
    expect(u.parties.borrowerName).toBe('Suresh');

    u = processConversationSegment(u, "I'll return it in six months.");
    expect(u.terms.durationMonths).toBe(6);

    u = processConversationSegment(u, 'Fine. No interest.');
    expect(u.terms.rateBps).toBe(0);
  });

  it('retains contradictions instead of arbitrarily picking first or latest', () => {
    let u = createEmptyUnderstanding();
    u = processConversationSegment(u, 'My name is Ramesh. I am lending Suresh 10000 rupees.');
    u = processConversationSegment(u, 'Actually 15000 rupees.');
    expect(u.pendingConflict?.field).toBe('principalPaise');
    expect(u.pendingConflict?.existingValue).toBe(1000000);
    expect(u.pendingConflict?.proposedValue).toBe(1500000);

    const q = getNextClarificationQuestion(u, 'en');
    expect(q?.target).toBe('conflict');

    u = resolveUnderstandingConflict(u, 'use_proposed');
    expect(u.terms.principalPaise).toBe(1500000);
    expect(u.pendingConflict).toBeUndefined();
  });

  it('asks plain-language clarification questions for interest-bearing loans and Hindi', () => {
    let u = createEmptyUnderstanding();
    u = processConversationSegment(u, 'मेरा नाम रमेश है और सुरेश को 10000 रुपये दे रहा हूँ।');
    expect(u.parties.lenderName).toBe('रमेश');
    expect(u.parties.borrowerName).toBe('सुरेश');

    u = processConversationSegment(u, '2 percent');
    expect(getNextClarificationQuestion(u, 'hi')?.target).toBe('ratePeriod');
    u = processConversationSegment(u, 'monthly', 'ratePeriod');
    expect(getNextClarificationQuestion(u, 'en')?.target).toBe('method');
    u = processConversationSegment(u, 'simple', 'method');
    expect(getNextClarificationQuestion(u, 'en')?.target).toBe('durationMonths');
    u = processConversationSegment(u, '6 months', 'durationMonths');
    expect(getNextClarificationQuestion(u, 'hi')?.target).toBe('disbursement');
    u = processConversationSegment(u, 'half received', 'disbursement');
    expect(u.lastError).toContain('Partial disbursement');
    u = processConversationSegment(u, 'not yet', 'disbursement');
    expect(getNextClarificationQuestion(u, 'en')).toBeNull();

    const hiSummary = buildSpokenAgreementSummary({
      lang: 'hi',
      lenderName: 'रमेश',
      borrowerName: 'सुरेश',
      principalPaise: 1000000,
      totalPaise: 1120000,
      rateBps: 200,
      ratePeriod: 'month',
      method: 'simple',
      durationMonths: 6,
      disbursementStatus: 'not_yet_received',
    });
    expect(hiSummary).toContain('रमेश');

    // Unsupported days refusal & role conflict
    const uDays = processConversationSegment(createEmptyUnderstanding(), '30 days');
    expect(uDays.lastError).toContain('whole months');
  });

  it('handles Ram and Krishna role disambiguation without guessing from two names alone', () => {
    // 1. "Ram and Krishna." -> must NOT guess roles
    let u = processConversationSegment(createEmptyUnderstanding(), 'Ram and Krishna.');
    expect(u.parties.pendingNames).toEqual(['Ram', 'Krishna']);
    expect(u.parties.lenderName).toBeUndefined();
    expect(u.parties.borrowerName).toBeUndefined();
    const q1 = getNextClarificationQuestion(u, 'en');
    expect(q1?.target).toBe('parties_lender');
    expect(q1?.text).toContain('Ram or Krishna');

    // 2. "Ram is lending the money." -> assigns Ram as lender and Krishna as borrower
    u = processConversationSegment(u, 'Ram is lending the money.', q1?.target);
    expect(u.parties.lenderName).toBe('Ram');
    expect(u.parties.borrowerName).toBe('Krishna');

    // 3. Separate single-role utterances without prior pendingNames
    let u2 = processConversationSegment(createEmptyUnderstanding(), 'Ram is lending the money.');
    expect(u2.parties.lenderName).toBe('Ram');
    expect(u2.parties.borrowerName).toBeUndefined();
    expect(getNextClarificationQuestion(u2, 'en')?.target).toBe('parties_borrower');

    u2 = processConversationSegment(u2, 'Krishna is borrowing the money.', 'parties_borrower');
    expect(u2.parties.borrowerName).toBe('Krishna');

    // 4. Combined utterance: "Ram is lending the money and Krishna is borrowing the money."
    const u3 = processConversationSegment(
      createEmptyUnderstanding(),
      'Ram is lending the money and Krishna is borrowing the money.'
    );
    expect(u3.parties.lenderName).toBe('Ram');
    expect(u3.parties.borrowerName).toBe('Krishna');
  });
});
