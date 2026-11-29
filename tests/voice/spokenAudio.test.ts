import {describe,it,expect,vi,afterEach} from 'vitest';
import {VoiceController,type VoiceContextBinding} from '../../src/engines/voice/voiceController';
import {synthesizeAudio} from '../../src/engines/voice/spokenAudio';
const context:VoiceContextBinding={sessionId:'one',step:'COLLECT',reviewRevision:0,language:'hi-IN'};
function setup(){
  const audio:any[]=[];
  class FakeAudio{
    onended:any;onerror:any;pause=vi.fn();play=vi.fn().mockResolvedValue(undefined);
    constructor(public url:string){audio.push(this);}
  }
  const win:any={location:{protocol:'https:',hostname:'example.com'},Audio:FakeAudio,URL:{createObjectURL:vi.fn(()=> 'blob:test'),revokeObjectURL:vi.fn()},SpeechRecognition:class {start(){} stop(){} abort(){} }};
  const callbacks={onStateChange:vi.fn(),onInterimTranscript:vi.fn(),onFinalTranscript:vi.fn(),onFallbackToTyped:vi.fn(),onMissingVoiceOnce:vi.fn()};
  const ctrl=new VoiceController({win,callbacks});
  return {win,ctrl,audio,callbacks};
}
describe('Spoken prompt fallback',()=>{
  afterEach(()=>vi.unstubAllGlobals());
  it('uses same origin synthesis with language and speed',async()=>{
    const blob=new Blob(['audio'],{type:'audio/wav'});const signal=new AbortController().signal;
    const fetch=vi.fn().mockResolvedValueOnce({ok:true,blob:async()=>blob}).mockResolvedValueOnce({ok:false});
    vi.stubGlobal('fetch',fetch);
    expect(await synthesizeAudio('नमस्ते','hi-IN','slow',signal)).toBe(blob);
    expect(fetch).toHaveBeenCalledWith('/api/speech/speak',expect.objectContaining({method:'POST',signal}));
    await expect(synthesizeAudio('hello','en-IN','normal',signal)).rejects.toThrow();
  });
  it('plays a matching server-generated prompt, releases audio, and advances once',async()=>{
    const f=setup();const complete=vi.fn();
    f.ctrl.enableSynthesisFallback(vi.fn().mockResolvedValue(new Blob(['sound'])));
    f.ctrl.speak('नमस्ते','hi-IN','normal',complete);
    expect(f.ctrl.getState()).toBe('speaking');
    await Promise.resolve();await Promise.resolve();
    expect(f.audio).toHaveLength(1);expect(f.audio[0].play).toHaveBeenCalled();
    const end=f.audio[0].onended;end();end();
    expect(complete).toHaveBeenCalledOnce();expect(f.win.URL.revokeObjectURL).toHaveBeenCalledWith('blob:test');
    expect(f.ctrl.getState()).toBe('idle');f.ctrl.dispose();
  });
  it('does not play stale audio after Stop or navigation',async()=>{
    const f=setup();let resolve:(b:Blob)=>void=()=>{};
    f.ctrl.enableSynthesisFallback(()=>new Promise(r=>resolve=r));
    const complete=vi.fn();f.ctrl.speak('hello','en-IN','normal',complete);f.ctrl.stopSpeaking();
    resolve(new Blob(['late']));await Promise.resolve();
    expect(f.audio).toHaveLength(0);expect(complete).not.toHaveBeenCalled();
    f.ctrl.speak('hello','en-IN');f.ctrl.invalidateContext();resolve(new Blob(['late']));await Promise.resolve();
    expect(f.audio).toHaveLength(0);f.ctrl.dispose();
  });
  it('reports failed playback once and permits retry/typed access',async()=>{
    const f=setup();const complete=vi.fn();f.ctrl.enableSynthesisFallback(vi.fn().mockRejectedValue(new Error('offline')));
    f.ctrl.speak('hello','en-IN','normal',complete);await Promise.resolve();await Promise.resolve();await Promise.resolve();
    expect(f.callbacks.onMissingVoiceOnce).toHaveBeenCalledWith('en-IN');expect(complete).toHaveBeenCalledOnce();
    expect(f.ctrl.getState()).toBe('idle');f.ctrl.dispose();
  });
  it('enables recording on browsers without the Web Speech API and reverts explicitly',()=>{
    const f=setup();delete f.win.SpeechRecognition;
    f.win.MediaRecorder=class {};
    f.win.navigator={mediaDevices:{getUserMedia:vi.fn()}};
    expect(f.ctrl.enableRecordedInput(vi.fn())).toBe(true);
    expect(f.ctrl.usesRecordedInput()).toBe(true);expect(f.ctrl.getCapabilities().canUseRecognition).toBe(true);
    f.ctrl.disableRecordedInput();expect(f.ctrl.usesRecordedInput()).toBe(false);expect(f.ctrl.getCapabilities().canUseRecognition).toBe(false);
    expect(f.ctrl.getState()).toBe('unavailable');f.ctrl.dispose();
  });
  it('drains the last browser recognition event before interpreting the discussion',async()=>{
    const f=setup();let rec:any;
    f.win.SpeechRecognition=class{onresult:any;onend:any;constructor(){rec=this;}start(){}abort(){}stop(){this.onresult?.({resultIndex:0,results:[{isFinal:true,0:{transcript:'final words'}}]});this.onend?.();}};
    f.ctrl.startListening(context,{continuous:true});
    expect(await f.ctrl.finishListening()).toBe(true);
    expect(f.callbacks.onFinalTranscript).toHaveBeenCalledWith('final words',context);f.ctrl.dispose();
  });
});
