/* Optional first-party analytics. Never read or transmit enquiry field values. */
(()=>{
  if(new URLSearchParams(location.search).has('__prerender'))return;
  const API='https://raahhi-enquiries.asif-772.workers.dev/api/activity',CHOICE='raahhi.analytics.choice.v3',SESSION='raahhi.analytics.session.v3';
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
  function begin(){if(blocked())return;enabled=true;const campaign=window.raahhiCampaign?.get();session=read('sessionStorage',SESSION);if(!session||!/^[0-9a-f-]{36}$/.test(session.id)||!Number.isInteger(session.sequence)||!Number.isFinite(session.last)||!sources.has(session.source))session=null;if(campaign&&session)session.source=campaign.platform;ensureSession();current=path();pageStarted=performance.now();visibleSince=document.visibilityState==='visible'?pageStarted:null;event('page_view');flush();clearInterval(heartbeat);heartbeat=setInterval(()=>{engagement();flush();},30000);}
  function stop(){enabled=false;clearInterval(heartbeat);queue=[];session=null;visibleSince=null;visibleMs=0;scroll=0;try{sessionStorage.removeItem(SESSION);sessionStorage.removeItem('raahhi.campaign.v1');}catch{}}
  const panel=document.createElement('section');panel.id='analyticsChoice';panel.setAttribute('aria-label','Optional website analytics');panel.style.cssText='background:#f5f2e9;color:#19364a;border-bottom:1px solid #d8caa4;padding:14px max(18px,calc((100vw - 1200px)/2));font:14px/1.6 system-ui;display:flex;gap:12px;align-items:center;flex-wrap:wrap';
  const text=document.createElement('p');text.style.cssText='flex:1;min-width:220px;margin:0';text.textContent='Help us improve your travel experience? Optional analytics records your IP address, device/browser information including reported processor architecture, pages viewed, referral source, campaign labels and enquiry steps using a random session ID. Campaign labels can accompany a submitted enquiry. It never records what you type into forms. Advertising is optional and separate: Allow analytics & ads also enables Meta cookies and shares page URLs, browser/network information and saved-enquiry events with Meta for ad measurement and personalisation. We do not send enquiry field values to Meta. Change either choice in the footer.';
  const ads=document.createElement('button');ads.textContent='Allow analytics & ads';
  const allow=document.createElement('button'),decline=document.createElement('button'),privacy=document.createElement('a');allow.textContent='Allow analytics';decline.textContent='Decline optional tracking';for(const b of [allow,ads,decline]){b.type='button';b.className='btn btn-line btn-sm';b.style.cssText='font:inherit;padding:9px 13px;white-space:normal';}privacy.href='/privacy/';privacy.textContent='Privacy policy';panel.append(text,allow,ads,decline,privacy);
  document.body.insertBefore(panel,document.getElementById('pagesRoot'));
  const preferences=document.createElement('button');preferences.type='button';preferences.className='btn btn-line btn-sm';preferences.textContent='Analytics preferences';preferences.style.cssText='color:inherit;border:1px solid rgba(255,255,255,.3);margin:0;min-height:44px;padding:8px 12px';(document.querySelector('footer .bottom-bar')||document.querySelector('footer')||document.body).append(preferences);
  function choice(value,advertising=false){try{window.raahhiMeta?.setConsent(advertising);}catch{}write('localStorage','raahhi.analytics.choice.v2',{value:'decline',at:Date.now()});write('localStorage',CHOICE,{value,at:Date.now()});panel.hidden=true;if(value==='allow')begin();else stop();}
  allow.addEventListener('click',()=>choice('allow'));ads.addEventListener('click',()=>choice('allow',true));decline.addEventListener('click',()=>choice('decline'));preferences.addEventListener('click',()=>{panel.hidden=false;panel.scrollIntoView({block:'center'});(blocked()?decline:allow).focus();});
  const saved=read('localStorage',CHOICE);panel.hidden=!!saved&&Date.now()-saved.at<180*86400000;
  if(blocked()){panel.hidden=true;allow.disabled=true;ads.disabled=true;text.textContent='Your browser sends a privacy preference, so optional analytics is disabled. You can continue using every enquiry feature.';}
  else if(saved?.value==='allow'&&Date.now()-saved.at<180*86400000)begin();
  const forms=new WeakSet();
  document.addEventListener('focusin',e=>{const form=e.target.closest?.('#callbackForm,#visaEnqForm,#contactPageForm');if(enabled&&form&&!forms.has(form)){forms.add(form);event('form_start');}});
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
  const originalSave=saveWebsiteEnquiry;saveWebsiteEnquiry=async function(){event('save_started');flush();try{const result=await originalSave.apply(this,arguments);event(result?'enquiry_saved':'save_failed');if(result){try{window.raahhiMeta?.lead(result);}catch{}}flush();return result;}catch(e){event('save_failed');throw e;}};
  window.addEventListener('scroll',()=>{if(!enabled)return;const total=document.documentElement.scrollHeight-innerHeight;scroll=Math.max(scroll,total>0?Math.min(100,Math.round(scrollY/total*100)):100);},{passive:true});
  document.addEventListener('visibilitychange',()=>{if(document.visibilityState==='hidden'){engagement();visibleSince=null;flush();}else if(enabled){visibleSince=performance.now();}});
  window.addEventListener('pagehide',()=>{engagement();visibleSince=null;flush();});
  window.addEventListener('pageshow',e=>{if(e.persisted&&enabled){visibleSince=performance.now();}});
  window.addEventListener('storage',e=>{if(e.key===CHOICE){const v=read('localStorage',CHOICE);if(v?.value!=='allow'){stop();panel.hidden=true;}}});
})();
