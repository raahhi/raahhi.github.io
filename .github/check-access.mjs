// Exercise the generated static documents and their real local bundles.
// No live submissions, analytics, external images or messaging.
import assert from 'node:assert/strict';

const safari='/activities/dubai/evening-desert-safari/';
const uae='/visas/united-arab-emirates/';
const holiday='/holidays/dubai/dubai-city-safari-value/';
const visibleFocus=el=>el===document.activeElement && el.getBoundingClientRect().height>0;
const clear=el=>{
  const b=el.getBoundingClientRect();
  return b.width>=24 && b.height>=24 && el.contains(document.elementFromPoint(b.x+b.width/2,b.y+b.height/2));
};

export async function checkAccess(browser,origin){
  for(const [width,height] of [[320,568],[390,844],[1440,900]]){
    for(const mode of ['no-script','missing-app','missing-options','missing-catalogue','interactive']){
      const ctx=await browser.newContext({javaScriptEnabled:mode!=='no-script',viewport:{width,height},
        hasTouch:width<600,serviceWorkers:'block',reducedMotion:'reduce'});
      const failures=[];
      try{
        await ctx.route('**/*',r=>{
          const q=r.request(),url=new URL(q.url());
          if(q.method()==='GET' && url.origin===origin){
            if(mode==='missing-app' && /^\/assets\/app\..*\.js$/.test(url.pathname))return r.abort();
            if(mode==='missing-catalogue' && /^\/assets\/catalogue\..*\.js$/.test(url.pathname))return r.abort();
            if(mode==='missing-options' && /^\/assets\/activity-.*\.js$/.test(url.pathname))return r.abort();
            return r.continue();
          }
          if(q.method()!=='GET'||/facebook|analytics|whatsapp|wa\.me|googlead|googletag/.test(url.href))failures.push(q.resourceType());
          if(q.resourceType()==='image' && url.hostname==='images.unsplash.com')return r.fulfill({
            contentType:'image/svg+xml',body:'<svg xmlns="http://www.w3.org/2000/svg" width="4" height="4"/>'});
          return r.abort();
        });
        const p=await ctx.newPage();
        p.setDefaultTimeout(10000);
        p.on('pageerror',e=>failures.push(e.message));
        if(mode!=='interactive'){
          for(const path of mode==='missing-options'?[safari]:[safari,uae,holiday,'/contact/']){
            await p.goto(origin+path);
            if(path===safari){
              assert(await p.locator('.static-option-note').isVisible());
              assert.equal(await p.locator('[data-product-option] option').count(),5);
              assert.equal(await p.locator('#tourEnqDate:visible').count(),0);
            }
            const email=p.locator(path==='/contact/'?'#contactPageForm + a.email-fallback':'.detail-heading .detail-enquiry-actions a.email-fallback');
            assert(await email.isVisible(),path+' has a script-independent alternative');
            assert.equal(await email.getAttribute('href'),'mailto:inquire@raahhi.com');
            assert.equal(await p.locator('[data-web-enquiry]:visible').count(),0);
            assert.equal(await p.locator('footer a.email-fallback:visible').count(),1);
            await email.focus();
            assert(await email.evaluate(visibleFocus));
            if(path===holiday)assert.match(await p.locator('.detail-heading .package-whatsapp').first().getAttribute('href'),/\/whatsapp\/package\/dubai-city-safari-value$/);
            if(width<900 && [safari,uae].includes(path))assert(await p.locator('.mobile-enquiry-bar .email-fallback').evaluate(clear));
          }
          if(mode==='missing-catalogue'){
            await p.goto(origin+'/');
            assert.equal(await p.locator('main [data-catalogue-count="tours"]').textContent(),'169');
            await p.keyboard.press('/');
            assert.equal(await p.locator('#searchModal:visible').count(),0);
            assert.equal(await p.locator('html[data-interactive]').count(),0);
            assert.equal(await p.locator('#analyticsChoice:visible').count(),0);
          }
          if(mode!=='missing-options'){
            await p.goto(origin+'/activities/dubai/');
            assert.equal(await p.locator('#tourSearch:visible,.load-more-wrap button:visible').count(),0);
            assert(await p.locator('#tourPageLinks a').first().isVisible());
            assert(await p.locator('.dest-guide-details').isVisible());
          }
        }else{
          await p.clock.install({time:new Date('2026-12-30T02:00:00Z')});
          if(width<600){
            // The last footer links need to be reachable on a first visit,
            // even if the privacy prompt is still waiting for a decision.
            await p.goto(origin+'/contact/');
            await p.locator('footer .bottom-bar a[href="/privacy/"]').focus();
            await p.keyboard.press('Tab');
            const last=p.locator('footer .bottom-bar a[href="/faq/"]');
            assert(await last.evaluate(visibleFocus));
            await p.waitForFunction(el=>{
              const r=el.getBoundingClientRect();
              return el.contains(document.elementFromPoint(r.x+r.width/2,r.y+r.height/2));
            },await last.elementHandle());
            assert(await p.locator('#analyticsChoice').isVisible());
          }
          await p.goto(origin+'/');
          assert.equal(await p.locator('a.email-fallback:visible').count(),0);
          const hero=p.locator('.hero-slideshow'),button=hero.locator('.slide-rotation');
          const index=()=>hero.getAttribute('data-index');
          assert(await button.evaluate(clear),'Reachable rotation control');
          const arrows=hero.locator('.slideshow-arrow');
          if(width>900){
            assert(await arrows.first().evaluate(clear) && await arrows.last().evaluate(clear),'Both directions clear of the first-visit privacy panel');
            await p.setViewportSize({width:901,height:900});
            assert(await button.evaluate(clear) && await arrows.last().evaluate(clear),'Narrow laptop controls remain available');
            await p.setViewportSize({width,height});
          }
          assert.equal(await button.getAttribute('aria-label'),'Play slideshow');
          await p.clock.fastForward(6200);
          assert.equal(await index(),'0','Reduced motion is respected');
          const no=p.locator('#analyticsChoice [data-none]');
          if(await no.isVisible())await no.click();
          const email=p.locator('footer .footer-identity a[href^="mailto:"]');
          assert(await email.evaluate(e=>e.getBoundingClientRect().height>=44));
          const search=p.getByRole('button',{name:'Search Raahhi Tours',exact:true});
          assert(await search.evaluate(clear));
          if(width<900){
            const menu=p.locator('#mobileNavToggle');
            await menu.press('Enter');
            await p.locator('#mobile-nav .mobile-search').press('Enter');
            assert(await p.locator('#globalSearch').evaluate(visibleFocus));
            await p.keyboard.press('Escape');
            assert(await menu.evaluate(visibleFocus));
            await menu.press('Enter');
            await p.keyboard.press('/');
            await p.keyboard.press('Escape');
            assert(await menu.evaluate(visibleFocus));
          }
          await button.press('Enter');
          assert.equal(await button.getAttribute('aria-label'),'Pause slideshow');
          const arrow=hero.locator('.slideshow-arrow.next');
          await arrow.focus();
          assert.equal(await button.getAttribute('aria-label'),'Play slideshow');
          await p.clock.fastForward(6100);
          assert.equal(await index(),'0');
          await arrow.press('Enter');
          assert.equal(await index(),'1');
          const current=hero.locator('.slideshow-dots button[aria-current]');
          await current.press('ArrowRight');
          assert.equal(await index(),'2');
          assert(await current.evaluate(visibleFocus));
          await current.press('Home');
          assert.equal(await index(),'0');
          await current.press('End');
          assert.equal(await index(),'4');
          assert.equal(await hero.locator('img[aria-hidden=false]').count(),1);
          await p.emulateMedia({reducedMotion:'no-preference'});
          await button.press('Enter');
          await p.emulateMedia({reducedMotion:'reduce'});
          await p.waitForFunction(()=>document.querySelector('.slide-rotation').hasAttribute('data-play'));
          // A new ordinary visit rotates until paused, without overriding an explicit pause.
          await p.emulateMedia({reducedMotion:'no-preference'});
          await p.mouse.move(0,0);
          await p.reload();
          assert.equal(await button.getAttribute('aria-label'),'Pause slideshow');
          await p.clock.fastForward(3600);
          await hero.locator('img').nth(1).evaluate(image=>image.decode());
          await p.clock.fastForward(1600);
          assert.equal(await index(),'1');
          await button.click();
          await p.mouse.move(0,0);
          assert.equal(await button.getAttribute('aria-label'),'Play slideshow');
          await p.clock.fastForward(5300);
          assert.equal(await index(),'1');
          for(const [path,id,query] of [['/visas/','visaSearch','UK'],['/activities/dubai/','tourSearch','safari'],['/holidays/dubai/','pkgSearch','4 nights']]){
            await p.goto(origin+path);
            const label=p.locator('label[for="'+id+'"] span'),field=p.locator('#'+id);
            await label.click();
            assert(await field.evaluate(visibleFocus),id+' label focuses search');
            await field.fill(query);
            assert(await label.isVisible() && (await field.getAttribute('aria-label')).startsWith(await label.innerText()),id+' visible label retained');
            assert.equal(await field.inputValue(),query);
            assert(await p.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1));
          }
          await p.goto(origin+safari);
          assert(await p.locator('.enquiry-journey h2').isVisible());
          const launch=p.locator('.detail-heading .detail-enquiry-actions button');
          await launch.press('Enter');
          assert(await p.locator('#contactModal').isVisible());
          await p.keyboard.press('Escape');
          assert(await launch.evaluate(visibleFocus));
          if(width<600){
            const jump=p.locator('.detail-heading .preference-jump');
            await jump.focus();
            const compare=p.locator('.detail-heading .choice-link');
            await compare.evaluate(async e=>{
              await new Promise(requestAnimationFrame);
              scrollBy({top:e.getBoundingClientRect().bottom-innerHeight+5,behavior:'instant'});
            });
            await p.keyboard.press('Tab');
            assert(await compare.evaluate(visibleFocus));
            await p.waitForFunction(clear,await compare.elementHandle());
          }else{
            await p.goto(origin+holiday);
            const panel=p.locator('.detail-sidebar');
            assert(await panel.evaluate(e=>getComputedStyle(e).position!=='sticky'
              || e.getBoundingClientRect().height+parseInt(getComputedStyle(e).top)<=innerHeight));
            await p.locator('#pkgBookingBox .package-whatsapp').press('Tab');
            const callback=p.locator('#pkgBookingBox [data-web-enquiry]');
            assert(await callback.evaluate(visibleFocus));
            await p.waitForFunction(clear,await callback.elementHandle());
          }
          assert.equal(await p.locator('.email-fallback:visible').count(),0);
        }
        assert.deepEqual(failures,[]);
        console.log('PASS accessible controls and enquiry paths',mode,width);
      }finally{await ctx.close()}
    }
  }
}
