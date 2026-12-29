import assert from 'node:assert/strict';
import {mockEnquiryDelivery} from './enquiry-test-fixture.mjs';
import {readFile} from 'node:fs/promises';

const museum = 'museum-of-the-future';
const family = '/holidays/dubai/dubai-family-theme-park-week/';
const img = 'img-worlds-of-adventure';
const creek = 'dhow-cruise-creek';
const yas = 'yas-island-theme-parks-pass';
// IDs are part of the test, not a lookup by the common display name.
const passes = {
  'ferrari-world-abu-dhabi': ['Ferrari World', '4827-1581466-41865', '4827-1581466-41844'],
  'warner-bros-world': ['Warner Bros. World', '5184-1581475-41865'],
  'seaworld-abu-dhabi': ['SeaWorld', '508806-1581498-41865'],
  'yas-waterworld': ['Yas Waterworld', '111-1581486-41865'],
  [yas]: ['Yas Island Theme Parks', '508810-1572147-41865']
};
const quoteOnly = {
  [img]: ['4753-1574820-41865', /separate .*entry ticket/i],
  [creek]: ['86-1572022-41865', /requires a cruise ticket|Book with the dinner cruise/i],
  'olioli-childrens-play-museum': ['509140-1573798-41865', /accompanying adult ticket/i],
  'kidzania-dubai': [null, /child admission/i],
  'kidzania-abu-dhabi': [null, /child admission/i],
  'dubai-marina-yacht-party': ['509164-1573924-41865', /21/],
  'xline-dubai-marina': ['509144-1573781-41865', /age/i],
  'dubai-fountain-lake-ride': ['5176-1571869-41865', /[Bb]oardwalk/],
  'xclusive-dinner-cruise': ['508815-1574476-41865', /sunset/i],
  'dubai-airport-to-ras-al-khaimah-transfer': ['4874-1853-271864', /direction|starts in Ras/i],
  'expo-city-dubai': [null, /pavilions/i],
  'lotus-mega-yacht-dinner-cruise': [null, /resident discount/i]
};
const componentCaptions = {
  [img]: /Fast Track add-on.*Admission required separately/,
  [creek]: /Beverage add-on.*Cruise ticket required/,
  'olioli-childrens-play-museum': /Extra adult only.*Child and adult ticket required/,
  'kidzania-dubai': /Accompanying adult only.*Child ticket extra/,
  'kidzania-abu-dhabi': /Accompanying adult only.*Child ticket extra/,
  'dubai-marina-yacht-party': /Ladies pass only.*21.*ID required/,
  'xline-dubai-marina': /Under-16 ticket.*age eligibility/,
  'dubai-fountain-lake-ride': /Boardwalk access only.*Boat ride extra/,
  'xclusive-dinner-cruise': /Sunset sailing.*Dinner quoted separately/,
  'dubai-airport-to-ras-al-khaimah-transfer': /Ras Al Khaimah to Dubai Airport only/,
  'expo-city-dubai': /Expo pass.*Confirm pavilions and price/,
  'lotus-mega-yacht-dinner-cruise': /Dinner cruise.*Confirm package and price/
};
const featured = {
  'evening-desert-safari': /Quad biking costs extra/,
  'burj-khalifa-top': /entry level and time slot/,
  'dubai-city-tour': /Classical city tour with shared transfer/,
  'dhow-cruise-marina': /Lower deck.*No transfer/,
  'atlantis-aquaventure': /Waterpark day pass.*No transfer/
};
const scoped = {
  'ferrari-world-abu-dhabi': 'Ferrari World day pass only',
  'warner-bros-world': 'Warner Bros. World day pass only',
  'seaworld-abu-dhabi': 'SeaWorld day pass only',
  'yas-waterworld': 'Yas Waterworld day pass only',
  'dubai-parks-and-resorts-multi-park-pass': 'One park only',
  [yas]: 'Single park only',
  'hatta-wadi-hub-activities': 'One activity only',
  'al-ain-zoo': 'Zoo admission only',
  'deep-dive-dubai': 'Snorkelling only'
};
const expired = /Kids go free|Summer Kids|exclusive travel trade|Go Solo Travel Trade|UAE Residents Offer|child.*receives free admission|30 September 2026|31st August/i;
const closure = /main exhibitions (?:and visitor experiences )?(?:are )?(?:temporarily )?closed/i;
const graph = async p => JSON.parse(await p.locator('script[type="application/ld+json"]').textContent())['@graph'];
const text = async locator => (await locator.textContent()).replace(/\s+/g,' ').trim();
const noOffer = nodes => assert(!nodes.some(n=>n.offers || n['@type']==='Offer'), 'No unqualified offer in JSON-LD');

async function verifyGeneratedPages(registry,prices) {
  const sitemap = await readFile('dist/sitemap.xml','utf8');
  const robots = await readFile('dist/robots.txt','utf8');
  const urls = [...sitemap.matchAll(/<loc>([^<]+)<\/loc>/g)].map(m=>m[1]);
  assert.equal(registry.pages.length,287);
  assert.deepEqual(urls.sort(),registry.pages.map(p=>registry.origin+p.path).sort());
  assert.match(robots,/^Sitemap: https:\/\/raahhi\.com\/sitemap\.xml$/m);
  const titles = new Set(), descriptions = new Set(), seenCards = new Set();
  const cardRoutes = new Map(registry.pages.filter(p=>['activity','holiday','visa','addon'].includes(p.kind))
    .map(p=>[p.path,p.pageId.split(':')[1]]));
  let mapped=0;
  for (const {path, pageId, kind} of registry.pages) {
    const html = await readFile('dist'+path+'index.html','utf8');
    const url = registry.origin+path;
    assert.equal((html.match(/<h1\b/g)||[]).length,1,path);
    assert.equal((html.match(/rel="canonical"/g)||[]).length,1,path);
    assert(html.includes('rel="canonical" href="'+url+'"') && html.includes('property="og:url" content="'+url+'"'),path);
    assert.match(html,/name="robots" content="index,follow/,path);
    const title = html.match(/<title\b[^>]*>(.*?)<\/title>/s)?.[1];
    const description = html.match(/name="description" content="([^"]+)"/)?.[1];
    assert(title && description && !titles.has(title) && !descriptions.has(description),path+' unique metadata');
    titles.add(title);
    descriptions.add(description);
    const nodes = JSON.parse(html.match(/<script[^>]*type="application\/ld\+json"[^>]*>(.*?)<\/script>/s)[1])['@graph'];
    assert(nodes.some(n=>n.url===url),path+' page graph');
    const id = pageId.split(':')[1];
    if(["activity","holiday","visa","addon"].includes(kind)){
      mapped++;
      const price = prices[id];
      const withheld = kind==="visa" || id===museum || Object.hasOwn(quoteOnly,id) || !price.amount || price.reference;
      if(withheld) noOffer(nodes);
      else {
        const offer = nodes.find(n=>n.offers)?.offers;
        assert.equal(offer?.price,price.amount,path+' public offer');
        assert.equal(offer.priceCurrency,price.currency,path);
      }
    }
    if(id===museum) assert.match(description,closure);
    // Every cover uses the original numeric minimum. Component prices are
    // named on the cover even when the full product needs a separate quote.
    for(const [card] of html.matchAll(/<article class="(?:product|pkg|visa)-card\b[^>]*>.*?<\/article>/gs)){
      const key = [...card.matchAll(/href="(\/[^"]+)"/g)].map(m=>cardRoutes.get(m[1])).find(Boolean);
      assert(key,path+' card route');
      seenCards.add(key);
      const amounts = [...card.matchAll(/data-usd-cents="(\d+)"/g)].map(m=>Number(m[1]));
      if(key===museum || key==='aqua-fun-dubai' || !prices[key].amount){
        assert.deepEqual(amounts,[],key+' unavailable or operator-only');
        assert.doesNotMatch(card,/Starting from/);
        if(key===museum) assert.match(card,/class="pc-summary">Main exhibitions are closed for renewal\.<\/p>/);
        continue;
      }
      assert.deepEqual(amounts,[Math.round(prices[key].amount*100)],path+' '+key+' cover amount');
      assert.match(card,/class="price-label">Starting from <\/span>\s*<span class="price-amount"/,key);
      if(prices[key].reference || componentCaptions[key]) assert.match(card,/Reference only\./,key);
      if(componentCaptions[key]) assert.match(card,componentCaptions[key],key);
      if(featured[key]) assert.match(card,featured[key],key);
      if(scoped[key]) assert(card.includes(scoped[key]),key);
    }
  }
  assert.equal(mapped,235);
  for(const entry of registry.pages.filter(p=>['activity','holiday','addon'].includes(p.kind))){
    assert(seenCards.has(entry.pageId.split(':')[1]),entry.path+' cover');
  }
}

export async function checkCommercialScope(browser,base,registry,prices) {
  const published = JSON.parse(await readFile('source/published-urls.json','utf8'));
  const routes = Object.fromEntries(published.pages.filter(p=>p.kind==='activity').map(p=>[p.pageId.split(':')[1],p.path]));
  await verifyGeneratedPages(published,prices);
  assert.deepEqual(Object.keys(componentCaptions),Object.keys(quoteOnly));
  for(const [key,[source]] of Object.entries(quoteOnly)){
    if(!source) continue;
    const option = registry[key].options.find(o=>o.id==='rayna-'+source);
    assert.equal(option.price.amount,prices[key].amount,key+' component evidence');
  }
  for(const [width,js] of [[390,false],[390,true],[1440,true]]) {
    const p = await browser.newPage({viewport:{width,height:880},javaScriptEnabled:js,serviceWorkers:'block'});
    const errors = [], writes = [];
    p.on('pageerror',e=>errors.push(e.message));
    await p.route('**/*',r=>{
      const req = r.request();
      if(req.method()!=='GET') writes.push(req.method());
      return req.method()==='GET' && new URL(req.url()).origin===base ? r.continue() : r.abort();
    });
    // The mock intercepts only the test API. The previous route aborts
    // everything else outside the loopback server, including real writes.
    const submissions = js ? await mockEnquiryDelivery(p) : [];
    const main = p.locator('.page.active');
    const go = async path=>{
      await p.goto(base+path);
      if(js) {
        await p.waitForFunction(()=>document.querySelector('[data-currency-select]')?.disabled===false);
        const decline = p.locator('#analyticsChoice').getByRole('button',{name:'Decline'});
        if(await decline.isVisible()) await decline.click();
      }
      assert.equal(await p.locator('link[rel=canonical]').getAttribute('href'),published.origin+path);
      assert(await p.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1),path+' overflow at '+width);
    };
    const checkEnquiry = async (expected,reject,verifySave)=>{
      const trigger = main.locator(width<600?'.mobile-enquiry-bar button':'.detail-enquiry-actions button').first();
      await trigger.click();
      const preview = p.locator('#callbackContextDetails');
      await preview.waitFor({state:'visible'});
      const details = await text(preview);
      assert.match(details,expected);
      if(reject) assert.doesNotMatch(details,reject);
      if(verifySave){
        const before = submissions.length;
        await p.locator('#callbackName').fill('Local Fixture');
        await p.locator('#callbackPhone').fill('+12025550128');
        await p.locator('#callbackSubmit').click();
        await p.locator('#callbackDone').waitFor({state:'visible'});
        assert.equal(submissions.length,before+1);
        const saved = submissions.at(-1);
        assert.equal(saved.kind,'activity');
        assert.equal(saved.category,'Activities');
        assert.equal(saved.page,published.origin+new URL(p.url()).pathname);
        assert.equal(new Set(saved.details.map(([label])=>label)).size,saved.details.length,'Unique saved field labels');
        assert(!saved.details.some(([label])=>label==='Starting price'));
        if(reject) assert.doesNotMatch(JSON.stringify(saved.details),reject);
        verifySave(Object.fromEntries(saved.details));
      }
      await p.locator('#contactModal .modal-close').click();
    };
    const pricesFor = id=>main.locator('[data-selected-price-for="'+id+'"]');
    const picker = id=>main.locator('[data-product-option="'+id+'"]');
    const noPrice = async id=>{
      assert(await pricesFor(id).count()>=3,id+' facts, panel and mobile');
      assert.equal(await pricesFor(id).locator('[data-usd-cents]').count(),0,id);
      assert((await pricesFor(id).allTextContents()).every(t=>t.includes('Price confirmed on enquiry')),id);
      noOffer(await graph(p));
    };
    try {
      await go(routes[museum]);
      assert.match(await text(main.locator('.status-banner')), /Main exhibitions closed.*first quarter of 2027.*no exact date/i);
      assert.match(await text(main.locator('#tourDetailMain')), /Selected events.*services/i);
      assert.equal(await main.locator('[data-product-option],#tourEnqDate,#tourEnqGuests,[data-cancellation-for],#activity-options').count(),0);
      assert.equal(await main.locator('#tourBookingBox [data-usd-cents],.mobile-enquiry-bar [data-usd-cents]').count(),0);
      assert.doesNotMatch(await text(main.locator('#tourDetailMain')), /Kids go free|Timed entry slots|access to the museum exhibits|under-4s free|1,024|Seven floors/i);
      const nodes = await graph(p);
      noOffer(nodes);
      assert.match(nodes.find(n=>n['@type']==='TouristAttraction').description,closure);
      assert(!nodes.some(n=>n['@type']==='Service'));
      if(js) {
        await p.evaluate(id=>chooseProductOption(id,'rayna-5116-1570816-41865'),museum);
        assert.equal(await p.evaluate(id=>selectedProductOption(findProduct(id)),museum),null);
        await checkEnquiry(/Reopening information only/i,/Guests|Preferred date|Starting price|Selected option|cancellation/i,
          saved=>assert.match(saved.Request,/Reopening information only/));
      }
      await go(family);
      const day6 = (await graph(p)).find(n=>n['@type']==='TouristTrip').itinerary.itemListElement[5].name;
      assert.match(day6,/Day 6.*Aquaventure.*Museum of the Future main exhibitions are closed.*written quote/);
      assert.match(await text(main),/Aquaventure Waterpark.*Museum of the Future main exhibitions are closed/i);
      assert.doesNotMatch(await text(main),/confirm the Museum of the Future entry slot|Aquaventure and Museum of the Future/i);
      assert(await main.locator('a[href="'+routes[museum]+'"]').count());
      for(const path of ['/holidays/dubai/','/guides/dubai-landmarks/','/guides/dubai-first-visit-planning/','/activities/categories/landmarks/','/activities/dubai/','/activities/']){
        await go(path);
        assert.match(await text(main),closure,path);
        if(path==='/activities/dubai/') assert.doesNotMatch(await text(main),/Duration confirmed on enquiry\s*Museum of the Future/);
        if(path==='/holidays/dubai/') assert.match(await text(main.locator('tr').filter({has:p.locator('a[href="'+family+'"]')})),/Aquaventure.*main exhibitions are closed/i);
      }
      // The Dubai planner names the building inside a guide summary, not an admission offer.
      await go('/dubai/');
      assert.equal(await main.locator('a[href="'+routes[museum]+'"]').count(),0);
      assert.doesNotMatch(await text(main), /Museum of the Future (entry|ticket|admission)/i);
      if(js) {
        await go('/activities/dubai/');
        const notice = main.locator('#tourGrid .product-card').filter({has:p.locator('h3 a[href="'+routes[museum]+'"]')}).locator('.pc-summary');
        assert.match(await text(notice),closure);
        assert(await notice.evaluate(e=>e.scrollHeight<=e.clientHeight+1),'Museum closure fits on the cover');
        await p.locator('#tourSearch').fill('IMG Worlds');
        const tile = p.locator('#tourGrid .product-card').filter({has:p.locator('h3 a[href="'+routes[img]+'"]')});
        await p.waitForFunction(()=>window.RAAHHI_CATALOGUE.searchReady);
        await tile.scrollIntoViewIfNeeded();
        const price = tile.locator('.pc-price');
        assert.equal(await text(price.locator('.price-label')),'Starting from');
        assert.match(await text(price),componentCaptions[img]);
        const currency=p.locator('[data-currency-select]');
        await currency.selectOption('USD');
        assert.equal(await text(price.locator('.price-amount')),'USD 59.27');
        await currency.selectOption('INR');
        assert.match(await text(price.locator('.price-amount')),/^INR /);
        await tile.locator('h3 a').click();
        await p.waitForURL(base+routes[img]);
        await p.waitForFunction(()=>document.querySelector('[data-currency-select]')?.disabled===false);
        assert.equal(await currency.inputValue(),'INR');
        await noPrice(img);
        assert.match(await text(main.locator('.component-reference .price-amount')),/^INR /);
      }
      for(const [id,[option,qualification]] of Object.entries(quoteOnly)){
        await go(routes[id]);
        await noPrice(id);
        const reference = main.locator('.component-reference');
        assert.match(await text(reference),componentCaptions[id]);
        assert.match(await text(reference),/reference only/i);
        assert.equal(await reference.locator('[data-usd-cents]').getAttribute('data-usd-cents'),String(Math.round(prices[id].amount*100)));
        assert.equal(await main.locator('#tourBookingBox [data-usd-cents],.mobile-enquiry-bar [data-usd-cents]').count(),0);
        assert.match(await text(main.locator('#tourBookingBox .bb-price')),qualification);
        assert.doesNotMatch(await text(main.locator('#tourBookingBox')), expired);
        if(js && ['expo-city-dubai','lotus-mega-yacht-dinner-cruise','xline-dubai-marina'].includes(id)) {
          const retired = new Set(['1580476','1579020','1575787']);
          assert.deepEqual(await picker(id).locator('option').evaluateAll(os=>os.slice(1).map(o=>o.value)),
            registry[id].options.filter(o=>!retired.has(o.supplierOptionId)).map(o=>o.id));
          if(id==='expo-city-dubai'){
            await picker(id).selectOption({index:1});
            await noPrice(id);
            assert.doesNotMatch(await text(main.locator('[data-option-details-for]')),expired);
          }
        }
        if(!js || !option) continue;
        await picker(id).selectOption('rayna-'+option);
        await noPrice(id);
        assert.match(await text(main.locator('[data-option-details-for]')),qualification);
        if([img,creek].includes(id)) {
          await checkEnquiry(qualification,/USD 59\.27|USD 17\.06/,saved=>{
            assert.equal(saved['Option reference'],'rayna-'+option);
            assert.match(saved['Pricing basis'],qualification);
          });
          await p.locator('[data-currency-select]').selectOption('INR');
          await noPrice(id);
        }
        await picker(id).selectOption('');
        await noPrice(id);
      }
      for(const [id,scope] of Object.entries(scoped)){
        await go(routes[id]);
        const places = pricesFor(id);
        assert(await places.count()>=3 && (await places.allTextContents()).every(t=>t.includes(scope)),id);
        assert.equal(await places.locator('[data-usd-cents="'+Math.round(prices[id].amount*100)+'"]').count(),await places.count());
        const offer = (await graph(p)).find(n=>n.offers)?.offers;
        if(prices[id].reference) assert.equal(offer,undefined);
        else assert.equal(offer.description.startsWith(scope),true);
      }
      await go(routes['dubai-crocodile-park']);
      if(js) for(const option of registry['dubai-crocodile-park'].options){
        await picker('dubai-crocodile-park').selectOption(option.id);
        const selected = await text(main.locator('[data-option-details-for]'));
        assert.match(selected,/Entry Ticket for Crocodile Park/i);
        assert.doesNotMatch(selected,expired);
      }
      await go('/compare/dubai-dinner-cruises/');
      assert.match(await text(main.locator('tr[data-product-id="'+creek+'"]')),/Price confirmed on enquiry/);
      assert.doesNotMatch(await text(main.locator('tr[data-product-id="'+creek+'"]')),/17\.06/);
      for(const [id,[place,...variants]] of Object.entries(passes)){
        await go(routes[id]);
        const select = picker(id);
        const variantsOnPage = await select.locator('option').filter({hasText:'Yas Island 2 Parks Adventure Pass'}).evaluateAll(os=>os.map(o=>[o.value,o.textContent]));
        assert.deepEqual(variantsOnPage.map(([id])=>id).sort(),variants.map(v=>'rayna-'+v).sort());
        assert(variantsOnPage.every(([,label])=>label.includes(place+' listing')));
        assert.match(await text(main.locator('[data-option-details-for]')), /2 Parks Adventure Pass.*confirm cancellation, amendment and refund terms on enquiry/i);
        if(!js) continue;
        const policies = main.locator('[data-cancellation-for="'+id+'"]');
        const unverified = /confirm cancellation, amendment and refund terms on enquiry.*visit date and transfer choice/i;
        const wrong = /6 hours before|charge of 100%|avoid cancellation charges/i;
        for(const [value,label] of variantsOnPage){
          await select.selectOption(value);
          assert(label.includes(value.endsWith('41844')?'Private transfer':'Without transfer'));
          const details = await text(main.locator('[data-option-details-for="'+id+'"]'));
          assert(details.includes(label));
          assert.match(details,unverified);
          assert.doesNotMatch(details,wrong);
          assert.doesNotMatch(details,/Opens at 10|10:30 AM|within 06 days|Enjoy all the rides/i);
          assert.match(details,/first and last permitted visits/);
          assert(label.startsWith(value.endsWith('41844')?'Private transfer':'Without transfer'));
          assert.equal(await select.evaluate(el=>getComputedStyle(el).whiteSpace),'nowrap');
          const displayed = await policies.allTextContents();
          assert(displayed.length>=2 && displayed.every(t=>unverified.test(t) && !wrong.test(t)));
          assert.equal(await pricesFor(id).locator('[data-usd-cents]').count(),0);
          noOffer(await graph(p));
          await checkEnquiry(unverified,wrong,saved=>{
            assert.equal(saved['Option reference'],value);
            assert.equal(saved['Selected option'],label);
            assert.match(saved['Pricing basis'],unverified);
          });
          const rows = await p.evaluate(id=>Object.fromEntries(optionEnquiryRows(findProduct(id))),id);
          assert.equal(rows['Option reference'],value);
          assert.equal(rows['Selected option'],label);
          assert.match(rows['Cancellation terms'],unverified);
        }
        // A separate ticket from the same source retains its own exact recorded policy.
        const other = registry[id].options.find(o=>!variants.includes(o.id.slice('rayna-'.length)));
        await select.selectOption(other.id);
        assert((await policies.allTextContents()).every(t=>other.policy.paragraphs.every(paragraph=>t.includes(paragraph))));
        await select.selectOption('');
        assert((await policies.allTextContents()).every(t=>t.includes('Choose an option')));
      }
      if(js){
        assert.equal(submissions.length,9); // museum, two add-ons and six pass/transfer records
        await go('/visas/');
        const more = p.locator('#visaLoadMore button');
        for(let n=0;n<40 && await more.isVisible();n++) await more.click();
        const cover = await main.locator('.visa-card').evaluateAll(cards=>cards.map(card=>[
          card.querySelector('a.vc-link').pathname,
          card.querySelector('.vc-price .price-label')?.textContent.trim(),
          Number(card.querySelector('.vc-price [data-usd-cents]')?.dataset.usdCents)
        ]));
        assert.equal(new Set(cover.map(([route])=>route)).size,40);
        for(const [path, label, cents] of cover){
          const key = published.pages.find(page=>page.path===path).pageId.split(':')[1];
          assert.equal(label,'Starting from');
          assert.equal(cents,Math.round(prices[key].amount*100));
        }
      }
      assert.deepEqual(errors,[]);
      assert.deepEqual(writes,[]);
    } finally { await p.close(); }
  }
  console.log('PASS 287 URL and metadata checks, reopening-only museum and family day six, all priced covers marked Starting from, 12 component references separate from full quotes, 9 scoped prices, expired promotions and 5 Yas pass IDs / 6 transfer choices');
}
