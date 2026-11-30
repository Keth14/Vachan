import { afterEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { App } from '../../src/app/App';

function mockSpeech() {
  const recs: any[] = [], prompts: string[] = [];
  class Recognition {
    lang = ''; continuous = false; interimResults = true; maxAlternatives = 1;
    onstart: any; onresult: any; onerror: any; onend: any;
    results: any[] = [];
    constructor() { recs.push(this); }
    start() { this.onstart?.(); }
    stop() { this.onend?.(); }
    abort() {}
  }
  vi.stubGlobal('SpeechRecognition', Recognition);
  vi.stubGlobal('SpeechSynthesisUtterance', class { lang=''; voice:any; rate=1; onend:any; onerror:any; constructor(public text:string){} });
  vi.stubGlobal('speechSynthesis', { getVoices:()=>[{lang:'en-IN',name:'English India'}], speak:(u:any)=>{prompts.push(u.text);u.onend?.();},cancel:vi.fn() });
  const speak = (text:string) => {
    const rec = recs.at(-1);
    if (!rec?.onresult) throw Error('microphone not listening');
    rec.results.push({isFinal:true,0:{transcript:text}});
    act(()=>rec.onresult({resultIndex:rec.results.length-1,results:rec.results}));
  };
  return { recs,prompts,speak };
}
afterEach(()=>{cleanup();vi.unstubAllGlobals();});
const fact=(value:string,quote:string)=>({value,quote});
const lines=[
  'Arun bhai, two thousand should be enough for my seeds.',
  'All right Ravi, take it now.',
  'I can give it back in six months, with two hundred more.',
  'That works for me.'
];
const first={ lender:fact('Arun','Arun bhai'),borrower:fact('Ravi','Ravi'),principalRupees:fact('2000','two thousand'),extraRupees:fact('200','two hundred'),months:fact('6','six months') };
const ok=(data:unknown)=>({ok:true,json:async()=>data});
describe('Model mode: ordinary conversation rather than financial form',()=>{
  it('waits until both consent and the discussion is finished, asks only the missing receipt, then signs and independently verifies',async()=>{
    const speech=mockSpeech();
    const requests:any[]=[];
    vi.stubGlobal('fetch',vi.fn(async(url:string,init?:any)=>{
      if(url==='/api/status')return ok({mode:'remote'});
      if(url==='/api/interpret'){
        const body=JSON.parse(init.body);requests.push(body);
        return ok(requests.length===1?first:{...first,receipt:fact('received_in_full','He already handed me the complete amount.')});
      }
      throw Error('unexpected request '+url);
    }));
    render(<App/>);
    fireEvent.click(screen.getByRole('button',{name:'Start a conversation'}));
    await screen.findByText('Conversation AI · online');
    expect(speech.prompts.at(-1)).toContain('external AI service');
    fireEvent.click(screen.getByText('Borrower agrees'));
    expect(requests).toHaveLength(0);expect(speech.recs).toHaveLength(0);
    fireEvent.click(screen.getByText('Lender agrees'));
    expect(speech.recs.at(-1).continuous).toBe(true);
    for(const line of lines)speech.speak(line);
    expect(requests).toHaveLength(0);
    fireEvent.click(screen.getByText('Done talking →'));
    await waitFor(()=>expect(speech.prompts.at(-1)).toContain('received the money'));
    expect(requests[0].turns).toEqual(lines.map(text=>({text})));
    speech.speak('He already handed me the complete amount.');
    await screen.findByText('I am Ravi — I agree');
    expect(requests[1].turns.at(-1)).toMatchObject({text:'He already handed me the complete amount.',question:expect.stringContaining('received the money')});
    expect(speech.prompts.at(-1)).toContain('two thousand two hundred');
    fireEvent.click(screen.getByText('Check the repayment amount'));
    speech.speak('I will return 2200 rupees');
    expect(speech.prompts.at(-1)).toContain('do you agree');
    speech.speak('yes');
    expect(screen.getByText('I am Arun — I agree')).toBeDefined();
    speech.speak('yes');
    await screen.findByText('Your agreement record is sealed');
    expect(screen.getByText('borrower (voice) · lender (voice)')).toBeDefined();
    expect(screen.getAllByText('₹2,200').length).toBeGreaterThan(0);
    expect(screen.getByText('Answered correctly.')).toBeDefined();
    fireEvent.click(screen.getByText('Verify this file'));
    expect(await screen.findByText(/Integrity verified/)).toBeDefined();
    expect(requests).toHaveLength(2);
  });
  it('seals directly from the spoken readback with only two separate explicit confirmations',async()=>{
    const speech=mockSpeech();
    const complete={...first,receipt:fact('received_in_full','I got all the money.')};
    vi.stubGlobal('fetch',vi.fn(async(url:string)=>url==='/api/status'?ok({mode:'local'}):ok(complete)));
    render(<App/>);
    fireEvent.click(screen.getByRole('button',{name:'Start a conversation'}));
    await screen.findByText('Conversation AI · local model');
    fireEvent.click(screen.getByText('Borrower agrees'));fireEvent.click(screen.getByText('Lender agrees'));
    for(const line of [...lines,'I got all the money.'])speech.speak(line);
    fireEvent.click(screen.getByText('Done talking →'));
    await screen.findByText('I am Ravi — I agree');
    expect(speech.prompts.at(-1)).toContain('Pass the phone to Ravi');
    speech.speak('yes');
    expect(screen.getByText('I am Arun — I agree')).toBeDefined();
    expect(screen.queryByText('Your agreement record is sealed')).toBeNull();
    expect(speech.prompts.at(-1)).toContain('two thousand two hundred');
    speech.speak('yes');
    await screen.findByText('Your agreement record is sealed');
    expect(screen.getByText('Check skipped.')).toBeDefined();
    expect(screen.getByText('borrower (voice) · lender (voice)')).toBeDefined();
  });
  it('retains discussion across a model outage and never advances silently to a signed agreement',async()=>{
    const speech=mockSpeech();const requests:any[]=[];
    vi.stubGlobal('fetch',vi.fn(async(url:string,init?:any)=>{
      if(url==='/api/status')return ok({mode:'local'});
      if(url==='/api/interpret'){requests.push(JSON.parse(init.body));return requests.length===1?{ok:false}:ok(first);}
      throw Error('unexpected request');
    }));
    render(<App/>);
    fireEvent.click(screen.getByRole('button',{name:'Start a conversation'}));
    await screen.findByText('Conversation AI · local model');
    fireEvent.click(screen.getByText('Borrower agrees'));fireEvent.click(screen.getByText('Lender agrees'));
    for(const line of lines)speech.speak(line);
    fireEvent.click(screen.getByText('Done talking →'));
    await screen.findByText('Try again');
    expect(screen.queryByText('I am Ravi — I agree')).toBeNull();
    expect(screen.queryByText('Your agreement record is sealed')).toBeNull();
    fireEvent.click(screen.getByText('Try again'));
    await waitFor(()=>expect(speech.prompts.at(-1)).toContain('received the money'));
    expect(requests[1]).toEqual(requests[0]);
  });
  it('treats a rejected summary as a correction request, not an agreement or a repeated summary',async()=>{
    const speech=mockSpeech();const requests:any[]=[];
    const complete={...first,receipt:fact('received_in_full','I got all the money.')};
    const corrected={...complete,extraRupees:fact('500','five hundred extra')};
    vi.stubGlobal('fetch',vi.fn(async(url:string,init?:any)=>{
      if(url==='/api/status')return ok({mode:'remote'});
      if(url==='/api/interpret'){requests.push(JSON.parse(init.body));return ok(requests.length===1?complete:requests.length===2?complete:corrected);}
      throw Error('unexpected request');
    }));
    render(<App/>);fireEvent.click(screen.getByRole('button',{name:'Start a conversation'}));
    await screen.findByText('Conversation AI · online');
    fireEvent.click(screen.getByText('Borrower agrees'));fireEvent.click(screen.getByText('Lender agrees'));
    for(const line of [...lines,'I got all the money.'])speech.speak(line);
    fireEvent.click(screen.getByText('Done talking →'));
    await screen.findByText('I am Ravi — I agree');
    speech.speak('no');
    expect(speech.prompts.at(-1)).toContain('Which part is wrong?');
    expect(requests).toHaveLength(1);expect(screen.queryByText('I am Ravi — I agree')).toBeNull();
    speech.speak('that is wrong');
    await waitFor(()=>expect(speech.prompts.at(-1)).toContain('Which part is wrong?'));
    expect(screen.queryByText('I am Ravi — I agree')).toBeNull();
    speech.speak('Actually we agreed five hundred extra.');
    await screen.findByText('I am Ravi — I agree');
    expect(speech.prompts.at(-1)).toContain('two thousand five hundred');
    expect(screen.queryByText('Your agreement record is sealed')).toBeNull();
    expect(requests[2].turns.at(-1)).toMatchObject({question:expect.stringContaining('Which part is wrong?'),text:'Actually we agreed five hundred extra.'});
  });

});

it('handles a simple one-week fixed agreement without a semantic-model request, then seals after two confirmations',async()=>{
  const speech=mockSpeech();
  const fetcher=vi.fn(async(url:string)=>{if(url==='/api/status')return ok({mode:'local'});throw Error('unnecessary model request');});
  vi.stubGlobal('fetch',fetcher);
  render(<App/>);
  fireEvent.click(screen.getByRole('button',{name:'Start a conversation'}));
  await screen.findByText('Conversation AI · local model');
  fireEvent.click(screen.getByText('Borrower agrees'));fireEvent.click(screen.getByText('Lender agrees'));
  speech.speak('I will lend you 2500 rupees and you return 3000 in a week');
  fireEvent.click(screen.getByText('Done talking →'));
  expect(speech.prompts.at(-1)).toContain('Who is giving the money');
  speech.speak('Kate');
  speech.speak('Spade. Spade.');
  expect(speech.prompts.at(-1)).toContain('received the money');
  speech.speak('yes');
  expect(screen.getByText('I am Spade — I agree')).toBeDefined();
  expect(speech.prompts.at(-1)).toContain('7 days');
  speech.speak('yes');
  expect(screen.getByText('I am Kate — I agree')).toBeDefined();
  speech.speak('yes');
  await screen.findByText('Your agreement record is sealed');
  expect(screen.getAllByText('₹3,000').length).toBeGreaterThan(0);
  expect(fetcher.mock.calls.every(c=>c[0]==='/api/status')).toBe(true);
});
it('asks before treating a foreign currency transcription as rupees',async()=>{
  const speech=mockSpeech();
  const fetcher=vi.fn(async(url:string)=>{if(url==='/api/status')return ok({mode:'local'});throw Error('unnecessary model request');});
  vi.stubGlobal('fetch',fetcher);
  render(<App/>);
  fireEvent.click(screen.getByRole('button',{name:'Start a conversation'}));
  await screen.findByText('Conversation AI · local model');
  fireEvent.click(screen.getByText('Borrower agrees'));fireEvent.click(screen.getByText('Lender agrees'));
  speech.speak('I will lend you $2500 and you return $3000 in a week');
  fireEvent.click(screen.getByText('Done talking →'));
  expect(speech.prompts.at(-1)).toContain('Indian rupees');
  speech.speak('no');
  expect(speech.prompts.at(-1)).toContain('exit without signing');
  expect(fetcher.mock.calls.every(c=>c[0]==='/api/status')).toBe(true);
  expect(screen.queryByText('Your agreement record is sealed')).toBeNull();
});

it('corrects a dollar-sign recognition error only after explicit INR confirmation, without another AI call',async()=>{
  const speech=mockSpeech();
  const fetcher=vi.fn(async(url:string)=>{if(url==='/api/status')return ok({mode:'local'});throw Error('unnecessary model request');});
  vi.stubGlobal('fetch',fetcher);
  render(<App/>);
  fireEvent.click(screen.getByRole('button',{name:'Start a conversation'}));
  await screen.findByText('Conversation AI · local model');
  fireEvent.click(screen.getByText('Borrower agrees'));fireEvent.click(screen.getByText('Lender agrees'));
  speech.speak('Fine, I will lend you $2500, but I want $3000 in return. Okay, I will give you $3000 after a week.');
  fireEvent.click(screen.getByText('Done talking →'));
  expect(speech.prompts.at(-1)).toContain('Indian rupees');
  speech.speak('yes');
  expect(speech.prompts.at(-1)).toContain('Who is giving the money');
  speech.speak('Kate');speech.speak('Spade. Spade.');speech.speak('yes');
  expect(screen.getByText('I am Spade — I agree')).toBeDefined();
  expect(speech.prompts.at(-1)).toContain('three thousand rupees');
  expect(fetcher.mock.calls.every(c=>c[0]==='/api/status')).toBe(true);
});

it('uses the actual latest recording transcript without model latency and asks about the calendar deadline',async()=>{
  const speech=mockSpeech();
  const fetcher=vi.fn(async(url:string)=>{if(url==='/api/status')return ok({mode:'local'});throw Error('unnecessary AI');});
  vi.stubGlobal('fetch',fetcher);
  render(<App/>);
  fireEvent.click(screen.getByRole('button',{name:'Start a conversation'}));
  await screen.findByText('Conversation AI · local model');
  fireEvent.click(screen.getByText('Borrower agrees'));fireEvent.click(screen.getByText('Lender agrees'));
  speech.speak('I will lend you 2,000 but I want 3,000 and return Okay I will give you 3,000 by the end of the week');
  fireEvent.click(screen.getByText('Done talking →'));
  speech.speak('Kate');speech.speak('Spade');
  expect(speech.prompts.at(-1)).toContain('end of the week');
  speech.speak('six days');speech.speak('yes');
  expect(screen.getByText('I am Spade — I agree')).toBeDefined();
  expect(speech.prompts.at(-1)).toContain('6 days');
  speech.speak('yes');speech.speak('yes');
  await screen.findByText('Your agreement record is sealed');
  expect(fetcher.mock.calls.every(c=>c[0]==='/api/status')).toBe(true);
});
it('offers an explicit guided recovery after a model failure without fabricating conditions',async()=>{
  const speech=mockSpeech();
  vi.stubGlobal('fetch',vi.fn(async(url:string)=>url==='/api/status'?ok({mode:'local'}):{ok:false,json:async()=>({error:'interpretation_unavailable'})}));
  render(<App/>);
  fireEvent.click(screen.getByRole('button',{name:'Start a conversation'}));
  await screen.findByText('Conversation AI · local model');
  fireEvent.click(screen.getByText('Borrower agrees'));fireEvent.click(screen.getByText('Lender agrees'));
  speech.speak('We need to discuss an unusual arrangement.');
  fireEvent.click(screen.getByText('Done talking →'));
  await screen.findByText('Continue with short questions');
  fireEvent.click(screen.getByText('Continue with short questions'));
  expect(speech.prompts.at(-1)).toContain('no other conditions');
  speech.speak('yes');
  speech.speak('Kate');speech.speak('Spade');speech.speak('2000');speech.speak('3000');speech.speak('six days');speech.speak('yes');
  expect(screen.getByText('I am Spade — I agree')).toBeDefined();
  expect(screen.queryByText('Your agreement record is sealed')).toBeNull();
  speech.speak('yes');speech.speak('yes');
  await screen.findByText('Your agreement record is sealed');
});

it('keeps spoken-word loan amounts from the latest recording after an explicit short readback',async()=>{
  const speech=mockSpeech();
  const fetcher=vi.fn(async(url:string)=>{if(url==='/api/status')return ok({mode:'local'});throw Error('unnecessary model call');});
  vi.stubGlobal('fetch',fetcher);
  render(<App/>);
  fireEvent.click(screen.getByRole('button',{name:'Start a conversation'}));
  await screen.findByText('Conversation AI · local model');
  fireEvent.click(screen.getByText('Borrower agrees'));fireEvent.click(screen.getByText('Lender agrees'));
  speech.speak("case and so I'll give you the two thousand you've asked for but I want three thousand in return. Okay, I will give you three thousand by next week.");
  fireEvent.click(screen.getByText('Done talking →'));
  expect(speech.prompts.at(-1)).toContain('two thousand rupees lent');
  expect(speech.prompts.at(-1)).toContain('three thousand rupees returned');
  expect(speech.prompts.at(-1)).toContain('no other conditions');
  fireEvent.click(screen.getByRole('button',{name:'Yes'}));
  speech.speak('Jack');speech.speak('Chloe');
  expect(speech.prompts.at(-1)).toContain('How many days');
  speech.speak('seven days');
  fireEvent.click(screen.getByRole('button',{name:'Yes'}));
  expect(screen.getByText('I am Chloe — I agree')).toBeDefined();
  speech.speak('yes');speech.speak('yes');
  await screen.findByText('Your agreement record is sealed');
  expect(screen.getAllByText('₹3,000').length).toBeGreaterThan(0);
  expect(fetcher.mock.calls.every(c=>c[0]==='/api/status')).toBe(true);
});

it('keeps all three financial facts in the latest recording without another AI request',async()=>{
  const speech=mockSpeech();
  const fetcher=vi.fn(async(url:string)=>{if(url==='/api/status')return ok({mode:'local'});throw Error('unnecessary model call');});
  vi.stubGlobal('fetch',fetcher);
  render(<App/>);
  fireEvent.click(screen.getByRole('button',{name:'Start a conversation'}));
  await screen.findByText('Conversation AI · local model');
  fireEvent.click(screen.getByText('Borrower agrees'));fireEvent.click(screen.getByText('Lender agrees'));
  speech.speak('I will lend you 2,000 but I want 3,000 in return I will return after a week');
  fireEvent.click(screen.getByText('Done talking →'));
  expect(speech.prompts.at(-1)).toContain('after 7 days');
  speech.speak('yes');speech.speak('Rose');speech.speak('Jack');
  expect(speech.prompts.at(-1)).toContain('Has Jack received');
  speech.speak('yes');
  expect(screen.getByText('I am Jack — I agree')).toBeDefined();
  expect(speech.prompts.at(-1)).toContain('7 days');
  expect(speech.prompts.at(-1)).not.toContain('7 months');
  expect(fetcher.mock.calls.every(c=>c[0]==='/api/status')).toBe(true);
});
