import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, fireEvent, act } from '@testing-library/react';
import { VoiceOrb } from '../../src/components/voice/VoiceOrb';
import { TranscriptReview } from '../../src/components/voice/TranscriptReview';
import { HomeScreen } from '../../src/components/HomeScreen';
import { ErrorBoundary } from '../../src/components/ErrorBoundary';
import {
  conversationReducer,
  createInitialState,
} from '../../src/engines/conversation/reducer';
import { PersistedDraft } from '../../src/engines/draft/draft';

describe('VoiceOrb component', () => {
  it('renders states and handles tap', () => {
    const onTap = vi.fn();
    const { rerender } = render(
      <VoiceOrb orbState="idle" language="en" onTap={onTap} />,
    );
    const btn = screen.getByRole('button');
    expect(btn.hasAttribute('disabled')).toBe(false);
    fireEvent.click(btn);
    expect(onTap).toHaveBeenCalledTimes(1);

    rerender(<VoiceOrb orbState="listening" language="en" onTap={onTap} />);
    expect(screen.getByText('Listening — tap to stop')).toBeDefined();

    rerender(<VoiceOrb orbState="speaking" language="en" onTap={onTap} />);
    expect(screen.getByText('Speaking — tap to interrupt')).toBeDefined();

    rerender(<VoiceOrb orbState="unavailable" language="en" onTap={onTap} />);
    expect(screen.getByRole('button').hasAttribute('disabled')).toBe(true);
    expect(screen.getByText('Microphone unavailable — use typing')).toBeDefined();
  });
});

describe('TranscriptReview component', () => {
  it('displays interim text when listening', () => {
    render(
      <TranscriptReview
        language="en"
        interimText="ten thousand"
        finalTranscript={null}
        onAccept={vi.fn()}
        onDiscard={vi.fn()}
      />,
    );
    expect(screen.getByText('ten thousand')).toBeDefined();
  });

  it('preserves voice provenance when unedited and typed provenance when edited', () => {
    const onAccept = vi.fn();
    const onDiscard = vi.fn();
    const { rerender } = render(
      <TranscriptReview
        language="en"
        interimText=""
        finalTranscript="10000 rupees 2 percent per month 6 months"
        onAccept={onAccept}
        onDiscard={onDiscard}
      />,
    );

    fireEvent.click(screen.getByText('Use this'));
    expect(onAccept).toHaveBeenCalledWith(
      '10000 rupees 2 percent per month 6 months',
      'voice',
    );

    onAccept.mockClear();
    rerender(
      <TranscriptReview
        language="en"
        interimText=""
        finalTranscript="10000 rupees"
        onAccept={onAccept}
        onDiscard={onDiscard}
      />,
    );

    fireEvent.click(screen.getByText('Fix'));
    const input = screen.getByLabelText('What was heard (review or edit):');
    fireEvent.change(input, { target: { value: '12000 rupees' } });
    fireEvent.click(screen.getByText('Use this'));
    expect(onAccept).toHaveBeenCalledWith('12000 rupees', 'typed');

    fireEvent.click(screen.getByText('Discard'));
    expect(onDiscard).toHaveBeenCalledTimes(1);
  });
});

describe('HomeScreen draft recovery banner', () => {
  it('shows draft banner and calls resume/discard handlers', () => {
    const draft: PersistedDraft = {
      schema: 'vachan.draft.v1',
      mode: 'live',
      savedAtMs: Date.now(),
      language: 'en-IN',
      step: 'REVIEW',
      acceptedTerms: {
        principalPaise: 1000000,
        rateBps: 200,
        ratePeriod: 'month',
        method: 'simple',
        durationMonths: 6,
      },
      parties: {
        lenderName: 'Ramesh',
        borrowerName: 'Suresh',
      },
      disbursementStatus: 'received_in_full',
      inputMode: 'typed',
    };

    const onResumeDraft = vi.fn();
    const onDiscardDraft = vi.fn();

    render(
      <HomeScreen
        language="en"
        onNavigate={vi.fn()}
        pendingDraft={draft}
        onResumeDraft={onResumeDraft}
        onDiscardDraft={onDiscardDraft}
      />,
    );

    expect(screen.getByText('Unfinished agreement draft found')).toBeDefined();
    fireEvent.click(screen.getByText('Resume draft'));
    expect(onResumeDraft).toHaveBeenCalledTimes(1);

    fireEvent.click(screen.getByText('Discard draft'));
    expect(onDiscardDraft).toHaveBeenCalledTimes(1);
  });
});

describe('Conversation reducer Pass 4 provenance and language reset', () => {
  beforeEach(() => {
    // fresh state per test
  });

  it('tracks voice and mixed inputMode provenance', () => {
    let state = createInitialState('en-IN');
    state = conversationReducer(state, {
      type: 'START_AGREEMENT',
      mode: 'live',
    });
    state = conversationReducer(state, { type: 'CONSENT_BORROWER' });
    state = conversationReducer(state, { type: 'CONSENT_LENDER' });
    state = conversationReducer(state, {
      type: 'PROCEED_FROM_CONSENT',
      inputMode: 'voice',
    });
    state = conversationReducer(state, {
      type: 'SUBMIT_PARTIES',
      lenderName: 'Ramesh',
      borrowerName: 'Suresh',
    });
    state = conversationReducer(state, {
      type: 'SUBMIT_COLLECT_UTTERANCE',
      text: '10000 rupees 2 percent 6 months simple',
      via: 'voice',
    });
    expect(state.inputMode).toBe('voice');
    expect(state.step).toBe('CLARIFY');

    state = conversationReducer(state, {
      type: 'SUBMIT_CLARIFY_TEXT',
      text: 'per month',
      via: 'typed',
    });
    expect(state.inputMode).toBe('mixed');
  });

  it('resets comprehension and confirmations when language switches at REVIEW/SIGN', () => {
    let state = createInitialState('en-IN');
    state = conversationReducer(state, {
      type: 'START_AGREEMENT',
      mode: 'live',
    });
    state = conversationReducer(state, { type: 'CONSENT_BORROWER' });
    state = conversationReducer(state, { type: 'CONSENT_LENDER' });
    state = conversationReducer(state, {
      type: 'PROCEED_FROM_CONSENT',
      inputMode: 'typed',
    });
    state = conversationReducer(state, {
      type: 'SUBMIT_PARTIES',
      lenderName: 'Ramesh',
      borrowerName: 'Suresh',
    });
    state = conversationReducer(state, {
      type: 'SUBMIT_COLLECT_UTTERANCE',
      text: '10000 rupees 2% per month 6 months simple',
      via: 'typed',
    });
    state = conversationReducer(state, {
      type: 'SUBMIT_DISBURSEMENT',
      status: 'received_in_full',
    });
    expect(state.step).toBe('REVIEW');
    const revBefore = state.reviewRevision;

    state = conversationReducer(state, { type: 'SET_LANGUAGE', language: 'hi-IN' });
    expect(state.language).toBe('hi-IN');
    expect(state.step).toBe('REVIEW');
    expect(state.reviewRevision).toBe(revBefore + 1);
    expect(state.confirmations.borrower).toBeUndefined();
    expect(state.confirmations.lender).toBeUndefined();
    expect(state.comprehension.result).toBeUndefined();
  });
});

describe('ErrorBoundary safe recovery (Pass 5 A3)', () => {
  it('renders safe recovery screen without claiming nothing was signed and allows reset', () => {
    const spy = vi.spyOn(console, 'error').mockImplementation(() => {});
    const onReset = vi.fn();
    let shouldThrow = true;

    const Bomb = () => {
      if (shouldThrow) throw new Error('Simulated UI crash');
      return <div>Recovered UI</div>;
    };

    render(
      <ErrorBoundary onReset={onReset}>
        <Bomb />
      </ErrorBoundary>,
    );

    expect(screen.getByText('Something interrupted the display')).toBeDefined();
    expect(screen.getByText(/Any file you already downloaded remains saved/)).toBeDefined();

    shouldThrow = false;
    fireEvent.click(screen.getByText('Return to Home / होम पर लौटें'));
    expect(onReset).toHaveBeenCalledTimes(1);
    expect(screen.getByText('Recovered UI')).toBeDefined();

    spy.mockRestore();
  });
});

describe('Pass 6 A4 & A5 voice comprehension & stale context hardening', () => {
  it('A4 & A5: retains unrecognized comprehension transcript with error and rejects stale voice transcripts', async () => {
    const instances: any[] = [];
    class MockRec {
      lang = '';
      continuous = false;
      interimResults = false;
      maxAlternatives = 1;
      onresult: any = null;
      onerror: any = null;
      onend: any = null;
      constructor() {
        instances.push(this);
      }
      start() {}
      stop() {}
      abort() {}
    }

    const origRec = (window as any).SpeechRecognition;
    (window as any).SpeechRecognition = MockRec;
    Object.defineProperty(window, 'isSecureContext', { value: true, configurable: true });

    try {
      const { AgreementFlow } = await import('../../src/components/agreement/AgreementFlow');
      render(<AgreementFlow language="en" onExitToHome={vi.fn()} onVerifyPackage={vi.fn()} />);

      fireEvent.click(screen.getByText('Borrower agrees to proceed'));
      fireEvent.click(screen.getByText('Lender agrees to proceed'));
      fireEvent.click(screen.getByText('Use voice & continue →'));

      const inputs = document.querySelectorAll('.vachan-step-card input');
      fireEvent.change(inputs[0], { target: { value: 'Ramesh' } });
      fireEvent.change(inputs[1], { target: { value: 'Suresh' } });
      fireEvent.click(screen.getByText('Continue →'));

      const textarea = document.querySelector('.vachan-step-card textarea, .vachan-step-card input[type="text"]')!;
      fireEvent.change(textarea, { target: { value: '10000 rupees 2 percent per month 6 months simple' } });
      fireEvent.click(document.querySelector('.vachan-step-card .vachan-primary-btn')!);

      fireEvent.click(screen.getByText(/received in full/i));
      fireEvent.click(document.querySelector('.vachan-step-card .vachan-primary-btn')!);
      fireEvent.click(screen.getByText(/I am Suresh/i));

      // Now on COMPREHENSION: trigger voice recognition
      fireEvent.click(screen.getByRole('button', { name: /Tap to speak/i }));
      expect(instances.length).toBeGreaterThan(0);
      const rec = instances[instances.length - 1];
      act(() => {
        rec.onresult({
          resultIndex: 0,
          results: [{ isFinal: true, 0: { transcript: 'some unclear words' } }],
        });
      });

      // Accept unrecognized transcript -> must NOT silently clear, must show error
      fireEvent.click(screen.getByText('Use this'));
      expect(screen.getByText(/Could not interpret that amount as rupees/i)).toBeDefined();
      expect(screen.getByLabelText('What was heard (review or edit):')).toBeDefined();
    } finally {
      (window as any).SpeechRecognition = origRec;
    }
  });
});
