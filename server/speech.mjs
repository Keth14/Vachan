import { spawn } from 'node:child_process';

// No shell, no files, no external provider, bounded output and runtime.
export function synthesizeSpeech(text, language, slow, signal) {
  return new Promise((resolve,reject)=>{
    if(signal?.aborted) {reject(Error('cancelled'));return;}
    const child=spawn('espeak-ng',['--stdout','--stdin','-v',language==='hi-IN'?'hi':'en-in','-s',slow?'135':'165'],{stdio:['pipe','pipe','ignore']});
    const chunks=[]; let bytes=0;let finished=false;
    const cleanup=()=>{clearTimeout(timer);signal?.removeEventListener('abort',cancel);};
    const fail=()=>{if(finished)return;finished=true;cleanup();child.kill();reject(Error('speech_unavailable'));};
    const cancel=()=>fail();
    const timer=setTimeout(fail,8000);
    signal?.addEventListener('abort',cancel,{once:true});
    child.on('error',fail);
    child.stdin.on('error',fail);
    child.stdout.on('data',chunk=>{bytes+=chunk.length;if(bytes>8*1024*1024)fail();else chunks.push(chunk);});
    child.on('close',code=>{
      if(finished)return;
      if(code!==0||bytes<44){fail();return;}
      finished=true;cleanup();resolve(Buffer.concat(chunks));
    });
    child.stdin.end(text,'utf8');
  });
}
