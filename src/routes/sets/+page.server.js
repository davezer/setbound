import { loadSetLibrary } from '$lib/server/set-library.js';
import { db } from '$lib/server/db';
import { redirect } from '@sveltejs/kit';
export async function load({ platform, url }) {
 const database=db(platform);
 const requestedSport=url.searchParams.get('sport')?.trim();
 if(requestedSport && requestedSport!=='All sports'){
   const sport=await database.prepare('SELECT slug FROM sports WHERE lower(name)=lower(?) OR lower(slug)=lower(?) LIMIT 1').bind(requestedSport,requestedSport).first();
   if(sport?.slug)throw redirect(308,`/sets/sport/${sport.slug}`);
 }
 return loadSetLibrary(database);
}
