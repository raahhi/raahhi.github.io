// All browser requests terminate in a local fixture. No form submit or outgoing message.
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {chromium} from 'playwright';
import {openPackageChat} from '../workers/enquiries/package-chat.mjs';

const site = 'https://pilot.test', hub = '/holidays/dubai/', product = 'dubai-city-safari-value';
const trip = hub+product+'/', safari = '/activities/dubai/evening-desert-safari/';
const campaign = 'mumbai_city_safari_feb2027';
const tagged = trip+'?offer=mumbai&utm_source=google&utm_medium=cpc&utm_campaign='+campaign;
const canonical = 'https://raahhi.com'+trip;
const endpoint = 'https://raahhi-enquiries.asif-772.workers.dev/whatsapp/package/'+product;
const before = '2027-02-26T23:00:00+04:00', expired = '2027-02-27T00:00:00+04:00';
const stored = await readFile('dist'+trip+'index.html','utf8');
assert(stored.includes('General package') && stored.includes('USD 423.00'));
assert(!/36,900|36900(?:\.00)? per person/.test(stored));
const browser = await chromium.launch();
const errors = [];
async function fixture(width, mode='normal'){
  const ctx = await browser.newContext({viewport:{width,height:900},serviceWorkers:'block',javaScriptEnabled:mode!=='off'});
  const page = await ctx.newPage();
  page.setDefaultTimeout(6500);
  page.on('pageerror',e=>errors.push(e.message));
  const chats = [];
  await ctx.route('**/*',async route=>{
    const req = route.request(), url = new URL(req.url());
    if(url.href===endpoint){
      chats.push([req.method(),req.postData()]);
      return route.fulfill({status:204});
    }
    if(url.pathname==='/api/enquiries') errors.push('Unexpected form request');
    if(url.origin!==site || req.method()!=='GET') return route.abort();
    if(mode==='blocked' && url.pathname.startsWith('/assets/app.')) return route.abort();
    return route.fulfill({path:'dist'+url.pathname+(url.pathname.endsWith('/')?'index.html':'')}).catch(()=>route.abort());
  });
  if(mode!=='off') await page.clock.setFixedTime(new Date(before));
  async function open(path){
    await page.goto(site+path);
    if(mode==='normal') await page.waitForFunction(()=>window.raahhiCampaign && !document.querySelector('[data-currency-select]').disabled);
    assert.equal(page.url(),site+path);
    assert.equal(await page.locator('link[rel=canonical]').getAttribute('href'),'https://raahhi.com'+path.split('?')[0]);
    assert(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1),path+' overflow at '+width);
  }
  return {ctx,page,open,chats};
}
async function checkChat([method,body],accepted){
  assert.equal(method,accepted?'POST':'GET');
  assert.deepEqual(Object.fromEntries(new URLSearchParams(body||'')),accepted?{platform:'Google',medium:'cpc',campaign}:{});
  // Run only the existing redirect code, with an in-memory stand-in for the two reference statements.
  const request=new Request(endpoint,{method,headers:{Origin:site},body:accepted?new URLSearchParams(body):undefined});
  for(const country of ['IN','AE']){
    const r=request.clone();
    r.cf={country};
    const bound=[];
    const DB={prepare(){return {bind(...args){bound.push(args);return this;}};},async batch(){}};
    const response=await openPackageChat(r,{DB},product,site);
    assert.equal(response.status,302);
    const to=new URL(response.headers.get('location'));
    assert.equal(to.origin,'https://wa.me');
    assert.equal(to.pathname,country==='IN'?'/912066838876':'/97142087474');
    const msg=to.searchParams.get('text');
    assert.match(msg,/Dubai City and Safari Value Holiday[\s\S]*WA-[A-F0-9]{14}$/);
    assert(!msg.includes(campaign));
    assert.equal(bound[1][1],product);
    assert.equal(bound[1][2],accepted?'Google Ads · Mumbai City & Safari':'Unknown');
  }
}
try{
  for(const width of [390,1280]){
    for(const mode of ['off','blocked']){
      const {ctx,page,open}=await fixture(width,mode);
      await open(trip);
      assert.match(await page.locator('#page-pkg-detail').innerText(),/General package/);
      await open(tagged);
      if(mode==='off'){
        assert.match(await page.locator('#pkgDetailHeading').innerText(),/Only the general package/);
        assert.equal(await page.locator('.mumbai-price').count(),0);
      }else{
        assert(await page.locator('#mumbai-loading').isVisible());
        assert(!await page.locator('#page-pkg-detail').isVisible());
        assert.equal(await page.locator('meta[name=robots]').getAttribute('content'),'noindex,nofollow');
        assert.equal(await page.locator('script[type="application/ld+json"]').count(),0);
        const fallback=page.locator('#mumbai-loading');
        assert.equal(await fallback.locator('a').count(),2);
        const email=fallback.getByRole('link',{name:'email Raahhi',exact:true});
        assert(await email.isVisible());
        assert.equal(await email.getAttribute('href'),'mailto:inquire@raahhi.com');
        await fallback.getByRole('link',{name:'view the general package',exact:true}).click();
        assert.equal(page.url(),site+trip);
        assert(await page.locator('#page-pkg-detail').isVisible());
      }
      await ctx.close();
    }
    for(const choice of ['Allow','Decline']){
      const {ctx,page,open,chats}=await fixture(width);
      await open(tagged);
      assert.equal(await page.evaluate(()=>window.raahhiCampaign.get()),null);
      await page.locator('#analyticsChoice').getByRole('button',{name:choice,exact:true}).click();
      const accept=choice==='Allow';
      assert.equal(await page.evaluate(()=>window.raahhiCampaign.get()?.campaign||null),accept?campaign:null);
      assert.match(await page.locator('#pkgDetailHeading').innerText(),/₹36,900 per person before taxes/);
      assert(!await page.locator('#mumbai-loading').isVisible());
      assert(!/423\.00|Location\s*stay\b/i.test(await page.locator('#pkgDetailMain').innerText()));
      assert.equal(await page.locator('meta[name=robots]').getAttribute('content'),'noindex,nofollow');
      assert(!/"@type"\s*:\s*"Offer"/.test(await page.locator('script[type="application/ld+json"]').textContent()));
      const primary=page.locator(width<600?'.page.active .mobile-enquiry-bar a.package-whatsapp':'#pkgDetailHeading .detail-enquiry-actions a.package-whatsapp');
      assert.equal(await primary.getAttribute('href'),endpoint);
      await Promise.all([page.waitForRequest(r=>r.url()===endpoint),primary.click()]);
      assert.equal(chats.length,1);
      await checkChat(chats[0],accept);
      await page.locator('#pkgDetailHeading').getByRole('button',{name:'Request a callback or email'}).click();
      assert.match(await page.locator('#callbackContextDetails').innerText(),/₹36,900 per person before taxes/);
      await page.clock.setFixedTime(new Date(expired));
      await open(tagged);
      assert.equal(await page.locator('.mumbai-price,.mumbai-offer-link').count(),0);
      assert.equal(await page.evaluate(()=>window.raahhiCampaign.get()),null);
      assert.match(await page.locator('meta[name=robots]').getAttribute('content'),/^index,follow/);
      await ctx.close();
    }
    const {ctx,page,open}=await fixture(width);
    await open('/dubai/');
    await page.locator('#analyticsChoice').getByRole('button',{name:'Decline'}).click();
    await page.locator('a[href="'+safari+'"]').first().click();
    await page.waitForURL(site+safari);
    const faq=page.locator('details.qa-item').filter({hasText:'How do the options for Evening Desert Safari differ?'});
    await faq.locator('summary').click();
    const labels=await page.locator('[data-product-option="evening-desert-safari"] option').allTextContents();
    assert.equal(labels.length,5);
    for(const label of labels.slice(1)) assert((await faq.innerText()).includes(label),label);
    const safariText=await page.locator('#tourDetailMain').textContent();
    assert(!/under-16s|whole trip/i.test(safariText));
    assert.match(await page.locator('#tourDetailCredit').textContent(),/Quad biking is optional and costs extra/);
    for(const route of ['/dubai/','/guides/dubai-first-visit-planning/',hub]){
      await open(route);
      if(route!== '/dubai/'){
        const row=page.locator('tr').filter({hasText:'Museum of the Future'}).first();
        assert.match(await row.innerText(),/Main exhibitions are closed/);
        if(route===hub) assert.match(await row.innerText(),/Aquaventure/);
      }
      assert(!/location\s*\(stay\)|· stay ·/i.test(await page.locator('body').innerText()));
      await page.locator('a.contact-link[href="'+trip+'"]').first().click();
      await page.waitForURL(site+trip);
      assert(!/Location\s*stay\b/i.test(await page.locator('#pkgDetailMain').innerText()));
      assert.match(await page.locator('#pkgDetailMain').innerText(),/General itinerary and hotel examples only/);
      assert.equal(await page.locator('#pkgDetailHeading .detail-enquiry-actions a.package-whatsapp').getAttribute('href'),endpoint);
    }
    await ctx.close();
    console.log('PASS Dubai pilot',width,'px: static, deferred, consent, expiry, route, links and booking details');
  }
  assert.deepEqual(errors,[]);
} finally {await browser.close();}
