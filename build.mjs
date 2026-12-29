import { createHash } from 'node:crypto';
import { createServer } from 'node:http';
import { readFile, readdir, mkdir, writeFile, rm } from 'node:fs/promises';
import { join, dirname } from 'node:path';
import { chromium } from 'playwright';
import { compileSiteAssets } from './scripts/site-assets.mjs';
import { loadLocalMedia } from './scripts/local-media.mjs';
import { responsiveMedia } from './scripts/responsive-media.mjs';
import { indexNowKey } from './scripts/indexnow.mjs';
import { faviconSvg as ivoryFavicon } from './workers/leads/favicon.mjs';
import {validateRegistry, registryAtRef, validatePublishedGraph} from './scripts/published-urls.mjs';

const ROOT = process.cwd();
const DIST = join(ROOT, 'dist');
const SOURCE_FILE = join(ROOT, 'source', 'raahhi-tours52.html');
const EXPECTED_ORIGIN = 'https://raahhi.com';
const EXPECTED_SITEMAP_URLS = 287;
const publishedURLs = JSON.parse(await readFile(join(ROOT, 'source', 'published-urls.json'), 'utf8'));
validateRegistry(publishedURLs, registryAtRef(process.env.RAAHHI_URL_BASELINE || 'HEAD'));
// Image errors can fire while the parser is still reading the page, before app.js loads.
// hydrate() drains this queue using the real fallback handler once the app is ready.
// Keep the loaded layout during normal startup. If the deferred code never
// runs, expose the email alternatives even on a stalled connection.
const EARLY_IMAGE_FALLBACK = `<script data-image-fallback-bootstrap>
window.__imgFallbackQueue=[];window.imgFallback=function(el){window.__imgFallbackQueue.push(el)};
(function(){
  var root=document.documentElement;
  root.setAttribute("data-boot","");
  // Layout hint only. The consent handler still owns every decision,
  // expiry, privacy signal and optional script. Never write a preference.
  try{
    if(!navigator.globalPrivacyControl && navigator.doNotTrack!=="1" &&
       /^(home|activity|holiday|visa)$/.test(root.dataset.prerendered) &&
       localStorage.getItem("raahhi.analytics.choice.v3")===null) root.setAttribute("data-choice-space","");
  }catch{}
  function done(){
    clearTimeout(timer);
    root.removeAttribute("data-boot");
    root.removeAttribute("data-choice-space");
    root.removeAttribute("data-offer-space");
  }
  var timer=setTimeout(done,8000);
  document.addEventListener("DOMContentLoaded",done,{once:true});
})();
</script>`;

function attachHydrationScripts(html, data = {}) {
  const branded = html.replace(/<link\b[^>]*\brel\s*=\s*(?:"(?:(?:shortcut|alternate)\s+)?icon"|'(?:(?:shortcut|alternate)\s+)?icon'|icon(?=[\s>]))[^>]*>/gi, '')
    .replace('</head>', '<link rel="alternate icon" type="image/png" href="/assets/raahhi-favicon-ivory.png"><link rel="icon" type="image/svg+xml" href="/assets/raahhi-favicon-ivory.svg"></head>');
  return assets.attach(branded, EARLY_IMAGE_FALLBACK, data.runtimeActivityId);
}

function extractAppScript(source) {
  const m = source.match(/<script id="appScript">([\s\S]*?)<\/script>/);
  if (!m) throw new Error('Could not locate #appScript in V52 source.');
  return { tag: m[0], js: m[1] };
}

function routeToFile(route) {
  if (route === '/') return join(DIST, 'index.html');
  const clean = route.replace(/^\/+|\/+$/g, '');
  return join(DIST, clean, 'index.html');
}

function sitemapUrlCount(xml) {
  return (xml.match(/<url>/g) || []).length;
}

const localMedia = await loadLocalMedia(ROOT);
const authorSource = await readFile(SOURCE_FILE, 'utf8');
let source = authorSource;
const appScript = extractAppScript(authorSource);
const brandFiles = new Map();
for (const filename of await readdir(join(ROOT, 'source', 'brand'))) {
  if (/\.(svg|webp)$/.test(filename)) brandFiles.set('/assets/brand/' + filename, await readFile(join(ROOT, 'source', 'brand', filename)));
}
if (!brandFiles.has('/assets/brand/raahhi-monogram-navy.svg') || !brandFiles.has('/assets/brand/raahhi-lockup-navy.svg')) throw new Error('Approved RAAHHI brand assets missing');
const fontFiles = new Map();
for (const filename of await readdir(join(ROOT, 'source', 'fonts'))) {
  if (filename.endsWith('.woff2') || filename.endsWith('-OFL.txt')) fontFiles.set('/assets/fonts/' + filename, await readFile(join(ROOT, 'source', 'fonts', filename)));
}
let assets;

await rm(DIST, { recursive: true, force: true });
await mkdir(DIST, { recursive: true });

const server = createServer((req, res) => {
  const font = fontFiles.get(new URL(req.url, 'http://localhost').pathname);
  if(font){ res.writeHead(200, {'Content-Type':req.url.endsWith('.woff2')?'font/woff2':'text/plain; charset=utf-8'});res.end(font);return; }
  const brand = brandFiles.get(new URL(req.url, 'http://localhost').pathname);
  if (brand) { res.writeHead(200, {'Content-Type':req.url.endsWith('.webp')?'image/webp':'image/svg+xml'}); res.end(brand); return; }
  const media = localMedia.files.get(new URL(req.url, 'http://localhost').pathname);
  if(media){ res.writeHead(200, {'Content-Type':'image/webp'}); res.end(media); return; }
  res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-store' });
  res.end(source);
});
await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
const { port } = server.address();
const localOrigin = 'http://127.0.0.1:' + port;

const browser = await chromium.launch({ headless: true });

async function snapshot(route) {
  const page = await browser.newPage();
  try {
    // The static images already carry srcset. Hydration gets the same map
    // in the cacheable catalogue instead of repeating it in every document.
    await page.addInitScript(media => { window.RAAHHI_MEDIA=media; }, localMedia.map);
    await page.goto(localOrigin + route + '?__prerender', { waitUntil: 'domcontentloaded', timeout: 45000 });
    await page.waitForSelector('#__prerender', { state: 'attached', timeout: 15000 });
    const detailKind = await page.evaluate(() => CURRENT.kind);
    if (['activity', 'holiday', 'visa', 'addon'].includes(detailKind)) {
      const main = page.locator('.page.active');
      const block = main.locator('.at-a-glance');
      if (await block.count() !== 1 || await block.locator('h2').textContent() !== 'At a glance') {
        throw new Error('Missing or duplicated At a glance block on ' + route);
      }
      if (!(await block.locator('.answer-lede').textContent())?.trim() || await block.locator('.key-facts dt').count() === 0) {
        throw new Error('Empty answer or facts on ' + route);
      }
      if (await block.locator('.freshness-summary').count() !== 1 || await main.locator('.sources-and-freshness').count() !== 1) {
        throw new Error('Missing source/freshness presentation on ' + route);
      }
      const dates = await main.locator('.freshness-summary time, .sources-and-freshness time').evaluateAll(els => els.map(el => ({iso:el.getAttribute('datetime'), text:el.textContent})));
      if (dates.some(d => !/^\d{4}-\d{2}-\d{2}$/.test(d.iso || '') || !d.text?.trim())) {
        throw new Error('Invalid recorded check date on ' + route);
      }
      const heading = main.locator('.detail-heading');
      if (await heading.locator('h1').count() !== 1 || await block.locator('.key-facts dd').count() > 6) {
        throw new Error('Missing product heading or excessive glance facts on ' + route);
      }
      const headingBeforeGallery = await heading.evaluate(el => !!(el.compareDocumentPosition(el.parentElement.querySelector('.detail-gallery')) & Node.DOCUMENT_POSITION_FOLLOWING));
      if (!headingBeforeGallery) throw new Error('Product heading must precede gallery on ' + route);
      const facts = await block.locator('.key-facts dd').allTextContents();
      if (facts.some(v => !v.trim() || /^[\sXx–—-]*$/.test(v))) {
        throw new Error('Empty or placeholder fact on ' + route);
      }
    }
    if (['category', 'comparison'].includes(detailKind)) {
      const result = await page.evaluate(() => {
        const expected = (CURRENT.kind === "category" ? categoryTours(CURRENT.category) : comparisonTours(CURRENT.comparison)).map(URLS.activity);
        const actual = [...document.querySelectorAll('.category-products tbody a, .comparison-table tbody th a')].map(a => a.getAttribute('href'));
        const graph = JSON.parse(document.querySelector('script[type="application/ld+json"]').textContent)['@graph'];
        const schema = graph.find(n => n['@type'] === 'ItemList');
        return {selectionValid:CURRENT.kind !== "comparison" || CURRENT.comparison.ids().length === expected.length, expected, actual, schema: schema.itemListElement.map(n => n.url || n.item?.url), count:schema.numberOfItems};
      });
      if(!result.selectionValid || result.expected.length < 3 || result.actual.length !== result.expected.length || new Set(result.actual).size !== result.actual.length || result.expected.some(url => !result.actual.includes(url))) {
        throw new Error('Incomplete collection product list: ' + route);
      }
      if(result.count !== result.expected.length || result.expected.some(url => !result.schema.includes(EXPECTED_ORIGIN + url))) throw new Error('Collection schema mismatch: ' + route);
    }
    const planning = await page.locator('.page.active .planning-links').evaluateAll(nodes => nodes.map(node => ({
      label:node.getAttribute('aria-label'),
      links:[...node.querySelectorAll('a')].map(a => ({href:a.getAttribute('href'), text:a.textContent.trim()})),
      visible:!node.closest('[hidden]') && node.getBoundingClientRect().width > 0
    })));
    const raw = await page.locator('#__prerender').textContent();
    if (!raw) throw new Error('Missing prerender payload for ' + route);
    const runtimeActivityId = await page.evaluate(() => CURRENT.kind === 'activity' ? CURRENT.t.id : null);
    const runtimeCatalogue = route === '/' ? await page.evaluate(() => ({
      tours: TOURS.map(t => ({...t, _cardSummary: activitySummaryText(t)})),
      searchOther: Object.fromEntries(ACTIVITY_SEARCH_INDEX.map(e => [e.t.id, e.other]))
    })) : null;
    const urlAudit = await page.evaluate(trackIndexNow => {
      const c=CURRENT;
      const doc=document.documentElement.cloneNode(true);
      doc.querySelectorAll('.page:not(.active), #__prerender').forEach(el=>el.remove());
      const id=c.kind === 'activity' || c.kind === 'addon' ? c.t.id : c.kind === 'holiday' ? c.p.id
        : c.kind === 'activityPage' ? c.dest+':'+c.page : c.kind === 'visa' ? slugify(c.v.country) : c.kind === 'category' ? (c.category.id || c.category.slug)
        : c.kind === 'comparison' ? c.comparison.slug : c.kind === 'attraction' ? c.attraction.id : c.kind === 'guide' ? c.key
        : ['activityDest','holidayDest','destinationHub'].includes(c.kind) ? c.dest : null;
      let indexNowContent = null;
      if (trackIndexNow) {
        const main = doc.querySelector('.page.active').cloneNode(true);
        // Prerendered controls contain generated IDs and date limits that are not page updates.
        main.querySelectorAll('.slideshow[id]').forEach(el => el.removeAttribute('id'));
        main.querySelectorAll('.slideshow [onclick]').forEach(el => el.removeAttribute('onclick'));
        main.querySelectorAll('.reveal').forEach(el => el.classList.remove('in'));
        main.querySelectorAll('input[type="date"], input[type="month"]').forEach(el => el.removeAttribute('min'));
        main.querySelectorAll('img[data-image-source]').forEach(el => {
          // The authoring image source stays stable even if the browser swaps a fallback.
          for (const name of ['src', 'srcset', 'sizes', 'data-src', 'data-srcset', 'data-fb', 'onerror']) el.removeAttribute(name);
          el.classList.remove('img-fallback');
        });
        indexNowContent = JSON.stringify({
          page: main.outerHTML,
          metadata: [...doc.querySelectorAll('head [data-seo]')].map(el => el.outerHTML)
        });
      }
      return {indexNowContent, pageId:c.kind+(id ? ':'+id : ''),canonical:doc.querySelector('link[rel="canonical"]')?.getAttribute('href'),
        ids:[...doc.querySelectorAll('[id]')].map(el=>el.id),
        links:[...doc.querySelectorAll('a[href]')].map(a=>({href:a.getAttribute('href'),rel:a.getAttribute('rel'),target:a.getAttribute('target')}))};
    }, Boolean(process.env.RAAHHI_INDEXNOW_MANIFEST));
    const {indexNowContent, ...audit} = urlAudit;
    const indexNowHash = indexNowContent && createHash('sha256').update(indexNowContent).digest('hex');
    return {...JSON.parse(raw), ...audit, indexNowHash, planning, runtimeActivityId, runtimeCatalogue};
  } finally {
    await page.close();
  }
}

async function writeBrandAssets() {
  await mkdir(join(DIST, 'assets'), { recursive: true });
  await mkdir(join(DIST, 'assets', 'brand'), { recursive: true });
  for (const [url, content] of brandFiles) await writeFile(join(DIST, url.slice(1)), content);
  const monogram = brandFiles.get('/assets/brand/raahhi-monogram-navy.svg').toString('utf8');
  const signature = brandFiles.get('/assets/brand/raahhi-signature-navy.webp');
  const lockup = '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 1320 640"><image width="1320" height="640" preserveAspectRatio="xMidYMid meet" href="data:image/webp;base64,' + signature.toString('base64') + '"/></svg>';
  const faviconSvg = '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 512 512"><rect width="512" height="512" rx="72" fill="#FBF9F4"/><svg x="64" y="64" width="384" height="384" viewBox="0 0 280 280">' + monogram.replace(/^<svg[^>]*>/, '').replace(/<\/svg>\s*$/, '') + '</svg></svg>';
  await writeFile(join(DIST, 'assets', 'raahhi-tours-favicon-v2.svg'), faviconSvg);
  const page = await browser.newPage();
  try {
    await page.setViewportSize({width:1320,height:640});
    await page.setContent('<html><style>html,body{margin:0;background:transparent}svg{display:block;width:1320px;height:640px}</style><body>' + lockup + '</body></html>');
    await page.screenshot({path:join(DIST,'assets','raahhi-tours-logo-v2.png'),omitBackground:true});
    await page.setViewportSize({width:512,height:512});
    await page.setContent('<html><style>html,body{margin:0}svg{display:block;width:512px;height:512px}</style><body>' + faviconSvg + '</body></html>');
    await page.screenshot({path:join(DIST,'assets','raahhi-tours-favicon-v2.png')});
    await page.setContent('<html><style>html,body{margin:0}svg{display:block;width:512px;height:512px}</style><body>' + ivoryFavicon + '</body></html>');
    await page.screenshot({path:join(DIST,'assets','raahhi-favicon-ivory.png'),omitBackground:true});
    await page.setViewportSize({width:180,height:180});
    await page.setContent('<html><style>html,body{margin:0}svg{display:block;width:180px;height:180px}</style><body>' + faviconSvg + '</body></html>');
    await page.screenshot({path:join(DIST,'assets','raahhi-tours-apple-touch-v2.png')});
  } finally {
    await page.close();
  }
}

try {
  source = await responsiveMedia(browser, authorSource, brandFiles, localMedia);
  const home = await snapshot('/');
  assets = await compileSiteAssets(source, appScript.js, home.runtimeCatalogue, publishedURLs.pages.map(page=>page.path), localMedia.map);
  if (home.siteUrl !== EXPECTED_ORIGIN) {
    throw new Error('Production origin mismatch: expected ' + EXPECTED_ORIGIN + ', got ' + home.siteUrl);
  }
  if (!Array.isArray(home.routes) || home.routes.length < EXPECTED_SITEMAP_URLS) {
    throw new Error('Unexpected route manifest: ' + (home.routes?.length ?? 'missing') + ' routes');
  }
  if (!home.sitemapXml || sitemapUrlCount(home.sitemapXml) !== EXPECTED_SITEMAP_URLS) {
    throw new Error('Expected ' + EXPECTED_SITEMAP_URLS + ' sitemap URLs, found ' + (home.sitemapXml ? sitemapUrlCount(home.sitemapXml) : 0));
  }
  if (!home.robotsTxt?.includes('Sitemap: ' + EXPECTED_ORIGIN + '/sitemap.xml')) {
    throw new Error('robots.txt does not point to the production sitemap.');
  }
  for (const bot of ['OAI-SearchBot', 'Claude-SearchBot', 'PerplexityBot', 'ChatGPT-User', 'Claude-User', 'Perplexity-User']) {
    if (!home.robotsTxt.includes('User-agent: ' + bot + '\nAllow: /\n')) {
      throw new Error('Missing explicit retrieval crawler policy for ' + bot);
    }
  }

  const routeResults = new Map([['/', home]]);
  const queue = home.routes.filter(r => r !== '/');
  const workers = Math.min(6, queue.length);
  let cursor = 0;
  await Promise.all(Array.from({ length: workers }, async () => {
    while (true) {
      const i = cursor++;
      if (i >= queue.length) break;
      const route = queue[i];
      routeResults.set(route, await snapshot(route));
    }
  }));

  const publishedURLAudit = validatePublishedGraph(publishedURLs, routeResults, home.sitemapPaths);

  // Planning links must lead to published routes and remain available without opening a disclosure.
  const published = new Set(home.routes), planningEdges = [];
  for (const [route, data] of routeResults) {
    for (const nav of data.planning || []) {
      if(!nav.visible || !nav.label || !nav.links.length) throw new Error('Hidden or empty planning links on ' + route);
      const seen = new Set();
      for (const link of nav.links) {
        if(!published.has(link.href) || link.href === route || !link.text || seen.has(link.href)) {
          throw new Error('Invalid planning link from ' + route + ' to ' + link.href);
        }
        seen.add(link.href);
        planningEdges.push({from:route, to:link.href});
      }
    }
    if (['activity', 'holiday', 'guide', 'guides', 'category', 'comparison', 'activityDest', 'holidayDest', 'destinationHub', 'countryHub', 'activityPage', 'attraction', 'addon'].includes(data.kind) && !(data.planning || []).length) {
      throw new Error('Missing contextual planning links on ' + route);
    }
  }
  for (const route of home.routes) {
    const data = routeResults.get(route);
    if (!data?.html) throw new Error('No HTML snapshot for ' + route);
    if (route === '/visas/') {
      const visaRoutes = home.routes.filter(r => /^\/visas\/[^/]+\/$/.test(r));
      const index = data.html.match(/<nav\b[^>]*id="visaDestinationIndex"[^>]*>([\s\S]*?)<\/nav>/)?.[1];
      const links = new Set([...((index || '').matchAll(/<a\b[^>]*href="([^"]+)"/g))].map(m => m[1]));
      if (visaRoutes.length !== 40 || links.size !== visaRoutes.length || visaRoutes.some(r => !links.has(r))) {
        throw new Error('Visa destination index must contain all 40 visa routes as anchor links.');
      }
    }
    const pageHtml = route === '/'
      ? data.html.replace('</head>', '<meta name="msvalidate.01" content="C531C691CE0B7D523484FAD14113D0EA">\n</head>')
      : data.html;
    const html = attachHydrationScripts(pageHtml, data);
    if (!html.includes('src="' + assets.scriptUrl + '"')) throw new Error('Hydration script missing from ' + route);
    if (!html.includes('data-prerendered=')) throw new Error('Static marker missing from ' + route);
    if (data.robots === 'index,follow') {
      const canonical = EXPECTED_ORIGIN + route;
      if (!html.includes('rel="canonical" href="' + canonical + '"')) throw new Error('Canonical mismatch on ' + route);
      if (!html.includes('property="og:url" content="' + canonical + '"')) throw new Error('og:url mismatch on ' + route);
    }
    const file = routeToFile(route);
    await mkdir(dirname(file), { recursive: true });
    await writeFile(file, html, 'utf8');
  }

  const notFound = await snapshot('/404.html');
  const notFoundHtml = attachHydrationScripts(notFound.html);
  await writeFile(join(DIST, '404.html'), notFoundHtml, 'utf8');

  await writeBrandAssets();
  await writeFile(join(DIST, 'assets', 'raahhi-favicon-ivory.svg'), ivoryFavicon);
  await mkdir(join(DIST, 'assets', 'fonts'), {recursive:true});
  for(const [url,content] of fontFiles) await writeFile(join(DIST,url.slice(1)),content);
  await mkdir(join(DIST, 'assets', 'media'), {recursive:true});
  for (const [url, content] of [...assets.files, ...localMedia.files]) await writeFile(join(DIST, url.slice(1)), content);
  // Preserve Bing's public ownership-verification file on every Pages deployment.
  await writeFile(join(DIST, 'BingSiteAuth.xml'), await readFile(join(ROOT, 'source', 'BingSiteAuth.xml')));
  await writeFile(join(DIST, 'robots.txt'), home.robotsTxt, 'utf8');
  await writeFile(join(DIST, 'sitemap.xml'), home.sitemapXml, 'utf8');
  await writeFile(join(DIST, indexNowKey + '.txt'), indexNowKey, 'utf8');
  if (process.env.RAAHHI_INDEXNOW_MANIFEST) {
    const manifest = Object.fromEntries(home.sitemapPaths.map(path => [path, routeResults.get(path).indexNowHash]));
    await writeFile(process.env.RAAHHI_INDEXNOW_MANIFEST, JSON.stringify(manifest) + '\n', 'utf8');
  }
  await writeFile(join(DIST, 'llms.txt'), home.llmsTxt || '', 'utf8');
  await writeFile(join(DIST, '.nojekyll'), '', 'utf8');
  await writeFile(join(DIST, 'CNAME'), 'raahhi.com\n', 'utf8');

  const report = {
    publishedURLAudit,
    assets: {...assets.report, localImageVariants:localMedia.files.size, localImageBytes:[...localMedia.files.values()].reduce((sum,b)=>sum+b.length,0)},
    source: 'raahhi-tours52.html',
    productionOrigin: home.siteUrl,
    generatedRoutes: home.routes.length,
    sitemapUrls: sitemapUrlCount(home.sitemapXml),
    intendedIndexableUrls: EXPECTED_SITEMAP_URLS,
    generated404: true,
    comparisonPages: [...routeResults.values()].filter(r => r.kind === "comparison").length,
    categoryPages: [...routeResults.values()].filter(r => r.kind === "category").length,
    planningLinkPages: [...routeResults.values()].filter(r => r.planning?.length).length,
    planningLinks: planningEdges.length,
    atAGlancePages: [...routeResults.values()].filter(r => ['activity', 'holiday', 'visa', 'addon'].includes(r.kind)).length,
    sourcesAndFreshnessPages: [...routeResults.values()].filter(r => ['activity', 'holiday', 'visa', 'addon'].includes(r.kind)).length
  };
  await writeFile(join(DIST, 'build-report.json'), JSON.stringify(report, null, 2) + '\n', 'utf8');
  console.log(JSON.stringify(report, null, 2));
} finally {
  await browser.close();
  server.close();
}
