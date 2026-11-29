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
const sample = [
  { text: 'Listen, Meera, I can give you two thousand now.' },
  { text: 'Thank you, Ravi. I can give it back after six months, with two hundred extra.' },
  { text: 'That works for me.' },
  { text: 'Yes, all of it.', question: 'Has Meera received the full amount?' }
];
const audio = await readFile(process.argv[2]);
const transcript = await request('/api/transcribe',{method:'POST',headers:{'Content-Type':'audio/wav'},body:audio});
console.log('Actual model transcription (synthetic test audio):', transcript.text);
assert.match(transcript.text, /(?:2000|2,000|two thousand)/i);
const proposal = await request('/api/interpret', {method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({language:'en',turns:sample})});
console.log('Actual model proposal (fictional discussion):', JSON.stringify(proposal));
assert.equal(proposal.lender?.value, 'Ravi');
assert.equal(proposal.borrower?.value, 'Meera');
assert.equal(Number(proposal.principalRupees?.value), 2000);
assert.ok(Number(proposal.totalRupees?.value) === 2200 || Number(proposal.extraRupees?.value) === 200);
assert.equal(Number(proposal.months?.value), 6);
assert.equal(proposal.receipt?.value, 'received_in_full');
assert.ok(!proposal.percent);
for (const f of Object.values(proposal)) if (f !== null) assert.ok(sample.some(t=>t.text.includes(f.quote)), 'Evidence must be quoted from participant speech');
