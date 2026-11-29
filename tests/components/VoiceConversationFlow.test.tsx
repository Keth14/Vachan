import { describe, it, expect, vi } from 'vitest';
import { render, screen, fireEvent, act } from '@testing-library/react';
import { App } from '../../src/app/App';
import { verifyPackage } from '../../src/engines/trust/verify';
import { afterEach } from 'vitest';
afterEach(() => vi.unstubAllGlobals());
const basicStatus = () => vi.stubGlobal('fetch', vi.fn(async () => ({ ok: true, json: async () => ({ mode: 'basic' }) })));

describe('Voice-First Conversation Flow (Single-Screen Auto-Advancing Experience)', () => {
  it('completes the exact Ramesh/Suresh ₹20,000 0% 6-month conversation via speech with auto-start and natural pause auto-advance', async () => {
    basicStatus();
    const recInstances: any[] = [];
    const spokenPrompts: string[] = [];

    class MockRec {
      lang = '';
      continuous = false;
      interimResults = false;
      maxAlternatives = 1;
      onresult: any = null;
      onerror: any = null;
      onend: any = null;
      constructor() {
        recInstances.push(this);
      }
      start() {}
      stop() {}
      abort() {}
    }

    const origRec = (window as any).SpeechRecognition;
    const origSynth = window.speechSynthesis;
    const origUtter = (window as any).SpeechSynthesisUtterance;

    (window as any).SpeechRecognition = MockRec;
    Object.defineProperty(window, 'isSecureContext', { value: true, configurable: true });
    Object.defineProperty(window, 'speechSynthesis', {
      value: {
        getVoices: () => [{ lang: 'en-IN', name: 'Indian English' }],
        speak: (u: any) => {
          spokenPrompts.push(u.text);
          setTimeout(() => u.onend?.(), 0);
        },
        cancel: vi.fn(),
        addEventListener: vi.fn(),
        removeEventListener: vi.fn(),
      },
      configurable: true,
    });
    (window as any).SpeechSynthesisUtterance = class {
      lang = '';
      voice: any = null;
      rate = 1;
      onend: any = null;
      onerror: any = null;
      constructor(public text: string) {}
    };

    vi.useFakeTimers();

    try {
      render(<App />);

      // 1. Home has unmistakable large central microphone CTA
      fireEvent.click(screen.getByRole('button', { name: 'Start a conversation' }));
      act(() => {
        vi.advanceTimersByTime(10);
      });

      // Wait for provider discovery and the single privacy disclosure before consent.
      await act(async () => {});
      expect(spokenPrompts.some((p) => p.includes('I will listen to both of you and make a record'))).toBe(true);
      fireEvent.click(screen.getByText('Borrower agrees'));
      fireEvent.click(screen.getByText('Lender agrees'));
      act(() => {
        vi.advanceTimersByTime(10);
      });

      const continuousRec = recInstances.at(-1);
      expect(continuousRec.continuous).toBe(true);

      const emitSpeech = (text: string) => {
        const rec = recInstances.at(-1);
        rec._results = rec._results || [];
        rec._results.push({ isFinal: true, 0: { transcript: text } });
        act(() => {
          rec.onresult({
            resultIndex: rec._results.length - 1,
            results: rec._results,
          });
          vi.advanceTimersByTime(10);
        });
      };

      // Participant A & B natural discussion (no premature 2.6s cutoff!)
      emitSpeech("My name is Ramesh. I'm lending Suresh twenty thousand rupees.");
      emitSpeech("I'll return the money in six months.");
      emitSpeech("That's fine.");

      // Explicit Done talking -> Vachan asks about interest!
      fireEvent.click(screen.getByText('Done talking →'));
      act(() => {
        vi.advanceTimersByTime(10);
      });
      expect(spokenPrompts.at(-1)).toContain('extra interest');

      // Participant A: "No interest." -> Vachan asks verbally about disbursement
      emitSpeech('No interest.');
      expect(spokenPrompts.at(-1)).toContain('received the money');

      // Participant B: "I've received the money." -> Vachan reads agreement summary aloud
      emitSpeech("I've received the money.");
      expect(spokenPrompts.at(-1)).toContain('Ramesh is lending Suresh twenty thousand rupees');

      // Confirm summary by voice -> Borrower handoff
      emitSpeech('yes');
      expect(screen.getByText('I am Suresh')).toBeDefined();

      // Physical handoff tap -> Spoken comprehension check
      fireEvent.click(screen.getByText('I am Suresh'));
      act(() => {
        vi.advanceTimersByTime(10);
      });
      expect(spokenPrompts.at(-1)).toContain('how much in total will you return');

      // Spoken comprehension answer -> Borrower spoken confirmation
      emitSpeech('twenty thousand');
      expect(spokenPrompts.at(-1)).toContain('Suresh, do you agree to these terms?');

      // Borrower speaks "yes" -> Lender handoff
      emitSpeech('yes');
      expect(screen.getByText('I am Ramesh')).toBeDefined();

      // Lender physical handoff tap -> Lender spoken confirmation
      fireEvent.click(screen.getByText('I am Ramesh'));
      act(() => {
        vi.advanceTimersByTime(10);
      });
      expect(spokenPrompts.at(-1)).toContain('Ramesh, do you agree to all these finalized terms?');

      // Lender speaks "yes" -> Sealed!
      emitSpeech('yes');
      expect(screen.getByText('Your agreement record is sealed')).toBeDefined();
      expect(screen.getAllByText('₹20,000').length).toBeGreaterThanOrEqual(2);
      expect(screen.getByText('Answered correctly.')).toBeDefined();
      expect(screen.getByText('borrower (voice) · lender (voice)')).toBeDefined();
      expect(spokenPrompts.at(-1)).toContain('signed and sealed');
    } finally {
      vi.useRealTimers();
      (window as any).SpeechRecognition = origRec;
      Object.defineProperty(window, 'speechSynthesis', { value: origSynth, configurable: true });
      (window as any).SpeechSynthesisUtterance = origUtter;
    }
  });

  it('explains Firefox speech-recognition limitation clearly and offers Chrome tip + typed fallback', () => {
    const origRec = (window as any).SpeechRecognition;
    const origWebkit = (window as any).webkitSpeechRecognition;
    const origUA = navigator.userAgent;

    delete (window as any).SpeechRecognition;
    delete (window as any).webkitSpeechRecognition;
    Object.defineProperty(window, 'isSecureContext', { value: true, configurable: true });
    Object.defineProperty(navigator, 'userAgent', {
      value: 'Mozilla/5.0 (Windows NT 10.0; Win64; x64; rv:132.0) Gecko/20100101 Firefox/132.0',
      configurable: true,
    });

    try {
      render(<App />);
      fireEvent.click(screen.getByRole('button', { name: 'Start a conversation' }));
      expect(screen.getByText(/Firefox disables speech recognition by default/i)).toBeDefined();
      expect(screen.getByText('Switch to typing →')).toBeDefined();
    } finally {
      (window as any).SpeechRecognition = origRec;
      (window as any).webkitSpeechRecognition = origWebkit;
      Object.defineProperty(navigator, 'userAgent', { value: origUA, configurable: true });
    }
  });

  it('progresses through Ram & Krishna typed fallback and supports Mute/Stop speaking controls', async () => {
    basicStatus();
    const origRec = (window as any).SpeechRecognition;
    const origSynth = window.speechSynthesis;
    const origUtter = (window as any).SpeechSynthesisUtterance;
    const cancelSpy = vi.fn();

    class MockRec {
      lang = '';
      continuous = false;
      interimResults = false;
      maxAlternatives = 1;
      onstart: any = null;
      onresult: any = null;
      onerror: any = null;
      onend: any = null;
      start() { this.onstart?.(); }
      stop() {}
      abort() {}
    }

    (window as any).SpeechRecognition = MockRec;
    Object.defineProperty(window, 'isSecureContext', { value: true, configurable: true });
    Object.defineProperty(window, 'speechSynthesis', {
      value: {
        getVoices: () => [{ lang: 'en-IN', name: 'Indian English' }],
        speak: () => {}, // intentionally stays speaking so Stop speaking button is visible
        cancel: cancelSpy,
        addEventListener: vi.fn(),
        removeEventListener: vi.fn(),
      },
      configurable: true,
    });
    (window as any).SpeechSynthesisUtterance = class {
      lang = '';
      voice: any = null;
      rate = 1;
      onend: any = null;
      onerror: any = null;
      constructor(public text: string) {}
    };

    try {
      render(<App />);
      fireEvent.click(screen.getByRole('button', { name: 'Start a conversation' }));

      await act(async () => {});
      // Stop speaking cancels active synthesis
      expect(screen.getByText(/Stop speaking/i)).toBeDefined();
      fireEvent.click(screen.getByText(/Stop speaking/i));
      expect(cancelSpy).toHaveBeenCalled();

      // Mute voice works without disabling microphone
      fireEvent.click(screen.getByText(/Mute voice/i));
      expect(screen.getByText(/Unmute voice/i)).toBeDefined();

      await act(async () => {});
      fireEvent.click(screen.getByText('Borrower agrees'));
      fireEvent.click(screen.getByText('Lender agrees'));
      fireEvent.click(screen.getByText('Done talking →'));

      // Open Type instead fallback and enter "Ram and Krishna" -> asks who is lending
      fireEvent.click(screen.getByText('Type instead'));
      const input = screen.getByLabelText('Type response');
      fireEvent.change(input, { target: { value: 'Ram and Krishna' } });
      fireEvent.click(screen.getByText('Send'));
      expect(screen.getByText(/Who is lending the money — Ram or Krishna/i)).toBeDefined();

      // Answer "Ram is lending the money" -> advances to principal question!
      fireEvent.change(input, { target: { value: 'Ram is lending the money' } });
      fireEvent.click(screen.getByText('Send'));
      expect(screen.getByText(/How much money is being lent/i)).toBeDefined();
    } finally {
      (window as any).SpeechRecognition = origRec;
      Object.defineProperty(window, 'speechSynthesis', { value: origSynth, configurable: true });
      (window as any).SpeechSynthesisUtterance = origUtter;
    }
  });
});
void verifyPackage;
