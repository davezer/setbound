import { json } from '@sveltejs/kit';
import { db } from '$lib/server/db';
import { assignBulkArtwork, validProductIds, validateBulkImage, MAX_IMAGE_BYTES, BULK_ARTWORK_CHUNK } from '$lib/server/bulk-set-artwork.js';

export async function POST({request,platform,locals,url}){
  if(!locals.isAdmin)return json({message:'Admin access required.'},{status:403});
  if(request.headers.get('origin')!==url.origin||!request.headers.get('content-type')?.startsWith('multipart/form-data'))return json({message:'Invalid upload request.'},{status:403});
  let ids,file,buffer;
  try{
    if(Number(request.headers.get('content-length')||0)>MAX_IMAGE_BYTES+100_000)throw Error('Upload is too large.');
    const form=await request.formData();
    ids=JSON.parse(String(form.get('product_ids')||'[]'));
    if(!validProductIds(ids))throw Error('Select 1 to '+BULK_ARTWORK_CHUNK+' unique sets per request.');
    file=form.get('image');
    if(!(file instanceof File)||!file.size||file.size>MAX_IMAGE_BYTES)throw Error('Choose an image of 5 MB or smaller.');
    buffer=await file.arrayBuffer();
    validateBulkImage(file.type,buffer);
  }catch(error){return json({message:error.message||'Invalid bulk image upload.'},{status:400});}
  try {
    const results=await assignBulkArtwork(db(platform),platform?.env?.SET_IMAGES,ids,file.type,buffer);
    return json({ok:true,results},{headers:{'cache-control':'private, no-store'}});
  }catch(error){
    console.warn('Bulk set artwork request failed',error?.message||error);
    return json({message:'Bulk image upload failed. Try again; existing photos and logos will not be replaced.'},{status:500});
  }
}
