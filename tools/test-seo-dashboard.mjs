import assert from 'node:assert/strict';
import { test } from 'node:test';
import { loadSeoDashboard, issueQueries, profileQueries } from '../src/lib/server/seo-dashboard.js';
import { compareSitemap, pathDigest } from '../src/lib/seo-dashboard.js';
let DatabaseSync;
try { ({ DatabaseSync } = await import('node:sqlite')); } catch { /* Optional on older Node versions. */ }

const site = 'https://setbound.app';
test('sitemap comparison detects different URLs with the same count, duplicates and invalid origins', async () => {
  const expected = { count: 2, digest: await pathDigest(['/subjects/1','/subjects/2']) };
  assert.equal((await compareSitemap([site+'/subjects/2', site+'/subjects/1'],'players',expected,site)).sameUrls,true);
  assert.equal((await compareSitemap([site+'/subjects/1',site+'/subjects/3'],'players',expected,site)).sameUrls,false);
  assert.equal((await compareSitemap([site+'/subjects/1',site+'/subjects/1'],'players',expected,site)).duplicates,1);
  assert.equal((await compareSitemap(['https://example.com/subjects/1',site+'/subjects/2?q=foo'],'players',expected,site)).invalid,2);
  assert.equal((await compareSitemap([site+'/subjects/1#q=foo',site+'/subjects/2'],'players',expected,site)).invalid,1);
  assert.equal((await compareSitemap([site+'/teams/1',site+'/subjects/2'],'players',expected,site)).invalid,1);
});

test('filters accept only known choices, bind search text and reject unsafe page/profile input', () => {
  const query=issueQueries({issue:'notes; DROP TABLE products',q:"' OR 1=1 --",page:'Infinity'});
  assert.equal(query.issue,'attention');
  assert.equal(query.page,1);
  assert.deepEqual(query.params,["' OR 1=1 --"]);
  assert.equal(query.countSql.includes("OR 1=1 --"),false);
  assert.equal(profileQueries('__proto__'),null);
});

const schema = `
CREATE TABLE sports (id INTEGER PRIMARY KEY, name TEXT,slug TEXT);
CREATE TABLE manufacturers (id INTEGER PRIMARY KEY,name TEXT);
CREATE TABLE products (id INTEGER PRIMARY KEY,sport_id INTEGER,manufacturer_id INTEGER,year INTEGER,name TEXT,slug TEXT,published INTEGER,image_key TEXT,product_notes TEXT,release_date TEXT);
CREATE TABLE checklists (id INTEGER PRIMARY KEY,sort_order INTEGER);
CREATE TABLE subjects (id INTEGER PRIMARY KEY,name TEXT);
CREATE TABLE affiliations (id INTEGER PRIMARY KEY,name TEXT);
CREATE TABLE cards (id INTEGER PRIMARY KEY,product_id INTEGER,subject_id INTEGER,affiliation_id INTEGER,checklist_id INTEGER,sort_key TEXT);
CREATE INDEX idx_cards_product ON cards(product_id);
CREATE INDEX idx_cards_subject ON cards(subject_id);
CREATE INDEX idx_cards_affiliation ON cards(affiliation_id);
CREATE TABLE seo_redirects (old_path TEXT,new_path TEXT,reason TEXT,created_at TEXT,updated_at TEXT);
INSERT INTO sports VALUES (1,'Baseball','baseball'),(2,'Football','football'),(3,'Hockey','hockey');
INSERT INTO manufacturers VALUES (1,'Topps');
INSERT INTO subjects VALUES (1,'Eligible player'),(2,'Thin player'),(4,'No public cards');
INSERT INTO affiliations VALUES (1,'Eligible team'),(2,'Thin team');
INSERT INTO products VALUES
(1,1,1,2026,'Complete','complete',1,'img','overview','2026-01-01'),
(2,1,1,2026,'Missing notes','no-notes',1,'img','  ','2026-01-01'),
(3,1,1,2025,'Missing image','no-image',1,NULL,'overview',NULL),
(4,2,1,2026,'Empty','empty',1,NULL,NULL,NULL),
(5,3,1,2026,'Draft','draft',0,NULL,NULL,NULL);
INSERT INTO checklists VALUES (1,1);
INSERT INTO seo_redirects VALUES('/sets/old','/sets/complete','manual-reviewed','2026-01-01','2026-01-02');
`;

function fixture() {
  const db = new DatabaseSync(':memory:');
  db.exec(schema);
  const card = db.prepare('INSERT INTO cards(product_id,subject_id,affiliation_id,checklist_id,sort_key) VALUES (?,?,?,?,?)');
  for(let i=0;i<20;i++) card.run(i%3+1,1,1,1,String(i).padStart(2,'0'));
  card.run(1,2,2,1,'x');
  card.run(5,4,2,1,'draft');
  const statements=[];
  const d1 = {prepare(sql){
    statements.push(sql);
    const s=db.prepare(sql);
    function bind(params) {
      return { bind(...args){ return bind(args); }, async first(){return s.get(...params);},async all(){return {results:s.all(...params)};} };
    }
    return bind([]);
  }};
  return {db,d1,statements};
}
const snapshot={players:[1,3],teams:[1],generatedAt:'2026-12-16T12:00:00.000Z'};

test('SQLite fixture: set counts, exact sitemap membership, issue filters and recent redirects', {skip:!DatabaseSync}, async () => {
  const {db,d1,statements}=fixture();
  try {
    const dashboard=await loadSeoDashboard(d1,snapshot,{});
    assert.deepEqual({...dashboard.counts}, {total_sets:5,published_sets:4,empty_sets:1,missing_notes:1,missing_artwork:1,missing_dates:1,redirects:1,total_subjects:3,total_teams:2,ready_sets:3,draft_sets:1});
    const sets=dashboard.sitemaps[0];
    assert.equal(sets.count,7);
    assert.equal(sets.digest,await pathDigest(['/','/sets','/sets/complete','/sets/no-notes','/sets/no-image','/sets/sport/baseball','/sets/sport/football']));
    assert.equal(dashboard.sitemaps[1].count,2);
    assert.equal(dashboard.sitemaps[2].count,1);
    assert.equal(dashboard.generatedAt,snapshot.generatedAt);
    assert.equal(dashboard.queue.total,3);
    assert.equal(dashboard.queue.rows[0].slug,'empty');
    assert.equal(dashboard.redirects.length,1);
    assert.equal(statements.some(sql=>sql.includes('GROUP BY')),false);
    assert.deepEqual((await loadSeoDashboard(d1,snapshot,{issue:'notes'})).queue.rows.map(r=>r.slug),['no-notes']);
    assert.equal((await loadSeoDashboard(d1,snapshot,{issue:'published',q:'football'})).queue.total,1);
    assert.equal((await loadSeoDashboard(d1,snapshot,{issue:'drafts'})).queue.total,1);
    assert.equal((await loadSeoDashboard(d1,snapshot,{issue:'published',q:"' OR 1=1 --"})).queue.total,0);
    assert.equal((await loadSeoDashboard(d1,{players:[],teams:[]},{page:'999'})).queue.page,1);
    const addDraft=db.prepare("INSERT INTO products VALUES (?,1,1,2024,?, ?,0,NULL,NULL,NULL)");
    for(let i=6;i<90;i++) addDraft.run(i, 'draft '+i,'draft-'+i);
    const paginated=await loadSeoDashboard(d1,snapshot,{issue:'drafts',page:'2'});
    assert.equal(paginated.queue.total,85);
    assert.equal(paginated.queue.page,2);
    assert.equal(paginated.queue.rows.length,40);
  } finally { db.close(); }
});

test('SQLite fixture: on-demand policy checks and stale manifest entries', {skip:!DatabaseSync}, async () => {
  const {db,d1}=fixture();
  try {
    const lookup=async(kind,id,manifest=snapshot)=>(await loadSeoDashboard(d1,manifest,{profile_kind:kind,profile_id:String(id)})).profile;
    const player=(await lookup('players',1)).result;
    assert.equal(player.cards,20); assert.equal(player.sets,3); assert.equal(player.eligible,true); assert.equal(player.inSnapshot,true);
    const team=(await lookup('teams',1)).result;
    assert.equal(team.eligible,true); assert.equal(team.inSnapshot,true);
    const thin=(await lookup('players',2)).result;
    assert.equal(thin.eligible,false); assert.equal(thin.inSnapshot,false);
    const missing=(await lookup('players',3)).result;
    assert.equal(missing.exists,false); assert.equal(missing.inSnapshot,true);
    const noCards=(await lookup('players',4)).result;
    assert.equal(noCards.cards,0); assert.equal(noCards.eligible,false);
    assert.equal((await lookup('players',1,{players:[],teams:[]})).result.inSnapshot,false);
    const bad=await lookup('players','1 OR 1=1');
    assert.equal(bad.result,null); assert.ok(bad.error);
  } finally {db.close();}
});
