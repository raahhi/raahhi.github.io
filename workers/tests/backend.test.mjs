import {test,before} from 'node:test';
import assert from 'node:assert/strict';
import {DatabaseSync} from 'node:sqlite';
import {readFile,mkdtemp,rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {build} from 'esbuild';
import {handle as intake} from '../enquiries/index.mjs';
let leads,csvCell,keys,jwk;
const root=new URL('../',import.meta.url);
class DB {
  constructor(sql){this.db=new DatabaseSync(':memory:');this.db.exec(sql);}
  prepare(sql){const db=this.db;let args=[];const statement={bind(...v){args=v;return statement;},async first(){return db.prepare(sql).get(...args)||null;},async all(){return {results:db.prepare(sql).all(...args)};},async run(){const r=db.prepare(sql).run(...args);return {meta:{changes:Number(r.changes)}};}};return statement;}
  async batch(statements){this.db.exec('BEGIN');try{const result=[];for(const s of statements)result.push(await s.run());this.db.exec('COMMIT');return result;}catch(e){this.db.exec('ROLLBACK');throw e;}}
}
let schema;
before(async()=>{schema=await readFile(new URL('migrations/0001_enquiries.sql',root),'utf8')+await readFile(new URL('migrations/0002_visitor_activity.sql',root),'utf8')+await readFile(new URL('migrations/0003_visitor_network_details.sql',root),'utf8')+await readFile(new URL('migrations/0004_visitor_device_inference.sql',root),'utf8')+await readFile(new URL('migrations/0005_package_whatsapp.sql',root),'utf8');const dir=await mkdtemp(join(tmpdir(),'raahhi-workers-'));try{await build({entryPoints:[new URL('leads/index.mjs',root).pathname],outfile:join(dir,'leads.mjs'),bundle:true,format:'esm',platform:'neutral',loader:{'.html':'text','.js':'text'}});({handle:leads,csvCell}=await import('file://'+join(dir,'leads.mjs')));}finally{await rm(dir,{recursive:true,force:true});}keys=await crypto.subtle.generateKey({name:'RSASSA-PKCS1-v1_5',modulusLength:2048,publicExponent:new Uint8Array([1,0,1]),hash:'SHA-256'},true,['sign','verify']);jwk={...await crypto.subtle.exportKey('jwk',keys.publicKey),kid:'test-key'};});
function env(){return {DB:new DB(schema),TURNSTILE_SECRET:'test-only-secret-not-a-production-credential'};}
const proof=async()=>new Response(JSON.stringify({success:true,hostname:'raahhi.com',action:'enquiry'}));
function body(overrides={}){return {requestId:crypto.randomUUID(),kind:'contact',name:'Test Customer',phone:'+91 9876543210',email:'test@example.com',product:'Desert Safari',page:'https://raahhi.com/contact/',details:[['Message','A family travel enquiry.']],turnstileToken:'test-only-token',...overrides};}
function post(data,origin='https://raahhi.com',ip=crypto.randomUUID()){return new Request('https://api.test/api/enquiries',{method:'POST',headers:{Origin:origin,'Content-Type':'application/json','CF-Connecting-IP':ip},body:JSON.stringify(data)});}
const b64=value=>Buffer.from(typeof value==='string'?value:JSON.stringify(value)).toString('base64url');
async function jwt(overrides={}){const now=Math.floor(Date.now()/1000),header=b64({alg:'RS256',kid:'test-key'}),payload=b64({iss:'https://broken-cell-af0b.cloudflareaccess.com',aud:['107ea63d11aceae9580acda33b01d5b9ed50092d2dddfaedcbd95595049ad1ae'],iat:now,exp:now+3600,email:'owner@example.com',sub:'test-user',...overrides});const input=header+'.'+payload,signature=await crypto.subtle.sign('RSASSA-PKCS1-v1_5',keys.privateKey,new TextEncoder().encode(input));return input+'.'+Buffer.from(signature).toString('base64url');}
const certs=async()=>new Response(JSON.stringify({keys:[jwk]}));
async function dashboard(path,token,options={}){return new Request('https://leads.raahhi.com'+path,{...options,headers:{'Cf-Access-Jwt-Assertion':token,...options.headers}});}
test('origin, content type, validation and payload size reject before verification or storage',async()=>{const e=env();let calls=0;const mock=async()=>{calls++;return proof();};for(const [data,status] of [[body({phone:'abc'}),400],[body({email:'bad'}),400],[body({kind:'admin'}),400],[body({website:'spam'}),400],[body({page:'https://evil.test/'}),400],[body({details:[['x','x'.repeat(20001)]]}),413]])assert.equal((await intake(post(data),e,mock)).status,status);assert.equal((await intake(post(body(),'https://evil.test'),e,mock)).status,403);assert.equal(calls,0);assert.equal(e.DB.db.prepare('SELECT count(*) AS n FROM enquiries').get().n,0);});
test('real Siteverify response must match success, hostname and action; fails closed on outage',async()=>{for(const value of [{success:false},{success:true,hostname:'evil.test',action:'enquiry'},{success:true,hostname:'raahhi.com',action:'other'}])assert.equal((await intake(post(body()),env(),async()=>new Response(JSON.stringify(value)))).status,400);assert.equal((await intake(post(body()),env(),async()=>{throw Error('offline');})).status,503);});
test('save, idempotent retry and conflict; no raw IP or enquiry data in response',async()=>{const e=env(),data=body({name:'<script>alert(1)</script>',page:'https://raahhi.com/contact/?email=private@example.com#secret'});const a=await intake(post(data),e,proof);assert.equal(a.status,201);const r=await a.json();assert.match(r.reference,/^RH-\d{8}-[0-9A-F]{12}$/);assert.deepEqual(Object.keys(r).sort(),['reference','saved']);const again=await intake(post(data),e,proof);assert.equal((await again.json()).reference,r.reference);assert.equal((await intake(post({...data,name:'Changed'}),e,proof)).status,409);const row=e.DB.db.prepare('SELECT * FROM enquiries').get();assert.equal(row.page,'https://raahhi.com/contact/');assert.equal(row.status,'new');assert.equal(row.notification_status,'not_configured');assert(!JSON.stringify(row).includes('CF-Connecting-IP'));});
test('rate cap stops sixth distinct enquiry from the same address within a minute',async()=>{const e=env();for(let i=0;i<5;i++)assert.equal((await intake(post(body(),'https://raahhi.com','192.0.2.1'),e,proof)).status,201);assert.equal((await intake(post(body(),'https://raahhi.com','192.0.2.1'),e,proof)).status,429);assert.equal(e.DB.db.prepare('SELECT count(*) AS n FROM enquiries').get().n,5);});
test('the WhatsApp shortcut uses the Cloudflare country and never caches the redirect',async()=>{
  for(const [country,phone] of [['IN','912066838876'],['AE','97142087474'],['GB','97142087474'],[undefined,'97142087474']]){
    const request=new Request('https://api.test/whatsapp?country=IN',{headers:{'CF-IPCountry':'IN'}});
    if(country)Object.defineProperty(request,'cf',{value:{country}});
    const response=await intake(request,{});
    assert.equal(response.status,302);
    assert.equal(response.headers.get('Location'),'https://wa.me/'+phone);
    assert.equal(response.headers.get('Cache-Control'),'no-store');
  }
  const post=new Request('https://api.test/whatsapp',{method:'POST'});
  assert.equal((await intake(post,{})).status,405);
});
test('public API health and CORS disclose no leads',async()=>{const e=env();assert.equal((await intake(new Request('https://api.test/health'),e)).status,200);assert.equal((await intake(new Request('https://api.test/api/leads'),e)).status,404);const p=await intake(new Request('https://api.test/api/enquiries',{method:'OPTIONS',headers:{Origin:'https://raahhi.com'}}),e);assert.equal(p.status,204);assert.equal(p.headers.get('Access-Control-Allow-Origin'),'https://raahhi.com');});
test('dashboard and scripts require signed valid Access JWT; alternate hosts redirect without data',async()=>{const e=env();for(const path of ['/','/dashboard.js','/visitors.js','/api/leads','/api/export','/api/visitors','/api/visitor-stats'])assert.equal((await leads(new Request('https://leads.raahhi.com'+path),e,certs)).status,401);for(const claims of [{exp:1},{aud:['wrong']},{iss:'https://evil.test'},{email:''}])assert.equal((await leads(await dashboard('/api/leads',await jwt(claims)),e,certs)).status,401);const valid=await jwt();const forged=valid.split('.');forged[1]=b64({email:'attacker@example.com'});assert.equal((await leads(await dashboard('/api/leads',forged.join('.')),e,certs)).status,401);const alternate=await leads(new Request('https://other.workers.dev/api/leads'),e,certs);assert.equal(alternate.status,302);assert.equal(alternate.headers.get('Location'),'https://leads.raahhi.com/');assert.equal((await leads(await dashboard('/',valid),e,certs)).status,200);});
test('authenticated lead listing, search, notes, CSRF and optimistic version conflict',async()=>{const e=env();await intake(post(body()),e,proof);const token=await jwt(),row=e.DB.db.prepare('SELECT * FROM enquiries').get();const listing=await leads(await dashboard('/api/leads?q=Customer',token),e,certs);assert.equal((await listing.json()).leads.length,1);assert.equal((await (await leads(await dashboard('/api/leads?q=%25',token),e,certs)).json()).leads.length,0);assert.equal((await leads(await dashboard('/api/leads/'+row.id,token,{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({status:'contacted',notes:'Called',version:1})}),e,certs)).status,403);const options={method:'POST',headers:{Origin:'https://leads.raahhi.com','X-RAAHHI-Request':'dashboard','Content-Type':'application/json'},body:JSON.stringify({status:'follow_up',notes:'Quotation shared',version:1})};assert.equal((await leads(await dashboard('/api/leads/'+row.id,token,options),e,certs)).status,200);assert.equal((await leads(await dashboard('/api/leads/'+row.id,token,options),e,certs)).status,409);const saved=await (await leads(await dashboard('/api/leads/'+row.id,token),e,certs)).json();assert.equal(saved.notes,'Quotation shared');assert.equal(saved.updated_by,'owner@example.com');assert(!('request_hash' in saved));});
test('CSV protects spreadsheet formulas, quoting and line breaks',async()=>{for(const value of ['=HYPERLINK("https://evil.test")','  +cmd','@SUM(1)','-1','\ttext'])assert(csvCell(value).startsWith('"\''));assert.equal(csvCell('a"b'),'"a""b"');const e=env();await intake(post(body({name:'=SUM(1)'})),e,proof);const result=await leads(await dashboard('/api/export',await jwt()),e,certs);assert.equal(result.status,200);assert((await result.text()).includes('"\'=SUM(1)"'));});

test('owner can read independent visitor sessions and analytics script after JWT authentication',async()=>{const e=env(),sessionId=crypto.randomUUID(),data={sessionId,consent:true,device:'mobile',source:'Direct / unknown',events:[{id:crypto.randomUUID(),sequence:1,at:new Date().toISOString(),type:'page_view',page:'/',seconds:0,scroll:0}]};const received=await intake(new Request('https://api.test/api/activity',{method:'POST',headers:{Origin:'https://raahhi.com','Content-Type':'application/json'},body:JSON.stringify(data)}),e);assert.equal(received.status,202);const token=await jwt();const listing=await leads(await dashboard('/api/visitors',token),e,certs);assert.equal((await listing.json()).sessions[0].id,sessionId);const stats=await leads(await dashboard('/api/visitor-stats',token),e,certs);assert.equal((await stats.json()).totals.sessions,1);const detail=await leads(await dashboard('/api/visitors/'+sessionId,token),e,certs);assert.equal((await detail.json()).events.length,1);assert.equal((await leads(await dashboard('/visitors.js',token),e,certs)).status,200);assert.equal(e.DB.db.prepare('SELECT COUNT(*) n FROM enquiries').get().n,0);});

test('versioned enquiry validates category and exposes it under the saved reference',async()=>{
  const e=env();
  for(const invalid of [{},{category:'Other'},{category:'Visas',details:[['Enquiry type','Packages']]}])
    assert.equal((await intake(post(body({enquiryVersion:2,...invalid})),e,proof)).status,400);
  const response=await intake(post(body({enquiryVersion:2,category:'Packages',details:[['Enquiry type','Packages'],['Message','Trip request']]})),e,proof);
  assert.equal(response.status,201);
  const {reference}=await response.json();
  const row=e.DB.db.prepare('SELECT id FROM enquiries WHERE reference=?').get(reference);
  const detail=await (await leads(await dashboard('/api/leads/'+row.id,await jwt()),e,certs)).json();
  assert.equal(detail.reference,reference);
  assert.deepEqual(detail.details[0],['Enquiry type','Packages']);
});

test('package WhatsApp click only creates temporary context, then staff logs real messages and outcomes',async()=>{
  const e=env(), token=await jwt();
  const path='/whatsapp/package/dubai-grand-stopover';
  const request=new Request('https://api.test'+path,{method:'POST',headers:{Origin:'https://raahhi.com','Content-Type':'application/x-www-form-urlencoded'},body:'platform=Facebook&campaign=dubai_holiday_launch'});
  Object.defineProperty(request,'cf',{value:{country:'IN'}});
  const redirect=await intake(request,e);
  assert.equal(redirect.status,302);
  const destination=new URL(redirect.headers.get('Location'));
  assert.equal(destination.pathname,'/912066838876');
  assert.match(destination.searchParams.get('text'),/Dubai Grand Stopover Experience/);
  const reference=destination.searchParams.get('text').match(/WA-[A-F0-9]{14}/)[0];
  assert(!destination.href.includes('dubai_holiday_launch'));
  assert.equal(e.DB.db.prepare('SELECT count(*) AS n FROM enquiries').get().n,0);
  const intl=await intake(new Request('https://api.test'+path+'?platform=Facebook&campaign=dubai_holiday_launch'),e);
  assert.equal(new URL(intl.headers.get('Location')).pathname,'/97142087474');
  assert.equal(e.DB.db.prepare("SELECT count(*) AS n FROM package_whatsapp_refs WHERE source='Unknown'").get().n,1);
  assert.equal((await intake(new Request('https://api.test/whatsapp/package/missing'),e)).status,404);
  const entry={requestId:crypto.randomUUID(),reference,phone:'+919876543210',name:'Local test',source:'Unknown',route:''};
  const send=async (url,data,headers={Origin:'https://leads.raahhi.com','X-RAAHHI-Request':'dashboard','Content-Type':'application/json'})=>leads(await dashboard(url,token,{method:'POST',headers,body:JSON.stringify(data)}),e,certs);
  assert.equal((await send('/api/whatsapp-intake',entry,{'Content-Type':'application/json'})).status,403);
  const first=await send('/api/whatsapp-intake',entry);
  assert.equal(first.status,201);
  const {id}=await first.json();
  assert.equal((await (await send('/api/whatsapp-intake',{...entry,requestId:crypto.randomUUID()})).json()).id,id);
  assert.equal((await send('/api/whatsapp-intake',{...entry,phone:'+919876543211'})).status,409);
  const record=e.DB.db.prepare('SELECT * FROM enquiries WHERE id=?').get(id);
  assert.equal(record.page,'https://raahhi.com/holidays/dubai/dubai-grand-stopover/');
  assert.equal(record.lead_source,'Meta Ads · Facebook');
  assert.equal(record.whatsapp_route,'India');
  const when=new Date(Date.now()+3600000).toISOString();
  assert.equal((await send('/api/leads/'+id,{version:1,status:'follow_up',notes:'',outcomes:{qualification:'qualified',replied:true,quoted:true,followUp:when,bookingReference:''}})).status,200);
  let summary=await (await leads(await dashboard('/api/follow-up',token),e,certs)).json();
  assert.equal(summary.queue[0].follow_up_at,when);
  assert.equal(summary.groups[0].manual,1);
  assert.equal(summary.groups[0].website,0);
  assert.equal(summary.groups[0].quoted,1);
  assert.equal(summary.groups[0].qualified,1);
  const saved=await (await intake(post(body({phone:'+919876543210'})),e,proof)).json();
  const attach=await send('/api/whatsapp-intake',{...entry,requestId:crypto.randomUUID(),reference:saved.reference});
  assert.equal(attach.status,200);
  assert.equal((await attach.json()).matched,true);
  const manual=await send('/api/whatsapp-intake',{...entry,requestId:crypto.randomUUID(),reference:'',source:'Meta Ads'});
  assert.equal(manual.status,201);
  assert.equal(e.DB.db.prepare('SELECT count(*) n FROM enquiries').get().n,3);
  summary=await (await leads(await dashboard('/api/follow-up',token),e,certs)).json();
  assert.equal(summary.groups.reduce((n,row)=>n+row.website,0),1);
  assert.equal(summary.groups.reduce((n,row)=>n+row.received,0),3);
});

test('Mumbai Google CPC survives direct or saved receipt only on its package and exact labels',async()=>{
  const e=env(),token=await jwt(),slug='dubai-city-safari-value';
  const page='https://raahhi.com/holidays/dubai/'+slug+'/',campaign='mumbai_city_safari_feb2027';
  const label='Google Ads · Mumbai City & Safari',params=new URLSearchParams({platform:'Google',medium:'cpc',campaign});
  async function open(id,body,country){
    const request=new Request('https://api.test/whatsapp/package/'+id,{method:'POST',headers:{Origin:'https://raahhi.com','Content-Type':'application/x-www-form-urlencoded'},body});
    Object.defineProperty(request,'cf',{value:{country}});
    const response=await intake(request,e);assert.equal(response.status,302);
    const link=new URL(response.headers.get('Location'));
    assert.equal(link.pathname,country==='IN'?'/912066838876':'/97142087474');
    const ref=link.searchParams.get('text').match(/WA-[0-9A-F]{14}/)[0];
    assert(!link.href.includes(campaign));assert.deepEqual([...link.searchParams.keys()],['text']);
    return e.DB.db.prepare('SELECT reference,source FROM package_whatsapp_refs WHERE reference=?').get(ref);
  }
  for(const [id,form] of [[slug,'platform=Google&campaign='+campaign],[slug,params+'&medium=social'],
    [slug,params+'&campaign=other'],[slug,params.toString().replace('=cpc','=organic')],
    [slug,params.toString().replace(campaign,'other')],['dubai-grand-stopover',params]]){
    assert.equal((await open(id,form,'AE')).source,'Unknown');
  }
  const direct=await open(slug,params,'IN');assert.equal(direct.source,label);
  assert.equal(e.DB.db.prepare('SELECT COUNT(*) n FROM enquiries').get().n,0);
  const phone='+910000000000';
  async function receive(reference,number=phone){
    const entry={requestId:crypto.randomUUID(),reference,phone:number,source:'Unknown'};
    return leads(await dashboard('/api/whatsapp-intake',token,{method:'POST',headers:{Origin:'https://leads.raahhi.com','X-RAAHHI-Request':'dashboard','Content-Type':'application/json'},body:JSON.stringify(entry)}),e,certs);
  }
  const first=await receive(direct.reference);assert.equal(first.status,201);
  const {id}=await first.json();assert.equal((await (await receive(direct.reference)).json()).id,id);
  assert.equal((await receive(direct.reference,'+12025550124')).status,409);
  const manual=await (await leads(await dashboard('/api/leads/'+id,token),e,certs)).json();
  assert.equal(manual.lead_source,label);
  const details=[['Campaign platform','Google'],['Campaign medium','cpc'],['Campaign campaign',campaign]];
  const save=body({kind:'holiday',phone,page,details});
  const saved=await intake(post(save),e,proof);assert.equal(saved.status,201);
  const {reference}=await saved.json();assert.equal((await (await intake(post(save),e,proof)).json()).reference,reference);
  const groups=async()=>(await (await leads(await dashboard('/api/follow-up',token),e,certs)).json()).groups;
  const before=(await groups()).find(g=>g.source===label);
  assert.deepEqual([before.manual,before.website,before.received],[1,1,1]);
  assert.equal((await (await receive(reference)).json()).matched,true);
  assert.equal((await receive(reference,'+12025550124')).status,409);
  await receive(reference);
  const after=(await groups()).find(g=>g.source===label);
  assert.deepEqual([after.manual,after.website,after.received],[1,1,2]);
  for(const invalid of [{page:'https://raahhi.com/contact/'},{details:details.filter(([k])=>k!=='Campaign medium')}]){
    assert.equal((await intake(post(body({kind:'holiday',phone,page,details,...invalid})),e,proof)).status,201);
  }
  assert.equal((await groups()).find(g=>g.source===label).website,1);
});
