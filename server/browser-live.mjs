import assert from 'node:assert/strict';
import { readFile, mkdir } from 'node:fs/promises';
import { chromium } from 'playwright-core';
const root=process.env.VACHAN_SMOKE_BASE||'http://localhost:3000';
const base='/tmp/vachan-browser';
await mkdir(base,{recursive:true});
const browser=await chromium.launch({executablePath:process.env.CHROME_PATH||'/usr/bin/google-chrome',headless:true,args:['--no-sandbox','--autoplay-policy=no-user-gesture-required']});
const page=await browser.newPage({viewport:{width:360,height:780},deviceScaleFactor:1,acceptDownloads:true});
page.setDefaultTimeout(20000);
await page.addInitScript(()=>{
  // Synthetic speech fed into a genuine MediaStream and MediaRecorder.
  // Only the physical microphone is replaced. STT and model calls are real.
  const contexts=[];
  let active;
  Object.defineProperty(navigator.mediaDevices,'getUserMedia',{configurable:true,value:async()=>{
    const ac=new AudioContext();await ac.resume();contexts.push(ac);
    const destination=ac.createMediaStreamDestination();
    active={ac,destination};
    return destination.stream;
  }});
  window.feedTestSpeech=async(base64)=>{
    if(!active)throw Error('No active microphone');
    const {ac,destination}=active;
    const bytes=Uint8Array.from(atob(base64),c=>c.charCodeAt(0));
    const buffer=await ac.decodeAudioData(bytes.buffer);
    const source=ac.createBufferSource();source.buffer=buffer;source.connect(destination);
    await new Promise(resolve=>{source.onended=resolve;source.start(ac.currentTime+0.15);});
  };
});
const prompt=()=>page.locator('.vachan-central-prompt');
const status=()=>page.locator('.vachan-orb-status');
// Poll through normal DOM locators, not injected eval; retain production CSP.
async function poll(check,timeout=120000){const end=Date.now()+timeout;while(Date.now()<end){if(await check())return;await new Promise(r=>setTimeout(r,250));}throw Error('Browser state did not advance: '+await page.locator('main').innerText());}
const screenshot=async(name)=>{await page.screenshot({path:base+'/'+name+'.png',fullPage:true});assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth<=window.innerWidth),true,'horizontal overflow');};
page.on('response',async r=>{if(r.url().includes('/api/interpret')){try{console.log('Browser interpreter status',r.status(),JSON.stringify(await r.json()));}catch{}}});
const waitListening=()=>page.getByRole('button',{name:'Listening...'}).waitFor({timeout:45000});
async function feed(name,initial=false){
  await waitListening();
  const clip=(await readFile('/tmp/vachan-'+name+'.wav')).toString('base64');
  const before=await prompt().innerText();
  await page.evaluate(x=>window.feedTestSpeech(x),clip);
  if(initial){await page.getByRole('button',{name:'Done talking →'}).click();return;}
  // Short answers normally finish after silence. Manual finish is also a valid path.
  await page.waitForTimeout(2100);
  if(await prompt().count()&&await prompt().innerText()===before&&await page.getByRole('button',{name:'Done speaking'}).isVisible()){
    await page.getByRole('button',{name:'Done speaking'}).click();
  }
}
try{
  await page.goto(root);
  await screenshot('01-home');
  await page.getByRole('button',{name:'Start a conversation'}).click();
  await page.getByText('Conversation AI · local model').waitFor();
  await page.getByRole('button',{name:/Mute voice/i}).click();
  await page.getByText('Borrower agrees').click();
  await page.getByText('Lender agrees').click();
  await waitListening();
  await screenshot('02-listening');
  await feed('discussion',true);
  // A bounded number of missing-field clarifications. No keyboard input.
  let asked=0;
  for(;;){
    await poll(async()=>{
      if(await page.getByText('Try again',{exact:true}).isVisible())throw Error('Model failed; see captured status and evidence');
      const p=await prompt().textContent();
      return /who is giving|who is lending|who is borrowing|how much money is being lent|how much will be returned|how many months|received the money|is lending.+will return/i.test(p||'')&&await page.locator('.vachan-central-orb').isEnabled();
    });
    if(await page.getByText('Yes, correct →').isVisible())break;
    const q=await prompt().innerText();
    if(/who is giving|who is lending/i.test(q))await feed('ram');
    else if(/who is borrowing/i.test(q))await feed('krishna');
    else if(/how much money is being lent/i.test(q))await feed('principal');
    else if(/how much will be returned/i.test(q))await feed('repayment');
    else if(/how many months/i.test(q))await feed('duration');
    else if(/received the money/i.test(q))await feed('yes');
    else throw Error('Unexpected question: '+q);
    assert.ok(++asked<=4,'too many clarifications');
    await poll(async()=>await prompt().textContent()!==q);
  }
  const summary=await prompt().innerText();
  console.log('Real browser summary:',summary,'questions:',asked);
  assert.match(summary,/Ram is lending Krishna two thousand rupees/i);
  assert.match(summary,/two thousand two hundred rupees after 6 months/i);
  assert.match(summary,/received the money in full/i);
  await screenshot('03-summary');
  await feed('yes');
  await page.getByText('I am Krishna').click({timeout:45000});
  await feed('repayment');
  await poll(async()=>(await prompt().textContent())?.includes('do you agree to these terms'),45000);
  await feed('yes');
  await page.getByText('I am Ram').click({timeout:45000});
  await feed('yes');
  await page.getByText('Your agreement record is sealed').waitFor({timeout:45000});
  assert.ok(await page.getByText('borrower (voice) · lender (voice)').isVisible());
  assert.ok(await page.getByText('Answered correctly.').isVisible());
  await screenshot('04-sealed');
  const downloadPromise=page.waitForEvent('download');
  await page.getByRole('button',{name:/Download signed record/}).click();
  const dl=await downloadPromise;
  await dl.saveAs(base+'/fictional-agreement.json');
  const pkg=JSON.parse(await readFile(base+'/fictional-agreement.json','utf8'));
  assert.equal(pkg.record.computed.totalPaise,220000);
  assert.equal(pkg.record.terms.principalPaise,200000);
  assert.equal(pkg.record.terms.durationMonths,6);
  await page.getByRole('button',{name:'Verify this file'}).click();
  await page.getByText(/Integrity verified/).waitFor();
  await screenshot('05-verified');
  console.log('Real browser, synthetic microphone audio, actual local STT and model: verified signed record.');
} catch(e) {
  await page.screenshot({path:base+'/failure.png',fullPage:true}).catch(()=>{});
  console.error('Browser state:',await page.locator('main').innerText().catch(()=>''));throw e;
} finally {await browser.close();}
