import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {webcrypto} from 'node:crypto';
import vm from 'node:vm';

const source=readFileSync(new URL('./google-ads-conversion.js',import.meta.url),'utf8').replace(
  '/*__RAAHHI_PUBLIC_PATHS__*/[]',JSON.stringify(['/','/contact/','/holidays/dubai/dubai-city-safari-value/']));
const landing='https://raahhi.com/holidays/dubai/dubai-city-safari-value/';
const pilot='offer=mumbai&utm_source=google&utm_medium=cpc&utm_campaign=mumbai_city_safari_feb2027&gclid=Simulated_Valid_Google_Click_ID_12345&gad_source=1&gad_campaignid=24601007454&gclsrc=aw.ds';
const key='raahhi.google.ads.choice.v1';
const reference='RH-20261102-ABCDEF123456';
const allowed=()=>({value:'allow',token:'fixture-allowed',at:Date.now()});
function setup({grant=null,gpc=false,dnt='',search='',unwritable=false,unreadable=false,href=landing+'?'+pilot,referrer='https://www.google.com/'}={}){
  const storage=new Map(grant?[[key,JSON.stringify(grant)]]:[]),scripts=[],listeners={};
  const ctx={navigator:{globalPrivacyControl:gpc,doNotTrack:dnt},location:{search,href},URL,URLSearchParams,Date,crypto:webcrypto,
    localStorage:{
      getItem:k=>{if(unreadable)throw Error('denied');return storage.get(k)||null;},
      setItem:(k,v)=>{if(unwritable)throw Error('unwritable');storage.set(k,v);},
      removeItem:k=>{if(unwritable)throw Error('unwritable');storage.delete(k);}
    },
    document:{referrer,head:{append:s=>scripts.push(s)},createElement:()=>({handlers:{},remove(){},addEventListener(n,f){this.handlers[n]=f;}})},
    window:{addEventListener:(n,f)=>listeners[n]=f}};
  vm.runInNewContext(source,ctx);
  return {api:ctx.window.raahhiGoogleAds,scripts,storage,listeners,ctx,
    calls:()=>JSON.parse(JSON.stringify(Array.from(ctx.window.raahhiGoogleAdsDataLayer||[],a=>Array.from(a))))};
}
const conversions=x=>x.calls().filter(a=>a[0]==='event');
async function scriptStarted(x,count=1){
  for(let i=0;i<80&&x.scripts.length<count;i++)await new Promise(r=>setTimeout(r,2));
  assert.equal(x.scripts.length,count,'Google tag request was intercepted by the test');
  return x.scripts[count-1];
}
test('no opt-in means no Google script, even with existing Meta and analytics grants',async()=>{
  const x=setup();
  for(const k of ['raahhi.ads.choice.v1','raahhi.analytics.choice.v3'])x.storage.set(k,JSON.stringify({value:'allow',at:Date.now()}));
  await x.api.lead(reference,x.api.currentGrant());
  assert.deepEqual(x.scripts,[]);
  assert.deepEqual(x.calls(),[]);
});
test('opt-in alone, invalid save, or consent only after submission do not load the tag',async()=>{
  const x=setup(),before=x.api.currentGrant();
  x.api.setConsent(true);
  await x.api.lead(reference,before);
  for(const value of [null,false,'unsaved','mail@example.invalid'])await x.api.lead(value,x.api.currentGrant());
  assert.equal(x.scripts.length,0);
});
test('one valid save produces only the official conversion and a random dedupe token',async()=>{
  const x=setup({grant:allowed()}),g=x.api.currentGrant();
  const pending=x.api.lead(reference,g);
  const script=await scriptStarted(x);
  assert.equal(script.src,'https://www.googletagmanager.com/gtag/js?id=AW-18595855496&l=raahhiGoogleAdsDataLayer');
  assert.equal(script.referrerPolicy,'no-referrer');
  assert.deepEqual(x.calls(),[],'No commands are sent before the loader completes');
  await x.api.lead(reference,g);
  script.handlers.load();await pending;
  await x.api.lead(reference,g);
  const events=conversions(x);
  assert.equal(events.length,1);
  assert.deepEqual(events[0].slice(0,2),['event','conversion']);
  assert.deepEqual(Object.keys(events[0][2]).sort(),['send_to','transaction_id']);
  assert.equal(events[0][2].send_to,'AW-18595855496/UeTUCPHxxcgdEIj5mKNF');
  assert.match(events[0][2].transaction_id,/^[a-f0-9-]{36}$/);
  assert.deepEqual(x.calls().find(a=>a[0]==='set'&&typeof a[1]==='object')[1],{page_location:landing,page_referrer:'https://www.google.com/'});
  assert(!JSON.stringify(x.calls()).includes('Simulated_Valid_Google_Click_ID'));
  const config=x.calls().find(a=>a[0]==='config');
  assert.deepEqual(config[2],{send_page_view:false,allow_enhanced_conversions:false});
  assert(x.calls().some(a=>a[0]==='set'&&a[1]==='restricted_data_processing'&&a[2]===true));
  assert(x.calls().every(a=>!JSON.stringify(a).includes(reference)));
  assert(x.calls().filter(a=>a[0]==='consent').every(a=>a[2].ad_personalization==='denied'));
});
test('withdrawal before the tag arrives stops an in-flight event even if consent is regranted',async()=>{
  const x=setup({grant:allowed()}),pending=x.api.lead(reference,x.api.currentGrant());
  const script=await scriptStarted(x);
  x.api.setConsent(false);x.api.setConsent(true);
  script.handlers.load();await pending;
  assert.deepEqual(x.calls(),[]);
});
test('withdrawal from another tab and browser privacy signals stop later events',async()=>{
  const x=setup({grant:allowed()}),pending=x.api.lead(reference,x.api.currentGrant());
  (await scriptStarted(x)).handlers.load();await pending;
  x.storage.delete(key);x.listeners.storage({key});
  assert.equal(x.calls().at(-1)[2].ad_storage,'denied');
  x.api.setConsent(true);x.ctx.navigator.globalPrivacyControl=true;
  await x.api.lead('RH-20261102-AAA111AAA111',x.api.currentGrant());
  assert.equal(conversions(x).length,1);
  for(const opts of [{gpc:true},{dnt:'1'},{unreadable:true}]){
    const y=setup({...opts,grant:allowed()});y.api.setConsent(true);
    await y.api.lead(reference,y.api.currentGrant());assert.equal(y.scripts.length,0);
  }
});
test('deny by default on malformed, expired, future-dated or obsolete grant and during prerender',async()=>{
  for(const grant of [{value:'allow',at:Date.now()},{...allowed(),at:Date.now()+60000},{...allowed(),at:Date.now()-181*86400000},{...allowed(),value:'decline'}]){
    const x=setup({grant});await x.api.lead(reference,x.api.currentGrant());assert.equal(x.scripts.length,0);
  }
  assert.equal(setup({grant:allowed(),search:'?__prerender=1'}).api,undefined);
});
test('withdrawal remains effective in the same page when storage cannot be changed',async()=>{
  const x=setup({grant:allowed(),unwritable:true});
  assert.ok(x.api.currentGrant());x.api.setConsent(false);
  assert.equal(x.api.currentGrant(),null);
  await x.api.lead(reference,allowed().token);assert.equal(x.scripts.length,0);
});
test('a blocked tag cannot prevent the enquiry or cause a fabricated conversion',async()=>{
  const x=setup({grant:allowed()});
  const pending=x.api.lead(reference,x.api.currentGrant());(await scriptStarted(x)).handlers.error();await pending;
  assert.deepEqual(conversions(x),[]);
});

test('arbitrary URL and referrer content cannot load the Google script',async()=>{
  const samples=[
    {href:landing+'?email=private%40example.test'},
    {href:landing+'?utm_source=gautam@example.test'},
    {href:landing+'?'+pilot+'&gclid=DuplicateTestGoogleClick_0123456'},
    {href:landing+'?offer=mumbai&gclid=abc'},
    {href:landing+'?offer=mumbai%0a'},
    {href:landing+'?offer=mumbai&gad_campaignid=919876543210'},
    {href:landing+'?'+pilot+'#private@example.test'},
    {href:'https://raahhi.com/unknown-person-route/'},
    {href:'https://name:password@raahhi.com/contact/'},
    {referrer:'https://www.google.com/?phone=919876543210'},
    {referrer:'https://www.google.com/search?q=person@example.test'},
    {referrer:'https://someone-personal-site.test/'},
    {referrer:'https://raahhi.com/contact/#private-data'},
    {referrer:'https://raahhi.com/unknown-person/'},
    {referrer:'https://name:password@raahhi.com/'},
  ];
  for(const sample of samples){
    const x=setup({grant:allowed(),...sample});await x.api.lead(reference,x.api.currentGrant());
    assert.equal(x.scripts.length,0,JSON.stringify(sample));
    assert.deepEqual(x.calls(),[]);
  }
});
test('a trusted first-party path and pilot referrer are sanitized, and do not enable cross-page linking',async()=>{
  const x=setup({grant:allowed(),href:'https://raahhi.com/contact/',referrer:landing+'?'+pilot});
  const pending=x.api.lead(reference,x.api.currentGrant());(await scriptStarted(x)).handlers.load();await pending;
  assert.deepEqual(x.calls().find(a=>a[0]==='set'&&typeof a[1]==='object')[1],
    {page_location:'https://raahhi.com/contact/',page_referrer:landing});
  assert(!JSON.stringify(x.calls()).includes('Simulated_Valid_Google_Click_ID'));
});
test('address changes before the loader resolves cancel event dispatch',async()=>{
  const x=setup({grant:allowed()}),pending=x.api.lead(reference,x.api.currentGrant());
  const script=await scriptStarted(x);x.ctx.location.href+='&email=person%40example.test';
  script.handlers.load();await pending;
  assert.deepEqual(x.calls(),[]);
});

test('withdrawal from an unsafe SPA address invokes no Google command',async()=>{
  const x=setup({grant:allowed()}),pending=x.api.lead(reference,x.api.currentGrant());
  (await scriptStarted(x)).handlers.load();await pending;
  x.ctx.location.href+='&email=person%40example.test';
  const calls=x.calls();
  x.api.setConsent(false);
  assert.equal(x.api.currentGrant(),null);
  assert.deepEqual(x.calls(),calls);
});
