import type { VoiceContextBinding, VoiceOrbState } from './voiceController';

export type TranscribeAudio = (blob:Blob,lang:'hi-IN'|'en-IN',signal:AbortSignal)=>Promise<string>;
interface Callbacks {
  onState:(state:VoiceOrbState,error?:string)=>void;
  onResult:(text:string,context:VoiceContextBinding)=>void;
  onEnded:()=>void;
  onLevel?:(level:number)=>void;
}
interface Session {
  context:VoiceContextBinding;
  stream:MediaStream;
  recorder:MediaRecorder;
  result:Promise<Blob>;
  cleanup:()=>void;
}
const MAX_MS=170000;
const MAX_BYTES=8*1024*1024;
const same=(a:VoiceContextBinding,b:VoiceContextBinding)=>a.sessionId===b.sessionId&&a.step===b.step&&a.role===b.role&&a.language===b.language&&a.reviewRevision===b.reviewRevision;
export function canRecordSpeech(win:any):boolean {
  return Boolean(win?.MediaRecorder&&win?.navigator?.mediaDevices?.getUserMedia&&win?.isSecureContext!==false);
}
export async function transcribeRecordedAudio(blob:Blob,lang:'hi-IN'|'en-IN',signal:AbortSignal):Promise<string>{
  const r=await fetch('/api/speech/transcribe',{method:'POST',headers:{'Content-Type':blob.type||'audio/webm','X-Vachan-Language':lang},body:blob,signal,cache:'no-store'});
  if(!r.ok)throw new Error('speech_unavailable');
  const output=await r.json();
  if(typeof output.text!=='string'||output.text.length>16000)throw new Error('invalid_transcript');
  return output.text.trim();
}

/** One explicit recording session. Initial discussion never auto-stops on a pause.
 * Question answers may end after detected speech + silence; all have a manual finish.
 * No microphone stream or audio survives cancellation/unmount. A failed upload can be retried in memory.
 */
export class RecordedInput {
  private generation=0;
  private session?:Session;
  private pending?:{blob:Blob;context:VoiceContextBinding};
  private abort?:AbortController;
  private task?:Promise<boolean>;
  private starting?:Promise<void>;
  private endedCallback?:()=>void;
  constructor(private win:any,private transcribe:TranscribeAudio,private callbacks:Callbacks){}
  isBusy():boolean{return Boolean(this.task||this.starting);}
  hasPending():boolean{return Boolean(this.pending);}
  async start(context:VoiceContextBinding,continuous:boolean,onEnded?:()=>void):Promise<void>{
    if(this.task||this.starting||this.session)return;
    this.endedCallback=onEnded;
    if(this.pending&&same(this.pending.context,context)){await this.finish();return;}
    this.cancel();
    this.endedCallback=onEnded;
    const token=this.generation;
    this.callbacks.onState('thinking');
    const begin=async()=>{
      let stream:MediaStream|undefined;
      let ctx:AudioContext|undefined;
      let vad:ReturnType<typeof setInterval>|undefined;
      let deadline:ReturnType<typeof setTimeout>|undefined;
      try{
        stream=await this.win.navigator.mediaDevices.getUserMedia({audio:{echoCancellation:true,noiseSuppression:true,autoGainControl:true},video:false});
        if(token!==this.generation){stream!.getTracks().forEach(t=>t.stop());return;}
        const Ctor=this.win.MediaRecorder;
        const mime=['audio/webm;codecs=opus','audio/ogg;codecs=opus','audio/mp4'].find(type=>Ctor.isTypeSupported?.(type));
        const rec:MediaRecorder=new Ctor(stream,mime?{mimeType:mime,audioBitsPerSecond:32000}:{audioBitsPerSecond:32000});
        let chunks:Blob[]=[];let bytes=0;
        const result=new Promise<Blob>(resolve=>{
          rec.ondataavailable=e=>{if(e.data.size){chunks.push(e.data);bytes+=e.data.size;if(bytes>MAX_BYTES&&rec.state==='recording')rec.stop();}};
          rec.onstop=()=>{const out=new Blob(chunks,{type:rec.mimeType||mime||'audio/webm'});chunks=[];resolve(out);if(this.session?.recorder===rec)void this.finish();};
          rec.onerror=()=>{chunks=[];resolve(new Blob([],{type:rec.mimeType||'audio/webm'}));if(this.session?.recorder===rec)void this.finish();};
        });
        const cleanup=()=>{
          if(vad)clearInterval(vad);
          this.callbacks.onLevel?.(0);
          if(deadline)clearTimeout(deadline);
          stream?.getTracks().forEach(t=>t.stop());
          if(ctx)void ctx.close().catch(()=>{});
        };
        this.session={context,stream:stream!,recorder:rec,result,cleanup};
        rec.start(250);
        this.callbacks.onState('listening');
        // Use silence only after a question, never during the participants' discussion.
        {
          try{
            const AudioCtor=this.win.AudioContext||this.win.webkitAudioContext;
            if(AudioCtor){
              ctx=new AudioCtor();const source=ctx!.createMediaStreamSource(stream!);
              const analyser=ctx!.createAnalyser();analyser.fftSize=1024;source.connect(analyser);
              const data=new Float32Array(analyser.fftSize);let spoke=false,lastSpeech=Date.now(),strongFrames=0;
              vad=setInterval(()=>{
                if(token!==this.generation||!this.session)return;
                analyser.getFloatTimeDomainData(data);
                const rms=Math.sqrt(data.reduce((n,v)=>n+v*v,0)/data.length);
                this.callbacks.onLevel?.(Math.min(4,Math.floor(rms*70)));
                if(rms>0.012){strongFrames++;lastSpeech=Date.now();if(strongFrames>=3)spoke=true;}
                else if(!continuous&&spoke&&Date.now()-lastSpeech>=1500){void this.finish();}
              },100);
              void ctx!.resume().catch(()=>{});
            }
          }catch{/* The manual finish remains available. */}
        }
        deadline=setTimeout(()=>{void this.finish().then(ok=>{if(ok&&continuous&&token===this.generation)this.endedCallback?.();});},MAX_MS);
        // Browser/device interruption must release the stream and retain any captured segment.
        for(const track of stream!.getAudioTracks())track.addEventListener('ended',()=>{if(token===this.generation&&this.session)void this.finish();},{once:true});
      }catch{
        stream?.getTracks().forEach(t=>t.stop());
        if(ctx)void ctx.close().catch(()=>{});
        if(token===this.generation){this.session=undefined;this.callbacks.onState('error','Microphone could not start. Allow microphone access, then tap the microphone to retry.');}
      }
    };
    const starting=begin();this.starting=starting;
    try{await starting;}finally{if(this.starting===starting)this.starting=undefined;}
  }
  async finish():Promise<boolean>{
    if(this.starting)await this.starting;
    if(this.task)return this.task;
    const session=this.session;
    const token=this.generation;
    if(!session&&!this.pending)return true;
    this.session=undefined;
    const work=async()=>{
      if(session){
        if(session.recorder.state!=='inactive'){try{session.recorder.stop();}catch{/* stop may have raced */}}
        // Stop the live tracks immediately; onstop still flushes buffered data.
        session.cleanup();
        let timer:ReturnType<typeof setTimeout>|undefined;
        const blob=await Promise.race([session.result,new Promise<Blob>(resolve=>{timer=setTimeout(()=>resolve(new Blob([])),1500);})]);
        if(timer)clearTimeout(timer);
        if(token!==this.generation)return false;
        if(blob.size<32||blob.size>MAX_BYTES){this.callbacks.onState('error','No usable audio was captured. Please speak again.');return false;}
        this.pending={blob,context:session.context};
      }
      if(!this.pending||token!==this.generation)return false;
      const pending=this.pending;
      const abort=new AbortController();this.abort=abort;
      const timeout=setTimeout(()=>abort.abort(),115000);
      this.callbacks.onState('thinking');
      try{
        const text=await this.transcribe(pending.blob,pending.context.language,abort.signal);
        if(token!==this.generation)return false;
        if(abort.signal.aborted)throw new Error('timeout');
        this.pending=undefined;
        if(!text){this.callbacks.onState('error','No speech was understood. Tap the microphone and try again.');return false;}
        this.callbacks.onState('idle');
        this.callbacks.onResult(text,pending.context);
        return true;
      }catch{
        if(token===this.generation)this.callbacks.onState('error','Speech recognition is not ready or failed. Your recording is kept here; tap the microphone to retry.');
        return false;
      }finally{clearTimeout(timeout);if(this.abort===abort)this.abort=undefined;}
    };
    const task=work();this.task=task;
    try{return await task;}finally{if(this.task===task)this.task=undefined;}
  }
  cancel():void{
    this.generation++;
    this.abort?.abort();this.abort=undefined;
    this.pending=undefined;
    const session=this.session;this.session=undefined;
    if(session){try{if(session.recorder.state!=='inactive')session.recorder.stop();}catch{}session.cleanup();}
    this.starting=undefined;this.task=undefined;
  }
}
