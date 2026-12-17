// Local, read-only catalog preparation. Node.js 22+. No package dependencies.
// Usage: node tools/fetch-tcg-catalog.mjs --game=all
import { mkdir,readFile,writeFile,rename,stat,open } from 'node:fs/promises';
import { createReadStream,createWriteStream } from 'node:fs';
import { join,resolve,dirname } from 'node:path';
import { homedir } from 'node:os';
import { Readable } from 'node:stream';
import { pipeline } from 'node:stream/promises';
import { createGunzip } from 'node:zlib';
import readline from 'node:readline';
import { gameFor,validateCatalogSet } from '../src/lib/tcg-catalog.js';
import { japaneseCard,japaneseSet,onePieceSet,lorcanaSet,magicSet,magicCard,parseOfficialOnePiece } from './tcg-source-adapters.mjs';

const args=process.argv.slice(2),arg=k=>args.find(v=>v.startsWith(k+'='))?.slice(k.length+1);
const games=['one-piece','lorcana','magic','pokemon-ja'];
const selected=arg('--game')||'all',limit=arg('--limit')?Number(arg('--limit')):Infinity,refresh=args.includes('--refresh');
if(selected!=='all'&&!games.includes(selected))throw Error('Choose --game=all|pokemon-ja|one-piece|lorcana|magic');
if(!(limit===Infinity||Number.isSafeInteger(limit)&&limit>0))throw Error('Invalid --limit');
const requested=arg('--sets')?.split(',').filter(Boolean);
if(requested&&(selected==='all'||requested.some(v=>!(/^[a-zA-Z0-9_.-]+$/.test(v)))))throw Error('--sets requires one game and safe source set IDs');
const home=join(homedir(),'setbound-tcg-catalog'),cache=join(home,'cache-v1'),output=arg('--output-dir')?resolve(arg('--output-dir')):join(home,limit!==Infinity||requested?'preview':'packs');
const today=new Date().toISOString().slice(0,10);
const sleep=ms=>new Promise(r=>setTimeout(r,ms));
const headers={'accept':'application/json','user-agent':'Setbound-Catalog/1.0 (https://setbound.app; hello.setbound@gmail.com)'};
let nextAt=0;
async function fetchSafe(url,options={},attempts=3){
 for(let i=0;i<attempts;i++){
  try{
   const now=Date.now(),slot=Math.max(now,nextAt);nextAt=slot+300;if(slot>now)await sleep(slot-now);
   const res=await fetch(url,{...options,headers:{...headers,...options.headers},signal:AbortSignal.timeout(options.timeout||90_000)});
   if(res.ok)return res;
   if(res.status===429){const retry=res.headers.get('retry-after'),seconds=Number(retry);nextAt=Math.max(nextAt,Date.now()+(retry&&Number.isFinite(seconds)?seconds*1000:15_000));}
   const e=Error('HTTP '+res.status+' '+url);if(res.status<500&&res.status!==429)e.permanent=true;throw e;
  }catch(e){if(e.permanent||i===attempts-1)throw e;await sleep(1500*2**i);}
 }
}
async function json(url,opts){return (await fetchSafe(url,opts)).json();}
async function atomic(file,value){await mkdir(dirname(file),{recursive:true});await writeFile(file+'.tmp',JSON.stringify(value),'utf8');await rename(file+'.tmp',file);}
async function read(file){try{return JSON.parse(await readFile(file,'utf8'));}catch{return null;}}
function choice(rows,id){const filtered=requested?rows.filter(r=>requested.includes(id(r))):rows;if(requested&&requested.some(v=>!rows.some(r=>id(r)===v)))throw Error('Requested set not available');return filtered.slice(0,limit);}
function issue(issues,id,name,e){const reason=e?.message||String(e);issues.push({id,name:name||id,reason});console.warn('  SKIPPED '+id+': '+reason);}
async function cached(game,id,build){
 const path=join(cache,game,id+'.json');
 if(!refresh){const prior=await read(path);if(prior)try{const set=validateCatalogSet(prior);if(set.releaseDate<=today)return set;}catch{}}
 const result=validateCatalogSet(await build());
 if(result.releaseDate>today)throw Error('Not released yet: '+result.releaseDate);
 await atomic(path,result);return result;
}
async function downloadJapanese(){
 const root='https://api.tcgdex.net/v2/ja',all=await json(root+'/sets'),series=await json(root+'/series');
 if(!Array.isArray(all)||!Array.isArray(series))throw Error('Invalid Japanese inventory');
 const physical=new Set(series.filter(s=>!['tcgp','pocket'].includes(s.id)).map(s=>s.id));
 const picked=choice(all,s=>s.id),sets=[],issues=[];
 console.log('Japanese Pokémon: '+all.length+' source listings, '+all.reduce((n,s)=>n+Number(s.cardCount?.total||0),0)+' declared cards.');
 for(const [i,meta] of picked.entries()){
  console.log('['+(i+1)+'/'+picked.length+'] '+meta.name+' ('+meta.id+')');
  if(!/^[a-zA-Z0-9_.-]+$/.test(meta.id)){issue(issues,meta.id,meta.name,'Unsafe source ID');continue;}
  try{
   const set=await cached('pokemon-ja',meta.id,async()=>{
    const raw=await json(root+'/sets/'+encodeURIComponent(meta.id));
    if(raw.id!==meta.id||!physical.has(raw.serie?.id)||!Array.isArray(raw.cards)||!raw.cards.length)throw Error('No physical card records');
    const partialPath=join(cache,'pokemon-ja',meta.id+'.partial.json');
    const prior=refresh?null:await read(partialPath),found=new Map((prior?.cards||[]).filter(c=>raw.cards.some(b=>b.id===c.id&&String(b.localId)===c.number&&String(b.name).trim()===c.name)).map(c=>[c.id,c]));
    const todo=raw.cards.filter(c=>!found.has(c.id));
    for(let j=0;j<todo.length;j+=30){
      const batch=todo.slice(j,j+30);
      // The language-specific REST API is authoritative. GraphQL localization
      // is not documented and can return the English printing for the same ID.
      let cursor=0;
      async function worker(){
        while(cursor<batch.length){
          const brief=batch[cursor++];
          if(found.has(brief.id))continue;
          try{found.set(brief.id,japaneseCard(await json(root+'/cards/'+encodeURIComponent(brief.id)),brief,raw));}
          catch(e){console.warn('  Card unavailable '+brief.id+': '+e.message);}
        }
      }
      await Promise.all(Array.from({length:4},()=>worker()));
      await atomic(partialPath,{cards:[...found.values()]});
      console.log('  '+found.size+'/'+raw.cards.length+' detailed cards');
    }
    if(found.size!==raw.cards.length)throw Error('Missing '+(raw.cards.length-found.size)+' detailed card(s); cache retained for retry.');
    return japaneseSet(raw,raw.cards.map(b=>found.get(b.id)));
   });
   sets.push(set);
  }catch(e){issue(issues,meta.id,meta.name,e);}
 }
 return {sets,issues,inventory:picked.length};
}
async function officialOnePiece(){
 const path=join(cache,'one-piece','official-products.json'),prior=refresh?null:await read(path);
 if(prior)return new Map(prior.map(x=>[x.id,x]));
 const all=new Map();
 for(const category of ['boosters','decks']){
  let pages=1;
  for(let p=1;p<=pages&&p<=25;p++){
   const html=await (await fetchSafe('https://en.onepiece-cardgame.com/products/?subcategory='+category+'&page='+p,{headers:{accept:'text/html'}})).text();
   const parsed=parseOfficialOnePiece(html);
   if(!parsed.length)throw Error('Official product listing schema changed (page '+p+')');
   for(const row of parsed)if(!all.has(row.id))all.set(row.id,row);
   pages=Math.max(pages,...[...html.matchAll(/[?&;]page=(\d+)/g)].map(m=>Number(m[1])));
  }
 }
 await atomic(path,[...all.values()]);
 return all;
}
async function downloadOnePiece(){
 const api='https://optcgapi.com/api/',allSets=await json(api+'allSets/'),allDecks=await json(api+'allDecks/'),official=await officialOnePiece();
 if(!Array.isArray(allSets)||!Array.isArray(allDecks))throw Error('Invalid One Piece inventory');
 const all=[...allSets.map(x=>({id:x.set_id,name:x.set_name,type:'Booster',endpoint:'sets'})),...allDecks.map(x=>({id:x.structure_deck_id,name:x.structure_deck_name,type:'Starter deck',endpoint:'decks'}))];
 let dons=[];const issues=[];
 try{const raw=await json(api+'allDonCards/');if(Array.isArray(raw))dons=raw;else throw Error('Invalid DON list');}catch(e){issue(issues,'DON!!','DON!! supplemental cards',e);}
 const byId=new Map(all.map(x=>[x.id,x]));
 const canonical=id=>byId.has(id)?id:all.find(x=>x.id.startsWith(String(id).replace('-','')+'-'))?.id;
 const matched=new Map(),unassigned=[];
 for(const c of dons){let id=canonical(c.set_id);if(!id){unassigned.push(c);continue;}if(!matched.has(id))matched.set(id,[]);matched.get(id).push(c);}
 if(unassigned.length)issues.push({id:'don-unassigned',name:'Unassigned DON!! cards',reason:unassigned.length+' records have no verified dated source product. Not assigned to an invented set.'});
 // The generic promo endpoint does not define a dated product. It is kept out
 // of booster/deck lists instead of guessing release years or duplicating cards.
 issues.push({id:'promos',name:'Standalone promo collection',reason:'Source does not provide reliable per-product release metadata. Booster/deck promos already in a dated set remain included.'});
 const picked=choice(all,s=>s.id),sets=[];
 // For full runs prefer the source's bulk endpoints instead of one HTTP
 // request per set. A missing group uses its own verified set endpoint.
 const cardGroups=new Map();
 if(picked.length>5){
  for(const [endpoint,kind] of [['allSetCards/','sets'],['allSTCards/','decks']]){
    try{
     console.log('  Fetching '+kind+' in bulk…');
     const records=await json(api+endpoint);
     if(!Array.isArray(records))throw Error('Unexpected bulk response');
     for(const card of records){
      const key=kind+':'+card.set_id;
      if(!cardGroups.has(key))cardGroups.set(key,[]);
      cardGroups.get(key).push(card);
     }
    }catch(e){console.warn('  Bulk list unavailable; using per-product endpoints: '+e.message);}
  }
 }
 for(const [i,meta] of picked.entries()){
  console.log('['+(i+1)+'/'+picked.length+'] '+meta.name+' ('+meta.id+')');
  try{
   if(!/^[a-zA-Z0-9_.-]+$/.test(meta.id))throw Error('Invalid source set code');
   const info=official.get(meta.id);if(!info)throw Error('No verified English release date in official product listing.');
   if(info.releaseDate>today)throw Error('Not released yet: '+info.releaseDate);
   sets.push(await cached('one-piece',meta.id,async()=>{
     const rows=cardGroups.get(meta.endpoint+':'+meta.id)||await json(api+meta.endpoint+'/'+encodeURIComponent(meta.id)+'/');
     if(!Array.isArray(rows)||!rows.length||rows.some(c=>c.set_id!==meta.id))throw Error('Set card list missing or mismatched.');
     const ids=new Set(rows.map(c=>c.card_image_id));const extra=(matched.get(meta.id)||[]).filter(c=>!ids.has(c.card_image_id));
     return onePieceSet(meta,rows,info,extra);
   }));
  }catch(e){issue(issues,meta.id,meta.name,e);}
 }
 return {sets,issues,inventory:picked.length};
}
async function downloadLorcana(){
 const api='https://api.lorcast.com/v0',raw=await json(api+'/sets');
 if(!Array.isArray(raw?.results))throw Error('Invalid Lorcana inventory');
 const picked=choice(raw.results,s=>s.code),sets=[],issues=[];
 for(const [i,meta] of picked.entries()){
  console.log('['+(i+1)+'/'+picked.length+'] '+meta.name+' ('+meta.code+')');
  try{
   if(!/^[a-zA-Z0-9_.-]+$/.test(meta.code)||!/^set_[a-z0-9]+$/.test(meta.id))throw Error('Invalid set identifier');
   if(meta.released_at>today)throw Error('Not released yet: '+meta.released_at);
   sets.push(await cached('lorcana',meta.code,async()=>{
    const cards=await json(api+'/sets/'+encodeURIComponent(meta.id)+'/cards');
    if(!Array.isArray(cards)||!cards.length)throw Error('No set card records');
    return lorcanaSet(meta,cards);
   }));
  }catch(e){issue(issues,meta.code,meta.name,e);}
 }
 return {sets,issues,inventory:picked.length};
}
async function magicBulk(){
 const source=await json('https://api.scryfall.com/bulk-data'),defaultCards=source?.data?.find(x=>x.type==='default_cards');
 const uri=defaultCards?.jsonl_download_uri;
 if(!uri||!/^https:\/\/data\.scryfall\.io\/default-cards\/[a-zA-Z0-9-]+\.jsonl\.gz$/.test(uri))throw Error('The source no longer offers the expected default-cards JSONL download.');
 const file=join(cache,'magic',uri.split('/').at(-1));await mkdir(dirname(file),{recursive:true});
 try{if(!refresh&&(await stat(file)).size>1000)return file;}catch{}
 console.log('Downloading Magic bulk printings ('+Math.round((defaultCards.compressed_size||0)/1024/1024)+' MB compressed)…');
 const response=await fetchSafe(uri,{timeout:600_000,headers:{accept:'application/gzip, application/octet-stream'}});
 await pipeline(Readable.fromWeb(response.body),createWriteStream(file+'.tmp'));await rename(file+'.tmp',file);
 return file;
}
async function downloadMagic(){
 const raw=await json('https://api.scryfall.com/sets');
 if(!Array.isArray(raw?.data))throw Error('Invalid Magic source inventory');
 const physical=raw.data.filter(s=>s.digital===false&&s.released_at&&s.released_at<=today),picked=choice(physical,s=>s.code),issues=[],sets=[];
 const wanted=new Map(picked.map(s=>[s.code,s])),groups=new Map();
 console.log('Magic: '+physical.length+' released paper set listings (English card records only).');
 // A small pilot uses the per-set endpoint instead of fetching the giant bulk file.
 if(picked.length<=5){
  for(const meta of picked){
   let url='https://api.scryfall.com/cards/search?unique=prints&include_extras=true&include_variations=true&q='+encodeURIComponent('set:'+meta.code+' lang:en game:paper');
   const cards=[];
   try{
    while(url){
     if(!url.startsWith('https://api.scryfall.com/cards/search?'))throw Error('Unexpected pagination URL');
     const page=await json(url);
     if(!Array.isArray(page.data))throw Error('Invalid card list');
     for(const c of page.data)if(c.set===meta.code&&c.lang==='en'&&c.games?.includes('paper')&&!c.digital)cards.push(magicCard(c));
     url=page.has_more?page.next_page:null;
    }
    groups.set(meta.code,cards);
   }catch(e){issue(issues,meta.code,meta.name,e);}
  }
 }else{
  const bulk=await magicBulk();
  const fh=await open(bulk,'r'),magic=Buffer.alloc(2);await fh.read(magic,0,2,0);await fh.close();
  const stream=createReadStream(bulk);const input=magic[0]===31&&magic[1]===139?stream.pipe(createGunzip()):stream;
  const rl=readline.createInterface({input,crlfDelay:Infinity});let scanned=0,eligible=0;
  for await(const line of rl){
   if(!line.trim())continue;
   const c=JSON.parse(line);scanned++;
   if(wanted.has(c.set)&&c.lang==='en'&&c.games?.includes('paper')&&!c.digital){
    if(!groups.has(c.set))groups.set(c.set,[]);groups.get(c.set).push(magicCard(c));eligible++;
   }
   if(scanned%25000===0)console.log('  '+scanned.toLocaleString()+' source printings scanned; '+eligible.toLocaleString()+' eligible');
  }
 }
 for(const meta of picked){
  try{
   const cards=groups.get(meta.code);
   if(!cards?.length)throw Error('No English paper card entries in the selected source snapshot.');
   sets.push(magicSet(meta,cards));
  }catch(e){issue(issues,meta.code,meta.name,e);}
 }
 return {sets,issues,inventory:picked.length};
}
async function savePacks(game,result){
 const folder=join(output,game);await mkdir(folder,{recursive:true});
 const batches=[];let current=[],bytes=0;
 for(const set of result.sets){
  const size=Buffer.byteLength(JSON.stringify(set));
  if(current.length>=100||bytes+size>18*1024*1024){batches.push(current);current=[];bytes=0;}
  current.push(set);bytes+=size;
 }
 if(current.length||!batches.length)batches.push(current);
 const filenames=[];
 for(const [i,sets] of batches.entries()){
  const filename=game+'-pack-'+String(i+1).padStart(3,'0')+'.json';
  await atomic(join(folder,filename),{version:1,game,sets,issues:i===0?result.issues:[],inventory:result.inventory});
  filenames.push(filename);console.log('  '+join(folder,filename));
 }
 await atomic(join(folder,'manifest.json'),{game,generatedAt:new Date().toISOString(),packs:filenames,sets:result.sets.length,cards:result.sets.reduce((n,s)=>n+s.cards.length,0),issues:result.issues});
 console.log(gameFor(game).label+': '+result.sets.length+' prepared sets, '+result.sets.reduce((n,s)=>n+s.cards.length,0)+' card entries, '+result.issues.length+' review items.');
}
const downloaders={'pokemon-ja':downloadJapanese,'one-piece':downloadOnePiece,lorcana:downloadLorcana,magic:downloadMagic};
let failures=0;
for(const game of selected==='all'?games:[selected]){
 try{console.log('\n'+gameFor(game).label);await savePacks(game,await downloaders[game]());}
 catch(e){failures++;console.error(game+' preparation failed: '+e.message);}
}
console.log('Prepared files: '+output+' (choose the *-pack-*.json files, not manifests).');
if(failures)process.exitCode=1;
