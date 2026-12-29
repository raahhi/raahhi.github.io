// Public enquiry acceptance. All requests end at local files or synthetic fixtures.
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {DatabaseSync} from 'node:sqlite';
import {mockEnquiryDelivery} from './enquiry-test-fixture.mjs';
import {openPackageChat} from '../workers/enquiries/package-chat.mjs';
import {handle as intake} from '../workers/enquiries/index.mjs';
import {findPackage} from '../workers/shared/package-chat.mjs';

const site='https://journey.test';
const trip='/holidays/dubai/dubai-city-safari-value/';
const variant=trip+'?offer=mumbai';
const other='/holidays/dubai/dubai-grand-stopover/';
const safari='/activities/dubai/evening-desert-safari/';
const visa='/visas/united-arab-emirates/';
const campaign='mumbai_city_safari_feb2027';
const tagged=variant+'&utm_source=google&utm_medium=cpc&utm_campaign='+campaign;
const start=new Date('2027-01-02T16:00:00+04:00');
const end=new Date('2027-02-27T00:00:00+04:00');
const widthPairs=[[320,568],[360,740],[375,812],[390,844],[412,915],[430,932],[768,1024],[1440,900]];
const worker='https://raahhi-enquiries.asif-772.workers.dev';
const prefix='/whatsapp/package/';
const callback='#pkgDetailHeading .detail-enquiry-actions button.btn';
const submit='#callbackSubmit';
const done='#callbackDone';
const name='Synthetic Review';
const phone='+12025550123';
const notes='Synthetic confidential note';
const text=locator=>locator.innerText().then(s=>s.replace(/\s+/g,' ').trim());

async function fixture(browser,width,height,handler){
  const ctx=await browser.newContext({viewport:{width,height},hasTouch:width<=900,
    locale:'en-US',timezoneId:'Asia/Kolkata',reducedMotion:'reduce',serviceWorkers:'block'});
  const p=await ctx.newPage(), chats=[], traffic=[], errors=[], tracking=[];
  p.setDefaultTimeout(15000);
  p.on('pageerror',e=>errors.push(e.message));
  await p.clock.setFixedTime(start);
  await p.addInitScript(()=>{
    window.copies=[];
    Object.defineProperty(navigator,'clipboard',{value:{writeText:async t=>window.copies.push(t)}});
  });
  await ctx.route('**/*',async route=>{
    const req=route.request(),url=new URL(req.url());
    if(url.origin===site && req.method()==='GET'){
      const file='dist'+url.pathname+(url.pathname.endsWith('/')?'index.html':'');
      return route.fulfill({path:file}).catch(()=>route.abort());
    }
    if(url.origin===worker && url.pathname.startsWith(prefix)){
      chats.push({method:req.method(),body:req.postData(),url:req.url()});
      return route.fulfill({status:204});
    }
    if(url.origin===worker && url.pathname==='/api/activity'){
      if(req.method()==='POST')traffic.push(req.postDataJSON());
      return route.fulfill({status:200,headers:{'Access-Control-Allow-Origin':'*','Access-Control-Allow-Headers':'Content-Type','Access-Control-Allow-Methods':'POST, OPTIONS'},json:{}});
    }
    if(req.method()!=='GET'||/^(?:wa\.me|api\.whatsapp\.com)$/.test(url.hostname)) errors.push('unexpected '+req.method()+' '+url.hostname);
    if(/google|facebook|doubleclick/i.test(url.hostname)) tracking.push(url.hostname);
    return route.abort();
  });
  const saves=await mockEnquiryDelivery(p,handler?{handler}:{});
  // Wait for the hydrated variant and its fonts before aiming the next tap.
  // A navigation event alone can precede layout of the incoming document.
  const ready=async path=>{
    await p.waitForURL(site+path);
    await p.locator('#analyticsChoice').waitFor({state:'attached'});
    await p.locator('[data-currency-select]:enabled').first().waitFor();
    await p.evaluate(()=>document.fonts.ready);
    assert.equal(p.url(),site+path);
    assert.equal(await p.locator('link[rel=canonical]').getAttribute('href'),'https://raahhi.com'+path.split('?')[0]);
    assert(await p.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1),'overflow '+width+' '+path);
  };
  const open=async path=>{await p.goto(site+path);await ready(path);};
  const choice=label=>p.locator('#analyticsChoice').getByRole('button',{name:label,exact:true}).click();
  const counts=type=>traffic.flatMap(batch=>batch.events).filter(e=>e.type===type).length;
  const flush=async()=>{
    // A pagehide flushes the existing event queue. It never visits an external URL.
    const post=p.waitForRequest(req=>req.url()===worker+'/api/activity' && req.method()==='POST');
    await p.evaluate(()=>window.dispatchEvent(new PageTransitionEvent('pagehide')));
    await (await post).response();
  };
  return {p,open,ready,choice,counts,flush,chats,saves,traffic,tracking,async close(){
    await ctx.close();assert.deepEqual(errors,[]);
    for(const value of [name,phone,notes,'2027-02-15','utm_campaign',campaign,'@example.test']) assert(!JSON.stringify(traffic).includes(value));
  }};
}

function intersections(){
  const box=s=>document.querySelector(s)?.getBoundingClientRect();
  const panel=box('#analyticsChoice'), sticky=box('.page.active .mobile-enquiry-bar');
  const area=(a,b)=>b ? Math.max(0,Math.min(a.right,b.right)-Math.max(a.left,b.left))*
    Math.max(0,Math.min(a.bottom,b.bottom)-Math.max(a.top,b.top)):0;
  const actions=[...document.querySelectorAll('.page.active :is(.mumbai-offer-link a,.detail-heading .detail-enquiry-actions .btn,.mobile-enquiry-bar .btn,.home-shortcuts a,#homeSearch,.preference-jump,.detail-sidebar select,.detail-sidebar input,.detail-sidebar .btn,.mumbai-price)')];
  return {coords:[panel.top,panel.bottom,sticky?.top],choice:panel.width>0 && panel.top>=0 && panel.top<innerHeight,blocked:actions.filter(a=>area(panel,a.getBoundingClientRect())>0).map(a=>a.className),sticky:area(panel,sticky)};
}

// A first visit may be interrupted by a rotation or by resizing a window.
// A visible button also has to be above the sticky controls and hit-testable.
async function checkChoiceFocus(browser,width,height){
  const f=await fixture(browser,width,height),{p,open}=f;
  try{
    await open(variant);
    const panel=p.locator('#analyticsChoice');
    await panel.getByRole('link',{name:'Privacy settings'}).press('Enter');
    await p.keyboard.press('Space');
    await p.setViewportSize(width===1440?{width:390,height:844}:{width:height,height:width});
    const focusClear=async selector=>{
      await p.waitForFunction(s=>{
        const el=document.querySelector('#analyticsChoice '+s);
        if(!el || el!==document.activeElement)return false;
        const r=el.getBoundingClientRect(),bar=document.querySelector('.page.active .mobile-enquiry-bar').getBoundingClientRect();
        return r.top>=document.getElementById('site-header').getBoundingClientRect().bottom &&
          r.bottom<=(bar.height?bar.top:innerHeight) && document.elementFromPoint(r.x+r.width/2,r.y+r.height/2)===el;
      },selector,{timeout:4000});
    };
    await focusClear('[name=analytics]');
    assert(await panel.locator('[name=analytics]').isChecked());
    await p.keyboard.press('Space');
    for(const target of ['[name=ads]','[name=googleAds]','a[href="/privacy/"]','[data-save]']){
      await p.keyboard.press('Tab');await focusClear(target);
    }
    await p.keyboard.press('Enter');
    assert(!await panel.isVisible());
    await p.setViewportSize({width,height});
    await open(variant);
    assert(!await panel.isVisible());
    assert.equal(f.saves.length+f.chats.length+f.traffic.length+f.tracking.length,0);
    console.log('PASS keyboard-accessible privacy controls after resize from',width,height);
  }finally{await f.close();}
}

async function checkLayout(browser,width,height){
  const f=await fixture(browser,width,height),{p,open,choice}=f;
  try{
    for(const path of ['/',trip,variant,safari]){
      await open(path);
      const layout=await p.evaluate(intersections);
      assert(layout.choice,'Privacy prompt visible on first load '+path+' '+width);
      assert.deepEqual(layout.blocked,[],path+' '+width);
      assert.equal(layout.sticky,0,'Sticky and privacy panel clear '+path+' '+width+' '+JSON.stringify(layout.coords));
      if(path===trip || path===variant){
        const heading=p.locator('#pkgDetailHeading');
        const scope=path===trip?'General package':'Mumbai departure';
        for(const selector of ['#pkgDetailHeading .detail-enquiry-actions','#pkgBookingBox .detail-enquiry-actions','.page.active .mobile-enquiry-bar']){
          const region=p.locator(selector);
          assert((await region.textContent()).includes(scope));
          if(path===variant)assert.match(await region.textContent(),/through 26 Feb(?:ruary)? 2027/);
          const link=region.locator('.package-whatsapp');
          if(await link.isVisible())await link.click({trial:true});
        }
        const alt=heading.locator(path===trip?'.mumbai-offer-link a':'.package-switch');
        assert.equal(await alt.getAttribute('href'),path===trip?variant:trip);
        assert.match(await text(heading.locator('.package-cutoff')),/26 February 2027 \(Dubai time\)/);
        await alt.click({trial:true});
        for(const btn of [heading.locator('.detail-enquiry-actions button.btn'),p.locator('#analyticsChoice [data-none]')])await btn.click({trial:true});
      }
    }
    if(width===320){
      await open(variant);
      await p.locator(callback).click();
      assert(await p.locator('#contactModal .modal-box').evaluate(dialog=>{
        const field=document.activeElement,r=field.getBoundingClientRect(),box=dialog.getBoundingClientRect();
        return dialog.contains(field) && r.top>=box.top && r.bottom<=box.bottom;
      }),'The initial focus must be visible on a short screen');
      await p.keyboard.press('Escape');
      assert(await p.locator(callback).evaluate(el=>document.activeElement===el));
    }
    assert.deepEqual(f.tracking,[]);assert.equal(f.traffic.length,0);
    for(const path of [safari,trip,variant,other]){
      await open(path);
      const selector=path===variant?'#pkgEnqMonth':'[data-product-option]';
      const input=p.locator('.page.active '+selector);
      const target=await input.getAttribute('id');
      const y=(await input.boundingBox()).y;
      assert(y<=(path===variant?3600:2400),'First picker distance '+width+' '+path+' '+y);
      for(const s of ['.preference-jump','.detail-section-nav a[href="#'+target+'"]']){
        const jump=p.locator('.page.active '+s);
        assert.equal(await jump.getAttribute('href'),'#'+target);
        if(width<=900&&s==='.preference-jump')await jump.tap();else await jump.press('Enter');
        await p.waitForFunction(id=>document.activeElement?.id===id,target);
        assert(await input.evaluate(el=>{
          const r=el.getBoundingClientRect(),bar=document.querySelector('.page.active .mobile-enquiry-bar').getBoundingClientRect();
          return r.top>=document.getElementById('site-header').getBoundingClientRect().bottom &&
            r.bottom<=(bar.height?bar.top:innerHeight) && document.elementFromPoint(r.x+r.width/2,r.y+r.height/2)===el;
        }),'Input clear of header and sticky actions '+width+' '+path);
        assert.equal(p.url(),site+path);
      }
      if(path===variant) await input.fill('2027-02');
      else {
        const first=await input.locator('option').nth(1).getAttribute('value');
        await input.press('ArrowDown');assert.equal(await input.inputValue(),first);
        await input.press('Home');assert.equal(await input.inputValue(),'');
        assert(await input.evaluate(el=>el.tabIndex===0));
      }
    }
    await open(trip);
    await p.locator('.mumbai-offer-link a').click();await f.ready(variant);
    await p.locator('.package-switch').click();await f.ready(trip);
    await choice('Decline'); await open(variant);
    assert(!await p.locator('#analyticsChoice').isVisible());
    assert.equal(f.saves.length+f.chats.length+f.traffic.length+f.tracking.length,0);
    console.log('PASS unobstructed choices, anchors, keyboard selection and reset',width,height);
  }finally{await f.close();}
}


// Execute the existing redirect handler locally. There must be no call to
// enquiry intake or message delivery, even for a paid, consented visit.
async function checkRedirect(chat,id,paid,selected=[]){
  const endpoint=worker+prefix+id;
  assert.equal(chat.url,endpoint);
  assert.equal(chat.method,paid?'POST':'GET');
  assert.deepEqual([...new URLSearchParams(chat.body||'')],paid?
    [['platform','Google'],['medium','cpc'],['campaign',campaign]]:[]);
  for(const country of ['IN','AE','GB']){
    const request=new Request(endpoint,{method:chat.method,headers:{Origin:site},body:paid?new URLSearchParams(chat.body):undefined});
    request.cf={country};
    const records=[];
    const DB={prepare(sql){assert(sql.includes('package_whatsapp_refs'));return {bind(...values){
      if(sql.includes('INSERT'))records.push(values);
      return this;
    }};},async batch(){}};
    const response=await openPackageChat(request,{DB},id,site);
    assert.equal(response.status,302);
    const draft=new URL(response.headers.get('location'));
    assert.equal(draft.origin,'https://wa.me');
    assert.equal(draft.pathname,country==='IN'?'/912066838876':'/97142087474');
    assert.equal(records.length,1);
    const [ref,pkg,source,route]=records[0];
    assert.match(ref,/^WA-[A-F0-9]{14}$/);
    assert.equal(pkg,id);
    assert.equal(source,paid?'Google Ads · Mumbai City & Safari':'Unknown');
    assert.equal(route,country==='IN'?'India':'UAE');
    const message=draft.searchParams.get('text');
    assert.equal(message,'Hello Raahhi Tours, I’d like to enquire about '+findPackage(id).title+'.\nWebsite reference: '+ref);
    for(const v of [...selected,'Mumbai departure',campaign,'utm_'])assert(!message.includes(v));
  }
}

async function checkDirect(browser,width){
  const f=await fixture(browser,width,900),{p,open,choice,chats}=f;
  try{
    for(const [path,mode] of [[trip,'general'],[variant,'mumbai'],[other,'hotel'],[tagged,'denied'],[tagged,'paid'],[tagged,'withdrawn'],[tagged,'expired']]){
      if(mode==='expired')await p.clock.setFixedTime(end);
      await open(path);
      if(mode==='denied')await choice('Decline');
      if(mode==='paid'||mode==='withdrawn'){
        await p.getByRole('button',{name:'Analytics preferences'}).click();
        await choice(mode==='paid'?'Allow':'Decline');
      }
      const active=['mumbai','denied','paid','withdrawn'].includes(mode);
      const id=path.split('/')[3];
      const selected=[];
      if(mode==='expired'){
        assert.match(await text(p.locator('#pkgDetailHeading')),/offer has ended/);
        assert.equal(await p.locator('.mumbai-price,.mumbai-offer-link').count(),0);
        assert.equal(await p.evaluate(()=>window.raahhiCampaign.get()),null);
      }
      if(mode==='hotel'){
        const picker=p.locator('#pkgBookingBox select[data-product-option]');
        const hotel=await picker.locator('option').nth(1).textContent();
        await picker.selectOption({index:1});
        await p.locator('#pkgEnqMonth').fill('2027-02');
        await p.locator('#pkgEnqTravellers').fill('4');
        selected.push(hotel,'February 2027','4 travellers');
      }
      const preview=p.locator('#pkgDetailHeading [data-trip-text]');
      const copy=await preview.textContent();
      if(mode!=='hotel')assert(copy.includes(active?'Mumbai departure':'General package'));
      assert.equal(copy,await p.locator('#pkgBookingBox [data-trip-text]').textContent());
      for(const value of selected)assert(copy.includes(value),value);
      assert(!copy.includes('2 travellers'));
      assert.equal(await p.evaluate(()=>window.copies.length),0);
      await p.locator('#pkgDetailHeading [data-copy-trip]').click();
      assert.deepEqual(await p.evaluate(()=>window.copies),[copy]);
      assert.equal(await p.locator('.page.active a.package-whatsapp').count(),3);
      for(const where of ['#pkgDetailHeading .detail-enquiry-actions','#pkgBookingBox','.page.active .mobile-enquiry-bar']){
        const link=p.locator(where+' .package-whatsapp');
        const target=await link.getAttribute('aria-describedby');
        assert.match(await p.locator('#'+target).textContent(),/package.*ref.*only/i);
        assert.equal(await link.getAttribute('href'),worker+prefix+id);
        if(!await link.isVisible()){assert(width>900 && where.includes('mobile'));continue;}
        const n=chats.length;
        await Promise.all([p.waitForRequest(r=>r.url()===worker+prefix+id),link.click()]);
        assert.equal(chats.length,n+1);
        await checkRedirect(chats[n],id,mode==='paid',selected);
      }
      assert.equal(f.saves.length,0);
      for(const t of ['save_started','enquiry_saved','form_start'])assert.equal(f.counts(t),0);
      assert.equal(await p.evaluate(()=>window.fbq?.queue?.filter(e=>e[2]==='Lead').length||0),0);
      if(mode==='paid')assert.equal(f.counts('package_whatsapp_click'),width>900?2:3);
      if(mode==='hotel'){
        await p.locator('#pkgEnqTravellers').fill('');
        await p.locator('#pkgEnqMonth').fill('');
        await p.locator('#pkgBookingBox select[data-product-option]').selectOption('');
        assert.equal(await preview.textContent(),'');
      }
    }
    console.log('PASS direct chat',width,chats.length,'taps × 3 simulated regions, offers, preferences, tags and expiry');
  }finally{await f.close();}
}


// Use the unchanged intake code and an isolated in-memory database. On
// the first attempt, lose the acknowledgement *after* the row was saved.
async function disposableIntake(){
  const db=new DatabaseSync(':memory:');
  db.exec(await readFile('workers/migrations/0001_enquiries.sql','utf8'));
  const DB={prepare(sql){
    const stmt=db.prepare(sql);
    let params=[];
    return {bind(...args){params=args;return this;},
      async first(){return stmt.get(...params)||null;},
      async run(){return {meta:{changes:Number(stmt.run(...params).changes)}};}};
  },async batch(queries){
    db.exec('BEGIN');
    try{
      const out=[];for(const q of queries)out.push(await q.run());
      db.exec('COMMIT');return out;
    }catch(error){db.exec('ROLLBACK');throw error;}
  }};
  const handler=body=>intake(new Request('https://fixture.test/api/enquiries',{
    method:'POST',headers:{Origin:'https://raahhi.com','CF-Connecting-IP':'192.0.2.22','Content-Type':'application/json'},body:JSON.stringify(body)
  }),{DB,TURNSTILE_SECRET:'fixture-only'},async()=>Response.json({success:true,hostname:'raahhi.com',action:'enquiry'}));
  return {db,handler};
}
async function enterCallback(p,number){
  await p.locator('#callbackName').fill(name);
  await p.locator('#callbackPhone').fill(number);
}
async function checkSaved(browser,width,path,number,india,consented){
  const {db,handler}=await disposableIntake();
  let attempts=0;
  const f=await fixture(browser,width,900,async body=>{
    const result=await handler(body);
    assert(result.ok);
    if(++attempts===1)return Response.json({saved:true,reference:'unverified'});
    return result;
  });
  const {p,open,choice,saves,counts}=f;
  const isOther=path===other, isMumbai=path===variant||path===tagged;
  try{
    await open(path);
    await choice(consented?'Allow':'Decline');
    let hotel;
    if(isOther){
      const picker=p.locator('#pkgBookingBox [data-product-option]');
      await picker.selectOption({index:1});hotel=await picker.locator(':checked').innerText();
      await p.locator('#pkgEnqMonth').fill('2027-02');await p.locator('#pkgEnqTravellers').fill('4');
    }
    await p.locator(callback).click();
    assert(await p.locator('#callbackName').evaluate(el=>el===document.activeElement));
    await p.keyboard.press('Tab');
    await p.keyboard.press('Shift+Tab');
    assert(!await p.locator('#holidayAdults').isVisible());
    assert.equal(await p.locator('#holidayTravellers').inputValue(),isOther?'4':'');
    assert.equal(await p.locator('#holidayAdults').inputValue(),'');
    assert.equal(await p.locator('#holidayRooms').inputValue(),'');
    assert.equal(saves.length,0);
    await p.locator('#callbackName').evaluate(el=>{el.value='Autofilled';el.dispatchEvent(new InputEvent('input',{bubbles:true}));el.value='';});
    await p.locator('#holidayEnquiryFields summary').click();
    await p.locator('#holidayFlexible').evaluate(el=>{el.click();el.click();});
    await p.locator('#holidayEnquiryFields summary').click();
    if(consented){
      await f.flush();
      assert.equal(counts('enquiry_open'),1);
      assert.equal(counts('form_start'),0,'Automatic focus, Tab, defaults and scripted edits do not count');
    }
    await enterCallback(p,number);
    await p.locator('#callbackOptional summary').click();
    await p.locator('#callbackNotes').fill(notes);
    await p.locator(submit).click();
    const failure=p.locator('#callbackForm .enquiry-save-state');
    await failure.getByText(/couldn’t confirm/).waitFor();
    assert(!await p.locator(done).isVisible());
    assert.equal(await p.locator('#contactModal [data-enquiry-actions]').count(),0);
    assert.equal(await p.locator('#callbackNotes').inputValue(),notes);
    assert.equal(new URL(await failure.locator('a').getAttribute('href')).searchParams.get('body'),null);
    const before=db.prepare('SELECT reference FROM enquiries').all();
    assert.equal(before.length,1);
    assert.equal(counts('enquiry_saved'),0);
    await p.locator(submit).click();
    await p.locator(done).waitFor({state:'visible'});
    const rows=db.prepare('SELECT reference,page,details FROM enquiries').all();
    assert.equal(rows.length,1);
    const [saved]=rows,detail=Object.fromEntries(JSON.parse(saved.details));
    assert.equal(saved.reference,before[0].reference);
    assert.equal(saved.page,'https://raahhi.com'+path.split('?')[0]);
    assert.equal(saves.length,2);assert.equal(saves[0].requestId,saves[1].requestId);
    assert.equal(detail['Notes / requirements'],notes);
    assert.equal(detail['Campaign campaign'],path===tagged&&consented?campaign:undefined);
    if(isOther){
      assert.equal(detail.Travellers,'4');assert.equal(detail['Travel month'],'February 2027');
      assert.equal(detail['Hotel preference'],hotel);
      assert.equal(detail['Selected option'],hotel);
    }else{
      assert.equal(detail.Travellers,undefined);
      assert.equal(detail.Request,isMumbai?'Mumbai departure':'General package');
      assert.equal(saved.details.includes('36,900'),isMumbai);
    }
    assert.equal(detail.Adults,undefined);
    assert.equal(detail.Rooms,undefined);
    assert.match(saved.reference,/^RH-\d{8}-[A-F0-9]{12}$/);
    const links=await p.locator('#callbackDone [data-enquiry-channel]').evaluateAll(arr=>arr.map(a=>{
      prepareEnquiryLink(a,'callbackSummary',a.dataset.enquiryChannel);
      return a.href;
    }));
    assert.equal(links.length,2);
    assert.equal(new URL(links[0]).pathname,india?'/912066838876':'/97142087474');
    for(const link of links){
      const decoded=decodeURIComponent(link);
      assert(decoded.includes(saved.reference));
      for(const v of [name,number,notes,'utm_',campaign,'2027-02','36,900',...(hotel?[hotel]:[])])assert(!decoded.includes(v));
    }
    assert.equal(f.chats.length,0);
    if(consented){
      // A successful save flushes immediately. Do not expect an extra request
      // if there is nothing left in the queue.
      if(!counts('enquiry_saved')) await p.waitForResponse(r=>r.url()===worker+'/api/activity' && counts('enquiry_saved')>0);
      assert.equal(counts('form_start'),1);
      assert.equal(counts('save_started'),2);assert.equal(counts('save_failed'),1);assert.equal(counts('enquiry_saved'),1);
    }else assert.deepEqual(f.traffic,[]);
    await p.locator('#contactModal .modal-close').click();
    await p.locator(callback).click();
    assert.equal(await p.locator('#contactModal [data-enquiry-actions]').count(),0);
    assert.equal(await p.locator('#callbackName').inputValue(),'');
    console.log('PASS saved request',width,isOther?'chosen hotel':detail.Request,india?'IN':'international',consented?'consented':'declined','one row after retry');
  }finally{db.close();await f.close();}
}


// A default selection is not an edit. The visa keyboard path and real
// date/guest controls also exercise the shared once-per-form event.
async function checkEdits(browser,width){
  const f=await fixture(browser,width,844),{p,open,choice,saves,counts}=f;
  const dialogs=[];
  p.on('dialog',async d=>{dialogs.push(d.type());await d.dismiss();});
  try{
    await open(other);await choice('Allow');
    await p.locator('#pkgBookingBox [data-product-option]').selectOption({index:1});
    await p.locator('#pkgEnqMonth').fill('2027-02');
    await p.locator(callback).click();
    await p.keyboard.press('Escape');
    assert.deepEqual(dialogs,[]);
    assert(!await p.locator('#contactModal').isVisible());
    await f.flush();
    assert.equal(counts('form_start'),0);
    await open(visa);
    const visaAction=p.locator('.page.active .detail-heading .detail-enquiry-actions button.btn').first();
    await visaAction.click();
    const nationality=p.locator('#visaEnqNationality');
    await nationality.waitFor();
    await nationality.focus();await p.keyboard.press('Tab');
    await f.flush();
    assert.equal(counts('form_start'),0);
    await nationality.press('ArrowDown');
    await nationality.press('ArrowDown');
    await p.keyboard.press('Escape');
    await p.waitForFunction(()=>document.querySelector('#visaEnquiryModal.open'));
    assert.deepEqual(dialogs,['confirm']);
    await f.flush();
    assert.equal(counts('form_start'),1);
    await open(safari);
    const picker=p.locator('.page.active [data-product-option]');
    await picker.press('ArrowDown');
    const first=await picker.inputValue();
    await p.locator('.page.active .detail-heading .detail-enquiry-actions button.btn').click();
    const edit=p.locator('#activityPreference');
    assert.equal(await edit.inputValue(),first);
    assert.equal(await p.locator('#activityGuests').inputValue(),'');
    await p.locator('#activityEnquiryFields summary').press('Enter');
    await edit.press('Home');
    assert.equal(await picker.inputValue(),'');
    await edit.press('ArrowDown');await edit.press('ArrowDown');
    const option=await edit.inputValue();
    assert(option && option!==first);
    assert.equal(await picker.inputValue(),option);
    await p.locator('#activityDate').fill('2027-02-15');
    await p.locator('#activityGuests').fill('0');
    await p.locator('#activityGuests').press('Tab');
    assert(await p.locator('#activityGuestsErr').isVisible());
    assert.equal(saves.length,0);
    await p.locator('#activityGuests').fill('3');
    await enterCallback(p,phone);
    assert.match(await text(p.locator('#callbackContextDetails')),/Guests: 3/);
    await p.locator(submit).click();
    await p.locator(done).waitFor({state:'visible'});
    assert.equal(saves.length,1);
    const details=Object.fromEntries(saves[0].details);
    assert.equal(details.Guests,'3');
    assert.equal(details['Option reference'],option);
    assert.match(details['Preferred date'],/February 15, 2027/);
    assert.equal(counts('form_start'),2);
    assert.equal(f.chats.length,0);
    console.log('PASS edit, clear, keyboard choice, validation and form_start',width);
  }finally{await f.close();}
}

// Keep a real form open across the commercial cutoff. No automatic
// substitution, lost edits or stale attribution on a general request.
async function checkExpiry(browser,width){
  const f=await fixture(browser,width,844),{p,open,choice,saves}=f;
  try{
    await open(tagged);await choice('Allow');
    const group=p.locator('#pkgEnqTravellers');
    await p.locator('#pkgEnqMonth').fill('2027-04');
    await group.fill('4');
    const bar=p.locator('.page.active .mobile-enquiry-summary');
    if(await bar.isVisible()){
      assert.match(await text(bar),/Separate group quote required/);
      assert(!/36,900/.test(await text(bar)));
    }
    await p.locator(callback).click();
    const preview=p.locator('#callbackContextDetails');
    assert.match(await text(preview),/Separate quote needed/);
    assert(!/36,900/.test(await preview.textContent()));
    await p.locator('#holidayEnquiryFields summary').click();
    const adults=p.locator('#holidayAdults'),total=p.locator('#holidayTravellers');
    await adults.fill('2');
    assert.equal(await total.inputValue(),'2');
    assert.match(await text(preview),/₹36,900/);
    await adults.clear();
    assert.equal(await total.inputValue(),'4');
    await p.locator('#holidayArrival').fill('2027-02-15');
    assert.equal(await p.locator('#holidayMonth').inputValue(),'2027-02');
    await p.locator('#holidayArrival').clear();
    assert.equal(await p.locator('#holidayMonth').inputValue(),'2027-04');
    await p.locator('#holidayFlexible').check();
    await enterCallback(p,phone);
    await p.clock.setFixedTime(end);
    await p.evaluate(()=>document.dispatchEvent(new Event('visibilitychange')));
    await p.locator('#acceptGeneral').waitFor();
    assert.equal(await p.locator('#pkgEnqTravellers').inputValue(),'4');
    assert.equal(await p.locator('#pkgEnqMonth').inputValue(),'2027-04');
    assert.equal(await p.locator('#callbackName').inputValue(),name);
    assert.equal(await p.locator('#callbackPhone').inputValue(),phone);
    assert.equal(await p.locator('.mumbai-price,.mumbai-offer-link,[data-mumbai-estimate]').count(),0);
    assert.match(await text(preview),/General package/);
    assert.equal(await p.evaluate(()=>window.raahhiCampaign.get()),null);
    await p.locator(submit).click();
    assert.equal(saves.length,0);
    assert(await p.locator('#acceptGeneral').evaluate(el=>document.activeElement===el));
    await p.locator('#acceptGeneral').check();
    await p.locator(submit).click();
    await p.locator(done).waitFor({state:'visible'});
    assert.equal(saves.length,1);
    const details=Object.fromEntries(saves[0].details);
    assert.equal(details.Request,'General package');
    assert.equal(details.Travellers,'4');
    assert.equal(details['Travel month'],'April 2027');
    assert(!/36,900|73,800|mumbai_city_safari|Mumbai departure/.test(JSON.stringify(saves)));
    assert.equal(f.chats.length,0);
    await p.clock.setFixedTime(start);
    await open(variant);
    await p.clock.setFixedTime(end);
    await p.locator('#pkgDetailHeading .detail-enquiry-actions .package-whatsapp').click();
    await p.locator('.offer-ended').waitFor();
    assert.equal(f.chats.length,0,'A stale activation cannot silently hand off');
    assert.equal(await p.locator('.mumbai-price').count(),0);
    console.log('PASS cutoff during draft, preserved choices, general reconfirmation and stale tap',width);
  }finally{await f.close();}
}

async function checkFocus(browser,width){
  const f=await fixture(browser,width,900),{p,open,counts,flush}=f;
  try{
    for(const [i,path] of [safari,trip,variant,visa].entries()){
      await open(path);
      if(!i){
        const choice=p.locator('#analyticsChoice');
        await choice.locator('[aria-controls=consentPurposes]').click();
        await choice.locator('[name=analytics]').check();
        assert(!await choice.locator('[name=ads]').isChecked());
        assert(!await choice.locator('[name=googleAds]').isChecked());
        await choice.locator('[data-save]').click();
      }
      const field=p.locator(path===visa?'#visaEnqNationality':'#callbackName');
      await p.locator('.page.active .detail-heading .detail-enquiry-actions button.btn').first().click();
      await field.waitFor();
      assert(await field.evaluate(el=>el===document.activeElement));
      await p.keyboard.press('Tab');await p.keyboard.press('Shift+Tab');
      await flush();
      assert.equal(counts('enquiry_open'),i+1);
      assert.equal(counts('form_start'),i);
      if(path===visa)await field.press('ArrowDown');
      else await field.pressSequentially('Test');
      await flush();
      assert.equal(counts('form_start'),i+1);
      assert.equal(counts('save_started'),0);
    }
    await open('/contact/');
    await p.locator('#contactCategory').focus();await p.keyboard.press('Tab');
    await p.locator('#contactMessage').pressSequentially('Test');
    await flush();
    assert.equal(counts('form_start'),5);
    await p.getByRole('button',{name:'Analytics preferences'}).click();
    await f.choice('Decline');
    const requests=f.traffic.length;
    await open(trip);
    await p.locator(callback).click();await p.locator('#callbackName').fill(name);
    await open(other);
    assert.equal(f.traffic.length,requests,'No starts or queued events after withdrawal');
    assert.equal(f.saves.length+f.chats.length,0);
    assert.deepEqual(f.tracking,[]);
    console.log('PASS analytics only, open and Tab, first edit, withdrawal on 5 forms',width);
  }finally{await f.close();}
}

// Simulate expiry during the last verification step. The gate must still
// run, but the old payload must never be posted after the deadline.
async function checkGuardAndGroup(browser){
  const {db,handler}=await disposableIntake();
  const f=await fixture(browser,390,844,handler),{p,open,saves}=f;
  try{
    await open(variant);
    await p.locator(callback).click();
    await enterCallback(p,phone);
    await p.evaluate(()=>{window.turnstile.render=(_,conf)=>{window.completeCheck=conf.callback;return 'deferred';};});
    await p.locator(submit).click();
    await p.waitForFunction(()=>typeof window.completeCheck==='function');
    assert(await p.locator(submit).isDisabled());
    await p.clock.setFixedTime(end);
    await p.evaluate(()=>window.completeCheck('test-only-verification'));
    await p.locator('#acceptGeneral').waitFor();
    assert.equal(saves.length,0);
    assert.equal(await p.locator('#callbackName').inputValue(),name);
    assert(!await p.locator('#acceptGeneral').isChecked());
    assert(!await p.locator(done).isVisible());
    assert(!await p.locator(submit).isDisabled());
    assert(await p.locator('#analyticsChoice').isVisible());
    await p.clock.setFixedTime(start);
    await open(variant);
    await p.locator('#pkgEnqTravellers').fill('3');
    assert(!await p.locator('#pkgBookingBox .bb-price').isVisible());
    await p.locator('#pkgBookingBox [data-copy-trip]').click();
    const copy=await p.evaluate(()=>window.copies[0]);
    assert.match(copy,/Mumbai departure.*3 travellers.*separately/);
    assert(!copy.includes('36,900'));
    await p.locator('#pkgBookingBox .detail-enquiry-actions button.btn').click();
    await enterCallback(p,phone);
    await p.locator('#holidayEnquiryFields summary').click();
    await p.locator('#holidayHotelCategory').selectOption('4-star');
    await p.locator(submit).click();
    await p.locator(done).waitFor({state:'visible'});
    const [row]=db.prepare('SELECT details FROM enquiries').all();
    const details=Object.fromEntries(JSON.parse(row.details));
    assert.equal(saves.length,1);
    assert.equal(details.Request,'Mumbai departure');
    assert.equal(details.Travellers,'3');
    assert.match(details['Price note'],/Separate quote/);
    assert.match(row.details,/4-star/);
    for(const amount of ['36,900','73,800','USD 423'])assert(!row.details.includes(amount));
    assert.equal(f.chats.length+f.traffic.length+f.tracking.length,0);
    console.log('PASS expiry during verification, no automatic save, separate quote for a different party and hotel');
  }finally{db.close();await f.close();}
}

export async function checkEnquiryJourney(browser){
  for(const [w,h] of widthPairs)await checkLayout(browser,w,h);
  for(const [w,h] of [[320,568],[390,844],[1440,900]])await checkChoiceFocus(browser,w,h);
  for(const w of [390,1440]){
    await checkFocus(browser,w);
    await checkDirect(browser,w);
    await checkEdits(browser,w);
    await checkExpiry(browser,w);
  }
  await checkGuardAndGroup(browser);
  for(const args of [[390,tagged,'+919876543210',true,true],[1440,other,phone,false,true],
                    [320,trip,phone,false,false],[390,variant,phone,false,false]]){
    await checkSaved(browser,...args);
  }
}
