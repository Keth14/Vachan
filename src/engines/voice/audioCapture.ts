export interface CaptureHandle {
  finish(): void;
  cancel(): void;
  result: Promise<string>;
}
interface Options {
  continuous: boolean;
  onReady: () => void;
  onProcessing: () => void;
  onVoiceStart?: () => void;
  onSpeakerTurns?: (turns: {speaker?:string;text:string}[]) => void;
}

/** In-memory audio only; tracks are released before the transcription request. */
export function canCaptureAudio(win: any): boolean {
  return !!(win?.navigator?.mediaDevices?.getUserMedia && win?.MediaRecorder && win?.fetch);
}

export function captureAudio(win: any, opts: Options): CaptureHandle {
  const abort = new AbortController();
  let stream: MediaStream | undefined;
  let recorder: MediaRecorder | undefined;
  let context: AudioContext | undefined;
  let monitor: ReturnType<typeof setInterval> | undefined;
  let deadline: ReturnType<typeof setTimeout> | undefined;
  let requestDeadline: ReturnType<typeof setTimeout> | undefined;
  let permissionDeadline: ReturnType<typeof setTimeout> | undefined;
  let settled = false;
  let finishing = false;
  let chunks: Blob[] = [];
  let bytes = 0;
  let voicedFrames = 0;
  let observedFrames = 0;
  let resolveResult!: (text: string) => void;
  let rejectResult!: (err: Error) => void;
  const result = new Promise<string>((resolve, reject) => { resolveResult = resolve; rejectResult = reject; });
  const release = () => {
    if (monitor) clearInterval(monitor);
    if (deadline) clearTimeout(deadline);
    monitor = deadline = undefined;
    stream?.getTracks().forEach(t => t.stop());
    stream = undefined;
    if (context) { void context.close().catch(() => {}); context = undefined; }
  };
  const fail = (error: string) => {
    if (settled) return;
    settled = true;
    abort.abort();
    if (requestDeadline) clearTimeout(requestDeadline);
    if (permissionDeadline) clearTimeout(permissionDeadline);
    if (recorder && recorder.state !== 'inactive') {
      recorder.onstop = null;
      try { recorder.stop(); } catch {}
    }
    release();
    chunks = [];
    rejectResult(new Error(error));
  };
  const finish = () => {
    if (settled || finishing) return;
    finishing = true;
    if (!recorder || recorder.state === 'inactive') { settled = true; release(); resolveResult(''); return; }
    try { recorder.stop(); } catch { fail('Microphone could not finish'); }
  };
  const cancel = () => fail('Capture cancelled');

  permissionDeadline = setTimeout(() => fail('Microphone permission request timed out'), 20000);
  void (async () => {
    try {
      const input: MediaStream = await win.navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true, channelCount: 1 } });
      if (permissionDeadline) clearTimeout(permissionDeadline);
      if (settled) { input.getTracks().forEach(t => t.stop()); return; }
      stream = input;
      const Ctor = win.MediaRecorder as typeof MediaRecorder;
      const mime = ['audio/webm;codecs=opus', 'audio/ogg;codecs=opus', 'audio/mp4'].find(m => Ctor.isTypeSupported?.(m));
      recorder = new Ctor(input, { ...(mime ? { mimeType: mime } : {}), audioBitsPerSecond: 64000 });
      recorder.ondataavailable = e => {
        if (settled || !e.data.size) return;
        bytes += e.data.size;
        if (bytes > 8 * 1024 * 1024) { fail('Conversation recording is too long'); return; }
        chunks.push(e.data);
      };
      recorder.onerror = () => fail('Microphone recording failed');
      recorder.onstop = async () => {
        release();
        if (settled) return;
        if (!chunks.length || (observedFrames > 30 && voicedFrames === 0)) { settled = true; if (requestDeadline) clearTimeout(requestDeadline); resolveResult(''); return; }
        const type = recorder?.mimeType.split(';')[0] || chunks[0].type.split(';')[0] || 'audio/webm';
        const audio = new Blob(chunks, { type });
        chunks = [];
        opts.onProcessing();
        requestDeadline = setTimeout(() => fail('Transcription took too long'), 105000);
        try {
          const r = await win.fetch('/api/transcribe', { method: 'POST', body: audio, headers: { 'Content-Type': type, ...(opts.continuous?{'X-Vachan-Discussion':'1'}:{}) }, signal: abort.signal });
          if (!r.ok) throw Error('Transcription unavailable');
          const data = await r.json();
          if (typeof data?.text !== 'string' || data.text.length > 12000) throw Error('Bad transcription');
          if (!data.text.trim()) { settled = true; if (requestDeadline) clearTimeout(requestDeadline); resolveResult(''); return; }
          if (settled) return;
          if(Array.isArray(data.turns)){const turns=data.turns.filter((t:unknown):t is {speaker?:string;text:string}=>!!t&&typeof t==='object'&&typeof (t as any).text==='string'&&!!(t as any).text.trim()&&((t as any).speaker===undefined||typeof (t as any).speaker==='string'));if(turns.length)opts.onSpeakerTurns?.(turns);}
          settled = true;
          if (requestDeadline) clearTimeout(requestDeadline);
          resolveResult(data.text.trim());
        } catch { fail('Could not understand the recording. Try again.'); }
      };
      recorder.start(500);
      opts.onReady();
      // The initial two-person discussion never ends because of silence.
      // Short clarification turns can end on a natural pause after actual speech.
      deadline = setTimeout(finish, opts.continuous ? 240000 : 25000);
      const AudioCtor = win.AudioContext || win.webkitAudioContext;
      if (AudioCtor) {
        try {
          const audioContext: AudioContext = new AudioCtor();
          context = audioContext;
          const source = audioContext.createMediaStreamSource(input);
          const analyser = audioContext.createAnalyser();
          analyser.fftSize = 1024;
          source.connect(analyser);
          void audioContext.resume().catch(() => {});
          const samples = new Uint8Array(analyser.fftSize);
          let lastVoice = Date.now();
          let consecutiveVoice=0, notified=false;
          monitor = setInterval(() => {
            if (settled || finishing || audioContext.state !== 'running') return;
            observedFrames++;
            analyser.getByteTimeDomainData(samples);
            let sum = 0;
            for (const v of samples) sum += ((v - 128) / 128) ** 2;
            const rms = Math.sqrt(sum / samples.length);
            if (rms >= 0.008) { voicedFrames++; lastVoice = Date.now(); }
            consecutiveVoice=rms>=0.035?consecutiveVoice+1:0;
            if(!notified&&consecutiveVoice>=3){notified=true;opts.onVoiceStart?.();}
            if (!opts.continuous && voicedFrames >= 3 && Date.now() - lastVoice >= 1600) finish();
          }, 100);
        } catch { /* Manual Done speaking remains available. */ }
      }
    } catch { fail('Could not access the microphone. Check permission and try again.'); }
  })();
  return { finish, cancel, result };
}
