import assert from 'node:assert/strict';
import {mockEnquiryDelivery} from './enquiry-test-fixture.mjs';

const detail='/visas/malaysia/';
const card='.visa-card:has(a[href="'+detail+'"])';
const cutoff=Date.parse('2027-01-01T00:00:00+08:00');
const rule=/Indian passport holders entering Malaysia on or after 1 January 2027 must obtain a valid visa before travel/;
const waiver=/Through 31 December 2026, eligible Indian passport holders can enter visa-free for up to 30 days/;
const read=async locator=>(await locator.textContent()).replace(/\s+/g,' ').trim();

async function checkContent(page) {
  const heading=page.locator('#visaDetailHeading .status-banner');
  assert.match(await read(heading),rule);
  const body=await read(page.locator('#visaDetailMain'));
  assert.match(body,/at least seven working days before departure/i);
  assert.match(body,/2–7 working days.*weekends and holidays.*interview/);
  assert.match(body,/Indian single-entry eVisa.*RM 50.*RM 105.*convenience charge/);
  assert.match(await read(page.locator('#visaBookingBox .bb-price')),/From USD 52\.46.*Check which charges are included/);
  assert.equal(await page.locator('.answer-lede a[href="https://malaysiavisa.imi.gov.my/evisa/login"]').count(),1);
  assert.equal(await page.locator('.answer-lede a[href="https://imigresen-online.imi.gov.my/mdac/main"]').count(),1);
  const answers=await page.locator('#visaDetailFaq .qa-item').evaluateAll(items=>items.map(el=>
    [el.querySelector('summary').textContent,el.querySelector('.qa-answer').textContent]));
  const text=answers.map(pair=>pair.join(' ')).join(' ');
  assert.match(text,/31 December 2026 and enter on 1 January 2027.*entry date in Malaysia/);
  assert.match(text,/visit pass.*does not by itself shorten/);
  assert.match(text,/used single-entry visa cannot cover another entry/);
  assert.match(text,/RAAHHI assistance starts at USD 52\.46 per applicant/);
  assert.match(text,/remain airside.*clear Malaysian immigration/);
  assert.match(text,/MDAC.*separately.*does not guarantee visa approval, boarding or entry/);
  const graph=JSON.parse(await page.locator('script[type="application/ld+json"]').textContent())['@graph'];
  const web=graph.find(n=>n['@type']==='WebPage');
  assert.equal(web.url,'https://raahhi.com'+detail);
  assert.equal(await page.locator('link[rel=canonical]').getAttribute('href'),web.url);
  assert.match(web.description,rule);
  assert.equal(graph.find(n=>n['@id']===web.mainEntity['@id']).description,web.description);
  assert.deepEqual(web.hasPart.map(q=>[q.name,q.acceptedAnswer.text]),answers.slice(0,7));
  assert(web.citation.some(h=>h.endsWith('effective-1-january-2027')));
  assert(!JSON.stringify(graph).includes('"@type":"Offer"'));
}

// A generated page can remain in caches until well after New Year.
export async function checkMalaysiaEntry(browser,origin,staticPage) {
  await staticPage.goto(origin+detail);
  await checkContent(staticPage);
  await staticPage.goto(origin+'/visas/');
  assert.match(await read(staticPage.locator(card)),rule);
  assert.match(await read(staticPage.locator(card)),waiver);
  for(const [width,height,timezoneId] of [[320,568,'Asia/Kolkata'],[390,844,'Asia/Kuala_Lumpur'],[1440,900,'America/New_York']]){
    const ctx=await browser.newContext({timezoneId,viewport:{width,height},serviceWorkers:'block'});
    const unexpected=[];
    try{
      await ctx.route('**/*',r=>{
        const req=r.request();
        if(req.method()==='GET' && req.url().startsWith(origin+'/'))return r.continue();
        if(req.method()!=='GET'||/wa\.me|whatsapp|analytics|facebook|googletagmanager/.test(req.url()))unexpected.push(req.resourceType());
        return r.abort();
      });
      const p=await ctx.newPage();
      p.on('pageerror',e=>unexpected.push(e.message));
      const saves=await mockEnquiryDelivery(p);
      await p.clock.install({time:new Date(cutoff-3600000)});
      const open=async path=>{
        await p.goto(origin+path);
        await p.locator('[data-currency-select]:enabled').first().waitFor();
        assert(await p.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1));
      };
      await open('/visas/');
      await p.locator('[data-currency-select]').first().selectOption('USD');
      const tile=p.locator(card);
      assert.match(await read(tile),waiver);
      assert.match(await read(tile),/Starting from USD 52\.46/);
      await p.locator('#visaSearch').fill('Malaysia');
      await p.locator('#visaSearch').press('Escape');
      await tile.locator('button.btn').click();
      assert.match(await read(p.locator('#visaEnqContext')),rule);
      await p.locator('#visaEnquiryModal .modal-close').click();
      await p.locator('#visaSearch').fill('Singapore');
      await p.locator('#visaSearch').press('Escape');
      await p.locator('.visa-card:has(a[href="/visas/singapore/"]) button.btn').click();
      assert.doesNotMatch(await read(p.locator('#visaEnqContext')),/Malaysia|January 2027/);
      assert(await p.locator('#visaEnqTypeRow').isVisible());
      await p.locator('#visaEnquiryModal .modal-close').click();
      await p.locator('#visaSearch').fill('Malaysia');
      await p.locator('#visaSearch').press('Escape');
      await tile.locator('.vc-link').click();
      await p.waitForURL(origin+detail);
      await p.locator('[data-currency-select]:enabled').first().waitFor();
      await checkContent(p);
      await p.locator('[data-currency-select]').first().selectOption('INR');
      const price=p.locator('#visaBookingBox .bb-price [data-usd-cents="5246"]');
      assert.match(await read(price),/^INR /);
      await p.locator('#visaDetailHeading .detail-enquiry-actions button').click();
      const modal=p.locator('#visaEnqContext');
      assert.match(await read(modal),waiver);
      assert.equal(await p.locator('#visaEnqSlug').inputValue(),'malaysia');
      assert.match(await p.locator('#visaEnqCountry').innerText(),/Malaysia.*Social visit eVisa where required/);
      assert(await p.locator('#visaEnqNationality').evaluate(x=>{
        const rect=x.getBoundingClientRect(),dialog=x.closest('[role=dialog]').getBoundingClientRect();
        return x===document.activeElement && rect.bottom<=dialog.bottom+1;
      }),'Visible focused nationality field');
      await p.locator('#visaEnqNationality').selectOption('IN');
      await p.clock.pauseAt(new Date(cutoff-1));
      assert.match(await read(modal),waiver);
      await p.clock.fastForward(1);
      for(const node of [modal,p.locator('#visaDetailHeading .status-banner'),p.locator('#visaBookingBox')]){
        assert.match(await read(node),rule);
        assert.doesNotMatch(await read(node),waiver);
      }
      assert.equal(await p.locator('#visaEnqNationality').inputValue(),'IN');
      if(width===320){
        await p.locator('#visaEnquiryModal .modal-close').click();
        await p.setViewportSize({width,height:410});
        await p.locator('#visaDetailHeading .detail-enquiry-actions button').click();
        assert.equal(await p.locator('#visaEnquiryTitle:focus').count(),1);
        await p.keyboard.press('Tab');
        assert(await p.locator('#visaEnqNationality:focus').evaluate(x=>x.getBoundingClientRect().bottom<=x.closest('[role=dialog]').getBoundingClientRect().bottom+1));
        await p.setViewportSize({width,height});
      }
      assert.match(await read(price),/^INR /);
      assert.equal(saves.length,0);
      await p.clock.resume();
      await p.locator('#visaEnquiryModal .modal-close').click();
      await open('/visas/');
      assert.match(await read(tile),rule);
      assert.doesNotMatch(await read(tile),waiver);
      await open(detail);
      await p.locator('[data-currency-select]').first().selectOption('USD');
      await checkContent(p);
      assert.equal(await p.locator('[data-malaysia-waiver]').count(),0);
      assert.equal(saves.length,0);
      assert.deepEqual(unexpected,[]);
      console.log('PASS Malaysia',width,timezoneId,'pre/post Malaysia midnight, guidance, markup, price, context and isolation');
    }finally{await ctx.close();}
  }
}
