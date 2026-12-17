import { error } from '@sveltejs/kit';
import { db } from '$lib/server/db';
import { importedPilotSets } from '$lib/server/pokemon-import.js';
export async function load({platform,locals,setHeaders}) {
  if(!locals.isAdmin) throw error(403,'Admin access required');
  setHeaders({'Cache-Control':'private, no-store','X-Robots-Tag':'noindex,nofollow,noarchive'});
  return { imported: await importedPilotSets(db(platform)) };
}
