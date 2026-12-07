import {json} from '../shared/http.mjs';
import {campaignSource,findPackage,whatsappRedirect,whatsappRoute} from '../shared/package-chat.mjs';

export async function openPackageChat(request, env, packageId, origin) {
  const pkg = findPackage(packageId);
  if (!pkg?.title) return json({error:'not_found'},404);
  if (!['GET','POST'].includes(request.method)) return json({error:'method_not_allowed'},405);
  let source = 'Unknown';
  if (request.method === 'POST') {
    if (request.headers.get('Origin') !== origin) return json({error:'origin_not_allowed'},403);
    const type = request.headers.get('Content-Type') || '';
    if (!type.startsWith('application/x-www-form-urlencoded') || Number(request.headers.get('Content-Length')) > 256)
      return json({error:'invalid_campaign'},400);
    // The website posts only the existing consented, allowlisted campaign labels.
    const reader = request.body?.getReader();
    try {
      let size = 0, body = '';
      const decoder = new TextDecoder();
      if (!reader) return json({error:'invalid_campaign'},400);
      for (;;) {
        const {done,value} = await reader.read();
        if (done) break;
        size += value.length;
        if (size > 256) { await reader.cancel(); return json({error:'invalid_campaign'},400); }
        body += decoder.decode(value,{stream:true});
      }
      const labels = new URLSearchParams(body+decoder.decode());
      const label = key => labels.getAll(key).length === 1 ? labels.get(key) : null;
      source = campaignSource(label('platform'),label('campaign'),label('medium'),pkg.page);
    } catch { return json({error:'invalid_campaign'},400); }
  }
  const route = whatsappRoute(request);
  const reference = 'WA-'+crypto.randomUUID().replaceAll('-','').slice(0,14).toUpperCase();
  const now = Math.floor(Date.now()/1000);
  try {
    await env.DB.batch([
      env.DB.prepare('DELETE FROM package_whatsapp_refs WHERE reference IN (SELECT reference FROM package_whatsapp_refs WHERE expires_at<=? ORDER BY expires_at LIMIT 50)').bind(now),
      env.DB.prepare(`INSERT INTO package_whatsapp_refs(reference,package_id,source,route,expires_at)
        SELECT ?,?,?,?,? WHERE (SELECT COUNT(*) FROM package_whatsapp_refs) < 10000`).bind(reference,packageId,source,route,now+7*86400)
    ]);
  } catch {
    // A chat can still be received and entered manually if storage is temporarily unavailable.
  }
  return whatsappRedirect(route,`Hello Raahhi Tours, I’d like to enquire about ${pkg.title}.\nWebsite reference: ${reference}`);
}
