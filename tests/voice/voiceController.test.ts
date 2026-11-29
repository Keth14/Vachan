import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import {
  VoiceController,
  type VoiceContextBinding,
  type VoiceOrbState,
} from '../../src/engines/voice/voiceController';
import { detectVoiceCapabilities, findMatchingVoice } from '../../src/engines/voice/capabilities';

describe('VoiceController & Capabilities (SPEC 10, Pass 4 §3–6 & §16)', () => {
  beforeEach(() => {
    vi.useFakeTimers();
  });

  afterEach(() => {
    vi.useRealTimers();
    vi.restoreAllMocks();
  });

  const baseCtx: VoiceContextBinding = {
    sessionId: 'sess-1',
    step: 'COLLECT',
    reviewRevision: 0,
    language: 'en-IN',
  };

  function createMockEnv(opts?: {
    protocol?: string;
    hostname?: string;
    hasRec?: boolean;
    voices?: Array<{ lang: string; name: string }>;
  }) {
    const instances: any[] = [];

    class MockSpeechRecognition {
      lang = '';
      continuous = false;
      interimResults = false;
      maxAlternatives = 1;
      onresult: any = null;
      onerror: any = null;
      onend: any = null;
      start = vi.fn();
      stop = vi.fn();
      abort = vi.fn();
      constructor() {
        instances.push(this);
      }
    }

    class MockUtterance {
      text: string;
      voice: any = null;
      lang = '';
      rate = 1;
      onend: any = null;
      onerror: any = null;
      constructor(t: string) {
        this.text = t;
      }
    }

    const spokenUtterances: any[] = [];
    const mockWin: any = {
      location: {
        protocol: opts?.protocol ?? 'https:',
        hostname: opts?.hostname ?? 'example.com',
      },
      SpeechRecognition: opts?.hasRec === false ? undefined : MockSpeechRecognition,
      SpeechSynthesisUtterance: MockUtterance,
      speechSynthesis: {
        getVoices: vi.fn(() => opts?.voices ?? [{ lang: 'en-IN', name: 'Indian English' }]),
        speak: vi.fn((u: any) => spokenUtterances.push(u)),
        cancel: vi.fn(),
        addEventListener: vi.fn(),
        removeEventListener: vi.fn(),
      },
    };

    const states: VoiceOrbState[] = [];
    const interims: string[] = [];
    const finals: Array<{ text: string; ctx: VoiceContextBinding }> = [];
    const fallbacks: string[] = [];
    const missingVoices: string[] = [];

    const ctrl = new VoiceController({
      win: mockWin,
      recognitionTimeoutMs: 5000,
      synthesisTimeoutMs: 4000,
      callbacks: {
        onStateChange: (s) => states.push(s),
        onInterimTranscript: (t) => interims.push(t),
        onFinalTranscript: (text, ctx) => finals.push({ text, ctx }),
        onFallbackToTyped: (r) => fallbacks.push(r),
        onMissingVoiceOnce: (l) => missingVoices.push(l),
      },
    });

    return {
      ctrl,
      mockWin,
      instances,
      spokenUtterances,
      states,
      interims,
      finals,
      fallbacks,
      missingVoices,
    };
  }

  it('detects unsupported browser API and insecure non-localhost plain HTTP origin', () => {
    const insecure = detectVoiceCapabilities({
      location: { protocol: 'http:', hostname: '192.168.1.50' },
      SpeechRecognition: function () {},
    });
    expect(insecure.canUseRecognition).toBe(false);
    expect(insecure.unavailableReason).toBe('insecure_origin');

    const localhostHttp = detectVoiceCapabilities({
      location: { protocol: 'http:', hostname: 'localhost' },
      SpeechRecognition: function () {},
    });
    expect(localhostHttp.canUseRecognition).toBe(true);

    const unsupported = detectVoiceCapabilities({
      location: { protocol: 'https:', hostname: 'vachan.app' },
    });
    expect(unsupported.canUseRecognition).toBe(false);
    expect(unsupported.unavailableReason).toBe('unsupported_browser');
  });

  it('handles permission denied (not-allowed) and audio-capture errors by falling back to typed mode', () => {
    const { ctrl, instances, fallbacks } = createMockEnv();
    ctrl.handleOrbTap(baseCtx);
    expect(ctrl.getState()).toBe('listening');

    instances[0].onerror({ error: 'not-allowed' });
    expect(ctrl.getState()).toBe('unavailable');
    expect(fallbacks).toEqual(['permission_denied']);

    const env2 = createMockEnv();
    env2.ctrl.handleOrbTap(baseCtx);
    env2.instances[0].onerror({ error: 'audio-capture' });
    expect(env2.ctrl.getState()).toBe('unavailable');
    expect(env2.fallbacks).toEqual(['recognition_unavailable']);
  });

  it('emits interim (display-only) and final transcripts bound to context', () => {
    const { ctrl, instances, interims, finals } = createMockEnv();
    ctrl.handleOrbTap(baseCtx);

    instances[0].onresult({
      resultIndex: 0,
      results: [{ isFinal: false, 0: { transcript: 'ten thou' } }],
    });
    expect(interims).toEqual(['ten thou']);
    expect(finals).toHaveLength(0);

    instances[0].onresult({
      resultIndex: 0,
      results: [{ isFinal: true, 0: { transcript: '10000 rupees' } }],
    });
    expect(finals).toHaveLength(1);
    expect(finals[0].text).toBe('10000 rupees');
    expect(ctrl.getState()).toBe('idle');
  });

  it('handles silence and bounded recognition timeout without restarting in a loop', () => {
    const { ctrl, instances, finals } = createMockEnv();
    ctrl.handleOrbTap(baseCtx);
    expect(ctrl.getState()).toBe('listening');

    vi.advanceTimersByTime(5001);
    expect(instances[0].abort).toHaveBeenCalled();
    expect(ctrl.getState()).toBe('idle');
    expect(finals).toHaveLength(0);
    expect(instances).toHaveLength(1); // Did NOT auto-restart
  });

  it('enforces mutual exclusion: speaking aborts recognition, and tapping orb during speech interrupts without listening', () => {
    const { ctrl, instances, mockWin, spokenUtterances } = createMockEnv();
    ctrl.handleOrbTap(baseCtx);
    expect(ctrl.getState()).toBe('listening');

    ctrl.speak('What is the loan amount?', 'en-IN', 'slow');
    expect(instances[0].abort).toHaveBeenCalled();
    expect(ctrl.getState()).toBe('speaking');
    expect(spokenUtterances[0].rate).toBe(0.78);

    // Tapping orb during speech interrupts speech and returns to idle (NOT listening!)
    ctrl.handleOrbTap(baseCtx);
    expect(mockWin.speechSynthesis.cancel).toHaveBeenCalled();
    expect(ctrl.getState()).toBe('idle');
    expect(instances).toHaveLength(1); // No new recognition created
  });

  it('notifies once when matching voice is missing and never substitutes an unrelated language', () => {
    expect(findMatchingVoice([{ lang: 'fr-FR', name: 'French' } as any], 'hi-IN')).toBeNull();
    expect(findMatchingVoice([{ lang: 'en-US', name: 'US English' } as any], 'hi-IN')).toBeNull();

    const { ctrl, missingVoices, spokenUtterances } = createMockEnv({
      voices: [{ lang: 'en-US', name: 'English' }],
    });
    ctrl.speak('रकम बताइए', 'hi-IN');
    ctrl.speak('दोबारा बोलिए', 'hi-IN');
    expect(missingVoices).toEqual(['hi-IN']); // Notified only ONCE
    expect(spokenUtterances).toHaveLength(0);
  });

  it('resolves speaking state via bounded timeout if synthesis onend never fires', () => {
    const { ctrl } = createMockEnv();
    ctrl.speak('Hello', 'en-IN');
    expect(ctrl.getState()).toBe('speaking');
    vi.advanceTimersByTime(4001);
    expect(ctrl.getState()).toBe('idle');
  });

  it('rejects late recognition results after navigation, handoff, language change, term revision, or unmount', () => {
    const { ctrl, instances, finals } = createMockEnv();

    // 1. Navigation / invalidateContext (even if browser already held a reference to onresult)
    ctrl.handleOrbTap(baseCtx);
    const cb0 = instances[0].onresult;
    ctrl.invalidateContext();
    cb0({
      resultIndex: 0,
      results: [{ isFinal: true, 0: { transcript: 'late result' } }],
    });
    expect(finals).toHaveLength(0);

    // 2. Rapid orb taps: second tap stops listening cleanly
    ctrl.handleOrbTap(baseCtx);
    expect(ctrl.getState()).toBe('listening');
    ctrl.handleOrbTap(baseCtx);
    expect(ctrl.getState()).toBe('idle');

    // 3. Unmount cleanup
    ctrl.handleOrbTap(baseCtx);
    const cb2 = instances[2].onresult;
    ctrl.dispose();
    cb2({
      resultIndex: 0,
      results: [{ isFinal: true, 0: { transcript: 'after unmount' } }],
    });
    expect(finals).toHaveLength(0);
  });

  it('handles recognition errors (no-speech, not-allowed, network), interim-on-end, and slow speech', () => {
    const { ctrl, instances, spokenUtterances } = createMockEnv();

    // no-speech -> returns cleanly to idle
    ctrl.handleOrbTap(baseCtx);
    instances[0].onerror({ error: 'no-speech' });
    expect(ctrl.getState()).toBe('idle');

    // network error -> error state
    ctrl.handleOrbTap(baseCtx);
    instances[1].onerror({ error: 'network' });
    expect(ctrl.getState()).toBe('error');

    // Slow TTS + onerror resets to idle (before micUnavailable)
    ctrl.speak('Read slowly', 'en-IN', 'slow');
    expect(spokenUtterances.at(-1)?.rate).toBeLessThan(1);
    spokenUtterances.at(-1)?.onerror?.();
    expect(ctrl.getState()).toBe('idle');

    // not-allowed -> unavailable state
    ctrl.handleOrbTap(baseCtx);
    instances[2].onerror({ error: 'not-allowed' });
    expect(ctrl.getState()).toBe('unavailable');

    // Also test stopAll resets cleanly on a fresh controller
    const env2 = createMockEnv();
    env2.ctrl.handleOrbTap(baseCtx);
    env2.instances[0].onresult({
      resultIndex: 0,
      results: [{ isFinal: false, 0: { transcript: 'interim words' } }],
    });
    env2.instances[0].onend();
    expect(env2.finals).toEqual([]);
    env2.ctrl.speak('Test', 'en-IN');
    env2.ctrl.invalidateContext();
    expect(env2.ctrl.getState()).toBe('idle');
  });

  it('A1: prevents duplicate speech synthesis across voiceschanged and fallback timer orderings', () => {
    // Case 1: voiceschanged fires BEFORE 300ms fallback timer -> speaks only ONCE
    let currentVoices: any[] = [];
    const listeners = new Map<string, Set<() => void>>();
    const spoken1: any[] = [];
    const win1 = {
      isSecureContext: true,
      location: { protocol: 'https:', hostname: 'example.com' },
      SpeechRecognition: class { start() {} abort() {} },
      speechSynthesis: {
        getVoices: () => currentVoices,
        addEventListener: (ev: string, fn: () => void) => {
          if (!listeners.has(ev)) listeners.set(ev, new Set());
          listeners.get(ev)!.add(fn);
        },
        removeEventListener: (ev: string, fn: () => void) => {
          listeners.get(ev)?.delete(fn);
        },
        speak: (u: any) => spoken1.push(u),
        cancel: () => {},
      },
      SpeechSynthesisUtterance: class {
        lang = '';
        voice: any = null;
        rate = 1;
        onend: any = null;
        onerror: any = null;
        constructor(public text: string) {}
      },
    };
    const ctrl1 = new VoiceController({
      win: win1,
      callbacks: {
        onStateChange: () => {},
        onInterimTranscript: () => {},
        onFinalTranscript: () => {},
        onFallbackToTyped: () => {},
        onMissingVoiceOnce: () => {},
      },
    });
    ctrl1.speak('Hello once', 'en-IN');
    expect(spoken1).toHaveLength(0);
    currentVoices = [{ lang: 'en-IN', name: 'Indian English' }];
    for (const fn of [...(listeners.get('voiceschanged') ?? [])]) fn();
    expect(spoken1).toHaveLength(1);
    vi.advanceTimersByTime(500);
    expect(spoken1).toHaveLength(1); // Fallback timer must NOT fire a second time

    // Case 2: voiceschanged never fires -> fallback timer speaks ONCE
    currentVoices = [];
    spoken1.length = 0;
    ctrl1.speak('Fallback once', 'en-IN');
    currentVoices = [{ lang: 'en-IN', name: 'Indian English' }];
    vi.advanceTimersByTime(301);
    expect(spoken1).toHaveLength(1);

    // Case 3: Cancelled/stale speak before voiceschanged never speaks
    currentVoices = [];
    spoken1.length = 0;
    ctrl1.speak('Stale prompt', 'en-IN');
    ctrl1.invalidateContext();
    currentVoices = [{ lang: 'en-IN', name: 'Indian English' }];
    for (const fn of [...(listeners.get('voiceschanged') ?? [])]) fn();
    vi.advanceTimersByTime(500);
    expect(spoken1).toHaveLength(0);
  });

  it('supports continuous listening with bounded restarts and onEndedUnexpectedly', () => {
    const { ctrl, instances, finals } = createMockEnv();
    const ended = vi.fn();
    ctrl.startListening(baseCtx, {
      continuous: true,
      maxRestarts: 1,
      onEndedUnexpectedly: ended,
    });
    expect(instances[0].continuous).toBe(true);
    instances[0].onresult({
      resultIndex: 0,
      results: [{ isFinal: true, 0: { transcript: 'first segment' } }],
    });
    expect(finals).toHaveLength(1);
    expect(ctrl.getState()).toBe('listening');

    // First unexpected onend triggers bounded restart
    instances[0].onend();
    expect(instances).toHaveLength(2);
    // Second unexpected onend exhausts maxRestarts and notifies
    instances[1].onend();
    expect(ended).toHaveBeenCalledTimes(1);
    expect(ctrl.getState()).toBe('idle');
  });
  it('uses local spoken prompts on devices without a matching native voice, waits for playback and cancels safely', async () => {
    const env=createMockEnv({voices:[{lang:'en-IN',name:'English India'}]});
    const audios:any[]=[];
    const revoke=vi.fn();
    env.mockWin.URL={createObjectURL:vi.fn(()=> 'blob:local'),revokeObjectURL:revoke};
    env.mockWin.Audio=class {onended:any;onerror:any;play=vi.fn(async()=>{});pause=vi.fn();constructor(public url:string){audios.push(this);}};
    env.mockWin.fetch=vi.fn(async()=>({ok:true,blob:async()=>new Blob(['test'],{type:'audio/wav'})}));
    const flush=async()=>{for(let i=0;i<8;i++)await Promise.resolve();};
    env.ctrl.enableServerSpeech();
    const done=vi.fn();
    env.ctrl.speak('कितने रुपये?', 'hi-IN','slow',done);
    await flush();
    expect(env.ctrl.getState()).toBe('speaking');
    expect(env.mockWin.fetch).toHaveBeenCalledWith('/api/speak',expect.objectContaining({method:'POST'}));
    expect(JSON.parse(env.mockWin.fetch.mock.calls[0][1].body)).toEqual({text:'कितने रुपये?',language:'hi-IN',slow:true});
    expect(audios[0].play).toHaveBeenCalledOnce();
    expect(done).not.toHaveBeenCalled();
    audios[0].onended();
    expect(done).toHaveBeenCalledOnce();
    expect(revoke).toHaveBeenCalledWith('blob:local');
    env.ctrl.speak('फिर बोलिए','hi-IN','normal',done);
    await flush();
    const stale=audios[1].onended;
    env.ctrl.stopSpeaking();
    expect(audios[1].pause).toHaveBeenCalledOnce();
    stale();
    expect(done).toHaveBeenCalledOnce();
    env.mockWin.fetch.mockResolvedValueOnce({ok:false});
    env.ctrl.speak('फिर बोलिए','hi-IN','normal',done);
    await flush();
    expect(env.missingVoices).toEqual(['hi-IN']);
    expect(done).toHaveBeenCalledTimes(2);
    env.ctrl.dispose();
  });

});
