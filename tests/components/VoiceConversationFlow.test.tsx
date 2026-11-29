import { describe, it, expect, vi } from 'vitest';
import { render, screen, fireEvent, act } from '@testing-library/react';
import { App } from '../../src/app/App';
import { verifyPackage } from '../../src/engines/trust/verify';

describe('Voice-First Conversation Flow (Mandatory Zero-Typing Acceptance Test)', () => {
  it('completes the exact Ramesh/Suresh ₹20,000 0% 6-month conversation via speech without typing', () => {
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
          // Complete TTS synchronously in test so listening resumes automatically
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

      // 1. Home has unmistakable large central microphone CTA: Start a conversation
      fireEvent.click(screen.getByRole('button', { name: 'Start a conversation' }));
      act(() => {
        vi.advanceTimersByTime(10);
      });

      // 2. Spoken privacy disclosure was spoken + dual consent taps
      expect(spokenPrompts.some((p) => p.includes('Vachan listens to your conversation'))).toBe(true);
      fireEvent.click(screen.getByText('Borrower agrees'));
      fireEvent.click(screen.getByText('Lender agrees'));
      fireEvent.click(screen.getByText('Start listening →'));
      act(() => {
        vi.advanceTimersByTime(10);
      });

      // 3. Continuous listening started
      const continuousRec = recInstances.at(-1);
      expect(continuousRec.continuous).toBe(true);

      const emitSpeech = (text: string) => {
        const rec = recInstances.at(-1);
        act(() => {
          rec.onresult({
            resultIndex: 0,
            results: [{ isFinal: true, 0: { transcript: text } }],
          });
          vi.advanceTimersByTime(10);
        });
      };

      // Participant A & B natural discussion
      emitSpeech("My name is Ramesh. I'm lending Suresh twenty thousand rupees.");
      emitSpeech("I'll return the money in six months.");
      emitSpeech("That's fine.");

      // Finish initial discussion -> Vachan asks verbally about interest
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
      expect(screen.getByText('Pass the phone to Suresh.')).toBeDefined();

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
      expect(screen.getByText('Pass the phone to Ramesh.')).toBeDefined();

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
      expect(spokenPrompts.at(-1)).toContain('saved and sealed');
    } finally {
      vi.useRealTimers();
      (window as any).SpeechRecognition = origRec;
      Object.defineProperty(window, 'speechSynthesis', { value: origSynth, configurable: true });
      (window as any).SpeechSynthesisUtterance = origUtter;
    }
  });
});
void verifyPackage;
