import {describe,it,expect,vi,afterEach} from 'vitest';
import {RecordedInput,canRecordSpeech,transcribeRecordedAudio} from '../../src/engines/voice/recordedInput';
import type {VoiceContextBinding} from '../../src/engines/voice/voiceController';
const context:VoiceContextBinding={sessionId:'test',step:'COLLECT',language:'en-IN',reviewRevision:0};
function fixture(){
  const tracks=[{stop:vi.fn(),addEventListener:vi.fn()}];
  const stream={getTracks:()=>tracks,getAudioTracks:()=>tracks};
  const instances:any[]=[];
  class MockRecorder{
    static isTypeSupported=()=>true;
    state='inactive';mimeType='audio/webm';
    ondataavailable:any;onstop:any;onerror:any;
    constructor(){instances.push(this);}
    start(){this.state='recording';}
    stop(){this.state='inactive';this.ondataavailable?.({data:new Blob(['x'.repeat(200)])});this.onstop?.();}
  }
  const win={MediaRecorder:MockRecorder,navigator:{mediaDevices:{getUserMedia:vi.fn().mockResolvedValue(stream)}},isSecureContext:true};
  const callbacks={onState:vi.fn(),onResult:vi.fn(),onEnded:vi.fn()};
  const transcribe=vi.fn().mockResolvedValue('Ram is lending Krishna two thousand rupees.');
  return {win,callbacks,transcribe,tracks,instances,recorder:new RecordedInput(win,transcribe,callbacks)};
}
describe('Recorded speech lifecycle',()=>{
  afterEach(()=>{vi.unstubAllGlobals();vi.useRealTimers();});
  it('records a whole discussion, stops tracks, and delivers one transcript',async()=>{
    const f=fixture();
    expect(canRecordSpeech(f.win)).toBe(true);expect(canRecordSpeech(undefined)).toBe(false);
    await f.recorder.start(context,true);
    expect(f.callbacks.onState).toHaveBeenCalledWith('listening');
    expect(await f.recorder.finish()).toBe(true);
    expect(f.tracks[0].stop).toHaveBeenCalled();
    expect(f.callbacks.onResult).toHaveBeenCalledOnce();
    expect(f.callbacks.onResult).toHaveBeenCalledWith('Ram is lending Krishna two thousand rupees.',context);
    expect(f.recorder.hasPending()).toBe(false);expect(f.recorder.isBusy()).toBe(false);
    expect(await f.recorder.finish()).toBe(true);
  });
  it('keeps failed audio for retry and does not restart the microphone for the same context',async()=>{
    const f=fixture();f.transcribe.mockRejectedValueOnce(new Error('network'));
    await f.recorder.start(context,true);
    expect(await f.recorder.finish()).toBe(false);expect(f.recorder.hasPending()).toBe(true);
    expect(f.callbacks.onResult).not.toHaveBeenCalled();
    await f.recorder.start(context,true);
    expect(f.transcribe).toHaveBeenCalledTimes(2);expect(f.instances).toHaveLength(1);
    expect(f.callbacks.onResult).toHaveBeenCalledOnce();expect(f.recorder.hasPending()).toBe(false);
  });
  it('does not advance when the model returns no speech',async()=>{
    const f=fixture();f.transcribe.mockResolvedValueOnce('');
    await f.recorder.start(context,false);
    expect(await f.recorder.finish()).toBe(false);
    expect(f.callbacks.onResult).not.toHaveBeenCalled();expect(f.callbacks.onState).toHaveBeenLastCalledWith('error',expect.any(String));
  });
  it('releases the microphone and rejects stale async output after cancellation',async()=>{
    const f=fixture();let resolve:(s:string)=>void=()=>{};
    f.transcribe.mockImplementation(()=>new Promise(r=>resolve=r));
    await f.recorder.start(context,true);
    const finishing=f.recorder.finish();
    await Promise.resolve();await Promise.resolve();
    f.recorder.cancel();resolve('late result');
    expect(await finishing).toBe(false);expect(f.callbacks.onResult).not.toHaveBeenCalled();expect(f.tracks[0].stop).toHaveBeenCalled();
  });
  it('handles permission failure and late permission after cancellation',async()=>{
    const f=fixture();f.win.navigator.mediaDevices.getUserMedia.mockRejectedValueOnce(new Error('denied'));
    await f.recorder.start(context,true);
    expect(f.callbacks.onState).toHaveBeenLastCalledWith('error',expect.any(String));
    let grant:(s:any)=>void=()=>{};
    f.win.navigator.mediaDevices.getUserMedia.mockImplementationOnce(()=>new Promise(r=>grant=r));
    const starting=f.recorder.start(context,true);f.recorder.cancel();
    grant({getTracks:()=>f.tracks});await starting;
    expect(f.tracks[0].stop).toHaveBeenCalled();
  });
  it('uses the same-origin audio endpoint without persisting the recording',async()=>{
    const blob=new Blob(['audio'],{type:'audio/webm'});const signal=new AbortController().signal;
    const mock=vi.fn().mockResolvedValueOnce({ok:true,json:async()=>({text:'  hello '})}).mockResolvedValueOnce({ok:false}).mockResolvedValueOnce({ok:true,json:async()=>({text:12})});
    vi.stubGlobal('fetch',mock);
    expect(await transcribeRecordedAudio(blob,'hi-IN',signal)).toBe('hello');
    expect(mock).toHaveBeenCalledWith('/api/speech/transcribe',expect.objectContaining({method:'POST',body:blob,signal}));
    await expect(transcribeRecordedAudio(blob,'en-IN',signal)).rejects.toThrow();
    await expect(transcribeRecordedAudio(blob,'en-IN',signal)).rejects.toThrow();
  });
});

describe('Audio level and voice activity',()=>{
  it('does not end an initial discussion on silence but ends a short answer',async()=>{
    vi.useFakeTimers();
    const f=fixture();let volume=.07;
    const analyser={fftSize:1024,getFloatTimeDomainData:(data:Float32Array)=>data.fill(volume)};
    const close=vi.fn().mockResolvedValue(undefined);
    (f.win as any).AudioContext=class{
      createMediaStreamSource(){return{connect:()=>{}};}
      createAnalyser(){return analyser;}
      resume(){return Promise.resolve();}
      close(){return close();}
    };
    const level=vi.fn();
    const recorder=new RecordedInput(f.win,f.transcribe,{...f.callbacks,onLevel:level});
    await recorder.start(context,true);
    await vi.advanceTimersByTimeAsync(400);volume=0;
    await vi.advanceTimersByTimeAsync(2000);
    expect(f.transcribe).not.toHaveBeenCalled();
    expect(level).toHaveBeenCalledWith(4);expect(level).toHaveBeenCalledWith(0);
    await recorder.finish();expect(close).toHaveBeenCalled();
    volume=.07;await recorder.start({...context,step:'CLARIFY'},false);
    await vi.advanceTimersByTimeAsync(400);volume=0;
    await vi.advanceTimersByTimeAsync(1700);
    expect(f.transcribe).toHaveBeenCalledTimes(2);
    recorder.cancel();
  });
  it('handles spontaneous recorder stop and empty audio without leaking microphone',async()=>{
    const f=fixture();await f.recorder.start(context,true);
    f.instances[0].stop();
    await f.recorder.finish();
    expect(f.callbacks.onResult).toHaveBeenCalledOnce();
    await f.recorder.start(context,true);
    f.instances[1].state='inactive';f.instances[1].onerror();
    expect(await f.recorder.finish()).toBe(false);
    expect(f.tracks[0].stop).toHaveBeenCalled();
  });
});
