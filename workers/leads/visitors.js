(()=>{
const $=id=>document.getElementById(id),date=s=>new Date(s).toLocaleString(undefined,{timeZone:'Asia/Kolkata'})+' IST';
const browserLabel=s=>(s.browser||'Browser unknown')+(s.browser_major?' '+s.browser_major:'');
const names={page_view:'Viewed page',page_engagement:'Page engagement',enquiry_open:'Opened enquiry',form_start:'Started form',form_error:'Form needs correction',save_started:'Attempted enquiry save',save_failed:'Save not confirmed',enquiry_saved:'Enquiry saved',whatsapp_click:'Clicked WhatsApp',package_whatsapp_click:'Clicked package WhatsApp',email_click:'Clicked email',phone_click:'Clicked phone'};
let offset=0,rows=[],pages={},stages=[],generation=0;
const say=s=>{$('visitorStatus').textContent=s;};
async function get(path){const r=await fetch(path,{credentials:'same-origin',cache:'no-store'});if(!r.ok||r.redirected||!r.headers.get('Content-Type')?.includes('application/json'))throw Error('Could not load activity. Refresh and sign in again if needed.');return r.json();}
function paragraph(parent,text,className=''){const p=document.createElement('p');p.textContent=text;p.className=className;parent.append(p);return p;}
function deviceDetails(box,s){const info=s.device_summary||{detected:s.device+' · '+(s.operating_system||'OS unknown')+' · '+browserLabel(s),family:'Unknown device family',exactModel:'Unknown',confidence:'Unknown',reason:'No device inference is available for this record.',architecture:'Unavailable'};const heading=document.createElement('h3');heading.textContent='Device details';box.append(heading);const dl=document.createElement('dl');dl.className='visitor-device-details';for(const [label,value] of [['Detected (browser-reported)',info.detected],['Inferred device family',info.family],['Exact model',info.exactModel],['Inference confidence',info.confidence],['Reported CPU architecture',info.architecture]]){const dt=document.createElement('dt'),dd=document.createElement('dd');dt.textContent=label;dd.textContent=value;dl.append(dt,dd);}box.append(dl);paragraph(box,info.reason,'muted');}
function pageLink(parent,path){const a=document.createElement('a');a.href='https://raahhi.com'+path;a.textContent=pages[path]||path;a.target='_blank';a.rel='noopener noreferrer';parent.append(a);}
function period(){return 'days='+$('visitorPeriod').value;}
async function open(id){say('Loading session…');try{const data=await get('/api/visitors/'+id+'?'+period());pages=data.pages;const s=data.session;$('visitorDetailTitle').textContent='Session '+s.id.slice(0,8);const box=$('visitorDetail');box.replaceChildren();deviceDetails(box,s);paragraph(box,'Last observed IP: '+(s.ip_address||'Not recorded'));paragraph(box,s.source+' · '+(s.country==='ZZ'?'Country unknown':s.country));paragraph(box,'First seen '+date(s.first_seen));paragraph(box,'Last recorded '+date(s.last_seen));paragraph(box,'Last recorded action: '+(names[s.last_type]||s.last_type));paragraph(box,'Furthest observed step: '+data.stages[s.stage]);const list=document.createElement('ol');list.className='visitor-timeline';for(const event of data.events){const li=document.createElement('li'),strong=document.createElement('strong');strong.textContent=names[event.type]||event.type;li.append(strong);const time=document.createElement('span');time.className='visitor-time';time.textContent=date(event.occurred_at);li.append(time);pageLink(li,event.page);if(event.type==='page_engagement')paragraph(li,event.seconds+' visible seconds · '+event.scroll+'% scroll','muted');list.append(li);}box.append(list);say('Session opened. IP addresses can be shared or masked; this record does not identify a person or provide their contact details.');}catch(e){say(e.message);}}
function render(){const box=$('visitorList');box.replaceChildren();if(!rows.length)paragraph(box,'No recorded sessions in this period. Visitors must allow analytics before their activity can appear.');for(const s of rows){const button=document.createElement('button');button.className='lead';const name=document.createElement('strong');name.textContent='Session '+s.id.slice(0,8)+' · '+s.device;button.append(name);if(s.device_summary)paragraph(button,'Inferred: '+s.device_summary.family+' · '+s.device_summary.confidence+' confidence','muted');paragraph(button,browserLabel(s)+' · IP '+(s.ip_address||'not recorded'),'muted');paragraph(button,'Entry: '+(pages[s.entry_page]||s.entry_page));paragraph(button,'Last page: '+(pages[s.last_page]||s.last_page));paragraph(button,'Last action: '+(names[s.last_type]||s.last_type));paragraph(button,(Date.now()-Date.parse(s.last_seen)<20*60000?'Recent activity':'Inactive')+' · '+stages[s.stage]+' · '+date(s.last_seen),'muted');button.addEventListener('click',()=>open(s.id));box.append(button);}}
function renderAiReferrals(report){
  const box=$('visitorAiReferrals');
  box.replaceChildren();
  if(!report){paragraph(box,'AI referral reporting is temporarily unavailable.');return;}
  const {eligibleSessions,sources}=report;
  if(!eligibleSessions){paragraph(box,'No recorded session starts in this period.');return;}
  const count=sources.reduce((total,row)=>total+row.sessions,0);
  const percent=new Intl.NumberFormat(undefined,{style:'percent',maximumFractionDigits:2});
  const share=value=>percent.format(value/eligibleSessions);
  paragraph(box,count+' recognized AI sessions out of '+eligibleSessions+' recorded session starts ('+share(count)+').');
  const list=document.createElement('ul');
  for(const {source,sessions,landingPages} of sources){
    const item=document.createElement('li');
    item.textContent=source+' · '+sessions+' ('+share(sessions)+')';
    if(landingPages.length){
      const entries=document.createElement('ul');
      for(const landing of landingPages){
        const row=document.createElement('li');
        pageLink(row,landing.page);
        row.append(' · '+landing.sessions);
        entries.append(row);
      }
      item.append(entries);
    }
    list.append(item);
  }
  box.append(list);
}
async function load(more=false){const serial=++generation;$('visitorRefresh').disabled=true;$('visitorMore').disabled=true;say('Loading visitor activity…');try{const start=more?offset:0;const [data,stats]=await Promise.all([get('/api/visitors?'+period()+'&offset='+start),more?null:get('/api/visitor-stats?'+period())]);if(serial!==generation)return;rows=more?[...rows,...data.sessions]:data.sessions;offset=start+data.sessions.length;pages=data.pages;stages=data.stages;render();$('visitorMore').hidden=!data.more||offset>=5000;if(stats){renderAiReferrals(stats.aiReferrals);const totals=$('visitorTotals');totals.replaceChildren();for(const [label,value] of [['Recorded sessions',stats.totals.sessions],['No saved enquiry',stats.totals.sessions-(stats.totals.saved||0)],['Opened enquiry',stats.totals.opened],['Started form',stats.totals.started],['Attempted save',stats.totals.attempted],['Saved enquiry',stats.totals.saved],['Clicked WhatsApp',stats.totals.whatsapp]]){const tile=document.createElement('div');tile.className='visitor-total';const n=document.createElement('strong');n.textContent=String(value||0);tile.append(n,document.createTextNode(label));totals.append(tile);}const products=$('visitorProducts');products.replaceChildren();for(const p of stats.products){const row=document.createElement('p');pageLink(row,p.page);row.append(document.createTextNode(' · '+p.views+' views across '+p.sessions+' sessions'));products.append(row);}if(!stats.products.length)paragraph(products,'No product views recorded in this period.');}say(rows.length+' sessions shown. Refresh for new activity; these are observed sessions, not a live visitor census.');}catch(e){say(e.message);}finally{$('visitorRefresh').disabled=false;$('visitorMore').disabled=false;}}
$('showVisitors').addEventListener('click',()=>{$('enquiriesView').hidden=true;$('visitorsView').hidden=false;$('showVisitors').setAttribute('aria-pressed','true');$('showEnquiries').setAttribute('aria-pressed','false');load();});
$('showEnquiries').addEventListener('click',()=>{$('visitorsView').hidden=true;$('enquiriesView').hidden=false;$('showVisitors').setAttribute('aria-pressed','false');$('showEnquiries').setAttribute('aria-pressed','true');});
$('visitorRefresh').addEventListener('click',()=>load());$('visitorPeriod').addEventListener('change',()=>load());$('visitorMore').addEventListener('click',()=>load(true));
})();
