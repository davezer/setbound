import { catalogTitle,catalogSummary,validateCatalogSet,gameFor,languageLabel,slugPart } from '../tcg-catalog.js';

export async function importedCatalogSets(database){
  const rows=await database.prepare(`SELECT t.source_key,t.language,t.external_set_id AS id,p.id AS product_id,p.slug,p.name,p.published,t.artwork_enabled,s.slug AS sport,
    (SELECT COUNT(*) FROM cards c WHERE c.product_id=p.id) AS card_count,
    (SELECT COUNT(*) FROM tcg_catalog_cards tc JOIN cards c ON c.id=tc.card_id WHERE c.product_id=p.id AND tc.image_base IS NOT NULL) AS image_count
    FROM tcg_products t JOIN products p ON p.id=t.product_id JOIN sports s ON s.id=p.sport_id WHERE NOT(t.source_key='tcgdex' AND t.language='en')`).all();
  return rows.results||[];
}
async function result(database,id,status){
 const row=await database.prepare(`SELECT p.id,p.slug,p.published,t.artwork_enabled,
  (SELECT COUNT(*) FROM cards c WHERE c.product_id=p.id) AS cards,
  (SELECT COUNT(*) FROM tcg_catalog_cards tc JOIN cards c ON c.id=tc.card_id WHERE c.product_id=p.id AND tc.image_base IS NOT NULL) AS image_count
  FROM tcg_products t JOIN products p ON p.id=t.product_id WHERE p.id=?`).bind(id).first();
 return {...row,status};
}
export async function importCatalogSet(database,input,allowMismatch=false,allowArtwork=false){
 const set=validateCatalogSet(input),game=gameFor(set.game),title=catalogTitle(set),summary=catalogSummary(set);
 const [existing,collision,sport,manufacturer]=await Promise.all([
  database.prepare('SELECT product_id FROM tcg_products WHERE source_key=? AND language=? AND external_set_id=?').bind(game.source,set.language,set.id).first(),
  database.prepare('SELECT id FROM products WHERE slug=?').bind(title.slug).first(),
  database.prepare('SELECT id FROM sports WHERE slug=?').bind(game.sport).first(),
  database.prepare('SELECT id FROM manufacturers WHERE slug=?').bind(game.manufacturer).first()
 ]);
 const artwork=Boolean(allowArtwork&&(set.logo||set.cards.some(c=>c.image)));
 if(existing){
  // A repeat import never replaces a checklist, changes card identity, or publishes.
  // Artwork can be backfilled for the exact same printing IDs only.
  if(artwork){
   const assets=JSON.stringify(set.cards.filter(c=>c.image).map(c=>({id:c.id,image:c.image})));
   const update=await database.batch([
    database.prepare(`WITH incoming AS (SELECT json_extract(value,'$.id') id,json_extract(value,'$.image') image FROM json_each(?))
      UPDATE tcg_catalog_cards AS tc SET image_base=incoming.image FROM incoming,cards c WHERE tc.source_card_id=incoming.id AND c.id=tc.card_id AND c.product_id=?`).bind(assets,existing.product_id),
    database.prepare('UPDATE tcg_products SET logo_url=COALESCE(?,logo_url),artwork_enabled=1 WHERE product_id=?').bind(set.logo,existing.product_id)
   ]);
   if(update.some(r=>r.success!==true))throw Error('Artwork update failed');
  }
  return result(database,existing.product_id,artwork?'updated':'existing');
 }
 if(summary.mismatch&&!allowMismatch)throw Error('Review the source count or printing identity discrepancy before import.');
 if(collision)throw Error('A product with the same URL exists. Nothing was replaced.');
 if(!sport||!manufacturer)throw Error('Catalog migration has not been applied.');
 const sections=[...new Set(set.cards.map(c=>c.category))].sort((a,b)=>a.localeCompare(b)).map((name,order)=>({name,slug:'tcg-'+(slugPart(name)||'section')+'-'+order,order}));
 const sectionsByName=new Map(sections.map(s=>[s.name,s.slug]));
 const rows=set.cards.map(c=>({...c,key:'tcg:'+game.sport+':'+set.language+':'+c.name.normalize('NFKC').toLowerCase(),section:sectionsByName.get(c.category),sort:c.number.replace(/\d+/g,n=>n.padStart(10,'0')).toLowerCase()+' '+c.id}));
 const payloads=[];
 for(let i=0;i<rows.length;i+=500){const payload=JSON.stringify(rows.slice(i,i+500));if(new TextEncoder().encode(payload).length>1_500_000)throw Error('Prepared row batch is too large.');payloads.push(payload);}
 const token='tcg-catalog:'+crypto.randomUUID();
 const desc='Explore the '+languageLabel(set.language)+' '+title.name+' trading card checklist: '+rows.length+' listed printings with collector numbers, card categories, rarities and known finishes where available.';
 const statements=[
   database.prepare("INSERT INTO sources(source_type,original_filename,notes) VALUES('tcg-catalog',?,?)").bind(game.label+' checklist',token),
   database.prepare(`INSERT INTO products(sport_id,manufacturer_id,year,name,slug,primary_source_id,published,release_date,product_notes)
      VALUES(?,?,?,?,?,(SELECT id FROM sources WHERE notes=?),0,?,?)`).bind(sport.id,manufacturer.id,title.year,title.name,title.slug,token,set.releaseDate,desc),
   database.prepare(`INSERT INTO tcg_products(product_id,source_key,external_set_id,language,series,official_count,source_total,fetched_at,logo_url,artwork_enabled,official_count_known)
      SELECT id,?,?,?,?,?,?,?,?,?,? FROM products WHERE slug=?`).bind(game.source,set.id,set.language,set.series,set.officialCount||set.sourceTotal,set.sourceTotal,set.fetchedAt,artwork?set.logo:null,artwork?1:0,set.officialCount?1:0,title.slug),
   database.prepare(`INSERT INTO checklists(product_id,name,slug,kind,sort_order)
     SELECT p.id,json_extract(j.value,'$.name'),json_extract(j.value,'$.slug'),'tcg',json_extract(j.value,'$.order') FROM json_each(?) j CROSS JOIN products p WHERE p.slug=?`).bind(JSON.stringify(sections),title.slug),
 ];
 for(const payload of payloads)statements.push(
   database.prepare(`INSERT OR IGNORE INTO subjects(name,normalized_name,subject_type)
     SELECT DISTINCT json_extract(j.value,'$.name'),json_extract(j.value,'$.key'),'tcg-card' FROM json_each(?) j`).bind(payload),
   // Use variation solely as a stable per-printing identity; preserve printed collector number.
   database.prepare(`INSERT INTO cards(product_id,checklist_id,subject_id,card_number,sort_key,variation,rookie,autograph,memorabilia)
     SELECT p.id,cl.id,sub.id,json_extract(j.value,'$.number'),json_extract(j.value,'$.sort'),'tcg-catalog:'||json_extract(j.value,'$.id'),0,0,0
     FROM json_each(?) j CROSS JOIN products p JOIN checklists cl ON cl.product_id=p.id AND cl.slug=json_extract(j.value,'$.section')
     JOIN subjects sub ON sub.normalized_name=json_extract(j.value,'$.key') WHERE p.slug=?`).bind(payload,title.slug),
   database.prepare(`INSERT INTO tcg_catalog_cards(card_id,source_card_id,category,rarity,types_json,variants_json,image_base,print_label)
     SELECT c.id,json_extract(j.value,'$.id'),json_extract(j.value,'$.category'),json_extract(j.value,'$.rarity'),json_extract(j.value,'$.types'),
       json_extract(j.value,'$.finishes'),CASE WHEN ?=1 THEN json_extract(j.value,'$.image') ELSE NULL END,json_extract(j.value,'$.printLabel')
     FROM json_each(?) j CROSS JOIN products p JOIN cards c ON c.product_id=p.id AND c.variation='tcg-catalog:'||json_extract(j.value,'$.id') AND c.variation GLOB 'tcg-catalog:*' WHERE p.slug=?`).bind(artwork?1:0,payload,title.slug)
 );
 const batch=await database.batch(statements);
 if(batch.some(r=>r.success!==true))throw Error('Import transaction failed.');
 const row=await database.prepare(`SELECT p.id,(SELECT COUNT(*) FROM cards c WHERE c.product_id=p.id) AS cards,
   (SELECT COUNT(*) FROM tcg_catalog_cards tc JOIN cards c ON c.id=tc.card_id WHERE c.product_id=p.id) AS details
   FROM products p WHERE p.slug=?`).bind(title.slug).first();
 if(!row||Number(row.cards)!==rows.length||Number(row.details)!==rows.length)throw Error('Draft count mismatch; inspect in Manage sets.');
 return result(database,row.id,'imported');
}

export async function setCatalogArtworkVisibility(database,gameKey,setId,enabled){
 const game=gameFor(gameKey);
 if(!game||typeof setId!=='string'||!(/^[a-zA-Z0-9_.-]{1,100}$/.test(setId))||typeof enabled!=='boolean')throw Error('Invalid catalog artwork setting.');
 const row=await database.prepare('SELECT product_id,logo_url FROM tcg_products WHERE source_key=? AND language=? AND external_set_id=?').bind(game.source,game.language,setId).first();
 if(!row)throw Error('Set not found.');
 const current=await result(database,row.product_id,'existing');
 if(enabled&&!row.logo_url&&!current.image_count)throw Error('No source artwork has been loaded.');
 const out=await database.batch([database.prepare('UPDATE tcg_products SET artwork_enabled=? WHERE product_id=?').bind(enabled?1:0,row.product_id)]);
 if(out.some(r=>r.success!==true))throw Error('Could not update artwork visibility.');
 return result(database,row.product_id,'updated');
}
