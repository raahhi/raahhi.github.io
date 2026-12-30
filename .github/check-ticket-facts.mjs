// Scoped editorial assertions against real generated pages, including hydration.
// All requests stay on the loopback test server.
import assert from 'node:assert/strict';

const parks=[
  ['yas-island-theme-parks-pass',18,/four parks in Abu Dhabi/],
  ['ferrari-world-abu-dhabi',11,/Formula Rossa as closed for maintenance/],
  ['yas-waterworld',6,/water slides/],
  ['warner-bros-world',5,/Warner Bros\. World Abu Dhabi is an indoor/],
  ['seaworld-abu-dhabi',6,/marine life theme park/]
];
const decks='burj-khalifa-top';
const reviewed=[...parks,[decks,15,/levels 124 and 125/]];
const path=id=>'/activities/'+(id===decks?'dubai':'abu-dhabi')+'/'+id+'/';
const norm=t=>t.replace(/\s+/g,' ').trim();

export async function checkTicketFacts(browser,origin){
  for(const [width,js] of [[390,false],[390,true],[1440,true]]){
    const ctx=await browser.newContext({viewport:{width,height:900},javaScriptEnabled:js,serviceWorkers:'block'});
    const errors=[];
    try{
      await ctx.route('**/*',r=>{
        const q=r.request();
        if(q.method()!=='GET')errors.push(q.method());
        return q.method()==='GET' && new URL(q.url()).origin===origin ? r.continue() : r.abort();
      });
      const p=await ctx.newPage();
      p.on('pageerror',e=>errors.push(e.message));
      p.setDefaultTimeout(8000);
      const summaries=new Map();
      for(const [id,n,headline] of reviewed){
        await p.goto(origin+path(id));
        const answer=norm(await p.locator('main .at-a-glance .answer-lede').textContent());
        summaries.set(id,answer);
        assert.match(answer,headline);
        assert.doesNotMatch(answer,/Bros\.$|…$/);
        for(const key of ['meta[name=description]','meta[property="og:description"]','meta[name="twitter:description"]']){
          assert.equal(norm(await p.locator(key).getAttribute('content')),answer,id+' '+key);
        }
        const graph=JSON.parse(await p.locator('script[type="application/ld+json"]').textContent())['@graph'];
        const page=graph.find(n=>n['@type']==='WebPage');
        const product=graph.find(n=>n['@id']===page.mainEntity['@id']);
        const main=norm(await p.locator('main').textContent());
        assert.equal(page.description,answer);
        assert(product.description.startsWith(answer) && main.includes(norm(product.description)),id+' answer is visible');
        const citations=await p.locator('main .sources-and-freshness .source-list a').evaluateAll(links=>links.map(a=>a.href));
        assert(citations.length && citations.every(h=>page.citation.includes(h)),id+' citations');
        assert(await p.locator('.freshness-summary time[datetime="2026-12-30"]').count());
        assert.doesNotMatch(main,/Options for SKY|Rooftop dinner\?|every ride across|Even the 'from Dubai'/i);
        if(id==='yas-waterworld'){
          const pickup=p.locator('.qa-answer a[href="#activity-pickup"]');
          assert.equal(await pickup.count(),1,'Keep the pickup shortcut in the Waterworld FAQ');
          assert.equal(await p.locator('h2#activity-pickup').count(),1);
        }
        if(id==='ferrari-world-abu-dhabi'){
          assert.doesNotMatch(main,/checked on 1 October 2026|27 Sep 2026/i);
          assert.equal((main.match(/Is Formula Rossa (running|operating)\?/g)||[]).length,1);
        }
        const select=p.locator('main [data-product-option]');
        assert.equal(await select.locator('option').count(),n+1);
        if(!js)continue;
        assert.equal(await p.evaluate(()=>activitySummaryText(CURRENT.t)),answer);
        const opts=await select.locator('option').evaluateAll(o=>o.slice(1).map(el=>[el.value,el.textContent]));
        if(id===decks)assert(opts.every(([,label])=>/124 & 125/.test(label)&&!/SKY|148|Rooftop/i.test(label)));
        const note=p.locator('.product-option-details .ticket-transfer');
        let conflicts=0;
        for(const [value,label] of opts){
          await select.selectOption(value);
          const wording=await note.textContent();
          assert.match(wording,/without transfer/i.test(label)?/own transport/:/confirm/);
          if(wording.includes('conflicts')){
            conflicts++;
            assert.match(label,/Ferrari World - Day Pass · (Sharing|Private) transfer/);
            assert.match(await p.locator('.option-exclusions').textContent(),/Transfers\./);
          }
          assert.equal(await p.locator('#activity-inclusions + .ticket-transfer').textContent(),wording);
        }
        assert.equal(conflicts,id===parks[0][0]?2:0,id+' conflicting transfer exclusions');
        await select.selectOption('');
        assert.equal(await note.count(),0);
        assert(!await p.locator('#activity-inclusions + .ticket-transfer').isVisible());
      }
      await p.goto(origin+'/guides/dubai-landmarks/');
      const viewpoints=p.locator('.qa-item').filter({hasText:'Which Dubai landmarks are viewpoints over the city?'});
      assert.equal(await viewpoints.locator('a[href="'+path(decks)+'"]').count(),1,'Burj remains a viewpoint');
      await p.goto(origin+'/guides/abu-dhabi-theme-parks/');
      const comparison=norm(await p.locator('main table').first().textContent());
      for(const [id] of parks)assert(comparison.includes(summaries.get(id)),id+' in park guide');
      await p.goto(origin+'/activities/abu-dhabi/');
      for(const [id] of parks){
        const card=p.locator('.product-card').filter({has:p.locator('a[href="'+path(id)+'"]')}).first();
        assert.equal(norm(await card.locator('.pc-summary').textContent()),summaries.get(id),id+' on destination');
      }
      if(js){
        for(const [name,summary] of [['Warner Bros. World','Warner Bros. World is indoors.'],['St. Regis','Near St. Regis on the island.']]){
          assert.equal(await p.evaluate(desc=>activitySummaryText({description:desc+' Second sentence.'}),summary),summary,name);
        }
      }
      assert.deepEqual(errors,[]);
      console.log('PASS six ticket pages, 61 choices, citations, guide and cards',width,js?'interactive':'static');
    }finally{await ctx.close()}
  }
}
