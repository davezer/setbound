import { validatePilotSet, pilotSummary, pilotTitle, subjectKey, cardSortKey, CATEGORIES, safeSetId } from '../pokemon-pilot.js';

const SOURCE_KEY='tcgdex';
const SOURCE_LANGUAGE='en';

export async function importedPilotSets(database) {
  const result=await database.prepare(`
    SELECT t.external_set_id AS id,p.id AS product_id,p.slug,p.published,p.name,t.artwork_enabled,t.logo_url,
      (SELECT COUNT(*) FROM tcg_cards tc JOIN cards c ON c.id=tc.card_id WHERE c.product_id=p.id AND tc.image_base IS NOT NULL) AS image_count,
      (SELECT COUNT(*) FROM cards c WHERE c.product_id=p.id) AS card_count
    FROM tcg_products t JOIN products p ON p.id=t.product_id
    WHERE t.source_key=? AND t.language=?
  `).bind(SOURCE_KEY,SOURCE_LANGUAGE).all();
  return result.results||[];
}

export async function importPilotSet(database,input,allowMismatch=false,allowArtwork=false) {
  const set=validatePilotSet(input);
  const title=pilotTitle(set);
  const summary=pilotSummary(set);

  const [existing,collision,sport,manufacturer]=await Promise.all([
    database.prepare(`SELECT p.id,p.slug,p.published,
      (SELECT COUNT(*) FROM cards c WHERE c.product_id=p.id) AS card_count
      FROM tcg_products t JOIN products p ON p.id=t.product_id
      WHERE t.source_key=? AND t.external_set_id=? AND t.language=?`).bind(SOURCE_KEY,set.id,SOURCE_LANGUAGE).first(),
    database.prepare('SELECT id FROM products WHERE slug=?').bind(title.slug).first(),
    database.prepare("SELECT id FROM sports WHERE slug='pokemon'").first(),
    database.prepare("SELECT id FROM manufacturers WHERE slug='pokemon-company'").first()
  ]);
  const hasArtwork=Boolean(set.logo||set.cards.some(card=>card.image));
  if(existing) {
    if(allowArtwork&&hasArtwork) {
      await syncArtwork(database,set,existing.id);
      return artworkResult(database,existing.id,'updated');
    }
    return artworkResult(database,existing.id,'existing');
  }
  if(summary.mismatch&&!allowMismatch) throw Error('Source count differs from the downloaded list. Review and acknowledge the discrepancy before importing a draft.');
  // Older sets may have no artwork; they still have useful checklists.
  allowArtwork=Boolean(allowArtwork&&hasArtwork);
  if(collision) throw Error('A product with this slug already exists. Nothing has been replaced.');
  if(!sport||!manufacturer) throw Error('Pokémon category or manufacturer is missing. Apply the pilot migration and check the taxonomy.');

  const rows=set.cards.map(card=>({
    ...card,key:subjectKey(card),sort:cardSortKey(card.number),
    section:CATEGORIES.find(category=>category.name===card.category).slug
  }));
  const sections=CATEGORIES.filter(category=>rows.some(row=>row.category===category.name));
  const payload=JSON.stringify(rows);
  if(new TextEncoder().encode(payload).length>1_500_000) throw Error('Import payload exceeds the catalog set limit.');
  const token='pokemon-catalog:'+crypto.randomUUID();
  const description=`Browse the English ${title.name} trading card checklist from the ${set.series} series. Includes ${rows.length} individually listed cards, with collector numbers, rarities, card types and known foil variants where available. Track your collection card by card.`;

  // Every new product, checklist, subject reference, card and TCG detail is written
  // as one D1 transaction. No delete, update or replacement of an existing set.
  const statements=[
    database.prepare(`INSERT INTO sources(source_type,original_filename,notes) VALUES('tcg-pilot','Pokémon TCG English checklist',?)`).bind(token),
    database.prepare(`INSERT INTO products(sport_id,manufacturer_id,year,name,slug,primary_source_id,published,release_date,product_notes)
      VALUES(?,?,?,?,?,(SELECT id FROM sources WHERE notes=?),0,?,?)`)
      .bind(sport.id,manufacturer.id,title.year,title.name,title.slug,token,set.releaseDate,description),
    database.prepare(`INSERT INTO tcg_products(product_id,source_key,external_set_id,language,series,official_count,source_total,fetched_at,logo_url,artwork_enabled,official_count_known)
      SELECT id,?,?,?,?,?,?,?,?,?,? FROM products WHERE slug=?`)
      .bind(SOURCE_KEY,set.id,SOURCE_LANGUAGE,set.series,set.officialCount||set.sourceTotal,set.sourceTotal,set.fetchedAt,allowArtwork?set.logo:null,allowArtwork?1:0,set.officialCount>0?1:0,title.slug),
    database.prepare(`INSERT INTO checklists(product_id,name,slug,kind,sort_order)
      SELECT p.id,json_extract(j.value,'$.name'),json_extract(j.value,'$.slug'),'tcg',json_extract(j.value,'$.order')
      FROM json_each(?) j CROSS JOIN products p WHERE p.slug=?`).bind(JSON.stringify(sections),title.slug),
    database.prepare(`INSERT OR IGNORE INTO subjects(name,normalized_name,subject_type)
      SELECT DISTINCT json_extract(j.value,'$.name'),json_extract(j.value,'$.key'),'pokemon-card'
      FROM json_each(?) j`).bind(payload),
    database.prepare(`INSERT INTO cards(product_id,checklist_id,subject_id,card_number,sort_key,rookie,autograph,memorabilia)
      SELECT p.id,cl.id,sub.id,json_extract(j.value,'$.number'),json_extract(j.value,'$.sort'),0,0,0
      FROM json_each(?) j CROSS JOIN products p
      JOIN checklists cl ON cl.product_id=p.id AND cl.slug=json_extract(j.value,'$.section')
      JOIN subjects sub ON sub.normalized_name=json_extract(j.value,'$.key')
      WHERE p.slug=?`).bind(payload,title.slug),
    database.prepare(`INSERT INTO tcg_cards(card_id,source_card_id,category,rarity,types_json,variants_json,image_base)
      SELECT c.id,json_extract(j.value,'$.id'),json_extract(j.value,'$.category'),json_extract(j.value,'$.rarity'),
        json_extract(j.value,'$.types'),json_extract(j.value,'$.finishes'),CASE WHEN ?=1 THEN json_extract(j.value,'$.image') ELSE NULL END
      FROM json_each(?) j CROSS JOIN products p
      JOIN cards c ON c.product_id=p.id AND c.card_number=json_extract(j.value,'$.number')
      WHERE p.slug=?`).bind(allowArtwork?1:0,payload,title.slug)
  ];
  const result=await database.batch(statements);
  if(result.some(item=>item.success!==true)) throw Error('The import transaction failed.');
  const product=await database.prepare(`SELECT p.id,p.slug,p.published,
    (SELECT COUNT(*) FROM cards c WHERE c.product_id=p.id) AS card_count,
    (SELECT COUNT(*) FROM tcg_cards t JOIN cards c ON c.id=t.card_id WHERE c.product_id=p.id) AS detail_count
    FROM products p WHERE p.slug=?`).bind(title.slug).first();
  if(!product||Number(product.card_count)!==rows.length||Number(product.detail_count)!==rows.length) {
    throw Error('Draft import counts differ from the reviewed file. Inspect the draft in Manage sets before publishing.');
  }
  return artworkResult(database,product.id,'imported');
}


async function artworkResult(database,id,status) {
  const row=await database.prepare(`
    SELECT p.id,p.slug,p.published,t.artwork_enabled,t.logo_url,
      (SELECT COUNT(*) FROM cards c WHERE c.product_id=p.id) AS cards,
      (SELECT COUNT(*) FROM tcg_cards tc JOIN cards c ON c.id=tc.card_id WHERE c.product_id=p.id AND tc.image_base IS NOT NULL) AS image_count
    FROM tcg_products t JOIN products p ON p.id=t.product_id WHERE p.id=?
  `).bind(id).first();
  if(!row) throw Error('Pokémon set not found.');
  return {...row,status,published:Boolean(row.published),artwork_enabled:Boolean(row.artwork_enabled)};
}

async function syncArtwork(database,set,productId) {
  const assets=set.cards.filter(card=>card.image).map(card=>({id:card.id,number:card.number,image:card.image}));
  if(!set.logo && !assets.length) throw Error('No artwork references in this file. Run the updated fetch script first.');
  const results=await database.batch([
    // Match both original API ID and card number within this exact expansion.
    // A missing asset never clears a previously stored image.
    database.prepare(`
      WITH incoming AS (SELECT json_extract(value,'$.id') AS source_id,json_extract(value,'$.number') AS number,json_extract(value,'$.image') AS image FROM json_each(?))
      UPDATE tcg_cards AS tc SET image_base=incoming.image
      FROM incoming, cards c
      WHERE tc.source_card_id=incoming.source_id AND c.id=tc.card_id AND c.product_id=? AND c.card_number=incoming.number
    `).bind(JSON.stringify(assets),productId),
    database.prepare(`UPDATE tcg_products SET logo_url=COALESCE(?,logo_url),artwork_enabled=1
      WHERE product_id=? AND source_key=? AND language=? AND external_set_id=?`).bind(set.logo,productId,SOURCE_KEY,SOURCE_LANGUAGE,set.id)
  ]);
  if(results.some(item=>item.success!==true)) throw Error('Artwork update failed.');
}

export async function setPilotArtworkEnabled(database,setId,enabled) {
  if(!safeSetId(setId)) throw Error('Unknown catalog expansion.');
  const row=await database.prepare('SELECT product_id FROM tcg_products WHERE source_key=? AND language=? AND external_set_id=?').bind(SOURCE_KEY,SOURCE_LANGUAGE,setId).first();
  if(!row) throw Error('Pokémon set not found.');
  const current=await artworkResult(database,row.product_id,'existing');
  if(enabled&&!current.logo_url&&!current.image_count) throw Error('No artwork has been loaded for this set yet.');
  const result=await database.batch([database.prepare('UPDATE tcg_products SET artwork_enabled=? WHERE product_id=?').bind(enabled?1:0,row.product_id)]);
  if(result.some(item=>item.success!==true)) throw Error('Artwork visibility update failed.');
  return artworkResult(database,row.product_id,'updated');
}
