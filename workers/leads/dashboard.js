const $=id=>document.getElementById(id);
let selected=null,cursor=null,rows=[],generation=0;
const label=s=>({new:'New',contacted:'Contacted',follow_up:'Follow-up',booked:'Booked',closed:'Closed'}[s]||s);
const date=s=>new Date(s).toLocaleString(undefined,{timeZone:'Asia/Kolkata'})+' IST';
const say=s=>{$('status').textContent=s;};
async function api(path,options={}){const response=await fetch(path,{credentials:'same-origin',cache:'no-store',...options});if(!response.ok){if(response.status===401||response.redirected)throw Error('Your login has expired. Refresh this page to sign in.');const problem=(await response.json().catch(()=>null))?.error;
const messages={invalid_whatsapp_entry:'Check the international number and reference format.',reference_phone_mismatch:'This reference belongs to a different number. Verify the chat and use the correct reference.',website_reference_not_found:'No saved website enquiry has that reference. Check it or clear it to log an unmatched chat.',reference_package_mismatch:'The selected package does not match the website reference.'};
throw Error(messages[problem]||(response.status===409?'This enquiry changed elsewhere. Reopen it before saving.':'Could not complete the request. Your changes have not been confirmed; please retry.'));}if(!response.headers.get('Content-Type')?.includes('application/json'))throw Error('Please refresh and sign in again.');return response.json();}
function render(){const list=$('list');list.replaceChildren();if(!rows.length){const p=document.createElement('p');p.textContent='No enquiries match these filters.';list.append(p);}for(const row of rows){const b=document.createElement('button');b.className='lead';b.setAttribute('aria-pressed',String(selected?.id===row.id));const title=document.createElement('strong');title.textContent=row.name+' · '+row.reference;const p=document.createElement('div');p.textContent=row.product||row.kind;const sub=document.createElement('div');sub.className='muted';sub.textContent=date(row.created_at)+' · '+label(row.status);b.append(title,p,sub);b.addEventListener('click',()=>openLead(row.id));list.append(b);} $('next').hidden=!cursor;}
const localDate=value=>{if(!value)return '';const d=new Date(value);return new Date(d-d.getTimezoneOffset()*60000).toISOString().slice(0,16);};
const outcomes=()=>({qualification:$('qualification').value,replied:$('firstReply').checked,quoted:$('quoteSent').checked,
  followUp:$('followUpAt').value ? new Date($('followUpAt').value).toISOString() : null,bookingReference:$('bookingRef').value});
function dirty(){return selected&&($('notes').value!==selected.notes||$('editStatus').value!==selected.status||
  JSON.stringify(outcomes())!==JSON.stringify(selected.outcomes));}
function renderOutcomes(row){
  $('qualification').value=row.qualification||'pending';
  $('firstReply').checked=Boolean(row.first_replied_at);
  $('firstReply').disabled=Boolean(row.first_replied_at);
  $('quoteSent').checked=Boolean(row.quoted_at);
  $('quoteSent').disabled=Boolean(row.quoted_at);
  $('followUpAt').value=localDate(row.follow_up_at);
  $('bookingRef').value=row.booking_reference||'';
  $('chatEvidence').textContent=[row.intake==='manual_whatsapp'?'Manual WhatsApp intake':'Website save',
    row.whatsapp_received_at?'WhatsApp received '+date(row.whatsapp_received_at):'WhatsApp receipt not logged',
    row.whatsapp_route, row.lead_source && row.lead_source !== 'Unknown' ? row.lead_source : ''].filter(Boolean).join(' · ');
  selected.outcomes=outcomes();
}
async function openLead(id){if(dirty()&&!confirm('Discard your unsaved status or notes?'))return;try{const row=await api('/api/leads/'+id);selected=row;$('detailTitle').textContent=row.reference;$('customer').replaceChildren();for(const s of [row.name,row.phone,row.email,row.product||row.kind,'Received '+date(row.created_at),'Updated '+date(row.updated_at)]){const p=document.createElement('p');p.textContent=s;$('customer').append(p);}const phone=row.phone.replace(/\D/g,'');$('whatsapp').href='https://wa.me/'+phone+'?text='+encodeURIComponent('Hello '+row.name+', this is RAAHHI TOURS following up on your enquiry '+row.reference+(row.product?' about '+row.product:'')+'.');$('whatsapp').hidden=!phone;$('email').hidden=!row.email;$('email').href='mailto:'+row.email+'?subject='+encodeURIComponent('Your RAAHHI TOURS enquiry '+row.reference);$('editStatus').value=row.status;$('notes').value=row.notes;$('details').replaceChildren();for(const [key,value] of row.details){const dt=document.createElement('dt'),dd=document.createElement('dd');dt.textContent=key;dd.textContent=value;$('details').append(dt,dd);}if(row.page){const dt=document.createElement('dt'),dd=document.createElement('dd'),a=document.createElement('a');dt.textContent='Product page';a.href=row.page;a.textContent=row.page;a.target='_blank';a.rel='noopener noreferrer';dd.append(a);$('details').append(dt,dd);}renderOutcomes(row);$('editor').hidden=false;render();say('Enquiry opened.');}catch(e){say(e.message);}}
async function load(more=false){const serial=++generation;$('refresh').disabled=true;$('next').disabled=true;say('Loading enquiries…');try{const p=new URLSearchParams({q:$('search').value,status:$('filter').value});if(more&&cursor)p.set('cursor',cursor);const data=await api('/api/leads?'+p);if(serial!==generation)return;rows=more?[...rows,...data.leads]:data.leads;cursor=data.cursor;render();say(rows.length+' enquiries shown. Refresh to check for new enquiries.');}catch(e){say(e.message);}finally{$('refresh').disabled=false;$('next').disabled=false;}}
$('refresh').addEventListener('click',()=>{load();loadOverview();});$('filter').addEventListener('change',()=>load());$('search').addEventListener('keydown',e=>{if(e.key==='Enter')load();});$('next').addEventListener('click',()=>load(true));$('save').addEventListener('click',async()=>{if(!selected)return;$('save').disabled=true;try{const data=await api('/api/leads/'+selected.id,{method:'POST',headers:{'Content-Type':'application/json','X-RAAHHI-Request':'dashboard'},body:JSON.stringify({status:$('editStatus').value,notes:$('notes').value,version:selected.version,outcomes:outcomes()})});const id=selected.id;selected=null;await load();await openLead(id);await loadOverview();say('Status and notes saved.');}catch(e){say(e.message);}finally{$('save').disabled=false;}});
window.addEventListener('beforeunload',e=>{if(dirty()){e.preventDefault();e.returnValue='';}});
api('/api/me').then(me=>{$('identity').textContent=me.email;return Promise.all([load(),loadOverview()]);}).catch(e=>say(e.message));

function table(container, headings, rows, empty){
  container.replaceChildren();
  if(!rows.length){container.textContent=empty;return;}
  const table=document.createElement('table');
  const head=table.createTHead().insertRow();
  for(const text of headings){const th=document.createElement('th');th.scope='col';th.textContent=text;head.append(th);}
  const body=table.createTBody();
  for(const row of rows){
    const tr=body.insertRow();
    for(const value of row)tr.insertCell().textContent=String(value);
  }
  container.append(table);
}
let overviewGeneration=0;
async function loadOverview(){
  const serial=++overviewGeneration;
  try {
    const data=await api('/api/follow-up');
    if(serial!==overviewGeneration)return;
    const options=$('chatPackage'), chosen=options.value;
    options.length=1;
    for(const pkg of data.packages)options.add(new Option(pkg.title,pkg.id));
    options.value=chosen;
    const queue=$('followUpQueue');
    queue.replaceChildren();
    if(!data.queue.length)queue.textContent='No new or scheduled enquiries.';
    for(const row of data.queue){
      const button=document.createElement('button');
      button.type='button';button.className='lead';
      const due=row.follow_up_at ? (Date.parse(row.follow_up_at)<=Date.now()?'Overdue: ':'Due: ')+date(row.follow_up_at) : 'Needs triage';
      button.textContent=[row.reference,row.product||'General enquiry',due].join(' · ');
      button.addEventListener('click',()=>openLead(row.id));
      queue.append(button);
    }
    table($('leadOutcomes'),['Product page','Source','Website saves','Manual leads','WhatsApp received','Replied','Qualified','Quoted','Booked'],
      data.groups.map(r=>[r.page ? new URL(r.page).pathname : 'Unknown',r.source,r.website,r.manual,r.received,r.replied,r.qualified,r.quoted,r.booked]),
      'No enquiry records in this cohort.');
    table($('packageChatClicks'),['Package page','Consented sessions with a WhatsApp CTA click'],
      data.clicks.map(r=>[r.page,r.sessions]),'No recorded package CTA clicks in this period.');
  } catch { if(serial===overviewGeneration)$('followUpQueue').textContent='Follow-up and reports are temporarily unavailable.'; }
}
let chatRequestId, chatFingerprint;
$('startWhatsAppIntake').addEventListener('click',()=>{
  if(dirty()&&!confirm('Discard your unsaved status or notes?'))return;
  $('whatsappIntakeForm').reset();
  $('chatStatus').textContent='';
  chatRequestId=null;chatFingerprint=null;
  $('whatsappIntake').showModal();
});
$('cancelChat').addEventListener('click',()=>$('whatsappIntake').close());
$('whatsappIntakeForm').addEventListener('submit',async event=>{
  event.preventDefault();
  $('logChat').disabled=true;
  $('cancelChat').disabled=true;
  $('chatStatus').textContent='Logging received message…';
  try {
    const entry={reference:$('chatRef').value,phone:$('chatPhone').value,name:$('chatName').value,
      packageId:$('chatPackage').value,source:$('chatSource').value,route:$('chatRoute').value};
    const fingerprint=JSON.stringify(entry);
    if(chatFingerprint!==fingerprint){chatRequestId=crypto.randomUUID();chatFingerprint=fingerprint;}
    const result=await api('/api/whatsapp-intake',{method:'POST',headers:{'Content-Type':'application/json','X-RAAHHI-Request':'dashboard'},body:JSON.stringify({...entry,requestId:chatRequestId})});
    $('whatsappIntake').close();
    selected=null;
    await Promise.all([load(),loadOverview()]);
    await openLead(result.id);
    say(result.matched?'WhatsApp receipt logged on the existing enquiry.':'Received WhatsApp enquiry logged.');
  } catch(error){$('chatStatus').textContent=error.message;}
  finally{$('logChat').disabled=false;$('cancelChat').disabled=false;}
});
$('whatsappIntake').addEventListener('cancel',event=>{if($('logChat').disabled)event.preventDefault();});
