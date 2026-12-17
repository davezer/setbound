import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync,readdirSync} from 'node:fs';
import {DatabaseSync} from 'node:sqlite';
import {catalogTitle,validateCatalogSet,validateCatalogPack} from '../src/lib/tcg-catalog.js';
import {catalogGroup} from '../src/lib/catalog-groups.js';
import {assetBase,logoImage,cardImage} from '../src/lib/pokemon-art.js';
import {importCatalogSet,importedCatalogSets,setCatalogArtworkVisibility} from '../src/lib/server/tcg-catalog-import.js';
import {loadSetLibrary} from '../src/lib/server/set-library.js';
import {japaneseCard,onePieceCard,onePieceSet,parseOfficialOnePiece,magicCard,lorcanaSet} from './tcg-source-adapters.mjs';

const fixtures=[
 {game:'pokemon-ja',id:'SV2a',language:'ja',name:'ポケモンカード151',series:'SV',logo:'https://assets.tcgdex.net/ja/SV/SV2a/logo',image:'https://assets.tcgdex.net/ja/SV/SV2a/001',name1:'フシギダネ',category:'Pokémon'},
 {game:'one-piece',id:'OP-01',language:'en',name:'Romance Dawn',series:'Booster',logo:'https://en.onepiece-cardgame.com/onepiececg/bccard/en/product/test.webp',image:'https://optcgapi.com/media/static/Card_Images/OP01-001.jpg',name1:'Luffy',category:'Leader'},
 {game:'lorcana',id:'1',language:'en',name:'The First Chapter',series:'Lorcana',image:'https://cards.lorcast.io/card/digital/large/crd_123.avif?123',name1:'Ariel',category:'Character'},
 {game:'magic',id:'lea',language:'en',name:'Limited Edition Alpha',series:'Expansion',logo:'https://svgs.scryfall.io/sets/lea.svg',image:'https://cards.scryfall.io/normal/front/1/2/example.jpg',name1:'Island',category:'Basic Land'}
].map(x=>({...x,releaseDate:'2023-01-01',fetchedAt:'2026-12-17T12:00:00Z',officialCount:x.game==='pokemon-ja'?1:0,sourceTotal:2,cards:[
 {id:'same-id',number:'001',name:x.name1,category:x.category,rarity:'Rare',types:['Test'],finishes:['Standard'],image:x.image},
 {id:'second-id',number:x.game==='pokemon-ja'?'002':'001',name:x.name1,category:x.category,rarity:'Rare',types:[],finishes:['Foil'],image:x.image,printLabel:'Alternate'}
]}));
function fixture(){
 const sqlite=new DatabaseSync(':memory:');
 const m=new URL('../migrations/',import.meta.url);
 for(const file of readdirSync(m).filter(x=>x.endsWith('.sql')).sort())sqlite.exec(readFileSync(new URL(file,m),'utf8'));
 sqlite.exec(`INSERT OR IGNORE INTO sports(name,slug,sort_order) VALUES ('Baseball','baseball',1);
 INSERT OR IGNORE INTO manufacturers(name,slug) VALUES ('Topps','topps');
 INSERT INTO products(sport_id,manufacturer_id,year,name,slug,published) SELECT s.id,m.id,2026,'Sports fixture','sports-fixture',1 FROM sports s,manufacturers m WHERE s.slug='baseball' AND m.slug='topps';
 INSERT INTO products(sport_id,manufacturer_id,year,name,slug,published) SELECT s.id,m.id,2026,'Non-sports fixture','non-sport-fixture',1 FROM sports s,manufacturers m WHERE s.slug='non-sport' AND m.slug='topps';
 INSERT INTO products(sport_id,manufacturer_id,year,name,slug,published) SELECT s.id,m.id,2023,'English Pokémon','english-pokemon',1 FROM sports s,manufacturers m WHERE s.slug='pokemon' AND m.slug='pokemon-company';
 INSERT INTO tcg_products(product_id,source_key,external_set_id,language,series,official_count,source_total,fetched_at) SELECT id,'tcgdex','SV2a','en','SV',1,1,'2026-12-17' FROM products WHERE slug='english-pokemon';
 INSERT INTO subjects(name,normalized_name,subject_type) VALUES('Original subject','original','athlete'),('Original Pokémon','pokemon:pokemon:original','pokemon-card');
 INSERT INTO checklists(product_id,name,slug) SELECT id,'Base','base' FROM products;
 INSERT INTO cards(product_id,checklist_id,subject_id,card_number,sort_key) SELECT p.id,cl.id,s.id,'1','1' FROM products p JOIN checklists cl ON cl.product_id=p.id JOIN subjects s ON s.normalized_name=CASE WHEN p.slug='english-pokemon' THEN 'pokemon:pokemon:original' ELSE 'original' END;
 INSERT INTO tcg_cards(card_id,source_card_id,category) SELECT c.id,'same-id','Pokémon' FROM cards c JOIN products p ON p.id=c.product_id WHERE p.slug='english-pokemon';
 INSERT INTO users(email,password_hash,password_salt) VALUES('test@example.invalid','test','test');
 INSERT INTO collection_cards(user_id,card_id,status) SELECT u.id,c.id,'owned' FROM users u CROSS JOIN cards c JOIN products p ON p.id=c.product_id WHERE p.slug='english-pokemon';`);
 function statement(sql,params=[]){const stmt=sqlite.prepare(sql);return {bind(...args){return statement(sql,args);},async first(){return stmt.get(...params)||null;},async all(){return {results:stmt.all(...params)};},syncRun(){return {success:true,meta:{changes:stmt.run(...params).changes}};}};}
 const db={prepare(sql){return statement(sql);},async batch(stmts){sqlite.exec('BEGIN');try{const results=stmts.map(s=>s.syncRun());sqlite.exec('COMMIT');return results;}catch(e){sqlite.exec('ROLLBACK');throw e;}}};
 return {sqlite,db};
}
test('new catalog identities, scoped images and no guessed finishes',()=>{
 for(const f of fixtures){const set=validateCatalogSet(f);assert.equal(set.cards.length,2);assert.ok(set.cards[0].image);assert.ok(catalogTitle(set).slug.includes(gameName(f.game)));}
 function gameName(game){return game==='pokemon-ja'?'pokemon-ja':game==='magic'?'magic-the-gathering':game;}
 assert.throws(()=>validateCatalogSet({...fixtures[0],language:'en'}));
 assert.throws(()=>validateCatalogSet({...fixtures[0],cards:[fixtures[0].cards[0],fixtures[0].cards[0]]}));
 assert.equal(assetBase('https://assets.tcgdex.net/ja/SV/SV2a/001','SV2a','001'),null);
 assert.equal(cardImage(fixtures[0].image),fixtures[0].image+'/low.webp');
 assert.equal(cardImage(fixtures[1].image,true),fixtures[1].image);
 assert.equal(logoImage(fixtures[3].logo),fixtures[3].logo);
 assert.equal(cardImage('https://malicious.example/x.png'),null);
 assert.equal(validateCatalogPack({version:1,sets:fixtures}).length,4);
 assert.equal(catalogGroup('pokemon'),'tcg');assert.equal(catalogGroup('baseball'),'sports');assert.equal(catalogGroup('non-sport'),'non-sports');
});
test('real schema: four draft imports, repeated numbers preserve print IDs, existing Pokémon and collections unchanged',async()=>{
 const {sqlite,db}=fixture();
 const ids=[];
 try{
  for(const set of fixtures){
   const first=await importCatalogSet(db,set,false,true);ids.push(first.id);
   assert.equal(first.status,'imported');assert.equal(first.cards,2);assert.equal(first.published,0);
   const retry=await importCatalogSet(db,set,false,false);assert.equal(retry.status,'existing');assert.equal(retry.id,first.id);
   const rows=sqlite.prepare('SELECT c.card_number,c.variation,t.source_card_id FROM cards c JOIN tcg_catalog_cards t ON t.card_id=c.id WHERE product_id=?').all(first.id);
   assert.equal(rows.length,2);assert.equal(new Set(rows.map(r=>r.source_card_id)).size,2);
   if(set.game==='one-piece')assert.equal(new Set(rows.map(r=>r.card_number)).size,1);
  }
  assert.equal((await importedCatalogSets(db)).length,4);
  assert.equal(sqlite.prepare('SELECT count(*) n FROM tcg_cards').get().n,1);
  assert.equal(sqlite.prepare('SELECT count(*) n FROM collection_cards').get().n,1);
  assert.equal(sqlite.prepare('SELECT count(*) n FROM tcg_catalog_cards').get().n,8);
  assert.equal(sqlite.prepare('SELECT count(*) n FROM cards c JOIN tcg_catalog_cards t ON t.card_id=c.id WHERE c.rookie OR c.autograph OR c.memorabilia OR c.affiliation_id IS NOT NULL').get().n,0);
  assert.deepEqual((await loadSetLibrary(db,'tcg')).categories.map(c=>c.slug),['pokemon']);
  sqlite.prepare('UPDATE products SET published=1 WHERE id IN (?,?,?,?)').run(...ids);
  const tcg=await loadSetLibrary(db,'tcg');
  assert.equal(tcg.categories.length,4);assert.equal(tcg.latest.length,5);assert.ok(tcg.latest.every(p=>catalogGroup(p.sport_slug)==='tcg'));
  assert.deepEqual((await loadSetLibrary(db,'sports')).categories.map(c=>c.slug),['baseball']);
  assert.deepEqual((await loadSetLibrary(db,'non-sports')).categories.map(c=>c.slug),['non-sport']);
  sqlite.prepare('DELETE FROM products WHERE id=?').run(ids[1]);
  assert.equal(sqlite.prepare('SELECT count(*) n FROM tcg_catalog_cards').get().n,6);
  assert.equal(sqlite.prepare('SELECT count(*) n FROM collection_cards').get().n,1);
 }finally{sqlite.close();}
});
test('count mismatch and failed transaction are non-destructive; artwork can be enabled later',async()=>{
 const {sqlite,db}=fixture();
 try{
  const set=fixtures[2];
  await assert.rejects(importCatalogSet(db,{...set,sourceTotal:3}),/discrepancy/);
  sqlite.exec("CREATE TRIGGER fail_insert BEFORE INSERT ON tcg_catalog_cards BEGIN SELECT RAISE(ABORT,'test rollback'); END");
  await assert.rejects(importCatalogSet(db,set),/rollback/);
  assert.equal(sqlite.prepare("SELECT COUNT(*) n FROM tcg_products WHERE source_key='lorcast'").get().n,0);
  sqlite.exec('DROP TRIGGER fail_insert');
  const row=await importCatalogSet(db,set);
  assert.equal(row.image_count,0);
  const before=sqlite.prepare('SELECT id FROM cards WHERE product_id=? ORDER BY id').all(row.id);
  const update=await importCatalogSet(db,set,false,true);
  assert.equal(update.status,'updated');assert.equal(update.image_count,2);
  assert.deepEqual(sqlite.prepare('SELECT id FROM cards WHERE product_id=? ORDER BY id').all(row.id),before);
  assert.equal((await setCatalogArtworkVisibility(db,'lorcana',set.id,false)).artwork_enabled,0);
  assert.equal((await setCatalogArtworkVisibility(db,'lorcana',set.id,true)).artwork_enabled,1);
 }finally{sqlite.close();}
});
test('adapters preserve original collector number and explicit finish evidence',()=>{
 const c=japaneseCard({id:'SV2a-001',name:'フシギダネ',localId:'001',category:'Pokemon',set:{id:'SV2a'},variants:{normal:true,reverse:true},variants_detailed:[{foil:'masterball'}]},
 {id:'SV2a-001',name:'フシギダネ',localId:'001'}, {id:'SV2a'});
 assert.deepEqual(c.finishes,['Standard','Reverse holo','Master Ball reverse holo']);
 const op=onePieceCard({card_image_id:'OP01-001_p1',card_set_id:'OP01-001',card_name:'Luffy',card_type:'Leader',rarity:'L'});assert.equal(op.number,'OP01-001');assert.equal(op.printLabel,'p1');assert.deepEqual(op.finishes,[]);
 const m=magicCard({id:'fixture',collector_number:'123a',name:'Test // Other',type_line:'Creature — Human',finishes:['nonfoil','foil'],card_faces:[{image_uris:{normal:'https://cards.scryfall.io/normal/front/x.jpg'}}]});assert.equal(m.number,'123a');assert.deepEqual(m.finishes,['Standard','Foil']);
 const html='<li class="linkListColBox"><h4 class="linkListColTitle">Example [OP-01]</h4><time datetime="2022-12-02"></time></li>';
 assert.equal(parseOfficialOnePiece(html)[0].releaseDate,'2022-12-02');
 const raw={card_image_id:'OP01-001',card_set_id:'OP01-001',card_name:'Luffy',card_type:'Leader',card_image:'https://optcgapi.com/media/static/Card_Images/OP01-001.jpg'};
 const reused=onePieceSet({id:'OP-01',name:'Romance Dawn',type:'Booster'},[raw,{...raw,card_name:'Luffy (Parallel)',card_image:'https://optcgapi.com/media/static/Card_Images/OP01-001_p.jpg'}],{releaseDate:'2022-12-02'});
 assert.equal(reused.cards.length,2);assert.ok(reused.reviewReason);assert.notEqual(reused.cards[0].id,reused.cards[1].id);
});

test('large 5,737-printing Magic checklist imports atomically in bounded statement batches',async()=>{
 const {sqlite,db}=fixture();
 try{
  const base=fixtures[3],cards=Array.from({length:5737},(_,i)=>({...base.cards[0],id:'printing-'+i,number:String(i+1),name:'Fixture '+i}));
  const set={...base,id:'large',sourceTotal:cards.length,cards};
  const out=await importCatalogSet(db,set,false,true);
  assert.equal(out.cards,5737);
  assert.equal(out.image_count,5737);
  assert.equal(sqlite.prepare('SELECT count(*) n FROM tcg_catalog_cards').get().n,5737);
 }finally{sqlite.close();}
});
