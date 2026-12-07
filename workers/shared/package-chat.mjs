import registry from '../../source/published-urls.json' with {type:'json'};
import titles from './package-titles.json' with {type:'json'};

const routes = {India:'912066838876', UAE:'97142087474'};
const packages = new Map(registry.pages.filter(page => page.pageId.startsWith('holiday:') && page.state === 'live').map(page => {
  const id = page.pageId.slice('holiday:'.length);
  return [id,{title:titles[id],page:registry.origin+page.path}];
}));

export const chatReference = /^WA-[A-F0-9]{14}$/;
export const websiteReference = /^RH-\d{8}-[A-F0-9]{12}$/;
export const manualSources = ['Unknown','Meta Ads','Instagram','Facebook','Referral','Direct WhatsApp'];
export const packageChoices = [...packages].map(([id,pkg])=>({id,title:pkg.title})).sort((a,b)=>a.title.localeCompare(b.title));
export const findPackage = id => packages.get(id);
export const whatsappRoute = request => request.cf?.country === 'IN' ? 'India' : 'UAE';

export function whatsappRedirect(route, message = '') {
  const destination = new URL('https://wa.me/'+routes[route]);
  if(message) destination.searchParams.set('text',message);
  return new Response(null,{status:302,headers:{
    Location:destination.href,'Cache-Control':'no-store','Referrer-Policy':'no-referrer','X-Robots-Tag':'noindex'
  }});
}

// Accept only coarse labels already recognized by the consent-gated website attribution.
export function campaignSource(platform, campaign, medium, page) {
  if (platform === 'Google' && medium === 'cpc' && campaign === 'mumbai_city_safari_feb2027' &&
      page && page === packages.get('dubai-city-safari-value')?.page) return 'Google Ads · Mumbai City & Safari';
  return ['Facebook','Instagram'].includes(platform) && /^dubai_holiday_launch(?:_\d{6})?$/.test(campaign ?? '')
    ? 'Meta Ads · '+platform : 'Unknown';
}
