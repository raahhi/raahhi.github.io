import {readJSON,text} from '../shared/http.mjs';
import {campaignSource,chatReference,findPackage,manualSources,packageChoices,websiteReference} from '../shared/package-chat.mjs';

const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const normalizePhone = value => value.replace(/\D/g,'');
const sources = [...manualSources];

export async function logWhatsApp(request, env, user, reply) {
  let data, reference, phone, name, source, route, packageId;
  try {
    data = await readJSON(request,2500);
    reference = text(data.reference ?? '',32).toUpperCase();
    if (reference && !chatReference.test(reference) && !websiteReference.test(reference)) throw Error();
    const enteredPhone = text(data.phone,40,true);
    phone = normalizePhone(enteredPhone);
    if (!/^\+[1-9][\d ()-]+$/.test(enteredPhone) || !/^[1-9]\d{7,14}$/.test(phone) || !uuid.test(data.requestId)) throw Error();
    name = text(data.name ?? '',120);
    source = text(data.source ?? 'Unknown',30);
    route = text(data.route ?? '',8);
    packageId = text(data.packageId ?? '',100);
    if (!sources.includes(source) || !['','India','UAE'].includes(route) || (packageId && !findPackage(packageId))) throw Error();
  } catch { return reply({error:'invalid_whatsapp_entry'},400); }
  const db = env.DB, now = new Date().toISOString();
  const match = reference ? await db.prepare('SELECT id,phone,whatsapp_received_at FROM enquiries WHERE reference=? OR whatsapp_reference=?').bind(reference,reference).first() : null;
  if (match) {
    if (normalizePhone(match.phone) !== phone) return reply({error:'reference_phone_mismatch'},409);
    if (!match.whatsapp_received_at) await db.prepare(`UPDATE enquiries SET whatsapp_received_at=?,whatsapp_route=?,updated_at=?,updated_by=?,version=version+1
      WHERE id=? AND whatsapp_received_at IS NULL`).bind(now,route,now,user.email,match.id).run();
    return reply({id:match.id,matched:true});
  }
  if (websiteReference.test(reference)) return reply({error:'website_reference_not_found'},404);
  const context = chatReference.test(reference) ? await db.prepare('SELECT package_id,source,route FROM package_whatsapp_refs WHERE reference=? AND expires_at>?').bind(reference,Math.floor(Date.now()/1000)).first() : null;
  if (context && packageId && context.package_id !== packageId) return reply({error:'reference_package_mismatch'},409);
  const pkg = findPackage(context?.package_id || packageId);
  const id = crypto.randomUUID();
  const leadReference = 'RH-'+now.slice(0,10).replaceAll('-','')+'-'+id.replaceAll('-','').slice(0,12).toUpperCase();
  const result = await db.prepare(`INSERT OR IGNORE INTO enquiries
    (id,reference,request_id,request_hash,created_at,updated_at,kind,name,phone,product,page,details,updated_by,intake,lead_source,whatsapp_reference,whatsapp_received_at,whatsapp_route)
    VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,'manual_whatsapp',?,?,?,?)`).bind(
    id,leadReference,data.requestId,'manual_whatsapp',now,now,pkg?'holiday':'general',name||'WhatsApp enquiry','+'+phone,pkg?.title||'',
    pkg?.page||'',JSON.stringify(pkg?[['Enquiry type','Packages']]:[]),user.email,context?.source === 'Unknown' || !context ? source : context.source,
    reference||null,now,route||context?.route||''
  ).run();
  if (result.meta.changes) return reply({id,matched:false},201);
  const existing = await db.prepare('SELECT id,phone FROM enquiries WHERE request_id=? OR whatsapp_reference=?').bind(data.requestId,reference||null).first();
  if (!existing || normalizePhone(existing.phone) !== phone) return reply({error:'reference_phone_mismatch'},409);
  return reply({id:existing.id,matched:true});
}

export function readOutcomes(data) {
  const date = value => {
    if (value === '' || value === null) return null;
    if (typeof value !== 'string' || value.length !== 24 || !/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/.test(value) ||
        !Number.isFinite(Date.parse(value)) || new Date(value).toISOString() !== value) throw Error();
    return value;
  };
  if (!['pending','qualified','unqualified'].includes(data.qualification) ||
      ![data.replied,data.quoted].every(value => typeof value === 'boolean')) throw Error();
  return {qualification:data.qualification,replied:data.replied,quoted:data.quoted,
    followUp:date(data.followUp),bookingReference:text(data.bookingReference ?? '',100)};
}

export async function followUpOverview(env) {
  const db = env.DB, cutoff = new Date(Date.now()-30*86400000).toISOString();
  const [queue,cohort,clicks] = await Promise.all([
    db.prepare(`SELECT id,reference,product,status,follow_up_at FROM enquiries
      WHERE status NOT IN ('booked','closed') AND (follow_up_at IS NOT NULL OR status='new')
      ORDER BY COALESCE(follow_up_at,created_at),id LIMIT 20`).all(),
    db.prepare(`SELECT e.page,e.intake,e.status,e.lead_source,e.qualification,e.whatsapp_received_at,
      e.first_replied_at,e.quoted_at,
      (SELECT json_extract(value,'$[1]') FROM json_each(e.details) WHERE json_extract(value,'$[0]')='Campaign platform' LIMIT 1) AS platform,
      (SELECT json_extract(value,'$[1]') FROM json_each(e.details) WHERE json_extract(value,'$[0]')='Campaign medium' LIMIT 1) AS medium,
      (SELECT json_extract(value,'$[1]') FROM json_each(e.details) WHERE json_extract(value,'$[0]')='Campaign campaign' LIMIT 1) AS campaign
      FROM enquiries e WHERE e.created_at>=?`).bind(cutoff).all(),
    db.prepare(`SELECT page,COUNT(DISTINCT session_id) AS sessions FROM visitor_events
      WHERE received_at>=? AND type='package_whatsapp_click' AND page LIKE '/holidays/%/%/'
      GROUP BY page ORDER BY sessions DESC,page`).bind(cutoff).all()
  ]);
  const groups = new Map();
  for (const row of cohort.results) {
    const source = row.lead_source === 'Unknown' ? campaignSource(row.platform,row.campaign,row.medium,row.page) : row.lead_source;
    const key = JSON.stringify([row.page,source]);
    const group = groups.get(key) || {page:row.page,source,website:0,manual:0,received:0,replied:0,qualified:0,quoted:0,booked:0};
    if (row.intake === 'website') group.website++;
    else if (row.intake === 'manual_whatsapp') group.manual++;
    if (row.whatsapp_received_at) group.received++;
    if (row.first_replied_at) group.replied++;
    if (row.qualification === 'qualified') group.qualified++;
    if (row.quoted_at) group.quoted++;
    if (row.status === 'booked') group.booked++;
    groups.set(key,group);
  }
  return {packages:packageChoices,queue:queue.results,groups:[...groups.values()].sort((a,b)=>(b.website+b.manual)-(a.website+a.manual)),clicks:clicks.results};
}
