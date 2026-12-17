// Read-only English physical Pokémon catalog download. No D1 writes, pricing,
// card binary downloads, or publish actions. See licenses/TCGDEX-MIT.txt.
import { mkdir, readFile, writeFile, rename } from 'node:fs/promises';
import { resolve, dirname, join } from 'node:path';
import { homedir } from 'node:os';
import { apiCard, validatePilotSet, safeSetId, safeCardId, displayNumber, PHYSICAL_SERIES_IDS, PILOT_SETS } from '../src/lib/pokemon-pilot.js';
import { assetBase } from '../src/lib/pokemon-art.js';

const rest='https://api.tcgdex.net/v2/en';
const graphql='https://api.tcgdex.net/v2/graphql';
const args=process.argv.slice(2);
const arg=prefix=>args.find(value=>value.startsWith(prefix))?.slice(prefix.length);
const refresh=args.includes('--refresh');
const restOnly=args.includes('--rest-only');
const requested=arg('--sets=')?.split(',').map(x=>x.trim()).filter(Boolean);
const limit=arg('--limit=')?Number(arg('--limit=')):Infinity;
const directory=join(homedir(),'setbound-pokemon-pilot');
const output=arg('--output=')?resolve(arg('--output=')):join(directory,'pokemon-catalog-data.json');
const cache=join(directory,'catalog-cache-v1');
const delay=ms=>new Promise(resolve=>setTimeout(resolve,ms));
let nextAt=0;
let cooldownUntil=0;
async function throttle() {
  const now=Date.now();
  const slot=Math.max(now,nextAt,cooldownUntil);
  nextAt=slot+250;
  if(slot>now)await delay(slot-now);
}
async function request(url,options={},attempts=4) {
  for(let attempt=0;attempt<attempts;attempt++){
    try {
      await throttle();
      const response=await fetch(url,{...options,signal:AbortSignal.timeout(50_000),headers:{accept:'application/json',...options.headers}});
      if(response.ok)return await response.json();
      const error=Error('HTTP '+response.status+' '+url);
      if(response.status!==429&&response.status<500){error.permanent=true;throw error;}
      if(response.status===429){
        const token=response.headers.get('retry-after');
        const wait=Number(token);
        const date=Date.parse(token||'');
        const ms=token&&Number.isFinite(wait)?wait*1000:Number.isFinite(date)?date-Date.now():5000;
        cooldownUntil=Math.max(cooldownUntil,Date.now()+Math.max(1000,ms));
      }
      throw error;
    }catch(error){
      if(error.permanent||attempt===attempts-1)throw error;
      await delay(1000*2**attempt);
    }
  }
}
async function json(path){try{return JSON.parse(await readFile(path,'utf8'));}catch{return null;}}
async function atomic(path,value){
  await mkdir(dirname(path),{recursive:true});
  const temporary=path+'.tmp';
  await writeFile(temporary,JSON.stringify(value),'utf8');
  await rename(temporary,path);
}
const get=path=>request(rest+path);
const fields='id localId name category rarity types image variants{normal holo reverse firstEdition wPromo} set{id}';

// GraphQL aliases retrieve full card metadata in groups. Set endpoints return
// only briefs, and never stand in for full details. Verify every result against
// the English REST set brief; individual REST calls repair missing results.
async function cardBatch(briefs,setId) {
  const found=new Map();
  if(!restOnly&&briefs.length){
    const query='{'+briefs.map((brief,i)=>'c'+i+':card(id:'+JSON.stringify(brief.id)+'){'+fields+'}').join(' ')+'}';
    try {
      const result=await request(graphql,{method:'POST',headers:{'content-type':'application/json','accept-language':'en'},body:JSON.stringify({query})},2);
      for(const [i,brief] of briefs.entries()){
        try{found.set(brief.id,apiCard(result?.data?.['c'+i],setId,brief));}catch{}
      }
    }catch(error){console.warn('  Batch unavailable; retrying via REST:',error.message);}
  }
  for(const brief of briefs){
    if(found.has(brief.id))continue;
    try {
      const card=await get('/cards/'+encodeURIComponent(brief.id));
      found.set(brief.id,apiCard(card,setId,brief));
    }catch(error){
      console.warn('  Card metadata unavailable:',brief.id,error.message);
    }
  }
  return found;
}
function briefMatches(card,brief){
  return card?.id===brief.id&&card.name?.trim().replace(/\s+/g,' ')===brief.name?.trim().replace(/\s+/g,' ')&&card.number===displayNumber(brief.localId);
}
async function fetchSet(config){
  const id=config.id;
  const raw=await get('/sets/'+encodeURIComponent(id));
  if(raw?.id!==id||!Array.isArray(raw.cards)||!PHYSICAL_SERIES_IDS.has(raw.serie?.id))throw Error('Set missing or not in a recognized physical series');
  if(!raw.cards.length)throw Error('Source reports '+raw.cardCount?.total+' cards but returns no card records');
  const ids=new Set();
  for(const brief of raw.cards){
    if(!safeCardId(brief.id,id)||ids.has(brief.id)||typeof brief.name!=='string'||!String(brief.localId??'').trim())throw Error('Invalid or duplicate source card identity: '+brief.id);
    ids.add(brief.id);
  }
  const completePath=join(cache,id+'.json');
  const partialPath=join(cache,id+'.partial.json');
  const candidates=[];
  if(!refresh){
    for(const path of [join(directory,'cache-v1',id+'.json'),completePath,partialPath]){
      const stored=await json(path);
      if(Array.isArray(stored?.cards))candidates.push(...stored.cards);
    }
  }
  const cached=new Map(candidates.map(card=>[card.id,card]));
  const found=new Map();
  for(const brief of raw.cards){
    const card=cached.get(brief.id);
    if(briefMatches(card,brief))found.set(brief.id,{...card,image:assetBase(brief.image,id,displayNumber(brief.localId))||assetBase(card.image,id,displayNumber(brief.localId))});
  }
  const todo=raw.cards.filter(brief=>!found.has(brief.id));
  console.log('  '+raw.name+': '+raw.cards.length+' cards; '+found.size+' cached; '+todo.length+' to fetch');
  for(let i=0;i<todo.length;i+=30){
    const batch=await cardBatch(todo.slice(i,i+30),id);
    for(const [cardId,card] of batch)found.set(cardId,card);
    await atomic(partialPath,{cards:[...found.values()]});
    console.log('  '+raw.name+': '+found.size+'/'+raw.cards.length+' detailed cards');
  }
  if(found.size!==raw.cards.length){
    const missing=raw.cards.filter(c=>!found.has(c.id)).map(c=>c.id);
    throw Error(missing.length+' card detail(s) unavailable: '+missing.slice(0,6).join(', ')+'; cached progress kept for retry');
  }
  const set=validatePilotSet({
    id,language:'en',name:raw.name,series:raw.serie.name,seriesId:raw.serie.id,releaseDate:raw.releaseDate,logo:raw.logo,
    officialCount:raw.cardCount.official,sourceTotal:raw.cardCount.total,fetchedAt:new Date().toISOString(),
    cards:raw.cards.map(brief=>found.get(brief.id))
  });
  await atomic(completePath,set);
  if(set.cards.length!==set.sourceTotal)console.warn('  REVIEW: '+set.cards.length+' listed / '+set.sourceTotal+' declared');
  return set;
}

async function main(){
  if(!(limit===Infinity||Number.isSafeInteger(limit)&&limit>0))throw Error('Invalid --limit; use a positive integer');
  if(requested?.some(id=>!safeSetId(id)))throw Error('Invalid requested set identifier');
  await mkdir(cache,{recursive:true});
  const [all,pocket]=await Promise.all([get('/sets'),get('/series/tcgp')]);
  if(!Array.isArray(all)||!Array.isArray(pocket?.sets)||!pocket.sets.length)throw Error('Could not verify physical versus digital inventory');
  const digitalIds=new Set(pocket.sets.map(set=>set.id));
  const physical=all.filter(set=>!digitalIds.has(set.id));
  if(physical.some(set=>!safeSetId(set.id))||new Set(physical.map(set=>set.id)).size!==physical.length)throw Error('Unexpected catalog identifiers');
  const inventory={all:all.length,physical:physical.length,digital:all.length-physical.length,declaredCards:physical.reduce((sum,set)=>sum+Number(set.cardCount?.total||0),0)};
  const chosen=(requested?physical.filter(set=>requested.includes(set.id)):physical).slice(0,limit);
  if(!chosen.length||requested?.some(id=>!physical.some(set=>set.id===id)))throw Error('Requested set not in the English physical catalog');
  if(chosen.length!==physical.length&&!arg('--output='))throw Error('For a partial --sets/--limit run supply a distinct --output=filename to protect the full catalog file');
  console.log('Catalog: '+inventory.physical+' physical entries / '+inventory.declaredCards+' declared cards; '+inventory.digital+' digital entries excluded.');
  console.log('Fetching '+chosen.length+' expansions; existing pilot metadata reused if cached. The first full run can take a while.');
  const completed=new Map(),issues=[];
  let cursor=0,done=0;
  const pack=()=>({version:3,inventory:{...inventory,selected:chosen.length,processed:done},fetchedAt:new Date().toISOString(),sets:chosen.flatMap(x=>completed.has(x.id)?[completed.get(x.id)]:[]),issues:[...issues]});
  // One serialized writer prevents concurrent checkpoint rename races.
  let writes=Promise.resolve();
  function checkpoint(){
    const snapshot=pack();
    writes=writes.then(()=>atomic(output,snapshot));return writes;
  }
  async function worker(){
    for(;;){
      const n=cursor++;
      if(n>=chosen.length)return;
      const config=chosen[n];
      console.log('\n['+(n+1)+'/'+chosen.length+'] '+config.name+' ('+config.id+')');
      try{completed.set(config.id,await fetchSet(config));}
      catch(error){
        const issue={id:config.id,name:config.name,declared:Number(config.cardCount?.total||0),reason:String(error.message).slice(0,250)};
        issues.push(issue);console.warn('  Skipped:',issue.reason);
      }
      done++;
      if(done%5===0||done===chosen.length)await checkpoint();
    }
  }
  await Promise.all([worker(),worker()]);
  await checkpoint();
  const listed=[...completed.values()].reduce((sum,set)=>sum+set.cards.length,0);
  console.log('\nReady: '+output);
  console.log(completed.size+' usable checklists / '+listed+' detailed cards; '+issues.length+' unavailable. Count mismatches require review.');
  console.log('Upload the JSON at /admin/import-pokemon. No D1 writes have occurred.');
  if(!completed.size)process.exitCode=1;
}
try{await main();}catch(error){console.error('Download stopped: '+error.message+'\nRerun to resume from cached progress.');process.exitCode=1;}
