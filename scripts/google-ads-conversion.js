/* Google Ads enquiry measurement: independent opt-in; no tag before a saved enquiry. */
(()=>{
  if(window.top!==window.self||new URLSearchParams(location.search).has('__prerender'))return;
  const ID='AW-18595855496',DESTINATION='AW-18595855496/UeTUCPHxxcgdEIj5mKNF';
  const ORIGIN='https://raahhi.com',MUMBAI='/holidays/dubai/dubai-city-safari-value/';
  const publicPaths=new Set(/*__RAAHHI_PUBLIC_PATHS__*/[]);
  const knownGoogleReferrers=new Set(['https://www.google.com','https://google.com','https://www.google.co.in','https://google.co.in','https://www.googleadservices.com','https://googleads.g.doubleclick.net']);
  const pilot={
    offer:'mumbai',utm_source:'google',utm_medium:'cpc',utm_campaign:'mumbai_city_safari_feb2027',
    gad_source:'1',gad_campaignid:'24601007454'
  };
  const clickID=/^[A-Za-z0-9_-]{20,180}$/;
  const CHOICE='raahhi.google.ads.choice.v1',TTL=180*86400000,LAYER='raahhiGoogleAdsDataLayer';
  const blocked=()=>navigator.globalPrivacyControl===true||navigator.doNotTrack==='1';
  const denied={ad_storage:'denied',ad_user_data:'denied',ad_personalization:'denied',analytics_storage:'denied'};
  const measurement={...denied,ad_storage:'granted',ad_user_data:'granted'};
  let loading=null,configured=false,withdrawn=false;
  const pending=new Set(),sent=new Set();
  function permission(){
    if(blocked()||withdrawn)return null;
    try{
      const c=JSON.parse(localStorage.getItem(CHOICE)||'null');
      return c?.value==='allow'&&typeof c.token==='string'&&c.token&&Number.isFinite(c.at)&&c.at<=Date.now()&&Date.now()-c.at<TTL?c.token:null;
    }catch{return null;}
  }
  // Google tag may read the actual top-page URL, so fail closed before loading it
  // if either page or referrer has anything other than a known public route and
  // strictly validated pilot/ad-click parameters. Do not persist click IDs.
  function safeFirstParty(raw){
    const url=new URL(raw);
    if(url.origin!==ORIGIN||url.username||url.password||raw.includes('#')||!publicPaths.has(url.pathname))return null;
    if(!url.search)return raw.includes('?')?null:ORIGIN+url.pathname;
    if(url.pathname!==MUMBAI||!/^\?[A-Za-z0-9_.=-]+(?:&[A-Za-z0-9_.=-]+)*$/.test(url.search))return null;
    const seen=new Set();
    for(const [key,value] of url.searchParams){
      if(seen.has(key))return null;
      seen.add(key);
      if(Object.hasOwn(pilot,key)?pilot[key]===value
        :['gclid','gbraid','wbraid'].includes(key)?clickID.test(value)
        :key==='gclsrc'&&['aw','aw.ds'].includes(value))continue;
      return null;
    }
    return ORIGIN+url.pathname;
  }
  function safeContext(){
    try{
      const page=location.href,ref=document.referrer;
      const page_location=safeFirstParty(page);
      if(!page_location)return null;
      let page_referrer='';
      if(ref){
        if(ref.startsWith(ORIGIN+'/'))page_referrer=safeFirstParty(ref);
        else{
          const origin=new URL(ref).origin;
          if(!knownGoogleReferrers.has(origin)||ref!==origin+'/')return null;
          page_referrer=origin+'/';
        }
        if(page_referrer===null)return null;
      }
      return {page,ref,settings:{page_location,page_referrer}};
    }catch{return null;}
  }
  function command(){window[LAYER].push(arguments);}
  function revoke(){
    if(!configured)return;
    // The local gate already blocks conversion dispatch. Do not even invoke
    // Google's consent API (which can ping Google) from an unsafe URL.
    const current=safeContext();
    if(!current)return;
    command('set',current.settings);
    command('consent','update',denied);
  }
  function setConsent(value){
    const allow=value===true&&!blocked();
    if(!allow)withdrawn=true; // Stop immediately even if persistent storage is unwritable.
    try{
      if(allow&&permission())return;
      localStorage.setItem(CHOICE,JSON.stringify({value:allow?'allow':'decline',token:allow?crypto.randomUUID():null,at:Date.now()}));
      withdrawn=!allow;
    }catch{if(!allow)try{localStorage.removeItem(CHOICE);}catch{}}
    finally{if(!permission())revoke();}
  }
  function load(){
    if(loading)return loading;
    if(window[LAYER])return Promise.resolve(false); // Do not attach to an unrelated Google tag.
    window[LAYER]=[];
    loading=new Promise(resolve=>{
      const script=document.createElement('script');
      script.async=true;
      script.src='https://www.googletagmanager.com/gtag/js?id='+ID+'&l='+LAYER;
      script.referrerPolicy='no-referrer';
      script.addEventListener('load',()=>resolve(true),{once:true});
      script.addEventListener('error',()=>{script.remove();delete window[LAYER];loading=null;resolve(false);},{once:true});
      document.head.append(script);
    });
    return loading;
  }
  async function lead(reference,grant){
    if(!grant||permission()!==grant||!/^RH-\d{8}-[0-9A-F]{12}$/.test(reference||'')||pending.has(reference)||sent.has(reference))return;
    const context=safeContext();
    if(!context)return;
    pending.add(reference);
    try{
      // The backend reference stays in this page; Google receives a random token.
      const transactionId=crypto.randomUUID();
      if(!await load()||permission()!==grant)return;
      const current=safeContext();
      if(!current||current.page!==context.page||current.ref!==context.ref)return;
      if(!configured)command('consent','default',denied);
      command('set',current.settings);
      if(!configured){
        command('set','allow_ad_personalization_signals',false);
        command('set','allow_google_signals',false);
        command('set','restricted_data_processing',true);
        command('consent','update',measurement);
        command('js',new Date());
        command('config',ID,{send_page_view:false,allow_enhanced_conversions:false});
        configured=true;
      }else command('consent','update',measurement);
      command('event','conversion',{send_to:DESTINATION,transaction_id:transactionId});
      sent.add(reference);
    }catch{}finally{pending.delete(reference);}
  }
  window.raahhiGoogleAds={setConsent,lead,currentGrant:permission};
  window.addEventListener('storage',e=>{if((e.key===CHOICE||e.key===null)&&!permission())revoke();});
  window.addEventListener('pageshow',()=>{if(!permission())revoke();});
})();
