import { describe, it, expect, vi, afterEach } from 'vitest';
import { canCaptureAudio, captureAudio } from '../../src/engines/voice/audioCapture';
import { VoiceController, type VoiceContextBinding } from '../../src/engines/voice/voiceController';

function harness() {
  const instances: any[] = [];
  const stopTrack = vi.fn();
  let amplitude = 30;
  const stream = { getTracks: () => [{ stop: stopTrack }] };
  const getUserMedia = vi.fn(async () => stream);
  class Recorder {
    static isTypeSupported = () => true;
    state = 'inactive';
    mimeType = 'audio/webm;codecs=opus';
    ondataavailable: any;
    onerror: any;
    onstop: any;
    constructor() { instances.push(this); }
    start() { this.state = 'recording'; }
    stop() {
      this.state = 'inactive';
      this.ondataavailable?.({ data: new Blob(['audio bytes'], { type: 'audio/webm' }) });
      this.onstop?.();
    }
  }
  class Audio {
    state = 'running';
    createMediaStreamSource() { return { connect() {} }; }
    createAnalyser() {
      return { fftSize: 1024, getByteTimeDomainData: (a: Uint8Array) => a.fill(128 + amplitude) };
    }
    async resume() {}
    async close() {}
  }
  const fetcher = vi.fn(async (_url: string, _init: any) => ({ ok: true, json: async () => ({ text: 'Ram gave Krishna two thousand.' }) }));
  const win: any = { location: { protocol: 'https:', hostname: 'localhost' }, navigator: { mediaDevices: { getUserMedia } }, MediaRecorder: Recorder, AudioContext: Audio, fetch: fetcher };
  return { win, instances, stopTrack, getUserMedia, fetcher, silence: () => { amplitude = 0; } };
}
const flush = async () => { for(let i = 0; i < 8; i++) await Promise.resolve(); };
const ctx: VoiceContextBinding = { sessionId: 'recording', step: 'COLLECT', reviewRevision: 0, language: 'en-IN' };
afterEach(() => vi.useRealTimers());
describe('Whole-discussion recording', () => {
  it('keeps listening through pauses, stops all tracks before upload, and returns the actual transcript', async () => {
    vi.useFakeTimers();
    const h = harness(), ready = vi.fn(), processing = vi.fn();
    expect(canCaptureAudio(h.win)).toBe(true);
    expect(canCaptureAudio({})).toBe(false);
    const cap = captureAudio(h.win, { continuous: true, onReady: ready, onProcessing: processing });
    await flush();
    expect(ready).toHaveBeenCalledOnce();
    vi.advanceTimersByTime(500);
    h.silence();
    vi.advanceTimersByTime(10000);
    expect(h.fetcher).not.toHaveBeenCalled();
    cap.finish();
    expect(h.stopTrack).toHaveBeenCalledOnce();
    expect(processing).toHaveBeenCalledOnce();
    expect(await cap.result).toBe('Ram gave Krishna two thousand.');
    expect(h.fetcher.mock.calls[0][0]).toBe('/api/transcribe');
    expect(h.fetcher.mock.calls[0][1].body.type).toBe('audio/webm');
    cap.cancel();
  });
  it('ends a short response on a pause, but refuses silent recordings', async () => {
    vi.useFakeTimers();
    const h = harness(), cap = captureAudio(h.win, { continuous: false, onReady() {}, onProcessing() {} });
    await flush();
    vi.advanceTimersByTime(500);
    h.silence();
    vi.advanceTimersByTime(1800);
    expect(await cap.result).toContain('two thousand');
    const h2 = harness(); h2.silence();
    const silent = captureAudio(h2.win, { continuous: false, onReady() {}, onProcessing() {} });
    const rejected = expect(silent.result).rejects.toThrow('No speech captured');
    await flush();
    vi.advanceTimersByTime(25001);
    await rejected;
    expect(h2.fetcher).not.toHaveBeenCalled();
    expect(h2.stopTrack).toHaveBeenCalledOnce();
  });
  it('cancels without sending data and handles denial and service failures', async () => {
    const h = harness();
    const cap = captureAudio(h.win, { continuous: true, onReady() {}, onProcessing() {} });
    const reject = expect(cap.result).rejects.toThrow('cancelled');
    await flush();
    cap.cancel();
    await reject;
    expect(h.stopTrack).toHaveBeenCalledOnce();
    expect(h.fetcher).not.toHaveBeenCalled();
    h.getUserMedia.mockRejectedValueOnce(new Error('denied'));
    await expect(captureAudio(h.win, { continuous: true, onReady() {}, onProcessing() {} }).result).rejects.toThrow('microphone');
    const h2 = harness(); h2.fetcher.mockResolvedValueOnce({ok:false, json: async()=>({text:''})});
    const failed = captureAudio(h2.win, { continuous: true, onReady() {}, onProcessing() {} });
    await flush();
    failed.finish();
    await expect(failed.result).rejects.toThrow('recording');
  });
  it('routes recorded speech through controller and rejects stale callbacks after cancel', async () => {
    const h = harness(), finals = vi.fn(), state = vi.fn(), ended = vi.fn();
    const ctrl = new VoiceController({win:h.win, callbacks:{onStateChange:state,onInterimTranscript:vi.fn(),onFinalTranscript:finals,onFallbackToTyped:vi.fn(),onMissingVoiceOnce:vi.fn()}});
    expect(ctrl.enableTranscription()).toBe(true);
    expect(ctrl.isUsingTranscription()).toBe(true);
    ctrl.startListening(ctx,{continuous:true,onEndedUnexpectedly:ended});
    await flush();
    expect(ctrl.getState()).toBe('listening');
    const finish = vi.fn();
    ctrl.finishListening(finish);
    await flush();
    expect(finals).toHaveBeenCalledWith('Ram gave Krishna two thousand.',ctx);
    expect(finish).toHaveBeenCalledWith(true);
    ctrl.startListening(ctx,{continuous:true});
    await flush();
    ctrl.invalidateContext();
    await flush();
    expect(finals).toHaveBeenCalledTimes(1);
    expect(h.stopTrack).toHaveBeenCalledTimes(2);
    ctrl.dispose();
  });
  it('waits for the final native recognition result before advancing', async () => {
    vi.useFakeTimers();
    let rec: any;
    const win = { location:{protocol:'https:',hostname:'localhost'}, SpeechRecognition:class { onstart:any; onresult:any; onend:any; onerror:any; constructor(){rec=this;} start(){} stop(){} abort(){} } };
    const finals = vi.fn(), completed = vi.fn();
    const ctrl = new VoiceController({win,callbacks:{onStateChange:vi.fn(),onInterimTranscript:vi.fn(),onFinalTranscript:finals,onFallbackToTyped:vi.fn(),onMissingVoiceOnce:vi.fn()}});
    expect(ctrl.enableTranscription()).toBe(false);
    ctrl.startListening(ctx,{continuous:true});
    expect(ctrl.getState()).toBe('thinking');
    rec.onstart();
    rec.onresult({resultIndex:0,results:[{isFinal:false,0:{transcript:'twenty'}}]});
    ctrl.finishListening(completed);
    expect(completed).not.toHaveBeenCalled();
    rec.onresult({resultIndex:0,results:[{isFinal:true,0:{transcript:'twenty thousand'}}]});
    rec.onend();
    expect(finals).toHaveBeenCalledWith('twenty thousand',ctx);
    expect(completed).toHaveBeenCalledWith(true);
    ctrl.startListening(ctx,{continuous:true});
    rec.onstart();
    rec.onresult({resultIndex:0,results:[{isFinal:false,0:{transcript:'partial'}}]});
    ctrl.finishListening(completed);
    vi.advanceTimersByTime(2001);
    expect(completed).toHaveBeenLastCalledWith(false);
    ctrl.dispose();
  });
});

it('cancels the spoken prompt on voice activity while retaining the same recording', async()=>{
  vi.useFakeTimers();
  const h=harness(),finals=vi.fn();
  const cancel=vi.fn();
  h.win.speechSynthesis={getVoices:()=>[{lang:'en-IN',name:'English'}],speak:vi.fn(),cancel};
  h.win.SpeechSynthesisUtterance=class {constructor(public text:string){}};
  const ctrl=new VoiceController({win:h.win,callbacks:{onStateChange:vi.fn(),onInterimTranscript:vi.fn(),onFinalTranscript:finals,onFallbackToTyped:vi.fn(),onMissingVoiceOnce:vi.fn()}});
  ctrl.enableTranscription();
  ctrl.speakAndListen('What did you agree to?','en-IN','normal',ctx,{continuous:true});
  await flush();
  expect(ctrl.getState()).toBe('speaking');
  const calls=cancel.mock.calls.length;
  vi.advanceTimersByTime(400);
  expect(ctrl.getState()).toBe('listening');
  expect(cancel.mock.calls.length).toBeGreaterThan(calls);
  expect(h.instances).toHaveLength(1);
  ctrl.finishListening(()=>{});
  await flush();
  expect(finals).toHaveBeenCalledWith('Ram gave Krishna two thousand.',ctx);
  ctrl.dispose();
});
