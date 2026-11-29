import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { decodeProposal, applyDirectAnswer, type DiscussionTurn } from '../src/engines/conversation/semantic';
import { getNextClarificationQuestion } from '../src/engines/conversation/understanding';
import { calculateFinance } from '../src/engines/finance/finance';

const base=process.env.VACHAN_SMOKE_BASE||'http://127.0.0.1:3000';
async function call(path:string,init?:RequestInit){
  const r=await fetch(base+path,{...init,signal:AbortSignal.timeout(115000)});
  const data=await r.json();
  assert.equal(r.status,200,JSON.stringify(data));
  return data;
}
async function analyze(language:'en'|'hi',turns:DiscussionTurn[]){
  const t=performance.now();
  const raw=await call('/api/interpret',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({language,turns})});
  console.log('Actual model proposal:',JSON.stringify(raw),'elapsed ms:',Math.round(performance.now()-t));
  return decodeProposal(raw,turns);
}
async function journey(language:'en'|'hi',turns:DiscussionTurn[],names:[string,string]){
  let u=await analyze(language,turns);
  const acceptedName=(value:string|undefined,expected:string)=>!value || value.toLowerCase()===expected.toLowerCase();
  assert.ok(acceptedName(u.parties.lenderName,names[0]),'wrong lender');
  assert.ok(acceptedName(u.parties.borrowerName,names[1]),'wrong borrower');
  assert.equal(u.terms.principalPaise,200000,'initial principal must be extracted, not supplied by test');
  assert.equal(u.terms.fixedRepaymentPaise,220000,'initial repayment must be extracted, not supplied by test');
  assert.ok(u.terms.durationMonths===undefined||u.terms.durationMonths===6,'wrong duration');
  assert.ok(u.disbursementStatus===undefined||u.disbursementStatus==='received_in_full','wrong receipt');
  assert.ok(!u.semanticIssue,'ordinary loan incorrectly classified as unsupported');
  let questions=0;
  while(true){
    const q=getNextClarificationQuestion(u,language);
    if(!q)break;
    const answers:Record<string,string>={parties:names[0],parties_lender:names[0],parties_borrower:names[1],durationMonths:language==='hi'?'छह महीने':'six months',disbursement:language==='hi'?'हाँ':'yes'};
    const answer=answers[q.target];assert.ok(answer,'unexpected clarification: '+q.target);
    const next=applyDirectAnswer(u,q.target,answer);
    assert.ok(next,'direct answer failed: '+q.target);
    u=next;
    console.log('Clarification:',q.target,'answer:',answer);
    assert.ok(++questions<=3,'too many unnecessary clarifications');
  }
  assert.equal(u.parties.lenderName,names[0]);assert.equal(u.parties.borrowerName,names[1]);assert.equal(u.disbursementStatus,'received_in_full');
  assert.equal(u.terms.durationMonths,6);
  assert.equal(calculateFinance(u.terms as Parameters<typeof calculateFinance>[0]).totalPaise,220000);
  console.log(language,'actual model + product clarification passed; questions:',questions);
}
async function main(){
  const status=await call('/api/status');assert.equal(status.mode,'local');assert.equal(status.speech,'local');
  const audio=await readFile(process.argv[2]);
  const stt=await call('/api/transcribe',{method:'POST',headers:{'Content-Type':'audio/wav'},body:audio});
  console.log('Actual local transcription (synthetic English audio):',stt.text);
  assert.match(stt.text,/(?:2000|2,000|two thousand)/i);
  await journey('en',[
    {text:'Listen, Meera, I can give you two thousand now.'},
    {text:'Thank you, Ravi. I can give it back after six months, with two hundred extra.'},
    {text:'That works for me.'},
    {question:'Has Meera received the full amount?',text:'Yes, all of it.'}
  ],['Ravi','Meera']);
  await journey('hi',[
    {text:'राम कृष्ण को दो हजार रुपये उधार दे रहा है।'},
    {text:'मैं छह महीने बाद पूरे दो हजार दो सौ रुपये लौटा दूँगा।'},
    {text:'ठीक है, यही तय हुआ।'},
    {question:'क्या कृष्ण को पूरा पैसा मिल चुका है?',text:'हाँ, पूरा पैसा मिल गया।'}
  ],['राम','कृष्ण']);
}
main().catch(e=>{console.error(e);process.exitCode=1;});
