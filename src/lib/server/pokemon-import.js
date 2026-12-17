import { validatePilotSet, pilotSummary, pilotTitle, subjectKey, cardSortKey, CATEGORIES } from '../pokemon-pilot.js';

const SOURCE_KEY='tcgdex';
const SOURCE_LANGUAGE='en';

export async function importedPilotSets(database) {
  const result=await database.prepare(`
    SELECT t.external_set_id AS id,p.id AS product_id,p.slug,p.published,p.name,
      (SELECT COUNT(*) FROM cards c WHERE c.product_id=p.id) AS card_count
    FROM tcg_products t JOIN products p ON p.id=t.product_id
    WHERE t.source_key=? AND t.language=?
  `).bind(SOURCE_KEY,SOURCE_LANGUAGE).all();
  return result.results||[];
}

export async function importPilotSet(database,input,allowMismatch=false) {
  const set=validatePilotSet(input);
  const title=pilotTitle(set);
  const summary=pilotSummary(set);
  if(summary.mismatch&&!allowMismatch) throw Error('Source count differs from the downloaded list. Review and acknowledge the discrepancy before importing a draft.');

  const [existing,collision,sport,manufacturer]=await Promise.all([
    database.prepare(`SELECT p.id,p.slug,p.published,
      (SELECT COUNT(*) FROM cards c WHERE c.product_id=p.id) AS card_count
      FROM tcg_products t JOIN products p ON p.id=t.product_id
      WHERE t.source_key=? AND t.external_set_id=? AND t.language=?`).bind(SOURCE_KEY,set.id,SOURCE_LANGUAGE).first(),
    database.prepare('SELECT id FROM products WHERE slug=?').bind(title.slug).first(),
    database.prepare("SELECT id FROM sports WHERE slug='pokemon'").first(),
    database.prepare("SELECT id FROM manufacturers WHERE slug='pokemon-company'").first()
  ]);
  if(existing) return { status:'existing',id:existing.id,slug:existing.slug,published:Boolean(existing.published),cards:Number(existing.card_count) };
  if(collision) throw Error('A product with this slug already exists. Nothing has been replaced.');
  if(!sport||!manufacturer) throw Error('Pokémon category or manufacturer is missing. Apply the pilot migration and check the taxonomy.');

  const rows=set.cards.map(card=>({
    ...card,key:subjectKey(card),sort:cardSortKey(card.number),
    section:CATEGORIES.find(category=>category.name===card.category).slug
  }));
  const sections=CATEGORIES.filter(category=>rows.some(row=>row.category===category.name));
  const payload=JSON.stringify(rows);
  if(new TextEncoder().encode(payload).length>1_500_000) throw Error('Import payload exceeds the pilot limit.');
  const token='pokemon-pilot:'+crypto.randomUUID();
  const description=`Browse the English ${title.name} trading card checklist from the ${set.series} series. Includes ${rows.length} individually listed cards, with collector numbers, rarities, card types and known foil variants where available. Track your collection card by card.`;

  // Every new product, checklist, subject reference, card and TCG detail is written
  // as one D1 transaction. No delete, update or replacement of an existing set.
  const statements=[
    database.prepare(`INSERT INTO sources(source_type,original_filename,notes) VALUES('tcg-pilot','Pokémon TCG English checklist',?)`).bind(token),
    database.prepare(`INSERT INTO products(sport_id,manufacturer_id,year,name,slug,primary_source_id,published,release_date,product_notes)
      VALUES(?,?,?,?,?,(SELECT id FROM sources WHERE notes=?),0,?,?)`)
      .bind(sport.id,manufacturer.id,title.year,title.name,title.slug,token,set.releaseDate,description),
    database.prepare(`INSERT INTO tcg_products(product_id,source_key,external_set_id,language,series,official_count,source_total,fetched_at)
      SELECT id,?,?,?,?,?,?,? FROM products WHERE slug=?`)
      .bind(SOURCE_KEY,set.id,SOURCE_LANGUAGE,set.series,set.officialCount,set.sourceTotal,set.fetchedAt,title.slug),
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
    database.prepare(`INSERT INTO tcg_cards(card_id,source_card_id,category,rarity,types_json,variants_json)
      SELECT c.id,json_extract(j.value,'$.id'),json_extract(j.value,'$.category'),json_extract(j.value,'$.rarity'),
        json_extract(j.value,'$.types'),json_extract(j.value,'$.finishes')
      FROM json_each(?) j CROSS JOIN products p
      JOIN cards c ON c.product_id=p.id AND c.card_number=json_extract(j.value,'$.number')
      WHERE p.slug=?`).bind(payload,title.slug)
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
  return {status:'imported',id:product.id,slug:product.slug,published:false,cards:rows.length};
}
