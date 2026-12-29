// Check the decision points in the static documents and the interactive option flow.
import assert from 'node:assert/strict';

const choices=[
  ['/activities/abu-dhabi/yas-island-theme-parks-pass/',4,/starting price covers one park/i,/Adventure Pass.*cancellation terms in writing/i],
  ['/activities/abu-dhabi/ferrari-world-abu-dhabi/',4,/starting price excludes transfers/i,/both visits on the same day.*confirm the dates and cancellation rules/i],
  ['/activities/dubai/burj-khalifa-top/',5,/levels 124 and 125.*148 requires a different ticket/i,/Sunrise.*bakery item.*Aquarium.*same day/i],
  ['/activities/dubai/evening-desert-safari/',4,/15:00–15:30.*16:30.*reserved area/,/Quad biking and sandboarding cost extra.*24 hours/i],
  ['/visas/united-arab-emirates/',3,/GCC citizens differ from those for residents/,/how long you can stay.*how many entries/i]
];
const inView=el=>{
  const b=el.getBoundingClientRect();
  return el===document.activeElement && el.contains(document.elementFromPoint(b.x+b.width/2,b.y+b.height/2));
};

export async function checkChoices(browser,origin){
  for(const [width,height,js] of [[390,844,false],[320,568,true],[390,844,true],[1440,900,true]]){
    const ctx=await browser.newContext({viewport:{width,height},javaScriptEnabled:js,serviceWorkers:'block',reducedMotion:'reduce'});
    const errors=[];
    try{
      await ctx.route('**/*',r=>{
        if(r.request().method()!=='GET')errors.push(r.request().method());
        return new URL(r.request().url()).origin===origin && r.request().method()==='GET' ? r.continue() : r.abort();
      });
      const p=await ctx.newPage();
      p.setDefaultTimeout(8000);
      p.on('pageerror',e=>errors.push(e.message));
      for(const [path,count,...expected] of choices){
        await p.goto(origin+path);
        const guide=p.locator('main .choice-guide');
        const table=guide.getByRole('table');
        assert(await table.isVisible(),path);
        assert.equal(await table.getAttribute('aria-labelledby'),await guide.locator('h2').getAttribute('id'));
        assert.equal(await table.locator('thead th[scope=col]').count(),2);
        assert.equal(await table.locator('tbody th[scope=row]').count(),count);
        assert.equal(await table.locator('tbody td').count(),count);
        assert(await table.evaluate(t=>t.scrollWidth<=t.clientWidth+1 && t.getBoundingClientRect().right<=innerWidth && t.getBoundingClientRect().x>=0),path);
        const copy=(await guide.textContent()).replace(/\s+/g,' ');
        for(const match of expected)assert.match(copy,match);
        if(path.startsWith('/visas/')){
          const links=await guide.locator('a').evaluateAll(as=>as.map(a=>a.href));
          assert.equal(links.length,5);
          assert(links.every(url=>/^https:\/\/(?:u\.ae\/|gdrfad\.gov\.ae\/en\/services\/)/.test(url)));
          assert(links[2].endsWith('ee043e4a-5c61-11ea-0320-0050569629e8'));
          assert(!(await p.content()).includes('/residence-visas/evisa-for-gcc-residents'));
          const answer=(await guide.locator('p').first().textContent()).trim();
          const schema=await p.locator('script[type="application/ld+json"]').textContent();
          assert(schema.includes(answer));
          continue;
        }
        const go=p.locator('.detail-heading .choice-link');
        const back=guide.locator('a.choice-link');
        const select=p.locator('main [data-product-option]');
        assert.equal(await back.getAttribute('href'),'#'+await select.getAttribute('id'));
        if(!js)continue;
        await go.press('Enter');
        assert(await guide.locator('h2').evaluate(inView),path+' table focus');
        await back.press('Enter');
        assert(await select.evaluate(inView),path+' option focus');
        assert.equal(p.url(),origin+path);
        if(path.startsWith('/activities/abu-dhabi/')){
          for(const [label,terms] of [[/Yas 1 day 2 park Tickets/,/charge of 100%/],[/2 Parks Adventure Pass/,/confirm cancellation, amendment and refund terms on enquiry/i],[/Ferrari World - (1 )?Day Pass/,/6 hours before/]]){
            const option=select.locator('option').filter({hasText:label}).first();
            await select.selectOption(await option.getAttribute('value'));
            const policies=await p.locator('main [data-cancellation-for]').allTextContents();
            assert(policies.length && policies.every(msg=>terms.test(msg)),path+' exact option terms '+label);
          }
          await select.selectOption('');
        }
      }
      assert.deepEqual(errors,[]);
      console.log('PASS five choice tables, references, terms and keyboard return',width,js?'interactive':'static');
    }finally{await ctx.close()}
  }
}
