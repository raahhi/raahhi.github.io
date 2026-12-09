import assert from 'node:assert/strict';
import {chromium} from 'playwright';
import {mockEnquiryDelivery} from './enquiry-test-fixture.mjs';

const site='https://raahhi.com';
const path='/holidays/dubai/dubai-city-safari-value/?offer=mumbai&gclid=LOCAL_SIMULATED_CLICK';
const adsKey='raahhi.google.ads.choice.v1';
const adsId='AW-18595855496';
const reference='RH-20261209-AABBCCDDEEFF';
const browser=await chromium.launch();
try{
  for(const [width,mode] of [[1280,'google-only'],[390,'decline'],[390,'legacy'],[390,'gpc'],[390,'url-private'],[390,'referrer-private']]){
    const context=await browser.newContext({viewport:{width,height:900},serviceWorkers:'block'});
    await context.addInitScript(({mode,adsKey})=>{
      if(mode==='legacy'){
        for(const k of ['raahhi.ads.choice.v1','raahhi.analytics.choice.v3'])localStorage.setItem(k,JSON.stringify({value:'allow',at:Date.now()}));
      }
      Object.defineProperty(navigator,'globalPrivacyControl',{value:mode==='gpc'});
      Object.defineProperty(navigator,'doNotTrack',{value:'0'});
      if(mode==='referrer-private')Object.defineProperty(document,'referrer',{value:'https://www.google.com/search?q=customer%40example.test'});
      if(mode==='gpc'){
        localStorage.setItem(adsKey,JSON.stringify({value:'allow',at:Date.now(),token:'browser-fixture'}));
      }
      window.addEventListener('click',e=>{if(e.target.closest?.('a.package-whatsapp'))e.preventDefault();},true);
    },{mode,adsKey});
    const caught=[];
    await context.route('**/*',async route=>{
      const url=new URL(route.request().url());
      if(url.origin===site){
        const asset=url.pathname.endsWith('/')?url.pathname+'index.html':url.pathname;
        return route.fulfill({path:'dist'+asset}).catch(()=>route.abort());
      }
      if(url.href.startsWith('https://www.googletagmanager.com/gtag/js?')){
        caught.push(url.href);
        return route.fulfill({contentType:'text/javascript',body:'/* isolated Google tag fixture; no live requests */'});
      }
      return route.abort();
    });
    const page=await context.newPage(),errors=[];page.on('pageerror',e=>errors.push(e.message));
    let fail=mode==='google-only',ref=reference;
    const submissions=await mockEnquiryDelivery(page,{handler:async()=>fail
      ?Response.json({error:'temporarily_unavailable'},{status:503})
      :Response.json({saved:true,reference:ref},{status:201})});
    await page.goto(site+path+(mode==='url-private'?'&email=customer%40example.test#fixture-person':''));
    const panel=page.locator('#analyticsChoice');
    const toggle=panel.getByRole('checkbox',{name:'Google Ads enquiry measurement'});
    await panel.waitFor({state:'attached'});
    assert.equal(caught.length,0);
    if(['google-only','url-private','referrer-private'].includes(mode)){
      await panel.getByRole('link',{name:'Privacy settings'}).click();
      assert.equal(await toggle.isChecked(),false);await toggle.check();
      await panel.getByRole('button',{name:'Save choices'}).click();
      assert.equal(await page.evaluate(()=>!!window.fbq),false,'Google-only does not grant Meta');
    }else if(mode==='decline'){
      await panel.getByRole('button',{name:'Decline',exact:true}).click();
    }else{
      await page.getByRole('button',{name:'Analytics preferences'}).click();
      assert.equal(await toggle.isChecked(),false,mode+' does not grant Google');
      if(mode==='gpc')assert.equal(await toggle.isDisabled(),true);
      await panel.getByRole('button',{name:'Save choices'}).click();
    }
    assert.equal(caught.length,0,'A consent grant or a page view cannot load Google');
    const main=page.locator('.page.active .detail-heading');
    await main.locator('.detail-enquiry-actions a.package-whatsapp').click();
    assert.equal(caught.length,0,'Clicking WhatsApp cannot load Google');
    assert.equal(submissions.length,0,'A WhatsApp click is not a website form save');
    const backup=main.getByRole('button',{name:'Request a callback or email'});
    async function openForm(name){
      await backup.click();
      const button=page.locator('#callbackSubmit');
      if(mode==='google-only'&&submissions.length===0){
        await button.click();assert.equal(submissions.length,0);assert.equal(caught.length,0);
      }
      await page.locator('#callbackName').fill(name);
      await page.locator('#callbackPhone').fill('+12025550123');
      return button;
    }
    const save=await openForm('Fixture Traveller');
    if(fail){
      await save.click();
      await page.locator('#callbackForm .enquiry-save-state').getByText(/couldn’t confirm/).waitFor();
      assert.equal(caught.length,0,'A failed save cannot load Google');fail=false;
    }
    await save.click();
    await page.locator('#callbackDone').waitFor({state:'visible'});
    const calls=()=>page.evaluate(()=>Array.from(window.raahhiGoogleAdsDataLayer||[],a=>Array.from(a)));
    if(mode==='google-only'){
      await page.waitForFunction(()=>Array.from(window.raahhiGoogleAdsDataLayer||[]).some(a=>a[0]==='event'));
      assert.deepEqual(caught,['https://www.googletagmanager.com/gtag/js?id='+adsId+'&l=raahhiGoogleAdsDataLayer']);
      const data=await calls(),events=data.filter(a=>a[0]==='event');
      assert.equal(events.length,1);
      assert.deepEqual(Object.keys(events[0][2]).sort(),['send_to','transaction_id']);
      assert.equal(events[0][2].send_to,adsId+'/UeTUCPHxxcgdEIj5mKNF');
      assert.match(events[0][2].transaction_id,/^[a-f0-9-]{36}$/);
      assert.deepEqual(data.find(a=>a[0]==='set'&&typeof a[1]==='object')[1],
        {page_location:site+'/holidays/dubai/dubai-city-safari-value/',page_referrer:''});
      for(const secret of [reference,'Fixture Traveller','12025550123','LOCAL_SIMULATED_CLICK'])assert.equal(JSON.stringify(data).includes(secret),false);
      await page.locator('#contactModal .modal-close').click();
      await page.getByRole('button',{name:'Analytics preferences'}).click();
      await toggle.uncheck();await panel.getByRole('button',{name:'Save choices'}).click();
      ref='RH-20261209-FFEECCDDBBAA';await (await openForm('Another Fixture')).click();
      await page.locator('#callbackDone').waitFor({state:'visible'});
      assert.equal((await calls()).filter(a=>a[0]==='event').length,1,'Withdrawal stops further conversions');
    }else{assert.equal(caught.length,0,'A saved form without Google consent does not send');assert.deepEqual(await calls(),[]);}
    assert.deepEqual(errors,[]);
    console.log('PASS Google Ads '+mode+' at '+width+'px; all external requests intercepted.');
    await context.close();
  }
}finally{await browser.close();}
