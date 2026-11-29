import type { ReadingSpeed } from './voiceController';
export type SynthesizeAudio=(text:string,lang:'hi-IN'|'en-IN',speed:ReadingSpeed,signal:AbortSignal)=>Promise<Blob>;
export async function synthesizeAudio(text:string,lang:'hi-IN'|'en-IN',speed:ReadingSpeed,signal:AbortSignal):Promise<Blob>{
  const r=await fetch('/api/speech/speak',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({text,language:lang,speed}),signal,cache:'no-store'});
  if(!r.ok)throw new Error('spoken_audio_unavailable');
  return r.blob();
}
