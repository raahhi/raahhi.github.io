import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {extname} from 'node:path';
import {chromium} from 'playwright';

const path = '/holidays/dubai/dubai-city-safari-value/';
const origin = 'http://127.0.0.1:9871';
const pkg = 'dubai-city-safari-value';
const source = await readFile('source/raahhi-tours52.html','utf8');
const browser = await chromium.launch();
const errors = [];
const types = {'.js':'text/javascript','.css':'text/css','.woff2':'font/woff2','.webp':'image/webp','.svg':'image/svg+xml','.json':'application/json'};
const table = JSON.parse(source.match(/^const FX_RATES = (.*);$/m)[1]);

// A link click can commit the navigation before the new header is parsed.
// Check the actual visible and enabled control on this page and after reloads.
const waitForCurrency = page=>page.locator('[data-currency-select]:enabled').waitFor({state:'visible'});

async function fixture(viewport){
  const context = await browser.newContext({viewport});
  const page = await context.newPage();
  page.on('pageerror', err=>errors.push(err.message));
  await context.route('**/*', async route=>{
    const req = route.request(), url = new URL(req.url());
    if(req.method() !== 'GET' || url.origin !== origin) return route.abort();
    try {
      const body = await readFile('dist' + url.pathname + (url.pathname.endsWith('/') ? 'index.html' : ''));
      return route.fulfill({contentType:types[extname(url.pathname)] || 'text/html', body});
    } catch { return route.fulfill({status:404, body:''}); }
  });
  await page.goto(origin+path);
  const entry = page.locator('.mumbai-offer-link');
  assert((await entry.innerText()).includes('₹36,900 per person before taxes'));
  const top = await entry.boundingBox();
  assert(top && top.y + 65 < viewport.height,JSON.stringify(top));
  await page.getByRole('link',{name:'View Mumbai offer and enquire'}).click();
  assert.equal(new URL(page.url()).search,'?offer=mumbai');
  const select = page.locator('[data-currency-select]');
  await waitForCurrency(page);
  return {page,select,context};
}

async function checkAmounts(page, code, rows=table.rates){
  const data = await page.locator('[data-mumbai-estimate]').evaluateAll(nodes=>nodes.map(n=>[Number(n.dataset.mumbaiEstimate), n.textContent]));
  assert(data.length >= 9);
  for(const [inr,text] of data){
    assert([36900,73800].includes(inr));
    if(code === 'INR'){ assert.equal(text,''); continue; }
    const amount = inr / rows.INR * rows[code];
    const formatted = new Intl.NumberFormat('en',{style:'currency',currency:code,currencyDisplay:'code'}).format(amount);
    assert.equal(text.split(' (saved ')[0], 'Approx. ' + formatted);
  }
  for(const sel of ['.detail-heading .mumbai-price','.at-a-glance','#pkgBookingBox','.mobile-enquiry-summary']){
    const surface = page.locator('.page.active ' + sel).first();
    const copy = await surface.isVisible() ? await surface.innerText() : await surface.textContent();
    assert(copy.includes('₹36,900'),sel); assert(!copy.includes('423.00'),sel);
  }
}

try {
  for(const [width,height] of [[320,568],[390,844],[1280,900]]){
    const {page,select,context} = await fixture({width,height});
    assert.equal(await select.inputValue(),'AED');
    const codes = await select.locator('option').evaluateAll(nodes=>nodes.map(el=>el.value));
    assert.equal(codes.length,18);
    for(const code of codes){
      await select.selectOption(code);
      await checkAmounts(page,code);
      await page.reload(); await waitForCurrency(page);
      assert.equal(await select.inputValue(),code); await checkAmounts(page,code);
    }
    await select.selectOption('INR');
    const breakdown=/\b(?:GST(?:IN)?|TCS|tax collected at source|tourism dirham)\b|(?:2|5)\s*%|₹(?:738|1,476|37,638|75,276|79,039|77,490|1,549|3,690)(?![\d,])/i;
    const visibleDraft=await page.locator('.page.active').textContent();
    assert(!breakdown.test(visibleDraft));
    assert(!/27 Feb|3 March 2027|AED (?:40|300)\b|21 February/.test(visibleDraft));
    assert(visibleDraft.includes('Zain International Hotel or an equivalent hotel'));
    assert.equal(await page.locator('.mumbai-tax-example').count(),0);
    const hero=await page.locator('.detail-heading .mumbai-price').innerText();
    assert(hero.includes('Flexible travel dates') && hero.includes('local hotel levy is payable at the hotel'));
    assert(!/proposed price|dates are open|awaiting confirmation|Mumbai draft/i.test(visibleDraft));
    assert((await page.locator('#pkgDetailMain').innerText()).includes('any deposit for your dates before booking'));
    assert((await page.locator('#pkgDetailMain').textContent()).includes('Cancellation charges depend on the hotel, room rate and travel dates.'));
    assert(hero.includes('₹36,900 per person before taxes'));
    assert(hero.includes('₹73,800 for two adults before taxes, based on double sharing'));
    const expectedChat='https://raahhi-enquiries.asif-772.workers.dev/whatsapp/package/'+pkg;
    const chats=await page.locator('.page.active a.package-whatsapp').evaluateAll(links=>links.map(link=>link.href));
    assert(chats.length>=3 && chats.every(href=>href===expectedChat));
    const meta=await page.locator('meta[name="description"]').getAttribute('content');
    assert(meta.includes('₹36,900 per person before taxes') && !breakdown.test(meta));
    for(const selector of ['meta[property="og:description"]','meta[name="twitter:description"]']){
      assert.equal(await page.locator(selector).getAttribute('content'),meta);
    }
    assert(!breakdown.test(await page.locator('script[type="application/ld+json"]').first().textContent()));
    const refusal='The UAE authorities do not refund the visa application fee if the application is refused.';
    assert((await page.locator('.detail-heading .mumbai-price').innerText()).includes(refusal));
    assert((await page.locator('#pkgDetailMain [data-cancellation-for]').first().textContent()).includes('separate cancellation terms'));
    const excluded=await page.locator('#pkgDetailMain .incl-item.no').allTextContents();
    assert.deepEqual(excluded.map(v=>v.replace('✗','').trim()),['Flights','Anything not mentioned under inclusions.']);
    assert(!/(insurance|medical cover)/i.test(await page.locator('#pkgDetailMain').innerText()));
    await select.selectOption('KWD');
    const geometry = await page.evaluate(()=>{
      const a=document.querySelector('.detail-heading .mumbai-price'), bar=document.querySelector('.mobile-enquiry-bar');
      return {priceTop:a.getBoundingClientRect().top, viewport:innerHeight, overflows:document.documentElement.scrollWidth>innerWidth, overlaps:bar.offsetHeight>0 && bar.firstElementChild.getBoundingClientRect().right>bar.lastElementChild.getBoundingClientRect().left+1};
    });
    assert(geometry.priceTop + 55 < height && !geometry.overflows && !geometry.overlaps,JSON.stringify(geometry));
    assert.equal(await page.locator('link[rel="canonical"]').getAttribute('href'),'https://raahhi.com'+path);
    const graph = await page.locator('script[type="application/ld+json"]').first().textContent();
    assert(!/"@type"\s*:\s*"Offer"/.test(graph));
    await page.locator('.detail-heading button').filter({hasText:'Request a callback or email'}).click();
    await page.locator('#holidayEnquiryFields summary').click();
    await page.locator('#holidayHotelCategory').selectOption('4-star');
    const upgrade=await page.locator('#callbackContextDetails').innerText();
    assert.match(upgrade,/Separate quote/);
    assert(!upgrade.includes('₹36,900')&&!upgrade.includes('₹73,800'));
    assert.equal(await page.locator('#holidayHotel option').count(),1);
    await page.locator('#holidayHotelCategory').selectOption('as-listed');
    assert.equal(await page.locator('#holidayHotel').inputValue(),'');
    assert.equal(await page.locator('#holidayHotel').isVisible(),false,'No empty hotel selector for this offer');
    assert((await page.locator('#holidayEnquiryFields').textContent()).includes('needs a separate quote'));
    const quote=await page.locator('#callbackContextDetails').innerText();
    assert(!breakdown.test(quote) && ['₹36,900 per person before taxes','₹73,800 for two adults before taxes, based on double sharing'].every(item=>quote.includes(item)));
    assert.equal(await page.locator('#callbackContextDetails [data-mumbai-estimate]').count(),2);
    assert.equal(await page.locator('#holidayEnquiryFields [data-mumbai-estimate]').count(),0,'The form displays a single current price basis');
    await page.evaluate(()=>window.dispatchEvent(new StorageEvent('storage',{key:'raahhi.currency',newValue:'JPY'})));
    await checkAmounts(page,'JPY');
    // Simulate isolated supplier/display rate fixtures. The public USD records are never rewritten.
    const original = await page.evaluate(()=>JSON.parse(JSON.stringify(FX_RATES)));
    async function inject(rates, updatedAt){
      await page.evaluate(({rates,updatedAt})=>{FX_RATES.rates=rates;FX_RATES.updatedAt=updatedAt;updateCurrencyDisplays();},{rates,updatedAt});
    }
    const now = Math.floor(Date.now()/1000), changed={...original.rates,INR:81,JPY:153.17};
    await inject(changed,now-60); await checkAmounts(page,'JPY',changed);
    await inject(changed,now-73*3600);
    assert((await page.locator('[data-mumbai-estimate]').first().textContent()).includes('(saved '));
    await checkAmounts(page,'JPY',changed);
    for(const [rates,time] of [[{...changed,INR:0},now-1],[{...changed,JPY:null},now-1],[{...changed,INR:undefined},now-1],[changed,0],[changed,now+3600]]){
      await inject(rates,time);
      assert((await page.locator('[data-mumbai-estimate]').allTextContents()).every(x=>x==='JPY estimate unavailable'));
      await page.evaluate(()=>setDisplayCurrency('INR')); await checkAmounts(page,'INR');
      await page.evaluate(()=>setDisplayCurrency('JPY'));
    }
    await inject(original.rates,original.updatedAt);
    await page.goto(origin+path+'?offer=mumbai');
    await page.getByRole('link',{name:'View general package options'}).click();
    await select.selectOption('USD');
    assert.equal(await page.locator('[data-mumbai-estimate]').count(),1);
    assert((await page.locator('.mumbai-offer-link [data-mumbai-estimate]').innerText()).includes('Approx. USD'));
    assert((await page.locator('.at-a-glance').textContent()).includes('USD 423.00'),await page.locator('.at-a-glance').textContent());
    const options = page.locator('[data-product-option="'+pkg+'"]');
    assert(await options.locator('option').count()>1);
    await options.selectOption({index:1}); await options.selectOption('');
    assert((await page.locator('.at-a-glance').textContent()).includes('USD 423.00'),await page.locator('.at-a-glance').textContent());
    await page.goto(origin+'/holidays/dubai/'); await select.selectOption('USD');
    assert.equal(await page.locator('[data-mumbai-estimate]').count(),0);
    const linked = page.locator('tr').filter({has:page.locator('a[href="'+path+'"]')});
    assert((await linked.locator('[data-usd-cents="42300"]').textContent()) === 'USD 423.00',await linked.innerText());
    const cards = page.locator('.card, .pkg-card').filter({has:page.locator('a[href="'+path+'"]')});
    assert.equal((await cards.first().locator('.price-label').innerText()).trim(),'Starting from');
    assert.equal(await cards.first().locator('[data-usd-cents="42300"]').textContent(),'USD 423.00');
    console.log('PASS', width+'×'+height, '18 currencies, first load and reloads, hotel reset, callback, FX edge cases, public package and hub.');
    await page.clock.setFixedTime(new Date('2027-02-27T00:01:00+04:00'));
    await page.goto(origin+path+'?offer=mumbai');
    assert.equal(await page.locator('.mumbai-price').count(),0);
    assert.equal(await page.getByRole('link',{name:/view Mumbai offer and enquire/i}).count(),0);
    await context.close();
  }
  assert.deepEqual(errors,[]);
} finally { await browser.close(); }
