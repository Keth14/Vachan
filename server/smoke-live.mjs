import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
const base = process.env.VACHAN_SMOKE_BASE || 'http://127.0.0.1:3000';
async function request(path, init) {
  const response = await fetch(base + path, { ...init, signal: AbortSignal.timeout(115000) });
  const data = await response.json();
  assert.equal(response.status, 200, JSON.stringify(data));
  return data;
}
const status = await request('/api/status');
assert.equal(status.mode, 'local');
assert.equal(status.speech, 'local');
const audio = await readFile(process.argv[2]);
const transcript = await request('/api/transcribe',{method:'POST',headers:{'Content-Type':'audio/wav'},body:audio});
console.log('Actual local transcription (synthetic English audio):', transcript.text);
assert.match(transcript.text, /(?:2000|2,000|two thousand)/i);
const turns = [
  { text: 'Listen, Meera, I can give you two thousand now.' },
  { text: 'Thank you, Ravi. I can give it back after six months, with two hundred extra.' },
  { text: 'That works for me.' },
  { text: 'Yes, all of it.', question: 'Has Meera received the full amount?' }
];
async function interpret(language, turns) {
  const p = await request('/api/interpret', {method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({language,turns})});
  console.log('Actual model proposal:', JSON.stringify(p));
  for (const f of Object.values(p)) if (f !== null) {
    assert.equal(typeof f.value, 'string');
    assert.ok(turns.some(t=>t.text.includes(f.quote)), 'Evidence must be quoted from participant speech');
  }
  return p;
}
function checkMoney(p) {
  assert.equal(Number(p.principalRupees?.value),2000);
  assert.ok(Number(p.totalRupees?.value)===2200 || Number(p.extraRupees?.value)===200);
  assert.equal(Number(p.months?.value),6);
  assert.equal(p.receipt?.value,'received_in_full');
  assert.ok(!p.percent && !p.issue);
}
let p = await interpret('en', turns);
checkMoney(p);
let clarifications = 0;
for (const [field,name,question] of [['lender','Ravi','Who is giving the money? Please tell me their name.'],['borrower','Meera','Who is borrowing the money?']]) {
  if (p[field] == null) {
    turns.push({question,text:name});
    p = await interpret('en', turns);
    clarifications++;
  }
  assert.equal(p[field]?.value,name);
}
assert.equal(p.lender?.value,'Ravi');
assert.equal(p.borrower?.value,'Meera');
checkMoney(p);
console.log('English contextual agreement passed; role clarifications:',clarifications);
const hindi = [
  { text: 'राम कृष्ण को दो हजार रुपये उधार दे रहा है।' },
  { text: 'मैं छह महीने बाद पूरे दो हजार दो सौ रुपये लौटा दूँगा।' },
  { text: 'ठीक है, यही तय हुआ।' },
  { question: 'क्या कृष्ण को पूरा पैसा मिल चुका है?', text: 'हाँ, पूरा पैसा मिल गया।' }
];
const h = await interpret('hi',hindi);
assert.ok(['राम','Ram'].includes(h.lender?.value));
assert.ok(['कृष्ण','Krishna'].includes(h.borrower?.value));
assert.equal(Number(h.principalRupees?.value),2000);
assert.equal(Number(h.totalRupees?.value),2200);
assert.equal(Number(h.months?.value),6);
assert.equal(h.receipt?.value,'received_in_full');
assert.ok(!h.percent && !h.issue);
console.log('Hindi contextual agreement passed.');
