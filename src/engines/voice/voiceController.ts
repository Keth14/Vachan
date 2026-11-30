import {
  detectVoiceCapabilities,
  findMatchingVoice,
  getSpeechRecognitionConstructor,
  type VoiceCapabilities,
  type VoiceUnavailableReason,
} from './capabilities';
import type { ClarifyField, ConversationStep } from '../conversation/types';
import { canCaptureAudio, captureAudio, type CaptureHandle } from './audioCapture';

export type VoiceOrbState =
  | 'idle'
  | 'listening'
  | 'thinking'
  | 'speaking'
  | 'error'
  | 'unavailable';

export type ReadingSpeed = 'normal' | 'slow';

export interface VoiceContextBinding {
  sessionId: string;
  step: ConversationStep;
  clarifyField?: ClarifyField;
  reviewRevision: number;
  role?: 'borrower' | 'lender';
  language: 'hi-IN' | 'en-IN';
}

export interface VoiceControllerCallbacks {
  onStateChange: (state: VoiceOrbState, errorMsg?: string) => void;
  onInterimTranscript: (text: string) => void;
  onFinalTranscript: (text: string, context: VoiceContextBinding, turns?: {speaker?:string;text:string}[]) => void;
  onFallbackToTyped: (reason: VoiceUnavailableReason) => void;
  onMissingVoiceOnce: (lang: 'hi-IN' | 'en-IN') => void;
  onDiagnostic?: (event: string, detail?: string) => void;
}

export interface VoiceControllerOptions {
  win?: any;
  recognitionTimeoutMs?: number;
  synthesisTimeoutMs?: number;
  callbacks: VoiceControllerCallbacks;
}

export class VoiceController {
  private win: any;
  private callbacks: VoiceControllerCallbacks;
  private capabilities: VoiceCapabilities;
  private state: VoiceOrbState = 'idle';
  private generationToken = 0;
  private activeContext: VoiceContextBinding | null = null;
  private activeRecognition: any = null;
  private recognitionTimer: ReturnType<typeof setTimeout> | null = null;
  private synthesisTimer: ReturnType<typeof setTimeout> | null = null;
  private pendingVoicesCleanup: (() => void) | null = null;
  private recognitionTimeoutMs: number;
  private synthesisTimeoutMs: number;
  private missingVoiceNotified = new Set<string>();
  private disposed = false;
  private muted = false;
  private serverSpeechEnabled = false;
  private serverSpeechAbort: AbortController | null = null;
  private serverAudio: HTMLAudioElement | null = null;
  private serverAudioUrl: string | null = null;
  private transcriptionEnabled = false;
  private activeCapture: CaptureHandle | null = null;
  private finishCallback: ((ok: boolean) => void) | null = null;
  private finishTimer: ReturnType<typeof setTimeout> | null = null;
  private hasInterim = false;

  constructor(options: VoiceControllerOptions) {
    this.win = options.win ?? (typeof window !== 'undefined' ? window : undefined);
    this.callbacks = options.callbacks;
    this.recognitionTimeoutMs = options.recognitionTimeoutMs ?? 12000;
    this.synthesisTimeoutMs = options.synthesisTimeoutMs ?? 15000;
    this.capabilities = detectVoiceCapabilities(this.win);

    if (!this.capabilities.canUseRecognition) {
      this.setState('unavailable');
    }
  }

  getCapabilities(): VoiceCapabilities {
    return this.capabilities;
  }

  enableTranscription(): boolean {
    if (!this.capabilities.isSecureOrigin || !canCaptureAudio(this.win)) return false;
    this.transcriptionEnabled = true;
    this.capabilities = { ...this.capabilities, canUseRecognition: true, unavailableReason: undefined };
    if (this.state === 'unavailable') this.setState('idle');
    return true;
  }

  enableServerSpeech(): void { this.serverSpeechEnabled = true; }

  isUsingTranscription(): boolean { return this.transcriptionEnabled; }

  getState(): VoiceOrbState {
    return this.state;
  }

  isMuted(): boolean {
    return this.muted;
  }

  setMuted(muted: boolean): void {
    this.muted = muted;
    this.emitDiag('mute_changed', String(muted));
    if (muted && this.state === 'speaking') {
      this.stopSpeaking();
    }
  }

  stopSpeaking(): void {
    if (this.disposed) return;
    if(!this.activeCapture)this.generationToken++;
    this.cancelSynthesisOnly();
    this.emitDiag('stop_speaking');
    if (this.state === 'speaking') {
      this.setState(this.activeCapture?'listening':this.capabilities.canUseRecognition ? 'idle' : 'unavailable');
    }
  }

  private emitDiag(event: string, detail?: string): void {
    this.callbacks.onDiagnostic?.(event, detail);
  }

  private setState(next: VoiceOrbState, errorMsg?: string): void {
    this.state = next;
    this.callbacks.onStateChange(next, errorMsg);
  }

  private clearTimers(): void {
    if (this.recognitionTimer) {
      clearTimeout(this.recognitionTimer);
      this.recognitionTimer = null;
    }
    if (this.synthesisTimer) {
      clearTimeout(this.synthesisTimer);
      this.synthesisTimer = null;
    }
  }

  private abortRecognitionOnly(): void {
    if (this.finishTimer) clearTimeout(this.finishTimer);
    this.finishTimer = null;
    this.finishCallback = null;
    this.hasInterim = false;
    const capture = this.activeCapture;
    this.activeCapture = null;
    capture?.cancel();
    if (this.recognitionTimer) {
      clearTimeout(this.recognitionTimer);
      this.recognitionTimer = null;
    }
    if (this.activeRecognition) {
      const rec = this.activeRecognition;
      this.activeRecognition = null;
      try {
        rec.onstart = null;
        rec.onresult = null;
        rec.onerror = null;
        rec.onend = null;
        rec.abort?.();
      } catch {
        // Ignore browser abort errors
      }
    }
  }

  private cancelSynthesisOnly(): void {
    this.serverSpeechAbort?.abort();
    this.serverSpeechAbort = null;
    if (this.serverAudio) { this.serverAudio.onended = null; this.serverAudio.onerror = null; this.serverAudio.pause(); this.serverAudio = null; }
    if (this.serverAudioUrl) { this.win?.URL?.revokeObjectURL?.(this.serverAudioUrl); this.serverAudioUrl = null; }
    if (this.pendingVoicesCleanup) {
      this.pendingVoicesCleanup();
      this.pendingVoicesCleanup = null;
    }
    if (this.synthesisTimer) {
      clearTimeout(this.synthesisTimer);
      this.synthesisTimer = null;
    }
    try {
      this.win?.speechSynthesis?.cancel?.();
    } catch {
      // Ignore synthesis cancel errors
    }
  }

  /**
   * Invalidate all pending recognition/synthesis callbacks when step, field, role, revision, or language changes.
   */
  invalidateContext(): void {
    this.generationToken++;
    this.activeContext = null;
    this.abortRecognitionOnly();
    this.cancelSynthesisOnly();
    this.clearTimers();
    if (!this.disposed && this.state !== 'unavailable') {
      this.setState('idle');
    }
  }

  dispose(): void {
    this.disposed = true;
    this.invalidateContext();
  }

  /**
   * Tap handler for the Voice Orb:
   * - If speaking: interrupts speech and returns to idle (never starts listening silently).
   * - If listening: stops listening.
   * - If idle/error: starts a new bounded recognition session.
   */
  handleOrbTap(context: VoiceContextBinding): void {
    if (this.disposed) return;

    if (this.transcriptionEnabled && this.state === 'thinking') return;
    if (this.state === 'speaking') {
      this.stopSpeaking();
      return;
    }

    if (this.state === 'listening') {
      if (this.transcriptionEnabled) this.finishListening(() => {});
      else this.stopListening();
      return;
    }

    if (this.state === 'unavailable') {
      this.callbacks.onFallbackToTyped(
        this.capabilities.unavailableReason ?? 'unsupported_browser'
      );
      return;
    }

    this.startListening(context);
  }

  startListening(
    context: VoiceContextBinding,
    options?: {
      continuous?: boolean;
      maxRestarts?: number;
      onEndedUnexpectedly?: () => void;
    }
  ): void {
    if (this.disposed) return;

    if (!this.capabilities.canUseRecognition) {
      this.setState('unavailable');
      this.callbacks.onFallbackToTyped(
        this.capabilities.unavailableReason ?? 'unsupported_browser'
      );
      return;
    }

    if (this.transcriptionEnabled) {
      this.startRecordedListening(context, options);
      return;
    }

    const RecCtor = getSpeechRecognitionConstructor(this.win);
    if (!RecCtor) {
      this.setState('unavailable');
      this.callbacks.onFallbackToTyped('unsupported_browser');
      return;
    }

    // Cancel any active speech or prior recognition before starting
    this.generationToken++;
    const myToken = this.generationToken;
    this.abortRecognitionOnly();
    this.cancelSynthesisOnly();
    this.activeContext = { ...context };

    const isContinuous = Boolean(options?.continuous);
    const maxRestarts = options?.maxRestarts ?? 4;
    let restartsUsed = 0;

    const launchAttempt = () => {
      if (this.disposed || myToken !== this.generationToken) return;

      let rec: any;
      try {
        rec = new RecCtor();
      } catch {
        this.setState('unavailable');
        this.callbacks.onFallbackToTyped('recognition_unavailable');
        return;
      }

      rec.lang = context.language;
      rec.continuous = isContinuous;
      rec.interimResults = true;
      rec.maxAlternatives = 1;

      let receivedFinal = false;
      this.hasInterim = false;
      let lastProcessedIndex = -1;

      const isStale = () => {
        if (this.disposed || myToken !== this.generationToken || !this.activeContext) return true;
        return (
          this.activeContext.sessionId !== context.sessionId ||
          this.activeContext.step !== context.step ||
          this.activeContext.clarifyField !== context.clarifyField ||
          this.activeContext.reviewRevision !== context.reviewRevision ||
          this.activeContext.role !== context.role ||
          this.activeContext.language !== context.language
        );
      };

      const hasNativeStartEvent = 'onstart' in rec;
      rec.onstart = () => {
        if (isStale()) return;
        this.emitDiag('onstart', context.language);
        this.setState('listening');
      };

      rec.onresult = (event: any) => {
        if (isStale()) return;

        let interim = '';
        let finalText = '';

        const results = event?.results;
        const startIdx = Math.max(event.resultIndex ?? 0, lastProcessedIndex + 1);
        if (results) {
          for (let i = startIdx; i < results.length; i++) {
            const r = results[i];
            const transcript = r?.[0]?.transcript ?? '';
            if (r?.isFinal) {
              finalText += (finalText ? ' ' : '') + transcript;
              lastProcessedIndex = i;
            } else {
              interim += transcript;
            }
          }
        }

        this.hasInterim = !!interim.trim();
        if (this.hasInterim) this.callbacks.onInterimTranscript(interim.trim());

        if (finalText.trim()) {
          receivedFinal = true;
          this.emitDiag('onresult_final', finalText.trim());
          if (isContinuous) {
            this.callbacks.onInterimTranscript(interim.trim());
            this.callbacks.onFinalTranscript(finalText.trim(), { ...context });
          } else {
            this.abortRecognitionOnly();
            this.setState('thinking');
            this.callbacks.onFinalTranscript(finalText.trim(), { ...context });
            if (myToken === this.generationToken && !this.disposed) {
              this.setState('idle');
            }
          }
        }
      };

      rec.onerror = (event: any) => {
        if (isStale()) return;
        if (this.finishCallback) { this.completeFinish(false); return; }
        this.abortRecognitionOnly();
        const errCode = event?.error ?? 'unknown';

        if (errCode === 'not-allowed' || errCode === 'service-not-allowed') {
          this.capabilities = {
            ...this.capabilities,
            canUseRecognition: false,
            unavailableReason: 'permission_denied',
          };
          this.setState('unavailable');
          this.callbacks.onFallbackToTyped('permission_denied');
          return;
        }

        if (errCode === 'audio-capture') {
          this.capabilities = {
            ...this.capabilities,
            canUseRecognition: false,
            unavailableReason: 'recognition_unavailable',
          };
          this.setState('unavailable');
          this.callbacks.onFallbackToTyped('recognition_unavailable');
          return;
        }

        if (errCode === 'no-speech' || errCode === 'aborted') {
          if (isContinuous && restartsUsed < maxRestarts) {
            restartsUsed++;
            launchAttempt();
            return;
          }
          this.setState('idle');
          options?.onEndedUnexpectedly?.();
          return;
        }

        this.setState('error', `Speech recognition error: ${errCode}`);
      };

      rec.onend = () => {
        if (isStale()) return;
        if (this.finishCallback) { this.completeFinish(!this.hasInterim); return; }
        this.abortRecognitionOnly();
        if (isContinuous && restartsUsed < maxRestarts && this.state === 'listening') {
          restartsUsed++;
          launchAttempt();
          return;
        }
        if ((!receivedFinal || isContinuous) && this.state === 'listening') {
          this.setState('idle');
          if (isContinuous) {
            options?.onEndedUnexpectedly?.();
          }
        }
      };

      this.activeRecognition = rec;

      // Bounded recognition timeout (longer for continuous sessions, still bounded)
      const timeoutMs = isContinuous ? Math.max(this.recognitionTimeoutMs, 60000) : this.recognitionTimeoutMs;
      if (this.recognitionTimer) clearTimeout(this.recognitionTimer);
      this.recognitionTimer = setTimeout(() => {
        if (isStale()) return;
        this.emitDiag('recognition_timeout');
        if (this.finishCallback) { this.completeFinish(false); return; }
        this.abortRecognitionOnly();
        this.setState('idle');
        if (isContinuous) {
          options?.onEndedUnexpectedly?.();
        }
      }, timeoutMs);

      try {
        this.setState('thinking');
        rec.start();
        if (!isStale() && !hasNativeStartEvent) this.setState('listening');
      } catch {
        this.emitDiag('start_error');
        this.abortRecognitionOnly();
        this.setState('error', 'Could not start microphone recognition');
      }
    };

    launchAttempt();
  }

  private startRecordedListening(context: VoiceContextBinding, options?: { continuous?: boolean; onEndedUnexpectedly?: () => void }, overlapPrompt=false): void {
    if(!overlapPrompt)this.generationToken++;
    const token = this.generationToken;
    this.abortRecognitionOnly();
    if(!overlapPrompt)this.cancelSynthesisOnly();
    this.activeContext = { ...context };
    if(!overlapPrompt)this.setState('thinking');
    let speakerTurns:{speaker?:string;text:string}[]|undefined;
    const capture = captureAudio(this.win, {
      continuous: Boolean(options?.continuous),
      onReady: () => { if (token === this.generationToken && !this.disposed && (!overlapPrompt||this.state!=='speaking')) this.setState('listening'); },
      onVoiceStart: () => { if(overlapPrompt&&token===this.generationToken&&!this.disposed&&this.state==='speaking'){this.cancelSynthesisOnly();this.setState('listening');} },
      onSpeakerTurns: turns => {speakerTurns=turns;},
      onProcessing: () => { if (token === this.generationToken && !this.disposed){if(overlapPrompt)this.cancelSynthesisOnly();this.setState('thinking');} },
    });
    this.activeCapture = capture;
    void capture.result.then(text => {
      if (this.disposed || token !== this.generationToken) return;
      const callback = this.finishCallback;
      this.finishCallback = null;
      this.activeCapture = null;
      this.setState('idle');
      if(text.trim()){
        if(speakerTurns)this.callbacks.onFinalTranscript(text,{...context},speakerTurns);
        else this.callbacks.onFinalTranscript(text, { ...context });
      }
      if (token !== this.generationToken || this.disposed) return;
      if (callback) callback(true);
      else if (options?.continuous) options.onEndedUnexpectedly?.();
    }).catch(() => {
      if (this.disposed || token !== this.generationToken) return;
      const callback = this.finishCallback;
      this.finishCallback = null;
      this.activeCapture = null;
      if(overlapPrompt)this.cancelSynthesisOnly();
      // Local transcription failed or heard nothing. Do not leave the person stuck: switch this
      // session to browser speech recognition when it exists (it also needs the microphone).
      if (this.transcriptionEnabled && getSpeechRecognitionConstructor(this.win)) {
        this.transcriptionEnabled = false;
        this.emitDiag('stt_fallback_browser', '');
        this.setState('idle');
        if (callback) callback(false);
        else this.startListening(context, options);
        return;
      }
      this.setState('error', 'Could not capture speech. Check the microphone and try again.');
      callback?.(false);
    });
  }

  /** Echo-cancelled capture during non-confirmation prompts. Never enable during consent or signing readback. */
  speakAndListen(text:string,lang:'hi-IN'|'en-IN',speed:ReadingSpeed,context:VoiceContextBinding,options:{continuous?:boolean;onEndedUnexpectedly?:()=>void}):void {
    if(!this.transcriptionEnabled){this.speak(text,lang,speed,()=>this.startListening(context,options));return;}
    this.speak(text,lang,speed,()=>{if(this.activeCapture&&this.state==='idle')this.setState('listening');});
    this.startRecordedListening(context,options,true);
  }

  /** Finish without losing the last phrase; do not accept unfinalized interim speech. */
  finishListening(callback: (ok: boolean) => void): void {
    if (this.disposed || this.finishCallback) return;
    if (this.activeCapture) {
      this.finishCallback = callback;
      this.activeCapture.finish();
      return;
    }
    if (!this.activeRecognition || !this.hasInterim) {
      this.invalidateContext();
      callback(true);
      return;
    }
    this.finishCallback = callback;
    this.finishTimer = setTimeout(() => this.completeFinish(false), 2000);
    try { this.activeRecognition.stop(); } catch { this.completeFinish(false); }
  }

  private completeFinish(ok: boolean): void {
    const callback = this.finishCallback;
    this.finishCallback = null;
    this.invalidateContext();
    callback?.(ok);
  }

  stopListening(): void {
    if (this.state !== 'listening') return;
    this.generationToken++;
    try {
      this.activeRecognition?.stop?.();
    } catch {
      // Ignore
    }
    this.abortRecognitionOnly();
    this.setState('idle');
  }

  /**
   * Speak text using browser speechSynthesis, enforcing mutual exclusion with recognition.
   */
  speak(
    text: string,
    lang: 'hi-IN' | 'en-IN',
    speed: ReadingSpeed = 'normal',
    onAfterSpeak?: () => void
  ): void {
    if (this.disposed || !text.trim()) return;

    // Mutual exclusion: abort any active recognition before speaking
    this.generationToken++;
    const myToken = this.generationToken;
    this.abortRecognitionOnly();
    this.cancelSynthesisOnly();

    if (this.muted) {
      this.emitDiag('speak_muted', text);
      if (this.state !== 'unavailable') this.setState('idle');
      onAfterSpeak?.();
      return;
    }

    const useServerSpeech = (): boolean => {
      if (!this.serverSpeechEnabled || !this.win?.fetch || !this.win?.Audio || !this.win?.URL?.createObjectURL) return false;
      const abort = new AbortController();
      this.serverSpeechAbort = abort;
      this.setState('speaking');
      const finish = (ok: boolean) => {
        if (this.disposed || myToken !== this.generationToken || this.serverSpeechAbort !== abort) return;
        this.cancelSynthesisOnly();
        if (!ok && !this.missingVoiceNotified.has(lang)) { this.missingVoiceNotified.add(lang); this.callbacks.onMissingVoiceOnce(lang); }
        this.setState(this.capabilities.canUseRecognition ? 'idle' : 'unavailable');
        onAfterSpeak?.();
      };
      this.synthesisTimer = setTimeout(() => finish(false), Math.max(12000, Math.ceil(text.length * (speed === 'slow' ? 140 : 100)) + 10000));
      void this.win.fetch('/api/speak', { method: 'POST', headers: {'Content-Type':'application/json'}, body: JSON.stringify({text,language:lang,slow:speed==='slow'}), signal: abort.signal }).then(async (r:Response) => {
        if (!r.ok) throw Error('unavailable');
        const blob = await r.blob();
        if (blob.type !== 'audio/wav' || blob.size > 8 * 1024 * 1024) throw Error('invalid audio');
        if (this.disposed || myToken !== this.generationToken || abort.signal.aborted) return;
        const url = this.win.URL.createObjectURL(blob);
        this.serverAudioUrl = url;
        const audio: HTMLAudioElement = new this.win.Audio(url);
        this.serverAudio = audio;
        audio.onended = () => finish(true);
        audio.onerror = () => finish(false);
        await audio.play();
      }).catch(() => finish(false));
      return true;
    };
    const synth = this.win?.speechSynthesis;
    const UtteranceCtor = this.win?.SpeechSynthesisUtterance;
    if (!synth || !UtteranceCtor) {
      if (useServerSpeech()) return;
      if (!this.missingVoiceNotified.has(lang)) {
        this.missingVoiceNotified.add(lang);
        this.callbacks.onMissingVoiceOnce(lang);
      }
      if (this.state !== 'unavailable') this.setState('idle');
      onAfterSpeak?.();
      return;
    }

    let attempted = false;
    const attemptSpeak = () => {
      if (attempted || this.disposed || myToken !== this.generationToken) return;
      attempted = true;
      if (this.pendingVoicesCleanup) {
        this.pendingVoicesCleanup();
        this.pendingVoicesCleanup = null;
      }
      if (this.synthesisTimer) {
        clearTimeout(this.synthesisTimer);
        this.synthesisTimer = null;
      }

      const voices: SpeechSynthesisVoice[] = synth.getVoices?.() ?? [];
      const matched = findMatchingVoice(voices, lang);

      if (!matched) {
        if (useServerSpeech()) return;
        if (!this.missingVoiceNotified.has(lang)) {
          this.missingVoiceNotified.add(lang);
          this.callbacks.onMissingVoiceOnce(lang);
        }
        if (this.state !== 'unavailable') this.setState('idle');
        onAfterSpeak?.();
        return;
      }

      const utter = new UtteranceCtor(text);
      utter.voice = matched;
      utter.lang = matched.lang;
      utter.rate = speed === 'slow' ? 0.78 : 1.0;

      let finished = false;
      const finish = () => {
        if (finished || this.disposed || myToken !== this.generationToken) return;
        finished = true;
        if (this.synthesisTimer) {
          clearTimeout(this.synthesisTimer);
          this.synthesisTimer = null;
        }
        if (this.state === 'speaking') {
          this.setState(this.capabilities.canUseRecognition ? 'idle' : 'unavailable');
        }
        onAfterSpeak?.();
      };

      utter.onend = finish;
      utter.onerror = finish;

      this.setState('speaking');
      const speechLimit = Math.max(this.synthesisTimeoutMs, Math.ceil(text.length * (speed === 'slow' ? 115 : 80)));
      this.synthesisTimer = setTimeout(() => {
        if (finished || myToken !== this.generationToken) return;
        try { synth.cancel?.(); } catch {}
        finish();
      }, speechLimit);

      try {
        synth.speak(utter);
      } catch {
        finish();
      }
    };

    const initialVoices: SpeechSynthesisVoice[] = synth.getVoices?.() ?? [];
    if (initialVoices.length === 0 && typeof synth.addEventListener === 'function') {
      // Handle asynchronous voiceschanged loading with single-execution guard
      const onVoices = () => {
        if (this.synthesisTimer) {
          clearTimeout(this.synthesisTimer);
          this.synthesisTimer = null;
        }
        synth.removeEventListener?.('voiceschanged', onVoices);
        this.pendingVoicesCleanup = null;
        attemptSpeak();
      };
      this.pendingVoicesCleanup = () => {
        synth.removeEventListener?.('voiceschanged', onVoices);
      };
      synth.addEventListener('voiceschanged', onVoices);
      // Bounded fallback if voiceschanged never fires
      this.synthesisTimer = setTimeout(() => {
        this.synthesisTimer = null;
        synth.removeEventListener?.('voiceschanged', onVoices);
        this.pendingVoicesCleanup = null;
        attemptSpeak();
      }, 300);
    } else {
      attemptSpeak();
    }
  }
}
