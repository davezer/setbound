// Bulk fallback artwork. Every product gets its own independently editable R2
// key, so existing replace/remove/delete paths cannot break other products.
export const BULK_ARTWORK_CHUNK=10;
export const MAX_IMAGE_BYTES=5*1024*1024;
const EXTENSIONS={'image/jpeg':'jpg','image/png':'png','image/webp':'webp','image/avif':'avif'};

export function validProductIds(ids){
  return Array.isArray(ids)&&ids.length>0&&ids.length<=BULK_ARTWORK_CHUNK&&ids.every(id=>Number.isSafeInteger(id)&&id>0)&&new Set(ids).size===ids.length;
}

export function validateBulkImage(type,buffer){
  if(!Object.hasOwn(EXTENSIONS,type))throw Error('Choose a JPG, PNG, WebP or AVIF image.');
  if(!(buffer instanceof ArrayBuffer)||buffer.byteLength<12||buffer.byteLength>MAX_IMAGE_BYTES)throw Error('Image must be nonempty and 5 MB or smaller.');
  const bytes=new Uint8Array(buffer);
  const text=(start,end)=>String.fromCharCode(...bytes.slice(start,end));
  const valid=type==='image/jpeg' ? bytes[0]===255&&bytes[1]===216&&bytes[2]===255
    : type==='image/png' ? [137,80,78,71,13,10,26,10].every((byte,i)=>bytes[i]===byte)
    : type==='image/webp' ? text(0,4)==='RIFF'&&text(8,12)==='WEBP'
    : text(4,8)==='ftyp'&&(['avif','avis'].includes(text(8,12))||Array.from({length:Math.max(0,Math.min(64,bytes.length)-16)>>2},(_,i)=>text(16+4*i,20+4*i)).some(brand=>['avif','avis'].includes(brand)));
  if(!valid)throw Error('The uploaded file does not match its image type.');
  return EXTENSIONS[type];
}

export async function assignBulkArtwork(database,bucket,ids,type,buffer){
  if(!validProductIds(ids))throw Error('Select between 1 and '+BULK_ARTWORK_CHUNK+' unique sets per request.');
  const extension=validateBulkImage(type,buffer);
  if(!bucket?.put||!bucket?.delete)throw Error('SET_IMAGES storage is unavailable.');
  const selected=await database.prepare(`
    SELECT p.id,p.slug,p.image_key,
      CASE WHEN t.artwork_enabled=1 THEN t.logo_url END AS tcg_logo
    FROM products p LEFT JOIN tcg_products t ON t.product_id=p.id
    WHERE p.id IN (${ids.map(()=>'?').join(',')})
  `).bind(...ids).all();
  const rows=new Map((selected.results||[]).map(row=>[Number(row.id),row]));
  const results=[];
  for(const id of ids){
    const row=rows.get(id);
    if(!row){results.push({id,status:'skipped',message:'Set no longer exists.'});continue;}
    if(String(row.image_key||'').trim()||String(row.tcg_logo||'').trim()){
      results.push({id,status:'skipped',message:'Set already has artwork.',imageKey:row.image_key||null,logo:row.tcg_logo||null});continue;
    }
    // Slugs are existing database-generated public identifiers. Use safe
    // characters defensively even if a legacy slug contains punctuation.
    const slug=String(row.slug||id).replace(/[^a-zA-Z0-9._-]/g,'-').slice(0,120);
    const key='sets/'+slug+'-'+crypto.randomUUID()+'.'+extension;
    let uploaded=false;
    try {
      await bucket.put(key,buffer,{httpMetadata:{contentType:type,cacheControl:'public, max-age=31536000, immutable'}});
      uploaded=true;
      // Recheck eligibility at commit time; never overwrite a photo that was
      // uploaded or a logo that was enabled while this batch was running.
      const update=await database.prepare(`
        UPDATE products SET image_key=?,updated_at=datetime('now')
        WHERE id=? AND TRIM(COALESCE(image_key,''))=''
        AND NOT EXISTS (
          SELECT 1 FROM tcg_products t WHERE t.product_id=products.id
            AND t.artwork_enabled=1 AND TRIM(COALESCE(t.logo_url,''))<>''
        )
      `).bind(key,id).run();
      if(update.success===false||!Number.isFinite(Number(update.meta?.changes)))throw Error('Could not confirm database update.');
      if(Number(update.meta.changes)===1){
        results.push({id,status:'updated',imageKey:key});
      }else{
        // A confirmed zero-row write means our unique key is not referenced.
        try{await bucket.delete(key);}catch(error){console.warn('Bulk artwork cleanup failed',key,error?.message||error);}
        results.push({id,status:'skipped',message:'Set changed during upload; existing artwork preserved.'});
      }
    }catch(error){
      // A database timeout may have committed the write. Check the actual
      // product reference before deleting the object. When uncertain keep the
      // object rather than risk breaking a successfully assigned image.
      if(uploaded){
        try{
          const current=await database.prepare('SELECT image_key FROM products WHERE id=?').bind(id).first();
          if(current?.image_key===key){results.push({id,status:'updated',imageKey:key});continue;}
          await bucket.delete(key);
        }catch(cleanupError){console.warn('Bulk artwork assignment not confirmed; object retained',key,cleanupError?.message||cleanupError);}
      }
      console.warn('Bulk artwork failed',id,error?.message||error);
      results.push({id,status:'failed',message:'Upload or database update failed. Retry this set.'});
    }
  }
  return results;
}
