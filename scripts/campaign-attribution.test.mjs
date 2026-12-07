import {test} from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import {readFileSync} from 'node:fs';
const script=readFileSync(new URL('./campaign-attribution.js',import.meta.url),'utf8');
const query='?utm_source=ig&utm_medium=paid_social&utm_campaign=dubai_holiday_launch_202611&utm_content=dubai_quote_v1&utm_id=123456789&utm_term=234567891&ad_id=345678912&fbclid=PRIVATE_CLICK&email=PRIVATE_EMAIL';
function setup({consent='allow',blocked=false,search=query,stored=new Map(),pathname='/holidays/dubai/dubai-city-safari-value/',live=true,dnt='0'}={}){
 const local=new Map([['raahhi.analytics.choice.v3',JSON.stringify({value:consent,at:Date.now()})]]);
 const storage=map=>({getItem:k=>map.get(k)||null,setItem:(k,v)=>map.set(k,v),removeItem:k=>map.delete(k)});
 const ctx={window:{},navigator:{globalPrivacyControl:blocked,doNotTrack:dnt},localStorage:storage(local),sessionStorage:storage(stored),location:{search,pathname},isDubaiCityPilot:()=>live&&new URLSearchParams(search).get('offer')==='mumbai',URLSearchParams,Date};vm.runInNewContext(script,ctx);return {api:ctx.window.raahhiCampaign,stored,ctx};
}
test('only known labels and numeric ad IDs survive into enquiry details',()=>{const {api,stored}=setup();const value=api.get();assert.equal(value.platform,'Instagram');assert.equal(value.adId,'345678912');const details=JSON.stringify(api.details());assert(details.includes('dubai_holiday_launch_202611'));assert(!details.includes('PRIVATE'));assert(!JSON.stringify([...stored]).includes('PRIVATE'));});
test('attribution survives clean navigation and expires after 30 minutes',()=>{const first=setup();first.api.get();const second=setup({search:'',stored:first.stored});assert.equal(second.api.get().campaign,'dubai_holiday_launch_202611');const saved=JSON.parse(first.stored.get('raahhi.campaign.v1'));saved.at-=31*60000;first.stored.set('raahhi.campaign.v1',JSON.stringify(saved));assert.equal(second.api.get(),null);});
test('decline and browser privacy signals prevent capture and clear stored labels',()=>{for(const options of [{consent:'decline'},{blocked:true}]){const {api,stored}=setup({...options,stored:new Map([['raahhi.campaign.v1','private']])});assert.equal(api.get(),null);assert.equal(stored.size,0);}});
test('unknown campaigns and nonnumeric IDs are excluded',()=>{assert.equal(setup({search:query.replace('dubai_holiday_launch_202611','someone@example.com')}).api.get(),null);const {api}=setup({search:query.replace('345678912','someone@example.com')});assert.equal(api.get().adId,undefined);});

const mumbaiPath='/holidays/dubai/dubai-city-safari-value/';
const mumbaiPage='https://raahhi.com'+mumbaiPath;
const google='?offer=mumbai&utm_source=google&utm_medium=cpc&utm_campaign=mumbai_city_safari_feb2027';
const labels={platform:'Google',medium:'cpc',campaign:'mumbai_city_safari_feb2027'};

test('Google CPC records only the three coarse labels on the live dated package',()=>{
  const {api,stored}=setup({search:google+'&utm_id=123456&ad_id=234567&utm_content=unused'});
  assert.deepEqual({...api.get()},labels);
  assert.deepEqual(Object.fromEntries(api.details('holiday',mumbaiPage)),{
    'Campaign platform':'Google','Campaign medium':'cpc','Campaign campaign':labels.campaign
  });
  assert.equal(api.details('contact',mumbaiPage).length,0);
  assert.equal(api.details('holiday','https://raahhi.com/contact/').length,0);
  assert(!JSON.stringify([...stored]).includes('123456'));
  assert.deepEqual({...setup({stored,search:'?offer=mumbai'}).api.get()},labels);
  assert.equal(setup({stored,search:'',pathname:'/contact/'}).api.get(),null);
  assert.deepEqual({...setup({stored,search:'?offer=mumbai'}).api.get()},labels);
});

test('new explicit unsupported or ambiguous entries clear older paid labels, including on onward navigation',()=>{
  for(const search of ['?utm_campaign=other','?UtM_Source=google','?utm_content=only','?ad_id=','?gclid=',
    google.replace('=cpc','=organic'),google.replace('mumbai_city_safari_feb2027','unapproved'),
    google+'&utm_source=fb',google+'&UTM_SOURCE=fb',google+'&utm_medium=cpc',google+'&offer=other',
    google.replace('offer=mumbai','offer=general'),google.replace('utm_source=google','utm_source=bing')]){
    const prior=setup();prior.api.get();
    assert.equal(setup({search,stored:prior.stored}).api.get(),null,search);
    assert.equal(setup({search:'',stored:prior.stored}).api.get(),null,search);
  }
  for(const options of [{pathname:'/holidays/dubai/dubai-grand-stopover/'},{live:false}]){
    const prior=setup();prior.api.get();
    assert.equal(setup({search:google,stored:prior.stored,...options}).api.get(),null);
    assert.equal(prior.stored.size,0);
  }
  const prior=setup();prior.api.get();
  assert.equal(setup({stored:prior.stored,search:'?currency=AED'}).api.get().platform,'Instagram');
  assert.deepEqual({...setup({stored:prior.stored,search:google}).api.get()},labels);
  assert.equal(setup({stored:prior.stored}).api.get().platform,'Instagram');
});

test('Google consent denial, revocation, expiry and browser privacy signals remove optional campaign context',()=>{
  for(const options of [{consent:'decline'},{consent:null},{blocked:true},{dnt:'1'}]){
    const prior=setup({search:google});prior.api.get();
    const {api}=setup({search:google,stored:prior.stored,...options});
    assert.equal(api.get(),null);assert.equal(prior.stored.size,0);
    assert.equal(api.details('holiday',mumbaiPage).length,0);
  }
  const prior=setup({search:google});prior.api.get();
  const key='raahhi.campaign.v1',record=JSON.parse(prior.stored.get(key));
  prior.stored.set(key,JSON.stringify({...record,at:Date.now()-31*60000}));
  assert.equal(setup({stored:prior.stored,search:'?offer=mumbai'}).api.get(),null);
});
