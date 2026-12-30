// Compare actual browser selections with CSS display size at multiple densities.
// The fallback src, original files and photographic source keys must still exist.
import {readFile} from 'node:fs/promises';
import assert from 'node:assert/strict';

export async function checkResponsiveMedia(browser,origin){
  const report=JSON.parse(await readFile('dist/build-report.json','utf8'));
  assert(report.assets.initialScriptGzipBytes<250000,'Gzipped app + catalogue (including media map)');
  for(const colour of ['navy','gold']){
    const path='/brand/raahhi-signature-'+colour+'.webp';
    assert((await readFile('dist/assets'+path)).equals(await readFile('source'+path)));
  }
  for(const [width,dpr] of [[320,1],[390,2],[430,3],[768,2],[1440,1],[1440,2]]){
    const ctx=await browser.newContext({viewport:{width,height:900},deviceScaleFactor:dpr,serviceWorkers:'block',reducedMotion:'reduce'});
    const errors=[];
    try{
      await ctx.route('**/*',r=>r.request().method()==='GET'&&new URL(r.request().url()).origin===origin?r.continue():r.abort());
      const p=await ctx.newPage();
      p.on('pageerror',e=>errors.push(e.message));
      await p.goto(origin+'/activities/abu-dhabi/yas-waterworld/');
      assert.equal(await p.locator('[data-local-media]').count(),0,'No repeated inline map');
      const brands=await p.locator('img.brand-signature').evaluateAll(imgs=>Promise.all(imgs.map(async img=>{
        await img.decode();
        return {src:img.src,path:new URL(img.currentSrc).pathname,slot:img.getBoundingClientRect().width};
      })));
      assert.equal(brands.length,3);
      const files=new Set();
      for(const {src,path,slot} of brands){
        const match=path.match(/^\/assets\/brand\/raahhi-signature-(navy|gold)-(\d+)-[a-f0-9]{12}\.webp$/);
        assert(match&&src.endsWith('signature-'+match[1]+'.webp'),path+' original');
        assert(Number(match[2])>=Math.floor(slot*dpr),path+' sufficient resolution');
        files.add(path);
      }
      assert.equal(files.size,2,'Drawer and footer reuse gold');
      let bytes=0;
      for(const name of files)bytes+=(await readFile('dist'+name)).length;
      assert(bytes<(dpr===3?220000:dpr===2?152000:65000),'Brand byte budget '+bytes);
      const gallery=await p.locator('#tourDetailGallery img.active').evaluate(async img=>{
        await img.decode();
        const source=window.RAAHHI_MEDIA[img.dataset.imageSource];
        return {path:new URL(img.currentSrc).pathname,choices:source.variants.map(v=>v.url),slot:img.getBoundingClientRect().width};
      });
      assert(gallery.choices.includes(gallery.path));
      if(gallery.slot*dpr>640&&gallery.slot*dpr<=800){
        assert.match(gallery.path,/\/preview-800-/);
        assert((await readFile('dist'+gallery.path)).length<(await readFile('dist'+gallery.choices.at(-1))).length);
      }
      assert.deepEqual(errors,[]);
      console.log('PASS responsive signatures and photo',width,dpr+'x',bytes,'signature bytes');
    }finally{await ctx.close()}
  }

  // Pause the main bundle so this exercises the first paint, not only
  // the settled state. No permission is implied by a layout reservation.
  for(const [width,mode] of [[320,'first'],[390,'first'],[1440,'first'],[390,'returning'],[390,'signal'],[390,'expired']]){
    const ctx=await browser.newContext({viewport:{width,height:width===320?568:844},serviceWorkers:'block',reducedMotion:'reduce'});
    let resume;
    const gate=new Promise(resolve=>{resume=resolve});
    const writes=[];
    try{
      const expired=mode==='expired';
      const visit=new Date(expired?'2027-02-27T00:00:00+04:00':'2026-12-30T01:00:00Z');
      // A context init script can run before the page clock is installed.
      // Seed the decline from the simulated visit, independent of the runner's wall clock.
      await ctx.addInitScript(({mode,declinedAt})=>{
        if(mode==='returning')localStorage.setItem('raahhi.analytics.choice.v3',JSON.stringify({value:'decline',at:declinedAt}));
        if(mode==='signal')Object.defineProperty(navigator,'globalPrivacyControl',{value:true});
      },{mode,declinedAt:visit.getTime()-60000});
      await ctx.route('**/*',async r=>{
        const req=r.request(),url=new URL(req.url());
        if(req.method()!=='GET'||/\/api\/|google(tag|ads)|facebook\.net/.test(req.url()))writes.push(url.pathname);
        if(req.method()!=='GET'||url.origin!==origin)return r.abort();
        if(/^\/assets\/app\.[0-9a-f]+\.js$/.test(url.pathname))await gate;
        return r.continue();
      });
      const p=await ctx.newPage();
      const prompt=mode==='first'||expired;
      await p.clock.setFixedTime(visit);
      await p.goto(origin+'/holidays/dubai/dubai-city-safari-value/',{waitUntil:'commit'});
      await p.waitForFunction(()=>document.readyState==='interactive' && document.querySelector('footer'));
      const y=()=>p.evaluate(async()=>{
        const a=document.querySelector('#pkgDetailHeading .detail-enquiry-actions .package-whatsapp');
        a.getBoundingClientRect();
        await document.fonts.ready;
        return a.getBoundingClientRect().y;
      });
      if(mode==='returning'){
        const age=await p.evaluate(()=>Date.now()-JSON.parse(localStorage.getItem('raahhi.analytics.choice.v3')).at);
        assert.equal(age,60000,'The saved decline must precede the simulated visit by one minute');
      }
      const top=await y();
      const cue=()=>p.locator('#pkgDetailHeading .detail-tags').evaluate(el=>getComputedStyle(el,'::after').content);
      assert.equal(await p.locator('html[data-choice-space]').count(),Number(prompt));
      assert.equal(await p.locator('html[data-offer-space]').count(),Number(!expired));
      assert.equal((await cue()).includes('Loading holiday options'),!expired);
      assert.equal(await p.locator('.mumbai-offer-link').count(),0);
      resume();
      await p.waitForLoadState('load');
      assert.equal(await p.locator('.mumbai-offer-link').isVisible(),!expired);
      assert.equal(await p.locator('#analyticsChoice').isVisible(),prompt);
      assert.equal(await cue(),'none');
      assert.equal(await p.locator('html:is([data-boot],[data-choice-space],[data-offer-space])').count(),0);
      assert(Math.abs(top-await y())<=48,'Keep the direct chat action within one button height of its first position');
      assert.deepEqual(writes,[]);
      console.log('PASS initial layout, unchanged privacy and delayed app',width,mode);
    }finally{resume();await ctx.close()}
  }
}
