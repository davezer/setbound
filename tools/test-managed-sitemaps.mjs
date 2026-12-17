import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';
import { readFileSync } from 'node:fs';
import { setPaths, collectSets, profilePageSql, cappedSql, advanceJob, newJob, refreshSets, refreshProfiles, currentProfiles, namedSitemap, familyXml, rootXml, SET_KEY, PROFILE_KEY, XML_LIMIT, PROFILE_INTERVAL, SET_INTERVAL, getSetSnapshot, getProfileState, validProfiles } from '../src/lib/server/managed-sitemaps.js';
import { compareSitemap,pathDigest } from '../src/lib/seo-dashboard.js';

// Tests use a temporary SQLite database, never production.
const sqlite=new DatabaseSync(':memory:');
sqlite.exec(readFileSync(new URL('../migrations/0001_init.sql',import.meta.url),'utf8'));
const database={
  prepare(sql){
    const run=args=>({all:async()=>({success:true,results:sqlite.prepare(sql).all(...args)})});
    return {...run([]),bind:(...args)=>run(args)};
  }
};
class Bucket {
  constructor(){this.objects=new Map();this.counter=0;this.reads=0;}
  async get(key){this.reads++;const obj=this.objects.get(key);return obj?{etag:obj.etag,json:async()=>JSON.parse(obj.body)}:null;}
  async put(key,body,{onlyIf}={}){
    const old=this.objects.get(key);
    if(onlyIf?.has('If-Match')&&onlyIf.get('If-Match')!=='"'+old?.etag+'"')return null;
    if(onlyIf?.get('If-None-Match')==='*'&&old)return null;
    const etag=String(++this.counter);this.objects.set(key,{body,etag});return {etag};
  }
  state(key){return JSON.parse(this.objects.get(key).body);}
}
const bucket=new Bucket(), env={DB:database,SET_IMAGES:bucket};
const sports=['baseball','pokemon','one-piece','lorcana','magic-the-gathering','marvel','yu-gi-oh'];
sports.forEach((s,i)=>sqlite.prepare('INSERT INTO sports(id,name,slug)VALUES(?,?,?)').run(i+1,s,s));
sqlite.exec("INSERT INTO manufacturers(id,name,slug) VALUES(1,'Maker','maker'); INSERT INTO affiliations(id,name,normalized_name,sport_id) VALUES(1,'Team','team',1),(2,'Draft team','draft team',1)");
const product=sqlite.prepare('INSERT INTO products(id,sport_id,manufacturer_id,year,name,slug,published)VALUES(?,?,1,2026,?,?,?)');
const checklist=sqlite.prepare("INSERT INTO checklists(id,product_id,name,slug) VALUES(?,?,'Base','base')");
for(let i=1;i<=9;i++){product.run(i,i<=3?1:i-2,'Set '+i,'set-'+i,1);checklist.run(i,i);}
product.run(10,1,'Draft','draft',0);checklist.run(10,10);
product.run(11,1,'Empty','empty',1);checklist.run(11,11);
const subj=sqlite.prepare('INSERT INTO subjects(id,name,normalized_name,subject_type)VALUES(?,?,?,?)');
const card=sqlite.prepare('INSERT INTO cards(product_id,checklist_id,subject_id,affiliation_id,card_number,sort_key)VALUES(?,?,?,?,?,?)');
const add=(p,s,a,n)=>{for(let i=0;i<n;i++) card.run(p,p,s,a,String(i+1),String(i+1));};
sqlite.exec('BEGIN');
subj.run(1,'Eligible','eligible','athlete');
subj.run(2,'Two sets','two sets','athlete');
subj.run(3,'Draft only','draft only','athlete');
subj.run(4,'TCG only','tcg only','tcg-card');
subj.run(5,'Capped','capped','athlete');
for(let i=6;i<=650;i++)subj.run(i,'Subject '+i,'subject '+i,'athlete');
for(const p of [1,2,3]){add(p,1,1,7);add(p,4,null,7);}
add(1,2,null,15);add(2,2,null,15);add(10,3,2,30);
add(1,5,null,5010);add(2,5,null,1);add(3,5,null,1);
for(let p=4;p<=9;p++)add(p,4,null,1);
sqlite.exec('COMMIT');
const time=Date.parse('2026-12-17T18:00:00Z');
const sets=await collectSets(database,time);
assert.equal(setPaths(sets).includes('/sets/draft'),false);
assert.equal(setPaths(sets).includes('/sets/empty'),false);
assert.equal(setPaths(sets).includes('/sets/tcg'),true);
for(const [key,id] of Object.entries({pokemon:4,'one-piece':5,lorcana:6,'magic-the-gathering':7,'non-sports':8,'other-tcg':9})){
  assert.equal(sets.groups[key][0].path,'/sets/set-'+id);
}
assert.equal(sets.groups.sports.length,3);
assert.match(rootXml(sets),/<sitemapindex/);
assert.match(rootXml(sets),/sitemap-pokemon.xml/);
const locs=xml=>[...xml.matchAll(/<loc>([^<]+)<\/loc>/g)].map(m=>m[1]);
const allSetLocs=locs(rootXml(sets)).flatMap(url=>locs(namedSitemap(new URL(url).pathname.slice(1),sets,null)));
const compare=await compareSitemap(allSetLocs,'sets',{count:setPaths(sets).length,digest:await pathDigest(setPaths(sets))},'https://setbound.app');
assert.equal(compare.sameUrls,true);
assert.doesNotMatch(rootXml(sets),/sitemap-players.xml/);
const profileRun=await advanceJob(database,newJob(time),{maxPages:20});
assert.equal(profileRun.done,true);
assert.deepEqual(profileRun.job.players,[1]); // TCG excluded, capped profile has only one set in first 5,000.
assert.deepEqual(profileRun.job.teams,[1]);
assert.equal(profileRun.job.scanned.players,649);
await Promise.all([refreshSets(env,time),refreshSets(env,time)]);
assert.equal(bucket.counter,1);
const firstSet=bucket.state(SET_KEY);
await refreshSets(env,time+1000);
assert.deepEqual(bucket.state(SET_KEY),firstSet);
await refreshProfiles(env,time,{maxPages:1});
assert.equal(bucket.state(PROFILE_KEY).complete,null);
assert.equal(bucket.state(PROFILE_KEY).job.scanned.players,250);
const fallback={players:[999],teams:[999],generatedAt:'2026-12-16T00:00:00Z'};
assert.deepEqual(currentProfiles(bucket.state(PROFILE_KEY),fallback),fallback);
for(let i=1;i<=5&&bucket.state(PROFILE_KEY).job;i++) await refreshProfiles(env,time+i*300_000,{maxPages:1});
const completed=bucket.state(PROFILE_KEY);
assert.equal(completed.job,null);
assert.deepEqual(completed.complete.players,[1]);
assert.deepEqual(completed.complete.teams,[1]);
assert.match(namedSitemap('sitemap-players.xml',null,completed.complete),/subjects\/1<\/loc>/);
assert.match(namedSitemap('sitemap-teams.xml',null,completed.complete),/teams\/1<\/loc>/);
assert.equal(namedSitemap('sitemap-players-2.xml',null,completed.complete),null);
assert.match(namedSitemap('sitemap-pokemon.xml',sets,null),/sets\/set-4/);
const many=Array.from({length:XML_LIMIT+1},(_,i)=>({path:'/subjects/'+(i+1)}));
assert.match(familyXml('players',many),/sitemap-players-2.xml/);
assert.equal((familyXml('players',many,1).match(/<url>/g)||[]).length,XML_LIMIT);
assert.equal((familyXml('players',many,2).match(/<url>/g)||[]).length,1);
const huge={...sets,groups:{...sets.groups,sports:many}};
assert.match(rootXml(huge),/sitemap-sports-2.xml/);
assert.doesNotMatch(rootXml(huge),/sitemap-sports.xml<\/loc>/);
// Changed publication is reflected on the next set refresh.
sqlite.exec('UPDATE products SET published=0 WHERE id=4; UPDATE products SET published=1 WHERE id=10');
await refreshSets(env,time+SET_INTERVAL+1000);
assert.equal(setPaths(bucket.state(SET_KEY)).includes('/sets/set-4'),false);
assert.equal(setPaths(bucket.state(SET_KEY)).includes('/sets/draft'),true);
// Failure leaves last committed data intact.
const good=bucket.state(SET_KEY);
const bad={...env,DB:{prepare(){throw Error('simulated outage');}}};
await assert.rejects(refreshSets(bad,time+2*SET_INTERVAL+1000));
assert.deepEqual(bucket.state(SET_KEY),good);
await assert.rejects(refreshProfiles(bad,time+PROFILE_INTERVAL+2_000_000));
assert.deepEqual(bucket.state(PROFILE_KEY),completed);
await refreshProfiles(env,time+PROFILE_INTERVAL+2_000_000,{maxPages:1});
assert.deepEqual(bucket.state(PROFILE_KEY).complete,completed.complete);
assert.ok(bucket.state(PROFILE_KEY).job);
const platform={env};
assert.ok(await getSetSnapshot(platform));
assert.ok(validProfiles((await getProfileState(platform)).complete));
const reads=bucket.reads;await getSetSnapshot(platform);await getProfileState(platform);assert.equal(bucket.reads,reads);
console.log('PASS: live set categories, publication filtering, 20/3 profile policy, cap, TCG exclusion, resumable scan, legacy fallback, same-snapshot routing, XML splitting, stale data retention, and cached reads.');
