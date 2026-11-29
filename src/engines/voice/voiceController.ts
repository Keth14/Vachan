import {
  detectVoiceCapabilities,
  findMatchingVoice,
  getSpeechRecognitionConstructor,
  type VoiceCapabilities,
  type VoiceUnavailableReason,
} from './capabilities';
import type { ClarifyField, ConversationStep } from '../conversation/types';
import { RecordedInput, canRecordSpeech, type TranscribeAudio } from './recordedInput';
import type { SynthesizeAudio } from './spokenAudio';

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
  onFinalTranscript: (text: string, context: VoiceContextBinding) => void;
  onFallbackToTyped: (reason: VoiceUnavailableReason) => void;
  onMissingVoiceOnce: (lang: 'hi-IN' | 'en-IN') => void;
  onDiagnostic?: (event: string, detail?: string) => void;
  onAudioLevel?: (level:number)=>void;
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
  private recorded?:RecordedInput;
  private drainResolve?:()=>void;
  private draining=false;
  private synthesizeAudio?:SynthesizeAudio;
  private audioPlayback?:HTMLAudioElement;
  private playbackUrl?:string;
  private playbackAbort?:AbortController;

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

  enableSynthesisFallback(synthesize:SynthesizeAudio):void{this.synthesizeAudio=synthesize;}
  enableRecordedInput(transcribe:TranscribeAudio):boolean{
    if(!canRecordSpeech(this.win)||!this.capabilities.isSecureOrigin)return false;
    this.invalidateContext();
    this.recorded=new RecordedInput(this.win,transcribe,{
      onState:(state,error)=>this.setState(state,error),
      onResult:(text,context)=>this.callbacks.onFinalTranscript(text,context),
      onEnded:()=>this.setState('idle'),
      onLevel:level=>this.callbacks.onAudioLevel?.(level)
    });
    this.capabilities={...this.capabilities,canUseRecognition:true,unavailableReason:undefined,isFirefox:false};
    this.setState('idle');
    return true;
  }
  usesRecordedInput():boolean{return Boolean(this.recorded);}
  disableRecordedInput():void{
    this.recorded?.cancel();this.recorded=undefined;
    this.capabilities=detectVoiceCapabilities(this.win);
    this.setState(this.capabilities.canUseRecognition?'idle':'unavailable');
  }
  async finishListening():Promise<boolean>{
    if(this.recorded)return this.recorded.finish();
    const rec=this.activeRecognition;
    if(!rec)return true;
    this.draining=true;
    return new Promise(resolve=>{
      let timer:ReturnType<typeof setTimeout>;
      const done=()=>{clearTimeout(timer);this.draining=false;this.drainResolve=undefined;this.abortRecognitionOnly();this.setState('idle');resolve(true);};
      this.drainResolve=done;timer=setTimeout(done,800);
      try{rec.stop?.();}catch{done();}
    });
  }
  getCapabilities(): VoiceCapabilities {
    return this.capabilities;
  }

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
    this.generationToken++;
    this.cancelSynthesisOnly();
    this.emitDiag('stop_speaking');
    if (this.state === 'speaking') {
      this.setState(this.capabilities.canUseRecognition ? 'idle' : 'unavailable');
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
    if (this.recognitionTimer) {
      clearTimeout(this.recognitionTimer);
      this.recognitionTimer = null;
    }
    if (this.activeRecognition) {
      const rec = this.activeRecognition;
      this.activeRecognition = null;
      try {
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
    this.playbackAbort?.abort();this.playbackAbort=undefined;
    if(this.audioPlayback){this.audioPlayback.onended=null;this.audioPlayback.onerror=null;this.audioPlayback.pause();this.audioPlayback=undefined;}
    if(this.playbackUrl){this.win?.URL?.revokeObjectURL?.(this.playbackUrl);this.playbackUrl=undefined;}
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
    this.recorded?.cancel();
    if(this.draining){this.draining=false;const finish=this.drainResolve;this.drainResolve=undefined;finish?.();}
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

    if (this.state === 'speaking') {
      this.generationToken++;
      this.cancelSynthesisOnly();
      this.setState('idle');
      return;
    }

    if (this.state === 'listening') {
      this.stopListening();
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

    if(this.recorded){
      this.generationToken++;
      this.abortRecognitionOnly();this.cancelSynthesisOnly();
      this.activeContext={...context};
      void this.recorded.start(context,Boolean(options?.continuous),options?.onEndedUnexpectedly);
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

        if (interim.trim()) {
          this.callbacks.onInterimTranscript(interim.trim());
        }

        if (finalText.trim()) {
          receivedFinal = true;
          this.emitDiag('onresult_final', finalText.trim());
          if (isContinuous) {
            this.callbacks.onInterimTranscript('');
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
        this.abortRecognitionOnly();
        if(this.draining){this.drainResolve?.();return;}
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
        this.abortRecognitionOnly();
        if(this.draining){this.drainResolve?.();return;}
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
        this.abortRecognitionOnly();
        this.setState('idle');
        if (isContinuous) {
          options?.onEndedUnexpectedly?.();
        }
      }, timeoutMs);

      try {
        rec.start();
        if (!isStale()) {
          this.setState('listening');
        }
      } catch {
        this.emitDiag('start_error');
        this.abortRecognitionOnly();
        this.setState('error', 'Could not start microphone recognition');
      }
    };

    launchAttempt();
  }

  stopListening(): void {
    if(this.recorded){void this.recorded.finish();return;}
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

    // Mutual exclusion: release any active microphone before speaking.
    this.recorded?.cancel();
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

    const synth = this.win?.speechSynthesis;
    const UtteranceCtor = this.win?.SpeechSynthesisUtterance;
    let completed=false;
    const current=()=>!completed&&!this.disposed&&myToken===this.generationToken;
    const finish=()=>{
      if(!current())return;
      completed=true;
      this.cancelSynthesisOnly();
      this.setState(this.capabilities.canUseRecognition?'idle':'unavailable');
      onAfterSpeak?.();
    };
    const unavailable=()=>{
      if(!current())return;
      if(!this.missingVoiceNotified.has(lang)){this.missingVoiceNotified.add(lang);this.callbacks.onMissingVoiceOnce(lang);}
      finish();
    };
    let fallbackAttempted=false;
    const fallback=()=>{
      if(!current())return;
      if(fallbackAttempted||!this.synthesizeAudio||!this.win?.Audio||!this.win?.URL?.createObjectURL){unavailable();return;}
      fallbackAttempted=true;
      if(this.synthesisTimer)clearTimeout(this.synthesisTimer);
      try{synth?.cancel?.();}catch{}
      const abort=new AbortController();this.playbackAbort=abort;
      this.setState('speaking');
      this.synthesisTimer=setTimeout(unavailable,Math.max(this.synthesisTimeoutMs,Math.min(90000,text.length*110+16000)));
      void this.synthesizeAudio(text,lang,speed,abort.signal).then(blob=>{
        if(!current()||abort.signal.aborted)return;
        if(!blob.size)throw new Error('empty_voice');
        const url=this.win.URL.createObjectURL(blob);this.playbackUrl=url;
        const audio:HTMLAudioElement=new this.win.Audio(url);this.audioPlayback=audio;
        audio.onended=finish;audio.onerror=unavailable;
        return audio.play();
      }).catch(unavailable);
    };
    if(!synth||!UtteranceCtor){fallback();return;}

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

      if (!matched) { fallback(); return; }

      const utter = new UtteranceCtor(text);
      utter.voice = matched;
      utter.lang = matched.lang;
      utter.rate = speed === 'slow' ? 0.78 : 1.0;

      utter.onend = finish;
      utter.onerror = fallback;

      this.setState('speaking');
      this.synthesisTimer = setTimeout(finish, Math.max(this.synthesisTimeoutMs, Math.min(90000,text.length*100+4000)));

      try {
        synth.speak(utter);
      } catch {
        fallback();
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
