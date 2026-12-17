// Shared by the scheduled worker and Setbound's public/admin routes.
// R2 contains only public URLs and profile IDs; no credentials or user data.
import { SITE_URL } from '../seo.js';
import { catalogGroup } from '../catalog-groups.js';
import { shouldIndexProfile } from '../seo-policy.js';

export const SET_KEY = '__setbound_seo/v1/sets.json';
export const PROFILE_KEY = '__setbound_seo/v1/profiles.json';
export const SET_INTERVAL = 15 * 60_000;
export const PROFILE_INTERVAL = 24 * 60 * 60_000;
export const PAGE_SIZE = 250;
export const XML_LIMIT = 25000;
const NS = 'http://www.sitemaps.org/schemas/sitemap/0.9';
const TYPES = {
  players: { table:'subjects', fk:'subject_id', path:'subjects' },
  teams: { table:'affiliations', fk:'affiliation_id', path:'teams' }
};
const GAME_GROUPS = new Set(['pokemon','one-piece','lorcana','magic-the-gathering']);
const GROUPS = ['main','sports','non-sports','pokemon','one-piece','lorcana','magic-the-gathering','other-tcg'];
const MAX_PAGES = 10000;
const ISO = value => typeof value === 'string' && Number.isFinite(Date.parse(value));
const positive = n => Number.isSafeInteger(n) && n > 0;
const slug = s => typeof s === 'string' && /^[a-z0-9-]+$/.test(s);
const sortedIds = ids => Array.isArray(ids) && ids.every((id,i)=>positive(id) && (i===0 || id>ids[i-1]));
const publicEntry = e => e && typeof e.path==='string' && (e.path==='/' || e.path==='/sets' || /^\/sets\/(?:sport\/)?[a-z0-9-]+$/.test(e.path));
export const validSets = s => s?.version===1 && ISO(s.generatedAt) && s.groups && GROUPS.every(k=>Array.isArray(s.groups[k]) && s.groups[k].every(publicEntry));
export const validProfiles = s => s && ISO(s.generatedAt) && sortedIds(s.players) && sortedIds(s.teams);

async function rows(db, sql, ...args) {
  let statement = db.prepare(sql);
  if (args.length) statement = statement.bind(...args);
  const result = await statement.all();
  if (result.success === false || !Array.isArray(result.results)) throw Error('Invalid D1 result');
  return result.results;
}

function setGroup(sport) {
  const g = catalogGroup(sport);
  return g === 'tcg' ? (GAME_GROUPS.has(sport) ? sport : 'other-tcg') : g;
}

export async function collectSets(db, now=Date.now()) {
  const groups = Object.fromEntries(GROUPS.map(k=>[k,[]]));
  groups.main.push({path:'/'},{path:'/sets'});
  const categories = await rows(db,`SELECT s.slug FROM sports s
    WHERE EXISTS (SELECT 1 FROM products p WHERE p.sport_id=s.id AND p.published=1)
    ORDER BY s.slug`);
  for (const sport of categories) {
    if (!slug(sport.slug)) throw Error('Unexpected category slug');
    groups.main.push({path:'/sets/sport/'+sport.slug});
  }
  for (const group of new Set(categories.map(s=>catalogGroup(s.slug)))) groups.main.push({path:'/sets/'+group});
  let cursor=0, count=0;
  for (let page=0;page<MAX_PAGES;page++) {
    const batch=await rows(db,`SELECT p.id,p.slug,p.updated_at,s.slug AS sport_slug
      FROM products p JOIN sports s ON s.id=p.sport_id
      WHERE p.published=1 AND p.id>? AND EXISTS(SELECT 1 FROM cards c WHERE c.product_id=p.id)
      ORDER BY p.id LIMIT 500`,cursor);
    for (const p of batch) {
      if (!positive(p.id) || p.id<=cursor || !slug(p.slug) || !slug(p.sport_slug)) throw Error('Invalid sitemap product row');
      cursor=p.id; count++;
      groups[setGroup(p.sport_slug)].push({path:'/sets/'+p.slug,lastmod:p.updated_at});
    }
    if (batch.length<500) {
      if (!count) throw Error('No populated published sets; retaining previous sitemap');
      const paths=Object.values(groups).flat().map(e=>e.path);
      if (new Set(paths).size!==paths.length) throw Error('Duplicate canonical sitemap path');
      return {version:1,generatedAt:new Date(now).toISOString(),groups};
    }
  }
  throw Error('Set sitemap pagination guard reached');
}

// Same eligibility thresholds, joins and capped order as the public profile pages.
export function profilePageSql(kind) {
  const t=TYPES[kind]; if(!t) throw Error('Unknown profile type');
  return `WITH page AS (SELECT id FROM ${t.table} WHERE id>?
    ${kind==='players'?"AND subject_type <> 'tcg-card'":''} ORDER BY id LIMIT ${PAGE_SIZE})
    SELECT page.id,COUNT(p.id) AS card_count,COUNT(DISTINCT p.id) AS set_count
    FROM page LEFT JOIN cards c ON c.${t.fk}=page.id
    LEFT JOIN products p ON p.id=c.product_id AND p.published=1
    GROUP BY page.id ORDER BY page.id`;
}
export function cappedSql(kind) {
  const t=TYPES[kind]; if(!t) throw Error('Unknown profile type');
  const player=kind==='players';
  const join=player?'JOIN sports s ON s.id=p.sport_id':'JOIN subjects sub ON sub.id=c.subject_id';
  const order=player?'p.year DESC,p.name,cl.sort_order,c.sort_key':'p.year DESC,p.name,sub.name,cl.sort_order,c.sort_key';
  return `SELECT COUNT(*) AS card_count,COUNT(DISTINCT slug) AS set_count FROM (
    SELECT p.slug FROM cards c JOIN products p ON p.id=c.product_id
    JOIN manufacturers m ON m.id=p.manufacturer_id JOIN checklists cl ON cl.id=c.checklist_id
    ${join} WHERE c.${t.fk}=? AND p.published=1 ORDER BY ${order} LIMIT 5000)`;
}
export function newJob(now=Date.now()) {
  return {startedAt:new Date(now).toISOString(),kind:'players',cursor:0,scanned:{players:0,teams:0},players:[],teams:[]};
}
export async function advanceJob(db, job, {maxPages=30,maxQueries=80,maxMs=45000,clock=Date.now}={}) {
  const start=clock(); let queries=0;
  for(let page=0;page<maxPages;page++){
    const kind=job.kind;
    if(!TYPES[kind]) throw Error('Invalid scan stage');
    const batch=await rows(db,profilePageSql(kind),job.cursor); queries++;
    for(const row of batch){
      const {id,card_count:cards,set_count:sets}=row;
      if(!positive(id)||id<=job.cursor||!Number.isSafeInteger(cards)||cards<0||!Number.isSafeInteger(sets)||sets<0) throw Error('Invalid profile query result');
      job.cursor=id; job.scanned[kind]++;
      if(!shouldIndexProfile(cards,sets)) continue;
      if(cards>5000){
        const [capped]=await rows(db,cappedSql(kind),id); queries++;
        if(!capped) throw Error('Missing capped profile count');
        if(!shouldIndexProfile(capped.card_count,capped.set_count)) continue;
      }
      job[kind].push(id);
    }
    if(batch.length<PAGE_SIZE){
      if(kind==='teams'){
        if(!job.players.length||!job.teams.length) throw Error('Empty profile family; retaining previous snapshot');
        return {done:true,job};
      }
      job.kind='teams'; job.cursor=0;
    }
    if(queries>=maxQueries||clock()-start>=maxMs) break;
  }
  return {done:false,job};
}

async function readObject(bucket,key) {
  const object=await bucket.get(key);
  return object ? {etag:object.etag,data:await object.json()} : {etag:null,data:null};
}
async function cas(bucket,key,before,data) {
  // A concurrent invocation cannot overwrite a newer checkpoint/snapshot.
  const onlyIf = new Headers(before.etag ? {'If-Match':'"'+before.etag+'"'} : {'If-None-Match':'*'});
  return Boolean(await bucket.put(key,JSON.stringify(data),{onlyIf,httpMetadata:{contentType:'application/json'}}));
}
export async function refreshSets(env, now=Date.now()) {
  const before=await readObject(env.SET_IMAGES,SET_KEY);
  if(validSets(before.data)&&now-Date.parse(before.data.generatedAt)<SET_INTERVAL) return;
  const snapshot=await collectSets(env.DB,now);
  if(await cas(env.SET_IMAGES,SET_KEY,before,snapshot)) console.log('Set sitemap refreshed',Object.values(snapshot.groups).flat().length);
}

export async function refreshProfiles(env,now=Date.now(),options={}) {
  const before=await readObject(env.SET_IMAGES,PROFILE_KEY);
  const old=before.data;
  if(old && old.version!==1) throw Error('Unknown profile checkpoint version');
  const complete=validProfiles(old?.complete)?old.complete:null;
  if(!old?.job && complete && now-Date.parse(complete.generatedAt)<PROFILE_INTERVAL) return;
  let job=old?.job||newJob(now);
  // A job that has been stalled for days restarts rather than continuing from an ancient cursor.
  if(!ISO(job.startedAt)||now-Date.parse(job.startedAt)>3*PROFILE_INTERVAL) job=newJob(now);
  const result=await advanceJob(env.DB,job,options);
  let state={version:1,complete,job:result.job};
  if(result.done){
    state={version:1,complete:{players:job.players,teams:job.teams,generatedAt:new Date(now).toISOString()},job:null};
    if(!validProfiles(state.complete)) throw Error('Invalid completed profile manifest');
  }
  if(await cas(env.SET_IMAGES,PROFILE_KEY,before,state)){
    console.log(result.done?'Profile sitemaps refreshed':'Profile sitemap checkpoint',JSON.stringify(job.scanned),job.players.length,job.teams.length);
  }
}

// Public readers cache successful R2 reads in the isolate for up to 60s.
// Cache misses on the fallback path do not scan profiles.
const cache=new WeakMap();
async function cached(bucket,key){
  if(!bucket) return null;
  let records=cache.get(bucket); if(!records){records=new Map();cache.set(bucket,records);}
  const old=records.get(key), now=Date.now();
  if(old&&now-old.at<60_000) return old.data;
  if(old?.pending) return old.pending;
  const pending=readObject(bucket,key).then(({data})=>{
    records.set(key,{data,at:Date.now()});return data;
  }).catch(err=>{
    console.warn('Sitemap cache read failed',key,err?.message||err);
    records.set(key,{data:old?.data||null,at:Date.now()});return old?.data||null;
  });
  records.set(key,{data:old?.data||null,at:old?.at||0,pending});
  return pending;
}
export async function getSetSnapshot(platform){
  const data=await cached(platform?.env?.SET_IMAGES,SET_KEY);
  return validSets(data)?data:null;
}
export async function getProfileState(platform){
  return await cached(platform?.env?.SET_IMAGES,PROFILE_KEY);
}
export function currentProfiles(state,fallback){
  return validProfiles(state?.complete)?state.complete:fallback;
}
export const setPaths=s=>Object.values(s.groups).flat().map(e=>e.path);

const escapeXml=s=>String(s).replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;').replace(/"/g,'&quot;').replace(/'/g,'&apos;');
const loc=path=>escapeXml(SITE_URL+path);
const doc=(tag,entries)=>`<?xml version="1.0" encoding="UTF-8"?>\n<${tag} xmlns="${NS}">\n${entries.join('\n')}\n</${tag}>\n`;
const entry=e=>{
  const day=String(e.lastmod||'').slice(0,10);
  return `<url><loc>${loc(e.path)}</loc>${/^\d{4}-\d{2}-\d{2}$/.test(day)?'<lastmod>'+day+'</lastmod>':''}</url>`;
};
const index=paths=>doc('sitemapindex',paths.map(p=>`<sitemap><loc>${loc(p)}</loc></sitemap>`));
const urlset=entries=>doc('urlset',entries.map(entry));
const memberPath=(family,n)=>`/sitemap-${family}${n?'-'+n:''}.xml`;
function leaves(family,entries){
  if(entries.length<=XML_LIMIT) return [memberPath(family)];
  return Array.from({length:Math.ceil(entries.length/XML_LIMIT)},(_,i)=>memberPath(family,i+1));
}
export function familyXml(family,entries,part=null){
  if(part!==null){
    if(!positive(part)||entries.length<=XML_LIMIT||(part-1)*XML_LIMIT>=entries.length) return null;
    return urlset(entries.slice((part-1)*XML_LIMIT,part*XML_LIMIT));
  }
  return entries.length<=XML_LIMIT?urlset(entries):index(leaves(family,entries));
}
export function rootXml(snapshot){
  // Flat sitemap index: Google does not support nested indexes.
  return index(GROUPS.flatMap(family=>snapshot.groups[family].length?leaves(family,snapshot.groups[family]):[]));
}
export function namedSitemap(name,sets,profiles){
  const match=/^sitemap-([a-z-]+?)(?:-([1-9]\d*))?\.xml$/.exec(name);
  if(!match)return null;
  const [,family,raw]=match, part=raw?Number(raw):null;
  if(TYPES[family]){
    const ids=profiles?.[family];
    if(!Array.isArray(ids))return null;
    return familyXml(family,ids.map(id=>({path:'/'+TYPES[family].path+'/'+id})),part);
  }
  if(!GROUPS.includes(family)||!sets)return null;
  return familyXml(family,sets.groups[family],part);
}
export function knownSitemap(name){
  const m=/^sitemap-([a-z-]+?)(?:-([1-9]\d*))?\.xml$/.exec(name);
  return !!m&&(Object.hasOwn(TYPES,m[1])||GROUPS.includes(m[1]));
}
export function xmlResponse(xml){
  return new Response(xml,{headers:{'Content-Type':'application/xml; charset=UTF-8','Cache-Control':'public, max-age=300'}});
}
