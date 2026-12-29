// Exercises the published build through the shared pagination fixture. Only loopback GETs are allowed.
import assert from 'node:assert/strict';
const dubai='/holidays/dubai/', tours='/activities/dubai/', visas='/visas/';
const uae=visas+'united-arab-emirates/', uk=visas+'united-kingdom/';
const city=dubai+'dubai-city-safari-value/', evening=tours+'evening-desert-safari/';
const yas='/activities/abu-dhabi/yas-island-theme-parks-pass/';
const ferrari='/activities/abu-dhabi/ferrari-world-abu-dhabi/', burj=tours+'burj-khalifa-top/';
const stays=['dubai-city-safari-value','dubai-easter-short-break','dubai-jain-comfort'].map(slug=>dubai+slug+'/');
const probes=[
  ['evening desert safari',evening],['desert safari',/desert-safari/],['dubai safari',evening],
  ['dessert safari',null],['safari with dinner',/desert-safari/],['safari without dune bashing',null],
  ['dubai 4 nights',stays],['4 nights dubai',stays],['dubai 5 days',stays],['5 days Dubai visa included',null],
  ['dubai from mumbai',city+'?offer=mumbai'],['Dubai City and Safari',city],
  ['dubai family holiday',dubai+'dubai-family-discovery-waterpark/'],['Ferrari World',ferrari],
  ['ferrari world with transfers',ferrari],['yas island',yas],['yas island 2 parks',yas],['Yas 2 parks',yas],
  ['burj khalifa',burj],['burj khalifa sunset',burj],['at the top',burj],['sky views','/attractions/dubai/sky-views/'],
  ['abu dhabi day tour','/activities/abu-dhabi/full-day-abu-dhabi-city-tour/'],['dubai visa',uae],
  ['uae visa for indians',uae],['UAE visa',uae],['30 day dubai visa',uae],['visa on arrival',uae],
  ['visa',/^\/visas\/[^/]+\/$/],['Dubai holiday packages',dubai],['dubai activities',tours],
  ['airport pickup',/airport-transfer/],['hot air balloon',tours+'hot-air-balloon-dubai/'],
  ['atlantis balloon',tours+'the-dubai-balloon-at-atlantis/']
];
const extra=[
  ['UK visit visa from Dubai',uk],['Dubai visa from UK',uae],['Dubai hotel to SHJ airport',null],
  ['AUH hotel to airport','/activities/abu-dhabi/abu-dhabi-airport-transfer/'],
  ['Dubai 4 nights visa included',null],['dubia four nights',stays],['4N / 5D Dubai',stays],['Dubai 5D4N',stays],
  ['Dubai 4N / 7D',null],['30-day U.A.E. visa',uae],['DXB to Abu Dhabi hotel',tours+'dubai-abu-dhabi-airport-transfer/'],
  ['Abu Dhabi hotel to DXB',tours+'dubai-abu-dhabi-airport-transfer/'],['unknown destination visa',null],
  ['Burj Kalifa',burj],['dubai four nights without flights',city],['Dubai two parks on Neptune',null],
  ['DWC airport to Dubai hotel',tours+'al-maktoum-dwc-airport-transfer/'],['UAE visa for Indian passport holders',uae],
  ['Sharjah airport to Dubai hotel',null],['visa from Dubai to UK',uk],['Dubai safari park',null],
  ['UK visa from UAE',uk],['Ireland visa',visas+'ireland/'],['Abu Dabi day tour','/activities/abu-dhabi/full-day-abu-dhabi-city-tour/']
];
async function visit(page,origin,path){
  await page.goto(origin+path,{waitUntil:'domcontentloaded'});
  await page.locator('[data-currency-select]:enabled').waitFor();
  const decline=page.locator('#analyticsChoice').getByRole('button',{name:'Decline',exact:true});
  if(await decline.isVisible()) await decline.click();
}
async function checkSearchEntry(page,origin,width){
  await page.goto(origin+'/',{waitUntil:'domcontentloaded'});
  await page.locator('[data-currency-select]:enabled').waitFor();
  await page.locator('#analyticsChoice').waitFor();
  const header=page.getByRole('button',{name:'Search Raahhi Tours',exact:true});
  const centerVisible=el=>{
    const r=el.getBoundingClientRect();
    return el.contains(document.elementFromPoint(r.left+r.width/2,r.top+r.height/2));
  };
  assert(await header.evaluate(centerVisible));
  const home=page.locator('#homeSearch');
  if(width===390){
    for(const [w,h] of [[320,568],[320,640],[360,640],[375,667],[390,844]]){
      await page.setViewportSize({width:w,height:h});
      await page.evaluate(()=>document.fonts.ready);
      const hit=await header.boundingBox();
      assert(hit.width>=44 && hit.height>=44 && await header.evaluate(centerVisible),'Mobile header search at '+w);
      assert(await home.evaluate(centerVisible),'Home search reachable before consent at '+w);
      assert(await home.evaluate(el=>el.getBoundingClientRect().bottom<=document.getElementById('analyticsChoice').getBoundingClientRect().top),'Search clear of privacy choices at '+w);
    }
    await home.tap();
  }else{
    assert.match(await header.innerText(),/Search Raahhi Tours/);
    await header.press('Enter');
  }
  const input=page.getByRole('searchbox',{name:'Search visas, activities and holidays'});
  assert(await input.evaluate(el=>el===document.activeElement));
  await input.press('Shift+Tab');
  assert(await page.getByRole('button',{name:'Close search'}).evaluate(el=>el===document.activeElement));
  await page.keyboard.press('Escape');
  assert(await (width===390?home:header).evaluate(el=>el===document.activeElement));
  assert(await page.locator('#analyticsChoice').isVisible(),'Opening search leaves the privacy choice untouched');
  await page.setViewportSize({width,height:900});
}
async function checkQueries(page,width){
  const trigger=page.locator(width===390?'#homeSearch':'.header-actions .search-trigger');
  await trigger.click();
  const input=page.locator('#globalSearch');
  assert(await input.evaluate(el=>el===document.activeElement));
  assert.equal(await page.locator('.gs-suggest button').count(),4);
  for(const [query,expected] of [...probes,...extra]){
    await input.fill(query);
    await page.waitForFunction(()=>document.getElementById('globalSearchStatus').textContent!=='Searching…');
    const read=await page.evaluate(()=>{
      const results=document.getElementById('globalSearchResults');
      const links=[...results.querySelectorAll('.gs-item')];
      return {urls:links.map(a=>a.getAttribute('href')),first:links[0]?.textContent || '',text:results.textContent,
        price:!!links[0]?.querySelector('[data-usd-cents]'),status:document.getElementById('globalSearchStatus').textContent,
        total:[...results.querySelectorAll('.gs-heading span')].reduce((n,x)=>n+Number(x.textContent),0)};
    });
    const {urls,total,first,price,text,status}=read;
    if(expected===null){
      assert.equal(urls.length,0,query);
      assert.match(status,/No results/,query);
      if(query.includes('dune')) assert.match(text,/suitability/i);
      if(query.includes('SHJ') || query.includes('Sharjah')) assert.match(text,/airport code/i);
      if(query.includes('visa included')) assert.match(text,/written quote/i);
    }else{
      if(Array.isArray(expected)) assert.deepEqual([...urls].sort(),[...expected].sort(),query);
      else if(expected instanceof RegExp) assert.match(urls[0]||'',expected,query);
      else assert.equal(urls[0],expected,query);
      assert.equal(parseInt(status,10),total,query);
      assert(total>=urls.length && urls.length>0,query);
    }
    if([uae,uk].includes(expected)) assert.deepEqual(urls,[expected],query);
    if(query==='visa') assert.equal(total,40);
    if(query==='visa on arrival') assert.match(first,/passport.*not guaranteed/i);
    if(query==='AUH hotel to airport') assert.match(first,/pickup only.*hotel-to-airport quote/i);
    if(query==='dubai from mumbai') assert.match(first,/eligible.*flight.*excluded/i);
    if(/on arrival|hotel to|with transfers|sunset|2 parks|from mumbai|30.day/i.test(query)) assert(!price,query);
    if(query==='dessert safari'){
      await page.getByRole('button',{name:'desert safari',exact:true}).click();
      assert.equal(await input.inputValue(),'desert safari');
      assert(await page.locator('.gs-item').count()>0);
    }
    if(process.env.RAAHHI_DISCOVERY_LOG) console.log('Query',JSON.stringify([width,query,total,urls[0]||'']));
  }
  await input.press('Escape');
  assert(await trigger.evaluate(el=>el===document.activeElement),'Close returns focus to search opener');
}
async function directoryState(page,kind){
  return page.evaluate(kind=>{
    const value=id=>document.getElementById(id)?.value || '';
    const links=selector=>[...document.querySelectorAll(selector)].map(a=>a.getAttribute('href'));
    return {
      query:value(kind+'Search'),filters:['tourCategoryFilter','tourAvailFilter','tourDurFilter'].map(value),
      options:[...document.querySelectorAll('.tour-select option')].map(o=>[o.textContent,o.disabled]),
      count:document.getElementById(kind+'ResultsCount')?.textContent,
      shown:document.getElementById(kind+'LoadMoreCount').textContent,more:!document.getElementById(kind+'LoadMore').hidden,
      cards:links('#'+kind+'Grid article h3 a'),pager:links('#tourPageLinks a')
    };
  },kind);
}
async function back(page,url,selector){
  await page.evaluate(()=>{ setTimeout(()=>history.back(),0); });
  await page.waitForURL(url,{waitUntil:'commit'});
  await page.waitForFunction(s=>document.activeElement?.matches(s),selector,{timeout:15000});
  assert.equal(page.url(),url);
}
async function roundTrip(page,origin,path,kind,open,expectedCount){
  const before=await directoryState(page,kind);
  assert.equal(before.cards.length,expectedCount);
  const heading='#'+kind+'Grid article h3 a';
  const suggestion=kind==='visa' && open==='suggestion';
  const index=open==='last'?before.cards.length-1:0;
  if(suggestion){
    await page.locator('#visaSearch').press('ArrowDown');
    await page.locator('#visaSearch').press('Enter');
  }else await page.locator(heading).nth(index).click();
  await page.waitForURL(origin+before.cards[index],{waitUntil:'domcontentloaded'});
  await back(page,origin+path,suggestion?'#visaSearch':heading);
  if(!suggestion) assert.equal(await page.evaluate(()=>document.activeElement.getAttribute('href')),before.cards[index]);
  assert.deepEqual(await directoryState(page,kind),before,kind+' field, filters, results, count and pager after Back');
  if(process.env.RAAHHI_DISCOVERY_LOG) console.log('Back',kind,expectedCount,await page.evaluate(()=>[window.innerWidth,window.returnedFromCache,document.activeElement.id||document.activeElement.getAttribute('href')]));
}

async function checkDirectories(page,origin,width){
  for(let run=0;run<2;run++){
    await visit(page,origin,tours);
    const category=page.locator('#tourCategoryFilter');
    await category.selectOption('Desert Safari');
    assert.match(await page.locator('#tourResultsCount').innerText(),/^6 activities/);
    assert.equal(await page.locator('#tourPageLinks a').count(),0);
    const duration=page.locator('#tourDurFilter');
    for(const [name,count] of [['Up to 2 hours',0],['More than 4 hours',2],['Full day',0]]){
      const option=duration.locator(`option[value="${name}"]`);
      assert.equal(await option.textContent(),`${name} (${count})`);
      assert.equal(await option.isDisabled(),count===0);
    }
    await roundTrip(page,origin,tours,'tour','first',6);
    if(run===1){
      await duration.selectOption('More than 4 hours');
      await page.locator('#tourAvailFilter').selectOption('available');
      await page.locator('#tourSearch').fill('safari');
      await page.waitForFunction(()=>!document.getElementById('tourResultsCount').textContent.includes('Searching'));
      await roundTrip(page,origin,tours,'tour','first',2);
      await page.locator('#tourSearch').fill('no catalogue matches xyz');
      assert.equal(await page.locator('#tourGrid article').count(),0);
      assert.match(await page.locator('#tourResultsCount').textContent(),/^0 activities/);
      assert.equal(await page.locator('#tourPageLinks a').count(),0);
      await page.locator('.browse-results button').click();
      assert.equal(await category.inputValue(),'All');
      assert.equal(await duration.inputValue(),'');
      assert.equal(await page.locator('#tourAvailFilter').inputValue(),'');
      assert.equal(await page.locator('#tourGrid article').count(),24);
      assert(await page.locator('#tourPageLinks a').count()>0);
      await page.locator('#tourLoadMore button').click();
      assert.equal(await page.locator('#tourPageLinks a').count(),0);
      await roundTrip(page,origin,tours,'tour','last',48);
    }

    await visit(page,origin,dubai);
    const initialStays=(await directoryState(page,'pkg')).cards;
    assert.equal(initialStays.length,12);
    assert(initialStays.includes(city),'Keep the general Dubai City and Safari card on the first page');
    const pkg=page.locator('#pkgSearch');
    if(run===0){
      for(const q of ['4 nights','4N / 5D','5 days','5D4N','4 nights Dubai']){
        await pkg.fill(q);
        assert.deepEqual((await directoryState(page,'pkg')).cards.sort(),[...stays].sort(),q);
      }
      await pkg.fill('mumbai');
      assert.equal(await page.locator('#pkgResultsCount a').getAttribute('href'),city+'?offer=mumbai');
      assert.deepEqual((await directoryState(page,'pkg')).cards,[city],'The comparison card stays on general terms');
      await pkg.fill('without flights');
      assert.deepEqual((await directoryState(page,'pkg')).cards,[city]);
      await pkg.fill('visa included');
      assert.equal(await page.locator('#pkgGrid article').count(),0);
      assert.match(await page.locator('#pkgGrid').innerText(),/written quote/i);
    }
    await pkg.fill('family');
    assert.match(await page.locator('#pkgResultsCount').innerText(),/^2 matching/);
    await roundTrip(page,origin,dubai,'pkg','first',2);
    if(run===1){
      await pkg.fill('');
      assert.deepEqual((await directoryState(page,'pkg')).cards,initialStays);
      await page.locator('#pkgLoadMore button').click();
      assert.deepEqual((await directoryState(page,'pkg')).cards.slice(0,12),initialStays);
      await roundTrip(page,origin,dubai,'pkg','last',15);
    }

    await visit(page,origin,visas);
    const initialVisas=(await directoryState(page,'visa')).cards;
    assert.equal(initialVisas.length,16);
    const visa=page.locator('#visaSearch');
    if(run===0){
      for(const [q,url] of [['UAE',uae],['Dubai',uae],['Abu Dhabi',uae],['UK',uk],['USA',visas+'united-states/'],
        ['Schengen',visas+'schengen-area/'],['UK visit visa from Dubai',uk],['Dubai visa from UK',uae]]){
        await visa.fill(q);
        assert.deepEqual((await directoryState(page,'visa')).cards,[url],q);
        assert.equal(await page.locator('#visaSearchSuggestions a').getAttribute('href'),url);
        assert.match(await page.locator('#visaResultsCount').innerText(),/^1 matching/);
      }
      await visa.fill('unknown country xyz');
      assert.equal(await page.locator('#visaGrid article').count(),0);
      assert.equal(await visa.getAttribute('aria-expanded'),'false');
    }
    await visa.fill('united arab emirates');
    await roundTrip(page,origin,visas,'visa','suggestion',1);
    assert.equal(await visa.getAttribute('aria-expanded'),'false');
    if(run===1){
      await visa.fill('');
      assert.deepEqual((await directoryState(page,'visa')).cards,initialVisas);
      await page.locator('#visaLoadMore button').click();
      const expanded=await directoryState(page,'visa');
      assert.deepEqual(expanded.cards.slice(0,16),initialVisas);
      for(const next of [width===390?844:390,width]){
        await page.setViewportSize({width:next,height:900});
        await page.waitForFunction(w=>innerWidth===w,next);
        assert.deepEqual(await directoryState(page,'visa'),expanded,'Resizing preserves every loaded destination');
      }
      await roundTrip(page,origin,visas,'visa','last',width===390?20:32);
    }
  }
}
async function checkExpiry(page,origin){
  await visit(page,origin,'/');
  await page.locator('.header-actions .search-trigger').click();
  const input=page.locator('#globalSearch');
  await input.fill('Dubai from Mumbai');
  const match=page.locator('#globalSearchResults a.gs-item').first();
  await match.waitFor();
  assert.equal(await match.getAttribute('href'),city+'?offer=mumbai');
  await input.press('Enter');
  await page.waitForURL(origin+city+'?offer=mumbai',{waitUntil:'domcontentloaded'});
  await page.locator('.mumbai-price').first().waitFor();
  await page.evaluate(()=>sessionStorage.setItem('test-expired','yes'));
  await back(page,origin+'/','#globalSearchResults a.gs-item, #globalSearch');
  await match.waitFor();
  assert.equal(await input.inputValue(),'Dubai from Mumbai');
  assert.equal(await match.getAttribute('href'),city);
  assert.match(await match.innerText(),/General package only/);
  assert.equal(await page.locator('a[href$="?offer=mumbai"]').count(),0);
  assert(await input.evaluate(el=>el===document.activeElement),'Expired link returns focus to the query');
  await input.fill('Dubai 4 nights visa included');
  assert.equal(await page.locator('#globalSearchResults a.gs-item').count(),0);
}
async function checkPagination(page,origin){
  await visit(page,origin,tours);
  const next='#tourPageLinks a[rel="next"]';
  const slice=tours+'page/2/';
  await page.locator(next).click();
  await page.waitForURL(origin+slice);
  const link=page.locator('.catalogue-page-grid h3 a').first();
  const detail=await link.getAttribute('href');
  await link.click();
  await page.waitForURL(origin+detail);
  await back(page,origin+slice,'.catalogue-page-grid h3 a');
  assert.equal(await page.locator('.catalogue-page-grid article').count(),24);
  await back(page,origin+tours,next);
  const returned=await directoryState(page,'tour');
  assert.equal(returned.cards.length,24);
  assert(returned.pager.includes(slice));
  assert.equal(returned.query,'');
}
async function checkLazyRequests(page,origin){
  const route='**/assets/search.*.js';
  let release;
  const gate=new Promise(resolve=>{ release=resolve; });
  await page.route(route,async request=>{ await gate; await request.continue(); });
  await visit(page,origin,tours);
  const input=page.locator('#tourSearch');
  await input.fill('museum');
  await input.fill('safari');
  assert.equal(await page.locator('#tourGrid article').count(),0);
  await input.fill('');
  release();
  await page.waitForFunction(()=>window.RAAHHI_CATALOGUE.searchReady);
  assert.equal(await page.locator('#tourGrid article').count(),24);
  await page.unroute(route);
  await page.route(route,r=>r.abort(),{times:1});
  await visit(page,origin,tours);
  await input.fill('Dubai hotel to SHJ airport');
  await page.getByRole('button',{name:'Retry search'}).click();
  await page.waitForFunction(()=>window.RAAHHI_CATALOGUE.searchReady);
  assert.equal(await page.locator('#tourGrid article').count(),0);
  assert.equal(await page.locator('#tourPageLinks a').count(),0);
  assert.match(await page.locator('#tourGrid').innerText(),/airport code/);
}

export async function checkDiscovery(browser,origin){
  for(const width of [390,1440]){
    const page=await browser.newPage({viewport:{width,height:900},isMobile:width===390,hasTouch:width===390});
    const errors=[];
    page.setDefaultTimeout(20000);
    page.on('pageerror',e=>errors.push(e.message));
    await page.route('**/*',r=>r.request().method()==='GET' && r.request().url().startsWith(origin+'/') ? r.continue() : r.abort());
    await page.addInitScript(()=>{
      // Fixed times on either side of the existing cutoff, independent of the CI clock.
      Date.now=()=>Date.parse(sessionStorage.getItem('test-expired')?'2027-02-27T00:00:00+04:00':'2027-01-05T12:00:00+04:00');
      window.addEventListener('pageshow',e=>{window.returnedFromCache=e.persisted;});
    });
    try{
      await checkSearchEntry(page,origin,width);
      await visit(page,origin,'/');
      await checkQueries(page,width);
      await checkDirectories(page,origin,width);
      await checkPagination(page,origin);
      if(width===390) await checkLazyRequests(page,origin);
      await checkExpiry(page,origin);
      assert.deepEqual(errors,[]);
    }finally{await page.close();}
  }
  console.log(`PASS search at 390 and 1440px, ${probes.length} baseline + ${extra.length} extra queries each, directory counts, combined filters, expanded grids, history focus and offer expiry`);
}
