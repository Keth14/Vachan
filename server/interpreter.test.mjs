import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createApi, readConfig, validateRequest, alignSpeakerTurns } from './interpreter.mjs';

const config = { url: 'https://provider.example/chat/completions', model: 'test-model', key: 'not-a-real-key', local: false };
const turn = { text: 'Ravi, I will give you two thousand. You return twenty two hundred in six months.' };
const request = { language: 'en', turns: [turn] };
async function usingApi(opts, fn) {
  const server = createApi(opts);
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  try { await fn('http://127.0.0.1:' + server.address().port); }
  finally { await new Promise(resolve => server.close(resolve)); }
}
test('no key/model required to run; disabled mode never sends speech', async () => {
  await usingApi({ config: null, fetcher: () => { throw Error('must not call provider'); } }, async base => {
    assert.deepEqual(await (await fetch(base + '/api/status')).json(), { mode: 'basic' });
    assert.equal((await fetch(base + '/api/interpret', { method: 'POST', body: '{}' })).status, 503);
  });
});
test('config rejects insecure remote endpoints and credentials embedded in URL', () => {
  assert.equal(readConfig({ VACHAN_AI_URL: 'http://example.com/api', VACHAN_AI_MODEL: 'x' }), null);
  assert.equal(readConfig({ VACHAN_AI_URL: 'https://secret@example.com/api', VACHAN_AI_MODEL: 'x' }), null);
  assert.equal(readConfig({ VACHAN_AI_URL: 'http://host.docker.internal:11434/v1/chat/completions', VACHAN_AI_MODEL: 'x' }).local, true);
  assert.equal(readConfig({ VACHAN_AI_URL: 'https://example.com/api', VACHAN_AI_MODEL: 'x' }).local, false);
});
test('forwards all contextual turns with server-side authorization and parses only JSON', async () => {
  const proposal = { principalRupees: { value: '2000', quote: 'two thousand' } };
  let seen = 0;
  await usingApi({ config, fetcher: async (url, init) => {
    seen++;
    assert.equal(url, config.url);
    assert.equal(init.headers.Authorization, 'Bearer ' + config.key);
    const body = JSON.parse(init.body);
    assert.equal(body.model, 'test-model');
    assert.equal(body.messages[0].role, 'system');
    assert.deepEqual(JSON.parse(body.messages[1].content), { ...request, turns: [turn, { text: 'Yes, all of it', question: 'Did you receive the full amount?' }] });
    return new Response(JSON.stringify({ choices: [{ message: { content: JSON.stringify(proposal) } }] }));
  } }, async base => {
    assert.deepEqual(await (await fetch(base + '/api/status')).json(), { mode: 'remote' });
    const r = await fetch(base + '/api/interpret', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ ...request, turns: [turn, { text: 'Yes, all of it', question: 'Did you receive the full amount?' }] }) });
    assert.equal(r.status, 200);
    assert.deepEqual(await r.json(), proposal);
  });
  assert.equal(seen, 1);
});
test('rejects cross-site, malformed, oversized and throttled requests without calling provider', async () => {
  let seen = 0;
  await usingApi({ config, maxPerMinute: 2, fetcher: async () => { seen++; return new Response('bad JSON'); } }, async base => {
    const post = (body, headers = {}) => fetch(base + '/api/interpret', { method: 'POST', headers: { 'Content-Type': 'application/json', ...headers }, body });
    assert.equal((await post('{}', { 'Sec-Fetch-Site': 'cross-site' })).status, 403);
    assert.equal((await post('{}')).status, 400);
    assert.equal((await post(JSON.stringify(request))).status, 502);
    assert.equal((await post(JSON.stringify(request))).status, 429);
    assert.equal(seen, 1);
  });
  assert.throws(() => validateRequest({ language: 'en', turns: [{ text: 'x'.repeat(12001) }] }));
  assert.throws(() => validateRequest({ language: 'en', turns: Array.from({ length: 10 }, () => ({ text: 'x'.repeat(3000) })) }));
});

test('transcription forwards only authorized in-memory audio and rejects unsupported content types', async () => {
  const speechConfig = { ...config, url: 'https://provider.example/audio/transcriptions', model: 'speech-model' };
  let seen = 0;
  await usingApi({ config, speechConfig, fetcher: async (url, init) => {
    seen++;
    assert.equal(url, speechConfig.url);
    assert.equal(init.headers.Authorization, 'Bearer ' + config.key);
    assert.equal(init.body.get('model'), 'speech-model');
    assert.equal(init.body.get('file').type, 'audio/webm');
    assert.deepEqual(new Uint8Array(await init.body.get('file').arrayBuffer()), new Uint8Array([1,2,3]));
    return new Response(JSON.stringify({ text: 'राम ने दो हजार रुपये दिए।' }));
  } }, async base => {
    assert.deepEqual(await (await fetch(base + '/api/status')).json(), { mode: 'remote', speech: 'remote' });
    const bad = await fetch(base + '/api/transcribe', {method:'POST',headers:{'Content-Type':'text/plain'},body:'bad'});
    assert.equal(bad.status,415);
    const res = await fetch(base + '/api/transcribe', {method:'POST',headers:{'Content-Type':'audio/webm'},body:new Uint8Array([1,2,3])});
    assert.equal(res.status,200);
    assert.deepEqual(await res.json(), {text:'राम ने दो हजार रुपये दिए।'});
  });
  assert.equal(seen,1);
});

test('uses schema-constrained local inference and rejects fabricated evidence', async () => {
  const native = { ...config, local: true, url: 'http://ollama:11434/api/chat' };
  await usingApi({ config: native, fetcher: async (_url, init) => {
    const body = JSON.parse(init.body);
    assert.equal(body.stream, false);
    assert.ok(body.format.properties.principalRupees);
    assert.equal(body.options.temperature, 0);
    assert.equal(body.think,false);
    return new Response(JSON.stringify({ message: { content: JSON.stringify({ principalRupees: ['2000','two thousand'] }) } }));
  } }, async base => {
    const r = await fetch(base + '/api/interpret', { method: 'POST', headers: {'Content-Type':'application/json'}, body: JSON.stringify(request) });
    assert.equal(r.status, 200);
  });
  await usingApi({ config: native, fetcher: async () => new Response(JSON.stringify({ message: { content: JSON.stringify({ principalRupees: ['5000','five thousand'] }) } })) }, async base => {
    const r = await fetch(base + '/api/interpret', { method: 'POST', headers: {'Content-Type':'application/json'}, body: JSON.stringify(request) });
    assert.equal(r.status, 502);
  });
});

test('serves bounded local synthesized speech without contacting a model',async()=>{
  const audio=Buffer.from('RIFF fake wav');
  let calls=0;
  await usingApi({config:null,synthesizer:async(text,lang,slow)=>{calls++;assert.equal(text,'पैसा कौन दे रहा है?');assert.equal(lang,'hi-IN');assert.equal(slow,true);return audio;}},async base=>{
    assert.deepEqual(await(await fetch(base+'/api/status')).json(),{mode:'basic',tts:true});
    const send=(body)=>fetch(base+'/api/speak',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(body)});
    assert.equal((await send({text:'x',language:'xx',slow:true})).status,400);
    assert.equal((await send({text:'x'.repeat(1501),language:'hi-IN',slow:true})).status,400);
    const r=await send({text:'पैसा कौन दे रहा है?',language:'hi-IN',slow:true});
    assert.equal(r.status,200);assert.equal(r.headers.get('content-type'),'audio/wav');assert.deepEqual(Buffer.from(await r.arrayBuffer()),audio);
    assert.equal(calls,1);
  });
});

test('keeps supported facts when another model field has invented evidence, never accepts the invented value',async()=>{
  await usingApi({config,fetcher:async()=>new Response(JSON.stringify({choices:[{message:{content:JSON.stringify({principalRupees:{value:'2000',quote:'two thousand'},borrower:{value:'Invented',quote:'not in transcript'}})}}]}))},async base=>{
    const r=await fetch(base+'/api/interpret',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(request)});
    assert.equal(r.status,200);
    assert.deepEqual(await r.json(),{principalRupees:{value:'2000',quote:'two thousand'},borrower:null});
  });
});

test('audio speaker alignment preserves words and does not label overlapping voices',()=>{
  const words=[{word:'I',start:0,end:.2},{word:'lend',start:.2,end:.5},{word:'you',start:.5,end:.8},{word:'yes',start:1,end:1.4},{word:'okay',start:1.5,end:1.8}];
  const spans=[{start:0,end:1,speaker:0},{start:1,end:2,speaker:1},{start:1.5,end:1.8,speaker:0}];
  assert.deepEqual(alignSpeakerTurns(words,spans,'I lend you yes okay'),[{text:'I lend you',speaker:'speaker-0'},{text:'yes',speaker:'speaker-1'},{text:'okay'}]);
  assert.equal(alignSpeakerTurns(words,spans,'different transcript'),undefined);
  assert.deepEqual(validateRequest({language:'en',turns:[{text:'I lend',speaker:'recording-1:speaker-0'}]}).turns,[{text:'I lend',speaker:'recording-1:speaker-0'}]);
});
test('local models still downloading: status reports basic+warming, then local once ready', async () => {
  const local = { url: 'http://ollama:11434/api/chat', model: 'm1', key: '', local: true };
  const stt = { url: 'http://speaches:8000/v1/audio/transcriptions', model: 's1', key: '', local: true };
  let up = false;
  const fetcher = async url => {
    if (!up) throw Error('connection refused');
    return String(url).endsWith('/api/tags') ? { ok: true, json: async () => ({ models: [{ name: 'm1' }] }) } : { ok: true, json: async () => ({}) };
  };
  await usingApi({ config: local, speechConfig: stt, fetcher }, async base => {
    assert.deepEqual(await (await fetch(base + '/api/status')).json(), { mode: 'basic', warming: true });
    up = true;
    await new Promise(r => setTimeout(r, 4100));
    assert.deepEqual(await (await fetch(base + '/api/status')).json(), { mode: 'local', speech: 'local' });
  });
});
test('local model server up but required model not yet pulled stays in basic mode', async () => {
  const local = { url: 'http://ollama:11434/api/chat', model: 'm1', key: '', local: true };
  const fetcher = async url => String(url).endsWith('/api/tags') ? { ok: true, json: async () => ({ models: [{ name: 'other' }] }) } : { ok: true, json: async () => ({}) };
  await usingApi({ config: local, speechConfig: null, fetcher }, async base => {
    assert.deepEqual(await (await fetch(base + '/api/status')).json(), { mode: 'basic', warming: true });
  });
});
