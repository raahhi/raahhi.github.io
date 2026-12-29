import {chromium} from 'playwright';
import assert from 'node:assert/strict';
import {join} from 'node:path';
const browser=await chromium.launch();
const site='https://raahhi.test', path='/holidays/dubai/dubai-grand-stopover/';
const analyticsKey='raahhi.analytics.choice.v3',adsKey='raahhi.ads.choice.v1';
try {
  for(const [width,mode] of [[1440,'all'],[390,'none'],[320,'ads'],[820,'analytics'],[390,'legacy']]){
    const context=await browser.newContext({viewport:{width,height:820},serviceWorkers:'block'});
    if(mode==='legacy')await context.addInitScript(({analyticsKey,adsKey})=>{
      if(!localStorage.getItem(analyticsKey)){
        localStorage.setItem(analyticsKey,JSON.stringify({value:'allow',at:Date.now()-60000}));
        localStorage.setItem(adsKey,JSON.stringify({value:'decline',at:Date.now()-60000}));
      }
    },{analyticsKey,adsKey});
    const calls=[];
    await context.route('**/*',async route=>{
      const url=new URL(route.request().url());
      if(url.origin===site){
        const file='dist'+(url.pathname.endsWith('/')?url.pathname+'index.html':url.pathname);
        return route.fulfill({path:file}).catch(()=>route.abort());
      }
      if(url.pathname==='/api/activity'||url.hostname.endsWith('facebook.net')){
        calls.push(url.pathname==='/api/activity'?'analytics':'ads');
        return route.fulfill({status:200,contentType:url.pathname==='/api/activity'?'application/json':'text/javascript',headers:{'Access-Control-Allow-Origin':'*','Access-Control-Allow-Headers':'Content-Type'},body:url.pathname==='/api/activity'?'{}':''});
      }
      await route.abort();
    });
    const page=await context.newPage();await page.goto(site+path);
    const panel=page.locator('#analyticsChoice'),footer=page.getByRole('button',{name:'Analytics preferences'});
    await panel.waitFor({state:'attached'});
    const a=panel.getByRole('checkbox',{name:'Site analytics'}),d=panel.getByRole('checkbox',{name:'Meta advertising'});
    if(mode==='legacy'){
      assert.equal(await panel.isVisible(),false);await footer.click();
      assert(await a.isChecked());assert.equal(await d.isChecked(),false);
      assert(!calls.includes('ads'));
    }else{
      assert.deepEqual(calls,[]);
      assert.equal(await panel.getByRole('button').count(),2);
      const allow=panel.getByRole('button',{name:'Allow',exact:true}),decline=panel.getByRole('button',{name:'Decline'});
      const [ab,db,box,sticky]=await Promise.all([allow.boundingBox(),decline.boundingBox(),panel.boundingBox(),page.locator('.page.active .mobile-enquiry-bar').boundingBox()]);
      assert(Math.abs(ab.width-db.width)<=1 && ab.height===db.height);
      if(sticky)assert(box.y+box.height<=sticky.y);
      if(process.env.CONSENT_PREVIEW_DIR && [1440,390].includes(width))await page.screenshot({path:join(process.env.CONSENT_PREVIEW_DIR,'consent-'+width+'.png')});
      // The open desktop panel positions its heading container. Measure in
      // document coordinates so a change of offsetParent cannot mimic a shift.
      await page.evaluate(()=>document.fonts.ready);
      const geometry=()=>page.locator('.page.active h1').evaluate(el=>[
        Math.round(el.getBoundingClientRect().top+window.scrollY),el.offsetHeight,document.documentElement.scrollHeight
      ]);
      const before=await geometry();
      if(['ads','analytics'].includes(mode)){
        await panel.getByRole('link',{name:'Privacy settings'}).focus();await page.keyboard.press('Enter');
        assert(await a.evaluate(el=>document.activeElement===el));assert.deepEqual(calls,[]);
        if(mode==='ads')await page.keyboard.press('Tab');
        await page.keyboard.press('Space');
        await panel.getByRole('button',{name:'Save choices'}).click();
      }else await (mode==='all'?allow:decline).click();
      const after=await geometry();
      assert.deepEqual(after.slice(0,2),before.slice(0,2),'First-visit choice preserves the page heading');
      if(width>900)assert.deepEqual(after,before);
      else{
        // A user choice closes the inline region, freeing that space alone.
        const released=before[2]-after[2];
        assert(released>=box.height-2 && released<=box.height+30,'Only the consent panel collapses: '+released+' / '+box.height);
      }
      const expected=[['all','analytics'].includes(mode),['all','ads'].includes(mode)];
      await page.reload();await panel.waitFor({state:'attached'});assert.equal(await panel.isVisible(),false);
      await footer.click();assert.deepEqual([await a.isChecked(),await d.isChecked()],expected);
      assert.deepEqual([calls.includes('analytics'),calls.includes('ads')],expected);
    }
    await panel.getByRole('button',{name:'Decline'}).click();
    if(await page.evaluate(()=>!!window.fbq))assert(await page.evaluate(()=>Array.from(window.fbq.queue.at(-1)).join(' ')==='consent revoke'));
    const n=calls.length;await page.reload();await panel.waitFor({state:'attached'});
    assert.equal(calls.length,n);assert.equal(await panel.isVisible(),false);
    console.log('PASS '+mode+' at '+width+'px');await context.close();
  }
}finally{await browser.close();}
