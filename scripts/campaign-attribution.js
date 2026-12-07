/* First-party campaign labels. Optional measurement follows the existing analytics choice. */
(()=>{
  const KEY='raahhi.campaign.v1',CHOICE='raahhi.analytics.choice.v3',TTL=30*60000;
  const mumbaiCampaign='mumbai_city_safari_feb2027';
  const mumbaiPath='/holidays/dubai/dubai-city-safari-value/';
  const metaPlatforms={ig:'Instagram',instagram:'Instagram',fb:'Facebook',facebook:'Facebook'};
  function permitted(){
    if(navigator.globalPrivacyControl===true||navigator.doNotTrack==='1')return false;
    try{
      const choice=JSON.parse(localStorage.getItem(CHOICE)||'null');
      const age=Date.now()-choice?.at;
      return choice?.value==='allow'&&Number.isFinite(choice.at)&&age>=0&&age<180*86400000;
    }catch{return false;}
  }
  function clear(){try{sessionStorage.removeItem(KEY);}catch{}return null;}
  function hasTags(params=new URLSearchParams(location.search)){
    return [...params.keys()].some(key=>/^(?:utm_.*|ad_id|gclid|dclid|fbclid|msclkid|gbraid|wbraid)$/i.test(key));
  }
  function clean(value,params){
    if(value?.platform==='Google'){
      if(value.medium!=='cpc'||value.campaign!==mumbaiCampaign||location.pathname!==mumbaiPath||
         params.getAll('offer').length!==1||!isDubaiCityPilot({id:'dubai-city-safari-value'}))return null;
      return {platform:'Google',medium:'cpc',campaign:mumbaiCampaign};
    }
    if(!value||!['Instagram','Facebook'].includes(value.platform)||!/^dubai_holiday_launch(?:_\d{6})?$/.test(value.campaign)||value.medium!=='paid_social')return null;
    const result={platform:value.platform,medium:'paid_social',campaign:value.campaign};
    if(/^dubai_quote_v[1-9]$/.test(value.creative||''))result.creative=value.creative;
    for(const key of ['campaignId','adSetId','adId'])if(/^\d{5,25}$/.test(value[key]||''))result[key]=value[key];
    return result;
  }
  function get(){
    if(!permitted())return clear();
    const params=new URLSearchParams(location.search);
    if(hasTags(params)){
      // A new tagged entry replaces the old campaign even if the new labels are unsupported.
      for(const key of ['utm_source','utm_medium','utm_campaign']){
        if(params.getAll(key).length!==1||[...params.keys()].some(k=>k!==key&&k.toLowerCase()===key))return clear();
      }
      const source=params.get('utm_source');
      const labels={platform:source==='google'?'Google':metaPlatforms[source],medium:params.get('utm_medium'),campaign:params.get('utm_campaign')};
      if(['Instagram','Facebook'].includes(labels.platform)){
        Object.assign(labels,{creative:params.get('utm_content'),campaignId:params.get('utm_id'),adSetId:params.get('utm_term'),adId:params.get('ad_id')});
      }
      const current=clean(labels,params);
      if(!current)return clear();
      try{sessionStorage.setItem(KEY,JSON.stringify({...current,at:Date.now()}));}catch{}
      return current;
    }
    try{
      const saved=JSON.parse(sessionStorage.getItem(KEY)||'null'),age=Date.now()-saved?.at;
      if(Number.isFinite(saved?.at)&&age>=0&&age<TTL)return clean(saved,params);
    }catch{}
    return clear();
  }
  function details(kind,page){
    const campaign=get();
    if(!campaign||(campaign.platform==='Google'&&(kind!=='holiday'||page!=='https://raahhi.com'+mumbaiPath)))return [];
    return Object.entries(campaign).map(([key,value])=>['Campaign '+key,value]);
  }
  window.raahhiCampaign={get,details,hasTags};
})();
