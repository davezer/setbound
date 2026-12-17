import { json } from '@sveltejs/kit';
import { db } from '$lib/server/db';
import { importCatalogSet,setCatalogArtworkVisibility } from '$lib/server/tcg-catalog-import.js';
import { validateCatalogSet } from '$lib/tcg-catalog.js';
export async function POST({request,platform,locals,url}){
 if(!locals.isAdmin)return json({message:'Admin access required.'},{status:403});
 if(request.headers.get('origin')!==url.origin||!request.headers.get('content-type')?.startsWith('application/json'))return json({message:'Invalid import request.'},{status:403});
 let input;
 try{
  if(Number(request.headers.get('content-length')||0)>5_000_000)throw Error('Set file is too large.');
  const body=await request.text();
  if(new TextEncoder().encode(body).length>5_000_000)throw Error('Set file is too large.');
  input=JSON.parse(body);
  if(input?.action!=='artwork-visibility')validateCatalogSet(input.set);
 }catch(error){return json({message:error.message||'Invalid set.'},{status:400});}
 try{const result=input.action==='artwork-visibility'?await setCatalogArtworkVisibility(db(platform),input.game,input.setId,input.enabled):await importCatalogSet(db(platform),input.set,input.allowMismatch===true,input.allowArtwork===true);return json({ok:true,...result});}
 catch(error){console.warn('TCG catalog import failed',error.message);return json({message:String(error.message||'Import failed').slice(0,250)},{status:/daily row (?:read|write) limit|quota exceeded/i.test(error.message||'')?429:409});}
}
