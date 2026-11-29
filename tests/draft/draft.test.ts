import { describe, it, expect, beforeEach, vi } from 'vitest';
import {
  DRAFT_STORAGE_KEY,
  DRAFT_TTL_MS,
  saveDraft,
  loadValidDraft,
  clearDraft,
  resumeTarget,
  buildDraftFromState,
} from '../../src/engines/draft/draft';
import {
  createInitialState,
  conversationReducer,
} from '../../src/engines/conversation/reducer';

describe('Draft Persistence & Recovery (SPEC 12, Pass 4 §11–12 & §16)', () => {
  const store = new Map<string, string>();
  const mockStorage: Storage = {
    get length() {
      return store.size;
    },
    clear: () => store.clear(),
    getItem: (k: string) => (store.has(k) ? store.get(k)! : null),
    setItem: (k: string, v: string) => {
      store.set(k, String(v));
    },
    removeItem: (k: string) => {
      store.delete(k);
    },
    key: (i: number) => Array.from(store.keys())[i] ?? null,
  };

  beforeEach(() => {
    store.clear();
    Object.defineProperty(window, 'localStorage', {
      value: mockStorage,
      configurable: true,
      writable: true,
    });
    vi.restoreAllMocks();
  });

  const makeLiveReviewState = () => {
    let s = createInitialState('en-IN', 'live');
    s = conversationReducer(s, { type: 'START_AGREEMENT', mode: 'live' });
    s = conversationReducer(s, { type: 'CONSENT_BORROWER' });
    s = conversationReducer(s, { type: 'CONSENT_LENDER' });
    s = conversationReducer(s, { type: 'PROCEED_FROM_CONSENT' });
    s = conversationReducer(s, {
      type: 'SUBMIT_PARTIES',
      lenderName: 'Test Lender',
      borrowerName: 'Test Borrower',
    });
    s = conversationReducer(s, {
      type: 'SUBMIT_COLLECT_UTTERANCE',
      text: '10000 rupees 2 percent per month simple interest 12 months',
    });
    s = conversationReducer(s, { type: 'SUBMIT_DISBURSEMENT', status: 'received_in_full' });
    return s;
  };

  it('returns null when storage is empty', () => {
    expect(loadValidDraft()).toBeNull();
  });

  it('rejects and clears expired drafts (> 24 hours)', () => {
    const state = makeLiveReviewState();
    const t0 = 1_700_000_000_000;
    saveDraft(state, t0);

    // Within 24h -> valid, and reading does NOT extend expiry
    const d1 = loadValidDraft(t0 + DRAFT_TTL_MS - 1000);
    expect(d1).not.toBeNull();
    expect(d1?.savedAtMs).toBe(t0);

    // Past 24h -> expired and cleared
    expect(loadValidDraft(t0 + DRAFT_TTL_MS + 1)).toBeNull();
    expect(window.localStorage.getItem(DRAFT_STORAGE_KEY)).toBeNull();
  });

  it('rejects corrupt JSON, unknown schema versions, and invalid field values', () => {
    window.localStorage.setItem(DRAFT_STORAGE_KEY, '{bad-json');
    expect(loadValidDraft()).toBeNull();
    expect(window.localStorage.getItem(DRAFT_STORAGE_KEY)).toBeNull();

    window.localStorage.setItem(
      DRAFT_STORAGE_KEY,
      JSON.stringify({ schema: 'vachan.draft.v99', savedAtMs: Date.now() })
    );
    expect(loadValidDraft()).toBeNull();

    // Invalid zero-interest invariant (rateBps=0 with method='simple')
    window.localStorage.setItem(
      DRAFT_STORAGE_KEY,
      JSON.stringify({
        schema: 'vachan.draft.v1',
        savedAtMs: Date.now(),
        step: 'REVIEW',
        language: 'en-IN',
        inputMode: 'typed',
        mode: 'live',
        parties: { lenderName: 'A', borrowerName: 'B' },
        acceptedTerms: { principalPaise: 1000000, rateBps: 0, ratePeriod: 'none', method: 'simple', durationMonths: 12 },
        disbursementStatus: 'received_in_full',
      })
    );
    expect(loadValidDraft()).toBeNull();
  });

  it('handles localStorage throwing errors gracefully without crashing', () => {
    vi.spyOn(mockStorage, 'getItem').mockImplementation(() => {
      throw new Error('SecurityError');
    });
    vi.spyOn(mockStorage, 'setItem').mockImplementation(() => {
      throw new Error('QuotaExceededError');
    });
    vi.spyOn(mockStorage, 'removeItem').mockImplementation(() => {
      throw new Error('SecurityError');
    });

    const state = makeLiveReviewState();
    expect(() => saveDraft(state)).not.toThrow();
    expect(loadValidDraft()).toBeNull();
    expect(() => clearDraft()).not.toThrow();
  });

  it('computes pure resumeTarget in exact order: PARTIES -> CLARIFY -> DISBURSEMENT -> REVIEW', () => {
    const base = buildDraftFromState(makeLiveReviewState(), 1000)!;
    expect(resumeTarget(base)).toEqual({ step: 'REVIEW' });

    const noDisb = { ...base, disbursementStatus: undefined };
    expect(resumeTarget(noDisb)).toEqual({ step: 'DISBURSEMENT' });

    const noDur = {
      ...noDisb,
      acceptedTerms: { ...noDisb.acceptedTerms, durationMonths: undefined },
    };
    expect(resumeTarget(noDur)).toEqual({ step: 'CLARIFY', field: 'durationMonths' });

    const noRate = {
      ...noDur,
      acceptedTerms: { principalPaise: 1000000 },
    };
    expect(resumeTarget(noRate)).toEqual({ step: 'CLARIFY', field: 'rate' });

    const noParties = {
      ...noRate,
      parties: { lenderName: '', borrowerName: 'Test Borrower' },
    };
    expect(resumeTarget(noParties)).toEqual({ step: 'PARTIES' });
  });

  it('recovers drafts saved during COMPREHENSION or after borrower confirmation to REVIEW without restoring confirmations', () => {
    let s = makeLiveReviewState();
    const rev = s.reviewRevision;
    s = conversationReducer(s, { type: 'PROCEED_TO_BORROWER_HANDOFF', revision: rev });
    s = conversationReducer(s, { type: 'CONFIRM_BORROWER_HANDOFF', revision: rev });
    // Save during COMPREHENSION
    saveDraft(s, 1000);
    const loadedComp = loadValidDraft(2000)!;
    expect(resumeTarget(loadedComp)).toEqual({ step: 'REVIEW' });

    // Confirm borrower -> save during HANDOFF_LENDER
    s = conversationReducer(s, { type: 'SUBMIT_COMPREHENSION', answerPaise: 1240000, revision: rev });
    s = conversationReducer(s, {
      type: 'SUBMIT_BORROWER_CONFIRMATION',
      decision: 'tap_agree',
      at: '2026-11-29T10:00:00.000Z',
      via: 'tap',
      revision: rev,
    });
    saveDraft(s, 1000);
    const rawStored = window.localStorage.getItem(DRAFT_STORAGE_KEY)!;
    expect(rawStored).not.toContain('confirmations');
    expect(rawStored).not.toContain('comprehension');
    expect(rawStored).not.toContain('privateKey');

    const loadedConf = loadValidDraft(2000)!;
    expect(resumeTarget(loadedConf)).toEqual({ step: 'REVIEW' });

    // Recovery requires both consent taps again before reaching REVIEW
    let rec = createInitialState('en-IN');
    rec = conversationReducer(rec, {
      type: 'START_RECOVERY_CONSENT',
      parties: loadedConf.parties,
      acceptedTerms: loadedConf.acceptedTerms,
      disbursementStatus: loadedConf.disbursementStatus,
      language: loadedConf.language,
      inputMode: loadedConf.inputMode,
    });
    expect(rec.step).toBe('CONSENT');
    expect(rec.confirmations.borrower).toBeUndefined();
    expect(rec.comprehension.result).toBeUndefined();

    rec = conversationReducer(rec, { type: 'CONSENT_BORROWER' });
    rec = conversationReducer(rec, { type: 'CONSENT_LENDER' });
    rec = conversationReducer(rec, { type: 'PROCEED_FROM_CONSENT' });
    expect(rec.step).toBe('REVIEW');
  });

  it('never writes, reads, or overwrites live drafts during demo sessions', () => {
    const live = makeLiveReviewState();
    saveDraft(live, 1000);

    let demo = createInitialState('en-IN', 'demo');
    demo = conversationReducer(demo, { type: 'START_AGREEMENT', mode: 'demo' });
    demo = conversationReducer(demo, { type: 'CONSENT_BORROWER' });
    demo = conversationReducer(demo, { type: 'CONSENT_LENDER' });
    demo = conversationReducer(demo, { type: 'PROCEED_FROM_CONSENT' });
    demo = conversationReducer(demo, {
      type: 'SUBMIT_PARTIES',
      lenderName: 'Demo Lender',
      borrowerName: 'Demo Borrower',
    });
    saveDraft(demo, 2000);

    const loaded = loadValidDraft(2000);
    expect(loaded?.parties.lenderName).toBe('Test Lender');
  });

  it('A2: normalizes recovered draft names and routes invalid/overlong names to PARTIES or discards them', () => {
    const base = buildDraftFromState(makeLiveReviewState(), 1000)!;
    const dirtyDraft = {
      ...base,
      parties: {
        lenderName: '  Ravi   Kumar\u0007 ',
        borrowerName: 'Sita\u0000',
      },
    };
    window.localStorage.setItem(DRAFT_STORAGE_KEY, JSON.stringify(dirtyDraft));

    const loaded = loadValidDraft(2000);
    expect(loaded).not.toBeNull();
    expect(loaded?.parties.lenderName).toBe('Ravi Kumar');
    expect(loaded?.parties.borrowerName).toBe('Sita');
    expect(resumeTarget(loaded!)).toEqual({ step: 'REVIEW' });

    // Empty-after-control-char-strip routes to PARTIES
    const emptyAfterStrip = {
      ...base,
      parties: { lenderName: '\u0000\u0007', borrowerName: 'Sita' },
    };
    window.localStorage.setItem(DRAFT_STORAGE_KEY, JSON.stringify(emptyAfterStrip));
    const loadedEmpty = loadValidDraft(2000)!;
    expect(loadedEmpty.parties.lenderName).toBe('');
    expect(resumeTarget(loadedEmpty)).toEqual({ step: 'PARTIES' });

    // Raw name > 200 chars is rejected by DraftSchema and discarded
    const overlongRaw = {
      ...base,
      parties: { lenderName: 'a'.repeat(205), borrowerName: 'Sita' },
    };
    window.localStorage.setItem(DRAFT_STORAGE_KEY, JSON.stringify(overlongRaw));
    expect(loadValidDraft(2000)).toBeNull();
  });
});
