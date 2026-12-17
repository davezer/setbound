// Read-only data download. Runs locally rather than issuing hundreds of Worker subrequests.
// Data license: see licenses/TCGDEX-MIT.txt. Saves image references, not image files or pricing.
import { mkdir, readFile, writeFile, rename } from 'node:fs/promises';
import { resolve, dirname, join } from 'node:path';
import { homedir } from 'node:os';
import { PILOT_SETS, apiCard, validatePilotSet, pilotSummary } from '../src/lib/pokemon-pilot.js';

import { assetBase } from '../src/lib/pokemon-art.js';
const base='https://api.tcgdex.net/v2/en';
const args=process.argv.slice(2);
const refresh=args.includes('--refresh');
const outputArg=args.find(arg=>arg.startsWith('--output='));
const directory=join(homedir(),'setbound-pokemon-pilot');
const output=outputArg?resolve(outputArg.slice('--output='.length)):join(directory,'pokemon-pilot-data.json');
const cache=join(directory,'cache-v1');
const delay=ms=>new Promise(resolve=>setTimeout(resolve,ms));
let nextRequestAt=0;
async function throttle() {
  const now=Date.now();
  const wait=Math.max(0,nextRequestAt-now);
  nextRequestAt=Math.max(now,nextRequestAt)+180; // modest, global request pacing
  if(wait) await delay(wait);
}
async function get(path) {
  for(let attempt=0;attempt<5;attempt++) {
    try {
      await throttle();
      const response=await fetch(base+path,{signal:AbortSignal.timeout(30_000),headers:{accept:'application/json'}});
      if(response.ok) return await response.json();
      const error=Error('HTTP '+response.status+' '+path);
      if(response.status!==429&&response.status<500) {error.permanent=true; throw error;}
      const retryAfter=Number(response.headers.get('retry-after'));
      if(Number.isFinite(retryAfter)&&retryAfter>0) await delay(Math.min(60_000,retryAfter*1000));
      throw error;
    }catch(error) {
      if(error.permanent||attempt===4) throw error;
      await delay(1000*2**attempt);
    }
  }
}
async function atomicJson(path,value) {
  await mkdir(dirname(path),{recursive:true});
  const tmp=path+'.tmp';
  await writeFile(tmp,JSON.stringify(value),'utf8');
  await rename(tmp,path);
}
async function fetchExpansion(config) {
  const setPath=join(cache,config.id+'.json');
  // Always refresh set briefs (five requests total for a warm cache), which
  // contain the current image references. Reuse previously fetched card metadata.
  let cachedSet;
  if(!refresh) {
    try { cachedSet=validatePilotSet(JSON.parse(await readFile(setPath,'utf8'))); }catch{}
  }
  const cachedCards=new Map((cachedSet?.cards||[]).map(card=>[card.id,card]));
  const raw=await get('/sets/'+encodeURIComponent(config.id));
  if(raw?.id!==config.id||!Array.isArray(raw.cards)||!raw.cards.length) throw Error('Missing set list: '+config.id);
  const briefIds=new Set();
  for(const brief of raw.cards) {
    if(typeof brief.id!=='string'||!brief.id.startsWith(config.id+'-')||! /^[a-zA-Z0-9.\-]+$/.test(brief.id)||briefIds.has(brief.id)) throw Error('Invalid or duplicated card list entry');
    briefIds.add(brief.id);
  }
  const cards=new Array(raw.cards.length);let cursor=0,completed=0;
  console.log(config.title+': checking '+cards.length+' cards (reusing cached metadata where available)');
  async function worker() {
    for(;;) {
      const i=cursor++;
      if(i>=cards.length)return;
      const brief=raw.cards[i],path=join(cache,config.id,brief.id+'.json');
      let card=cachedCards.get(brief.id);
      if(card && (card.name!==brief.name || card.number!==String(brief.localId))) card=null;
      if(!refresh&&!card) {
        try {
          const cached=JSON.parse(await readFile(path,'utf8'));
          if(cached.id===brief.id&&cached.name===brief.name&&cached.number===String(brief.localId))card=cached;
        }catch{}
      }
      if(!card) {
        card=apiCard(await get('/cards/'+encodeURIComponent(brief.id)),config.id,brief);
        await atomicJson(path,card);
      }
      cards[i]={...card,image:assetBase(brief.image,config.id,String(brief.localId))||assetBase(card.image,config.id,String(brief.localId))};
      completed++;
      if(completed%25===0||completed===cards.length) console.log('  '+config.title+': '+completed+'/'+cards.length);
    }
  }
  await Promise.all(Array.from({length:4},worker));
  const set=validatePilotSet({
    id:raw.id,language:'en',name:raw.name,series:raw.serie?.name,releaseDate:raw.releaseDate,logo:raw.logo,
    officialCount:raw.cardCount?.official,sourceTotal:raw.cardCount?.total,fetchedAt:new Date().toISOString(),cards
  });
  await atomicJson(setPath,set);
  const summary=pilotSummary(set);
  console.log('  Artwork references: '+set.cards.filter(c=>c.image).length+'/'+set.cards.length+' cards; logo '+(set.logo?'available':'not available'));
  if(summary.mismatch) console.warn('  REVIEW: listed '+summary.listed+', source total '+summary.expected);
  return set;
}

try {
  await mkdir(cache,{recursive:true});
  const sets=[];
  for(const config of PILOT_SETS) sets.push(await fetchExpansion(config));
  await atomicJson(output,{version:2,sets});
  console.log('\nReady: '+output);
  console.log('Upload this file at /admin/import-pokemon. No D1 data has been changed.');
}catch(error){
  console.error('\nDownload stopped: '+error.message+'\nRe-run to resume from cached card details. No database writes occurred.');
  process.exitCode=1;
}
