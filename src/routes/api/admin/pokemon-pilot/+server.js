import { json } from '@sveltejs/kit';
import { db } from '$lib/server/db';
import { importPilotSet, setPilotArtworkEnabled } from '$lib/server/pokemon-import.js';
import { validatePilotSet } from '$lib/pokemon-pilot.js';

export async function POST({request,platform,locals,url}) {
  if(!locals.isAdmin) return json({message:'Admin access required.'},{status:403});
  // The admin UI submits same-origin JSON only.
  if(request.headers.get('origin')!==url.origin||!request.headers.get('content-type')?.startsWith('application/json')) {
    return json({message:'Invalid import request.'},{status:403});
  }
  let input;
  try {
    if(Number(request.headers.get('content-length')||0)>1_500_000) throw Error('File is too large.');
    const body=await request.text();
    if(new TextEncoder().encode(body).length>1_500_000) throw Error('File is too large.');
    input=JSON.parse(body);
    if(input?.action==='artwork-visibility') {
      if(typeof input.setId!=='string'||typeof input.enabled!=='boolean') throw Error('Invalid artwork setting.');
    } else validatePilotSet(input?.set);
  } catch(error) {
    return json({message:error.message||'Invalid Pokémon import file.'},{status:400});
  }
  try {
    const result=input.action==='artwork-visibility'
      ? await setPilotArtworkEnabled(db(platform),input.setId,input.enabled)
      : await importPilotSet(db(platform),input.set,input.allowMismatch===true,input.allowArtwork===true);
    return json({ok:true,...result});
  }catch(error) {
    console.warn('Pokémon pilot import failed:',error?.message||error);
    return json({message:'Import stopped. '+String(error?.message||'Database error').slice(0,250)},{status:409});
  }
}
