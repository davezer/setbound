// Isolated cron-only Worker. The existing Setbound application remains unchanged.
import { refreshSets, refreshProfiles } from '../src/lib/server/managed-sitemaps.js';
export default {
  fetch() { return new Response('Not found', {status:404}); },
  async scheduled(_event,env) {
    const now=Date.now();
    // A failing set refresh must not prevent the independent profile scan.
    const result=await Promise.allSettled([refreshSets(env,now),refreshProfiles(env,now)]);
    for(const [i,item] of result.entries()) if(item.status==='rejected') console.error(i===0?'Set sitemap refresh failed':'Profile sitemap refresh failed',item.reason);
    if(result.some(item=>item.status==='rejected')) throw Error('Sitemap refresh incomplete; previous snapshots retained; next cron retries');
  }
};
