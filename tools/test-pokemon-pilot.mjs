import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync,readdirSync } from 'node:fs';
import { PILOT_SETS,apiCard,validatePilotPack,validatePilotSet,pilotTitle,pilotSummary,subjectKey } from '../src/lib/pokemon-pilot.js';
import { importPilotSet,importedPilotSets,setPilotArtworkEnabled } from '../src/lib/server/pokemon-import.js';
import { assetBase, cardImage, logoImage, setArtwork } from '../src/lib/pokemon-art.js';
let DatabaseSync;
try { ({DatabaseSync}=await import('node:sqlite')); }catch{}
const abstractAsset=id=>'https://assets.tcgdex.net/en/sv/'+id;
const sample=id=>({
  id,language:'en',name:'Fixture',series:'Fixture series',releaseDate:'2025-01-01',
  logo:abstractAsset(id)+'/logo',officialCount:2,sourceTotal:3,fetchedAt:'2026-12-17T11:00:00Z',
  cards:[
    {id:id+'-001',number:'001',image:abstractAsset(id)+'/001',name:'Pikachu',category:'Pokémon',rarity:'Common',types:['Lightning'],finishes:['Standard','Reverse holo']},
    {id:id+'-002',number:'002',image:abstractAsset(id)+'/002',name:"A Trainer's Card",category:'Trainer',rarity:null,types:[],finishes:[]},
    {id:id+'-003',number:'003',name:'Energy',category:'Energy',rarity:'Rare',types:[],finishes:['Holo']}
  ]
});
test('validates distinct cards, official totals and known finish flags without guessing',()=>{
  const values=PILOT_SETS.map(x=>sample(x.id));
  assert.equal(validatePilotPack({version:1,sets:values}).length,5);
  const normalized=validatePilotSet(values[0]);
  assert.deepEqual(pilotSummary(normalized),{listed:3,expected:3,mismatch:false,unknownRarities:1,unknownFinishes:1,reverse:1,holo:1,beyondOfficial:1});
  assert.equal(subjectKey(normalized.cards[0]),'pokemon:pokémon:pikachu');
  assert.equal(pilotTitle(normalized).slug,'2025-pokemon-scarlet-and-violet');
  assert.throws(()=>validatePilotSet({...values[0],language:'jp'}));
  assert.throws(()=>validatePilotSet({...values[0],cards:[...values[0].cards,{...values[0].cards[0],id:'sv01-1',number:'1'}]}),/Duplicate/);
  const detail=apiCard({id:'sv01-001',localId:1,name:'Pikachu',category:'Pokemon',set:{id:'sv01'},types:['Lightning'],variants:{normal:true,holo:false,reverse:true}},
    'sv01',{id:'sv01-001',localId:'001',name:'Pikachu'});
  assert.equal(detail.number,'001');
  assert.deepEqual(detail.finishes,['Standard','Reverse holo']);
  assert.equal(detail.rarity,null);
});

function fixture() {
  const db=new DatabaseSync(':memory:');
  const migrations=new URL('../migrations/',import.meta.url);
  for(const name of readdirSync(migrations).filter(n=>n.endsWith('.sql')).sort()) db.exec(readFileSync(new URL(name,migrations),'utf8'));
  db.exec(`
    INSERT OR IGNORE INTO sports(name,slug,sort_order) VALUES('Baseball','baseball',1);
    INSERT OR IGNORE INTO manufacturers(name,slug) VALUES('Topps','topps');
    INSERT INTO subjects(name,normalized_name) VALUES('Pikachu','pikachu');
    INSERT INTO products(sport_id,manufacturer_id,year,name,slug,published)
      SELECT s.id,m.id,2025,'2025 Sports fixture','sports-fixture',1 FROM sports s,manufacturers m WHERE s.slug='baseball' AND m.slug='topps';
    INSERT INTO checklists(product_id,name,slug) SELECT id,'Base','base' FROM products WHERE slug='sports-fixture';
    INSERT INTO cards(product_id,checklist_id,subject_id,card_number,sort_key)
      SELECT p.id,cl.id,sub.id,'1','1' FROM products p JOIN checklists cl ON cl.product_id=p.id CROSS JOIN subjects sub WHERE p.slug='sports-fixture' AND sub.normalized_name='pikachu';
    INSERT INTO users(email,password_hash,password_salt) VALUES('test@example.invalid','test','test');
    INSERT INTO collection_cards(user_id,card_id,status)
      SELECT u.id,c.id,'owned' FROM users u CROSS JOIN cards c JOIN products p ON p.id=c.product_id WHERE p.slug='sports-fixture';
  `);
  const queries=[];
  function statement(sql,params=[]){
    const prepared=db.prepare(sql);
    return {
      bind(...args){return statement(sql,args);},
      async first(){return prepared.get(...params)||null;},
      async all(){return {results:prepared.all(...params)};},
      syncRun(){return {success:true,meta:{changes:prepared.run(...params).changes}};}
    };
  }
  const d1={
    prepare(sql){queries.push(sql);return statement(sql);},
    async batch(stmts){
      db.exec('BEGIN');
      try{const results=stmts.map(s=>s.syncRun());db.exec('COMMIT');return results;}
      catch(error){db.exec('ROLLBACK');throw error;}
    }
  };
  return {db,d1,queries};
}

test('real schema: five draft imports, stable IDs, namespaced subjects, no sport flags or replacement', {skip:!DatabaseSync},async()=>{
  const {db,d1}=fixture();
  try{
    for(const config of PILOT_SETS){
      const first=await importPilotSet(d1,sample(config.id));
      assert.equal(first.status,'imported');assert.equal(first.cards,3);assert.equal(first.published,false);
      const retry=await importPilotSet(d1,sample(config.id));
      assert.equal(retry.status,'existing');assert.equal(retry.id,first.id);
    }
    const count=(sql)=>Number(db.prepare(sql).get().n);
    assert.equal((await importedPilotSets(d1)).length,5);
    assert.equal(count('SELECT COUNT(*) n FROM tcg_cards'),15);
    assert.equal(count('SELECT COUNT(*) n FROM tcg_cards WHERE image_base IS NOT NULL'),0);
    assert.equal(count('SELECT COUNT(*) n FROM tcg_products WHERE artwork_enabled=1'),0);
    assert.equal(count('SELECT COUNT(*) n FROM tcg_products'),5);
    assert.equal(count('SELECT COUNT(*) n FROM products WHERE published=1'),1);
    assert.equal(count("SELECT COUNT(*) n FROM subjects WHERE name='Pikachu'"),2);
    assert.equal(count('SELECT COUNT(*) n FROM collection_cards'),1);
    assert.equal(count('SELECT COUNT(*) n FROM cards c JOIN tcg_cards t ON t.card_id=c.id WHERE c.rookie OR c.autograph OR c.memorabilia OR c.affiliation_id IS NOT NULL'),0);
    const product=db.prepare('SELECT product_id FROM tcg_products LIMIT 1').get().product_id;
    db.prepare('DELETE FROM products WHERE id=?').run(product);
    assert.equal(count('SELECT COUNT(*) n FROM tcg_cards'),12);
    assert.equal(count("SELECT COUNT(*) n FROM subjects WHERE name='Pikachu'"),2);
    assert.equal(count('SELECT COUNT(*) n FROM collection_cards'),1);
  }finally{db.close();}
});

test('mismatches need acknowledgment, slug collisions and atomic batch failure do not damage existing records',{skip:!DatabaseSync},async()=>{
  const {db,d1}=fixture();
  try{
    await assert.rejects(importPilotSet(d1,{...sample('sv01'),sourceTotal:4}),/count differs/);
    const title=pilotTitle(sample('sv01'));
    db.prepare("INSERT INTO products(sport_id,manufacturer_id,year,name,slug,published) SELECT sport_id,manufacturer_id,year,'Collision',?,1 FROM products WHERE slug='sports-fixture'").run(title.slug);
    await assert.rejects(importPilotSet(d1,sample('sv01')),/already exists/);
    assert.equal(db.prepare('SELECT COUNT(*) n FROM sources').get().n,0);
    db.prepare('DELETE FROM products WHERE slug=?').run(title.slug);
    db.exec("CREATE TRIGGER refuse_tcg_card BEFORE INSERT ON tcg_cards BEGIN SELECT RAISE(ABORT,'fixture rollback'); END;");
    await assert.rejects(importPilotSet(d1,sample('sv01')),/fixture rollback/);
    assert.equal(db.prepare('SELECT COUNT(*) n FROM tcg_products').get().n,0);
    assert.equal(db.prepare('SELECT COUNT(*) n FROM sources').get().n,0);
    assert.equal(db.prepare('SELECT COUNT(*) n FROM cards').get().n,1);
    assert.equal(db.prepare('SELECT COUNT(*) n FROM collection_cards').get().n,1);
  }finally{db.close();}
});

test('set detail loader: sports queries unchanged and TCG preview returns metadata',{skip:!DatabaseSync},async()=>{
  const {db,d1,queries}=fixture();
  try{
    const source=readFileSync(new URL('../src/routes/sets/[slug]/+page.server.js',import.meta.url),'utf8')
      .replace(/^import .*$/gm,'').replace('export async function load','async function load');
    const load=new Function('error','redirect','db','lookupLegacyRedirect','productDisplayName','legacySetFilterLocation','eligibleProfiles',source+'\nreturn load;')(
      (status,message)=>({status,message}),(status,location)=>({status,location}),()=>d1,async()=>null,(name,year)=>name.replace(new RegExp('^'+year+' '),''),()=>null,{players:[],teams:[]});
    queries.length=0;
    const sports=await load({platform:{},params:{slug:'sports-fixture'},locals:{},url:new URL('https://setbound.app/sets/sports-fixture')});
    assert.equal(sports.cards.length,1);assert.equal(sports.tcg,null);
    assert.equal(queries.some(sql=>sql.includes('tcg_')),false);
    const result=await importPilotSet(d1,sample('sv01'),false,true);
    await assert.rejects(load({platform:{},params:{slug:result.slug},locals:{},url:new URL('https://setbound.app/sets/'+result.slug)}),e=>e.status===404);
    const preview=await load({platform:{},params:{slug:result.slug},locals:{isAdmin:true},url:new URL('https://setbound.app/admin/sets/preview/'+result.slug)});
    assert.equal(preview.preview,true);assert.equal(preview.tcg.official_count,2);
    assert.equal(preview.cards.length,3);assert.equal(preview.tcg.logo_url,abstractAsset('sv01')+'/logo');assert.equal(preview.cards[0].tcg_image,abstractAsset('sv01')+'/001');assert.deepEqual(preview.cards[0].tcg_finishes,['Standard','Reverse holo']);
    db.prepare('UPDATE products SET published=1 WHERE id=?').run(result.id);
    const published=await load({platform:{},params:{slug:result.slug},locals:{},url:new URL('https://setbound.app/sets/'+result.slug)});
    assert.equal(published.preview,false);assert.equal(published.cards.length,3);
    await setPilotArtworkEnabled(d1,'sv01',false);
    const hidden=await load({platform:{},params:{slug:result.slug},locals:{},url:new URL('https://setbound.app/sets/'+result.slug)});
    assert.equal(hidden.tcg.logo_url,null);
    assert.equal(hidden.cards[0].tcg_image,null);
  }finally{db.close();}
});


test('image URI validation and format selection reject foreign hosts and mismatched identities',()=>{
  const good=abstractAsset('sv03.5');
  assert.equal(assetBase(good+'/006','sv03.5','6'),good+'/006');
  assert.equal(assetBase(good+'/logo','sv03.5'),good+'/logo');
  assert.equal(assetBase(good+'/005','sv03.5','006'),null);
  assert.equal(assetBase(good+'/006?x=1','sv03.5','006'),null);
  assert.equal(assetBase(good.replace('assets.tcgdex.net','assets.tcgdex.net.example.com')+'/006','sv03.5','006'),null);
  assert.equal(assetBase(good+'/006','sv01','006'),null);
  assert.equal(assetBase(good+'/..','sv03.5','006'),null);
  assert.equal(cardImage(good+'/006'),good+'/006/low.webp');
  assert.equal(cardImage(good+'/006',true),good+'/006/high.webp');
  assert.equal(logoImage(good+'/logo'),good+'/logo.webp');
  assert.equal(setArtwork({slug:'fixture',image_key:'manual.webp',tcg_logo:good+'/logo'}),'/media/set/fixture');
  assert.equal(setArtwork({slug:'fixture',tcg_logo:good+'/logo'}),good+'/logo.webp');
  const rejected=sample('sv01');rejected.cards[0].image='https://evil.invalid/a';rejected.logo=good+'/logo';
  const normalized=validatePilotSet(rejected);
  assert.equal(normalized.cards[0].image,null);
  assert.equal(normalized.logo,null);
});

test('image-only backfill preserves card IDs, collection, manual image and publication; toggle is reversible',{skip:!DatabaseSync},async()=>{
  const {db,d1}=fixture();
  try {
    const before=await importPilotSet(d1,sample('sv03.5'));
    const cards=()=>db.prepare('SELECT c.id,c.card_number,c.subject_id FROM cards c WHERE c.product_id=? ORDER BY c.id').all(before.id);
    const original=cards();
    db.prepare('UPDATE products SET published=1,image_key=? WHERE id=?').run('sets/manual.webp',before.id);
    db.prepare("INSERT INTO collection_cards(user_id,card_id,status) SELECT id,?,'wanted' FROM users LIMIT 1").run(original[0].id);
    const updated=await importPilotSet(d1,sample('sv03.5'),false,true);
    assert.equal(updated.status,'updated');assert.equal(updated.id,before.id);assert.equal(updated.published,true);
    assert.equal(updated.image_count,2);assert.equal(updated.artwork_enabled,true);
    assert.deepEqual(cards(),original);
    assert.equal(db.prepare('SELECT image_key FROM products WHERE id=?').get(before.id).image_key,'sets/manual.webp');
    assert.equal(db.prepare('SELECT status FROM collection_cards WHERE card_id=?').get(original[0].id).status,'wanted');
    const repeat=await importPilotSet(d1,sample('sv03.5'),false,true);
    assert.equal(repeat.image_count,2);
    const partial=sample('sv03.5');
    partial.cards[0].image=null;
    const retained=await importPilotSet(d1,partial,false,true);
    assert.equal(retained.image_count,2);
    const disabled=await setPilotArtworkEnabled(d1,'sv03.5',false);
    assert.equal(disabled.artwork_enabled,false);assert.equal(disabled.image_count,2);
    const enabled=await setPilotArtworkEnabled(d1,'sv03.5',true);
    assert.equal(enabled.artwork_enabled,true);
    assert.equal((await importedPilotSets(d1))[0].image_count,2);
    assert.equal(db.prepare('SELECT COUNT(*) n FROM collection_cards').get().n,2);
    assert.deepEqual(cards(),original);
  }finally{db.close();}
});

test('browse and search loaders expose published approved set logos without affecting manual image keys',{skip:!DatabaseSync},async()=>{
  const {db,d1}=fixture();
  try{
    const first=await importPilotSet(d1,sample('sv01'),false,true);
    const second=await importPilotSet(d1,sample('sv03.5'),false,true);
    db.prepare('UPDATE products SET published=1,image_key=? WHERE id=?').run('manual.webp',first.id);
    const run=(p,context)=>{
      const source=readFileSync(new URL('../src/routes/'+p,import.meta.url),'utf8').split('export const actions')[0].replace(/^import .*$/gm,'').replace('export async function load','async function load');
      const load=new Function('db','error','redirect','productDisplayName',source+'\nreturn load;')(()=>d1,(status,message)=>({status,message}),(status,location)=>({status,location}),(name,year)=>name.replace(new RegExp('^'+year+' '),''));
      return load({platform:{},locals:{},url:new URL('https://setbound.app/sets'),...context});
    };
    const browse=await run('sets/+page.server.js');
    assert.equal(browse.categories.find(x=>x.slug==='pokemon').previews.length,1);
    assert.equal(browse.categories.find(x=>x.slug==='pokemon').previews[0].tcg_logo,abstractAsset('sv01')+'/logo');
    const category=await run('sets/sport/[sport]/+page.server.js',{params:{sport:'pokemon'}});
    assert.equal(category.sets.length,1);assert.equal(category.sets[0].image_key,'manual.webp');
    const manage=await run('admin/sets/+page.server.js');
    assert.equal(manage.products.find(x=>x.slug===first.slug).tcg_logo,abstractAsset('sv01')+'/logo');
    const home=await run('+page.server.js');
    assert.equal(home.recent.find(x=>x.slug===first.slug).tcg_logo,abstractAsset('sv01')+'/logo');
    assert.equal(home.recent.some(x=>x.slug===second.slug),false);
    const search=await run('search/+page.server.js',{url:new URL('https://setbound.app/search?q=pokemon')});
    assert.equal(search.sets.length,1);assert.equal(search.sets[0].tcg_logo,abstractAsset('sv01')+'/logo');
    await setPilotArtworkEnabled(d1,'sv01',false);
    const after=await run('sets/sport/[sport]/+page.server.js',{params:{sport:'pokemon'}});
    assert.equal(after.sets[0].tcg_logo,null);assert.equal(after.sets[0].image_key,'manual.webp');
  }finally{db.close();}
});

const catalogSet=(id,seriesId,mod={})=>({
  ...sample(id),seriesId,name:id==='base1'?'Base Set':'Catalog fixture',series:'Catalog series',releaseDate:'1999-01-09',
  logo:'https://assets.tcgdex.net/en/'+seriesId+'/'+id+'/logo',
  cards:sample(id).cards.map((card,i)=>({...card,image:'https://assets.tcgdex.net/en/'+seriesId+'/'+id+'/'+String(i+1).padStart(3,'0')})),
  ...mod
});

test('catalog v3 supports physical series, preserves pilot URLs and accepts unusual source collector numbers',()=>{
  const base=catalogSet('base1','base');
  const modern=sample('sv01');
  assert.equal(validatePilotPack({version:3,sets:[base,modern]}).length,2);
  assert.equal(pilotTitle(base).slug,'1999-pokemon-base-set-base1');
  assert.equal(pilotTitle(modern).slug,'2025-pokemon-scarlet-and-violet');
  assert.throws(()=>validatePilotPack({version:3,sets:[base,base]}),/duplicated/);
  assert.throws(()=>validatePilotSet(catalogSet('A1','tcgp')),/physical/);
  assert.throws(()=>validatePilotSet({...base,language:'fr'}),/physical/);
  assert.equal(assetBase(base.logo,'base1'),base.logo);
  assert.equal(assetBase(base.cards[0].image,'base1','001'),base.cards[0].image);
  const unown=catalogSet('exu','ex',{cards:[{...base.cards[0],id:'exu-!',number:'!',image:null},{...base.cards[1],id:'exu-%3F',number:'%3F',image:null}],officialCount:2,sourceTotal:2});
  assert.deepEqual(validatePilotSet(unown).cards.map(card=>card.number),['!','?']);
  const apiUnown=apiCard({id:'exu-%3F',localId:'%3F',name:'Unown',category:'Pokemon',set:{id:'exu'}},'exu',{id:'exu-%3F',localId:'%3F',name:'Unown'});
  assert.equal(apiUnown.number,'?');
});

test('catalog imports vintage, promo with unknown size, no artwork and partial counts without modifying pilot data',{skip:!DatabaseSync},async()=>{
  const {db,d1}=fixture();
  try {
    const prior=await importPilotSet(d1,sample('sv01'),false,true);
    const priorCards=db.prepare('SELECT id FROM cards WHERE product_id=? ORDER BY id').all(prior.id);
    db.prepare('UPDATE products SET published=1 WHERE id=?').run(prior.id);
    const base=await importPilotSet(d1,catalogSet('base1','base'),false,true);
    assert.equal(base.slug,'1999-pokemon-base-set-base1');assert.equal(base.published,false);assert.equal(base.image_count,3);
    assert.equal((await importPilotSet(d1,catalogSet('base1','base'),false,true)).id,base.id);
    const promo=catalogSet('mep','me',{name:'MEP Black Star Promos',officialCount:0,logo:null,cards:sample('mep').cards.map(card=>({...card,image:null}))});
    const saved=await importPilotSet(d1,promo,false,true);
    assert.equal(saved.artwork_enabled,false);assert.equal(saved.cards,3);
    assert.equal(db.prepare('SELECT official_count_known FROM tcg_products WHERE product_id=?').get(saved.id).official_count_known,0);
    const partial=catalogSet('mfb','sv',{sourceTotal:5});
    await assert.rejects(()=>importPilotSet(d1,partial,false,true),/count differs/);
    assert.equal((await importPilotSet(d1,partial,true,true)).cards,3);
    assert.equal((await setPilotArtworkEnabled(d1,'base1',false)).artwork_enabled,false);
    assert.equal((await setPilotArtworkEnabled(d1,'base1',true)).artwork_enabled,true);
    assert.deepEqual(db.prepare('SELECT id FROM cards WHERE product_id=? ORDER BY id').all(prior.id),priorCards);
    assert.equal(db.prepare('SELECT published FROM products WHERE id=?').get(prior.id).published,1);
    assert.equal(db.prepare('SELECT COUNT(*) AS n FROM collection_cards').get().n,1);
    const source=readFileSync(new URL('../src/routes/sets/[slug]/+page.server.js',import.meta.url),'utf8').replace(/^import .*$/gm,'').replace('export async function load','async function load');
    const load=new Function('error','redirect','db','lookupLegacyRedirect','productDisplayName','legacySetFilterLocation','eligibleProfiles',source+'\nreturn load;')((status,message)=>({status,message}),(status,location)=>({status,location}),()=>d1,async()=>null,(name,year)=>name.replace(new RegExp('^'+year+' '),''),()=>null,{players:[],teams:[]});
    const result=await load({platform:{},params:{slug:saved.slug},locals:{isAdmin:true},url:new URL('https://setbound.app/admin/sets/preview/'+saved.slug)});
    assert.equal(result.tcg.official_count,null);assert.equal(result.cards.length,3);
  }finally{db.close();}
});

test('bulk catalog scale: 201 independent draft imports remain idempotent',{skip:!DatabaseSync},async()=>{
  const {db,d1}=fixture();
  try {
    const initial=await importPilotSet(d1,sample('sv01'),false,true);
    for(let index=0;index<201;index++){
      const id='fixture'+index;
      const set=catalogSet(id,'base',{name:'Fixture expansion '+index});
      const first=await importPilotSet(d1,set,false,true);
      assert.equal(first.status,'imported');
      assert.equal((await importPilotSet(d1,set,false,false)).id,first.id);
    }
    assert.equal((await importedPilotSets(d1)).length,202);
    assert.equal(db.prepare('SELECT count(*) n FROM tcg_cards').get().n,606);
    assert.equal(db.prepare('SELECT count(*) n FROM products WHERE published=1').get().n,1);
    assert.equal(db.prepare('SELECT count(*) n FROM tcg_products WHERE product_id=?').get(initial.id).n,1);
  }finally{db.close();}
});
