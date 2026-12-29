/* Optional first-party analytics. Never read or transmit enquiry field values. */
(()=>{
  if(new URLSearchParams(location.search).has('__prerender'))return;
  const API='https://raahhi-enquiries.asif-772.workers.dev/api/activity',CHOICE='raahhi.analytics.choice.v3',GOOGLE_CHOICE='raahhi.google.ads.choice.v1',SESSION='raahhi.analytics.session.v3';
  const blocked=()=>navigator.globalPrivacyControl===true||navigator.doNotTrack==='1';
  const read=(storage,key)=>{try{return JSON.parse(window[storage].getItem(key)||'null');}catch{return null;}};
  const write=(storage,key,value)=>{try{window[storage].setItem(key,JSON.stringify(value));return true;}catch{return false;}};
  let enabled=false,session=null,queue=[],sending=false,stopped=false,pageStarted=0,visibleSince=null,visibleMs=0,scroll=0,heartbeat=null;
  const path=()=>document.querySelector('link[rel="canonical"]')?.getAttribute('href')?.replace('https://raahhi.com','').split(/[?#]/)[0]||location.pathname;
  let current=path();
  const aiReferrers=new Map([
    ['chatgpt.com','ChatGPT'],['chat.openai.com','ChatGPT'],
    ['perplexity.ai','Perplexity'],['claude.ai','Claude'],['copilot.microsoft.com','Microsoft Copilot']
  ]);
  const aiSources=new Set(aiReferrers.values());
  const sources=new Set(['Direct / unknown','Google','Bing','Instagram','Facebook','Other referral',...aiSources]);
  function source(){
    const campaign=window.raahhiCampaign?.get();
    if(campaign)return campaign.platform;
    let hostname;
    try{hostname=new URL(document.referrer).hostname;}catch{return 'Direct / unknown';}
    if(hostname==='raahhi.com'||hostname.endsWith('.raahhi.com'))return 'Direct / unknown';
    for(const [domain,label] of aiReferrers){
      if(hostname===domain||hostname.endsWith('.'+domain))return label;
    }
    if(/(^|\.)google\./.test(hostname))return 'Google';
    if(/(^|\.)bing\.com$/.test(hostname))return 'Bing';
    if(/(^|\.)instagram\.com$/.test(hostname))return 'Instagram';
    if(/(^|\.)(facebook\.com|fb\.com)$/.test(hostname))return 'Facebook';
    return 'Other referral';
  }
  let architecturePromise=null;
  function reportedArchitecture(){if(!enabled||blocked())return Promise.resolve('');if(!architecturePromise)architecturePromise=Promise.race([Promise.resolve().then(()=>navigator.userAgentData?.getHighEntropyValues?.(['architecture'])).then(v=>['arm','x86'].includes(v?.architecture)?v.architecture:'').catch(()=>''),new Promise(resolve=>setTimeout(()=>resolve(''),600))]);return architecturePromise;}
  function persist(){if(session)write('sessionStorage',SESSION,session);}
  function ensureSession(){const now=Date.now();if(!session||now-session.last>30*60000){session={id:crypto.randomUUID(),last:now,sequence:0,source:source()};queue=[];stopped=false;}session.last=now;persist();}
  function event(type,metrics={}){if(!enabled||blocked()||stopped)return;ensureSession();if(session.sequence>=400){stopped=true;queue=[];return;}session.sequence++;session.last=Date.now();persist();queue.push({id:crypto.randomUUID(),sequence:session.sequence,at:new Date().toISOString(),type,page:current,seconds:0,scroll:0,...metrics});if(queue.length>=10)flush();}
  async function flush(){
    if(!enabled||blocked()||stopped||sending||!queue.length)return;
    sending=true;
    let sent=false;
    const id=session.id,batch=queue.slice(0,10);
    const currentSession=()=>enabled&&!blocked()&&session?.id===id;
    try{
      const architecture=await reportedArchitecture();
      if(!currentSession())return;
      const post=source=>fetch(API,{
        method:'POST',mode:'cors',credentials:'omit',referrerPolicy:'no-referrer',keepalive:true,
        headers:{'Content-Type':'application/json'},
        body:JSON.stringify({sessionId:id,consent:true,noticeVersion:3,architecture,device:innerWidth<640?'mobile':innerWidth<1024?'tablet':'desktop',source,events:batch}),
        signal:AbortSignal.timeout(8000)
      });
      let r=await post(session.source);
      if(!currentSession())return;
      // Pages and the Worker deploy independently. Older collectors reject the new labels before writing.
      if(r.status===400&&aiSources.has(session.source)){
        r=await post('Other referral');
        if(!currentSession())return;
        if(r.ok){session.source='Other referral';persist();}
      }
      if(r.ok){queue.splice(0,batch.length);sent=true;}
      else if(r.status===429){stopped=true;queue=[];}
    }catch{}finally{sending=false;if(sent&&enabled&&queue.length)queueMicrotask(flush);}
  }
  function engagement(){if(!enabled)return;const now=performance.now();if(visibleSince!==null){visibleMs+=now-visibleSince;visibleSince=now;}const seconds=Math.min(1800,Math.round(visibleMs/1000));if(seconds||scroll){event('page_engagement',{seconds,scroll});}visibleMs=0;scroll=0;pageStarted=now;}
  function begin(){if(blocked())return;enabled=true;const campaign=window.raahhiCampaign?.get();session=read('sessionStorage',SESSION);if(!session||!/^[0-9a-f-]{36}$/.test(session.id)||!Number.isInteger(session.sequence)||!Number.isFinite(session.last)||!sources.has(session.source))session=null;if(session&&(campaign||window.raahhiCampaign?.hasTags()))session.source=campaign?.platform||source();ensureSession();current=path();pageStarted=performance.now();visibleSince=document.visibilityState==='visible'?pageStarted:null;event('page_view');flush();clearInterval(heartbeat);heartbeat=setInterval(()=>{engagement();flush();},30000);}
  function stop(){enabled=false;clearInterval(heartbeat);queue=[];session=null;visibleSince=null;visibleMs=0;scroll=0;try{sessionStorage.removeItem(SESSION);sessionStorage.removeItem('raahhi.campaign.v1');}catch{}}
  const panel=document.createElement('section');
  panel.id='analyticsChoice';
  panel.setAttribute('aria-label','Privacy choices');
  panel.innerHTML=`<p>Allow optional site analytics, personalised Meta ads and Google Ads enquiry measurement?</p>
    <div class="consent-actions"><button type="button" data-all>Allow</button><button type="button" data-none>Decline</button></div>
    <a href="#consentPurposes" aria-expanded="false" aria-controls="consentPurposes">Privacy settings</a>
    <fieldset id="consentPurposes" hidden><legend>Choose what to allow</legend>
      <label><input type="checkbox" name="analytics"> Site analytics</label>
      <label><input type="checkbox" name="ads"> Meta advertising</label>
      <label><input type="checkbox" name="googleAds"> Google Ads enquiry measurement</label>
      <p>Analytics measures visits and enquiry steps. Meta can receive page views and saved-enquiry events. Google Ads measures saved enquiries, not page visits or WhatsApp taps. <a href="/privacy/">Privacy policy</a></p>
      <button type="button" data-save>Save choices</button></fieldset>`;
  // Let first-time visitors scroll past the choice without covering another
  // control. Reuse the same panel and its purpose settings at every width.
  const mobile=matchMedia('(max-width:900px)');
  const short=matchMedia('(max-height:680px)');
  function placeChoice(){
    if(fromFooter) return;
    const anchor=document.querySelector('.page.active .detail-heading '+(short.matches?'h1':'.detail-tags')) ||
      (mobile.matches && document.querySelector('.page.active #homeSearch'));
    const focus=panel.contains(document.activeElement) && document.activeElement;
    if(anchor){
      panel.dataset.inline='';
      anchor.after(panel);
    }else{
      delete panel.dataset.inline;
      document.body.append(panel);
    }
    if(focus) focus.focus({preventScroll:true});
  }
  const allow=panel.querySelector('[data-all]'),decline=panel.querySelector('[data-none]');
  const settings=panel.querySelector('[aria-controls]'),purposes=panel.querySelector('fieldset');
  const analytics=panel.querySelector('[name=analytics]'),ads=panel.querySelector('[name=ads]'),googleAds=panel.querySelector('[name=googleAds]');
  const preferences=document.createElement('button');preferences.type='button';preferences.className='btn btn-line btn-sm';preferences.textContent='Analytics preferences';preferences.style.cssText='color:inherit;border:1px solid rgba(255,255,255,.3);margin:0;min-height:44px;padding:8px 12px';const preferencesHome=document.querySelector('footer .bottom-bar')||document.querySelector('footer')||document.body;preferencesHome.append(preferences);
  function stored(key){
    const entry=read('localStorage',key);
    return entry && ['allow','decline'].includes(entry.value) && Number.isFinite(entry.at) && entry.at<=Date.now() && Date.now()-entry.at<180*86400000 ? entry.value : null;
  }
  function showSettings(open){
    settings.setAttribute('aria-expanded',String(open));
    purposes.hidden=!open;
    if(open){
      analytics.checked=!blocked() && stored(CHOICE)==='allow';
      ads.checked=!blocked() && stored('raahhi.ads.choice.v1')==='allow';
      googleAds.checked=!blocked() && stored(GOOGLE_CHOICE)==='allow';
      analytics.focus();
    }
  }
  let fromFooter=false;
  placeChoice();
  mobile.addEventListener('change',placeChoice);
  short.addEventListener('change',placeChoice);
  // Native Tab scrolling cannot see the sticky header or enquiry bar.
  // Recheck the focused inline choice after layout, including on rotation.
  function revealChoice(){
    const control=document.activeElement;
    if(!panel.hasAttribute('data-inline') || panel.hidden || !panel.contains(control))return;
    requestAnimationFrame(()=>{
      if(control!==document.activeElement || panel.hidden || !panel.hasAttribute('data-inline'))return;
      const rect=control.getBoundingClientRect();
      const bar=document.querySelector('.page.active .mobile-enquiry-bar')?.getBoundingClientRect();
      const top=(document.getElementById('site-header')?.getBoundingClientRect().bottom||0)+8;
      const bottom=(bar?.height?bar.top:innerHeight)-8;
      if(rect.height && bottom>top && (rect.top<top || rect.bottom>bottom)){
        window.scrollBy({top:(rect.top+rect.bottom-top-bottom)/2,behavior:'instant'});
      }
    });
  }
  panel.addEventListener('focusin',event=>{
    if(event.target.matches(':focus-visible,input'))revealChoice();
  });
  window.addEventListener('resize',revealChoice);
  function choice(measure,advertise,googleMeasurement){
    const value=measure&&!blocked()?'allow':'decline';
    window.raahhiMeta?.setConsent(advertise);
    window.raahhiGoogleAds?.setConsent(googleMeasurement);
    write('localStorage','raahhi.analytics.choice.v2',{value:'decline',at:Date.now()});
    write('localStorage',CHOICE,{value,at:Date.now()});
    if(value==='decline')stop();
    else if(!enabled)begin();
    panel.hidden=true;
    showSettings(false);
    if(fromFooter)preferences.focus();
    fromFooter=false;
  }
  allow.addEventListener('click',()=>choice(true,true,true));
  decline.addEventListener('click',()=>choice(false,false,false));
  settings.addEventListener('click',e=>{e.preventDefault();showSettings(purposes.hidden);});
  panel.querySelector('[data-save]').addEventListener('click',()=>choice(analytics.checked,ads.checked,googleAds.checked));
  preferences.addEventListener('click',()=>{fromFooter=true;delete panel.dataset.inline;document.body.append(panel);panel.hidden=false;setClearance();showSettings(true);if(blocked())decline.focus();});
  panel.hidden=!!stored(CHOICE)||blocked();
  if(blocked()){allow.disabled=true;analytics.disabled=true;ads.disabled=true;googleAds.disabled=true;panel.querySelector('p').textContent='Your browser privacy preference keeps optional tracking off.';}
  else if(stored(CHOICE)==='allow')begin();
  function setClearance(){
    const controls=document.querySelectorAll('.page.active .mobile-enquiry-bar,.fab-stack');
    let clearance=0;
    for(const control of controls){
      const box=control.getBoundingClientRect();
      if(box.height && innerWidth<=900)clearance=Math.max(clearance,innerHeight-box.top);
    }
    const shortcuts=document.querySelector('.page.active .home-shortcuts');
    if(shortcuts && !mobile.matches && !fromFooter && !panel.hidden){
      // Keep the first desktop choice above the home directory shortcuts.
      const r=shortcuts.getBoundingClientRect(), y=r.top+scrollY;
      if(y<innerHeight && y+r.height>innerHeight-panel.offsetHeight-12)
        clearance=Math.max(clearance,innerHeight-y);
    }
    panel.style.setProperty('--consent-clearance',clearance+'px');
    if(preferencesHome.matches('.bottom-bar')){
      // Keep the privacy control reachable beneath the fixed mobile enquiry bar.
      if(innerWidth<=900&&document.querySelector('.page.active .mobile-enquiry-bar')){
        preferencesHome.style.paddingBottom=Math.max(84,clearance+16)+'px';
      }else preferencesHome.style.removeProperty('padding-bottom');
    }
  }
  const sizeObserver=new ResizeObserver(setClearance);
  document.addEventListener('package-view-changed',()=>{
    document.querySelectorAll('.page.active .mobile-enquiry-bar').forEach(el=>sizeObserver.observe(el));
    setClearance();
  });
  document.querySelectorAll('.mobile-enquiry-bar,.fab-stack').forEach(el=>sizeObserver.observe(el));
  window.addEventListener('resize',setClearance);
  setClearance();
  // Once per form per document. Only an actual edit counts. Focus, Tab,
  // setup, consent toggles, synthetic events and retries never start a form.
  const forms=new WeakSet(),scriptedToggle=new WeakSet();
  document.addEventListener('click',e=>{
    if(e.isTrusted || !e.target.matches?.('input[type=checkbox],input[type=radio]'))return;
    // A scripted click can generate a trusted follow-on input event.
    scriptedToggle.add(e.target);
    queueMicrotask(()=>scriptedToggle.delete(e.target));
  },true);
  document.addEventListener('input',e=>{
    const target=e.target,form=target.form;
    if(!enabled || blocked() || !e.isTrusted || scriptedToggle.has(target) ||
       !form?.matches('#callbackForm,#visaEnqForm,#contactPageForm') || forms.has(form) ||
       !target.matches('input:not([type=hidden]),textarea,select') || target.disabled ||
       target.readOnly || !target.getClientRects().length) return;
    forms.add(form);
    event('form_start');
  },true);
  document.addEventListener('submit',e=>{if(!e.target.matches('#callbackForm,#visaEnqForm,#contactPageForm'))return;queueMicrotask(()=>{if(e.target.querySelector('.field-error:not([hidden])'))event('form_error');});},true);
  document.addEventListener('click',e=>{
    const a=e.target.closest?.('a[href]');
    if(!a)return;
    const href=a.getAttribute('href')||'';
    const whatsapp=a.classList.contains('fab-whatsapp')||/^https:\/\/(wa\.me|api\.whatsapp\.com)\//.test(href);
    if(a.classList.contains('package-whatsapp'))event('package_whatsapp_click');
    else if(whatsapp)event('whatsapp_click');
    else if(href.startsWith('mailto:'))event('email_click');
    else if(href.startsWith('tel:'))event('phone_click');
    else return;
    engagement();flush();
  },true);
  const originalOpen=openModal;openModal=function(id){if(id==='contactModal'||id==='visaEnquiryModal')event('enquiry_open');return originalOpen.apply(this,arguments);};
  const originalSave=saveWebsiteEnquiry;saveWebsiteEnquiry=async function(){const googleGrant=window.raahhiGoogleAds?.currentGrant();event('save_started');flush();try{const result=await originalSave.apply(this,arguments);event(result?'enquiry_saved':'save_failed');if(result){try{window.raahhiMeta?.lead(result);}catch{}try{window.raahhiGoogleAds?.lead(result,googleGrant);}catch{}}flush();return result;}catch(e){event('save_failed');throw e;}};
  window.addEventListener('scroll',()=>{if(!enabled)return;const total=document.documentElement.scrollHeight-innerHeight;scroll=Math.max(scroll,total>0?Math.min(100,Math.round(scrollY/total*100)):100);},{passive:true});
  document.addEventListener('visibilitychange',()=>{if(document.visibilityState==='hidden'){engagement();visibleSince=null;flush();}else if(enabled){visibleSince=performance.now();}});
  window.addEventListener('pagehide',()=>{engagement();visibleSince=null;flush();});
  window.addEventListener('pageshow',e=>{if(e.persisted&&enabled){visibleSince=performance.now();}});
  window.addEventListener('storage',e=>{if(e.key===CHOICE){const v=read('localStorage',CHOICE);if(v?.value!=='allow'){stop();panel.hidden=true;}}});
})();
