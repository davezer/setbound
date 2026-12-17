import fallback from '$lib/server/profile-sitemap-ids.json';
import { getSetSnapshot,getProfileState,currentProfiles,namedSitemap,xmlResponse } from '$lib/server/managed-sitemaps.js';
export async function GET({platform,params}) {
  const isProfile=/^sitemap-(players|teams)(?:-\d+)?\.xml$/.test(params.sitemap);
  const sets=isProfile?null:await getSetSnapshot(platform);
  const profiles=isProfile?currentProfiles(await getProfileState(platform),fallback):null;
  if(!isProfile&&!sets)return new Response('Sitemap is awaiting its first scheduled refresh.',{status:503,headers:{'Retry-After':'300','Cache-Control':'no-store'}});
  const xml=namedSitemap(params.sitemap,sets,profiles);
  return xml===null?new Response('Sitemap not found',{status:404,headers:{'Cache-Control':'no-store'}}):xmlResponse(xml);
}
