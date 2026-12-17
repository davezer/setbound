import { error } from '@sveltejs/kit';
import { db } from '$lib/server/db';
import { importedCatalogSets } from '$lib/server/tcg-catalog-import.js';
export async function load({platform,locals,setHeaders}){
 if(!locals.isAdmin)throw error(403,'Admin access required');
 setHeaders({'Cache-Control':'private, no-store','X-Robots-Tag':'noindex,nofollow,noarchive'});
 return {imported:await importedCatalogSets(db(platform))};
}
