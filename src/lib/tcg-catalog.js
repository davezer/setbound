import { assetBase, directArtwork } from './pokemon-art.js';
export const GAMES={
  'pokemon-ja':{sport:'pokemon',name:'Pokémon',language:'ja',label:'Japanese Pokémon',manufacturer:'pokemon-company',source:'tcgdex'},
  'one-piece':{sport:'one-piece',name:'One Piece',language:'en',label:'One Piece',manufacturer:'bandai',source:'optcgapi'},
  'lorcana':{sport:'lorcana',name:'Disney Lorcana',language:'en',label:'Disney Lorcana',manufacturer:'ravensburger',source:'lorcast'},
  'magic':{sport:'magic-the-gathering',name:'Magic: The Gathering',language:'en',label:'Magic: The Gathering',manufacturer:'wizards-of-the-coast',source:'scryfall'}
};
export const gameFor=(key)=>Object.hasOwn(GAMES,key)?GAMES[key]:null;
export const languageLabel=language=>language==='ja'?'Japanese':language==='en'?'English':String(language||'');
export function slugPart(value){return String(value).normalize('NFKD').replace(/\p{M}/gu,'').toLowerCase().replace(/[^a-z0-9]+/g,'-').replace(/^-|-$/g,'');}
const str=(v,max,label)=>{if(typeof v!=='string'||!v.trim()||v.trim().length>max||/[\x00-\x1f\x7f]/.test(v))throw Error('Invalid '+label);return v.trim();};
const optional=(v,max,label)=>v==null||v===''?null:str(v,max,label);
const list=(v,max,label)=>{if(!Array.isArray(v)||v.length>max)throw Error('Invalid '+label);return [...new Set(v.map(x=>str(x,100,label)))];};
const count=(v,zero=false)=>{if(!Number.isSafeInteger(v)||v<(zero?0:1)||v>10000)throw Error('Invalid card count');return v;};
export function dateValue(v){if(typeof v!=='string'||!/^\d{4}-\d{2}-\d{2}$/.test(v)||!Number.isFinite(Date.parse(v))||new Date(v).toISOString().slice(0,10)!==v)throw Error('Missing or invalid release date');return v;}
export function validateCatalogSet(raw){
  const game=gameFor(raw?.game);
  if(!game||raw.language!==game.language)throw Error('Unknown game or language');
  const id=str(raw.id,100,'set ID');
  if(!/^[a-zA-Z0-9_.-]+$/.test(id)||!slugPart(id))throw Error('Invalid set identifier');
  const name=str(raw.name,220,'set name'),series=str(raw.series,120,'series');
  const releaseDate=dateValue(raw.releaseDate);
  const officialCount=count(raw.officialCount??0,true),sourceTotal=count(raw.sourceTotal);
  if(officialCount>sourceTotal)throw Error('Official count exceeds listed source count');
  if(!Number.isFinite(Date.parse(raw.fetchedAt)))throw Error('Invalid fetch timestamp');
  if(!Array.isArray(raw.cards)||!raw.cards.length||raw.cards.length>6500)throw Error('Missing or oversized set card list');
  const ids=new Set();
  const cards=raw.cards.map(c=>{
    const cardId=str(c.id,160,'card ID');
    if(ids.has(cardId))throw Error('Duplicate printing identity: '+cardId);ids.add(cardId);
    const number=str(c.number,64,'collector number');
    const category=str(c.category,80,'card category');
    const name=str(c.name,240,'card name');
    const image=raw.game==='pokemon-ja'?assetBase(c.image,id,number,'ja'):directArtwork(c.image,game.source,'card');
    return {id:cardId,number,name,category,rarity:optional(c.rarity,80,'rarity'),types:list(c.types||[],20,'type'),
      finishes:list(c.finishes||[],20,'finish'),image,printLabel:optional(c.printLabel,100,'print label')};
  });
  const logo=raw.game==='pokemon-ja'?assetBase(raw.logo,id,null,'ja'):directArtwork(raw.logo,game.source,'logo');
  return {game:raw.game,id,language:game.language,name,series,releaseDate,officialCount,sourceTotal,
    fetchedAt:new Date(raw.fetchedAt).toISOString(),logo,cards,reviewReason:optional(raw.reviewReason,450,'review reason')};
}
export function catalogTitle(set){
 const game=gameFor(set.game),year=Number(set.releaseDate.slice(0,4));
 const code=slugPart(set.id);
 const title=game.name+' '+set.name.replace(new RegExp('^'+game.name.replace(/[.*+?^${}()|[\]\\]/g,'\\$&')+'\\s+','i'),'');
 return {year,name:year+' '+title+' ('+set.id+(set.language==='ja'?' · Japanese':'')+')',slug:year+'-'+game.sport+'-'+(set.language==='ja'?'ja-':'')+(slugPart(set.name).slice(0,100)?slugPart(set.name).slice(0,100)+'-':'')+code};
}
export function catalogSummary(set){return {listed:set.cards.length,expected:set.sourceTotal,mismatch:set.cards.length!==set.sourceTotal||Boolean(set.reviewReason),images:set.cards.filter(c=>c.image).length};}
export function validateCatalogPack(input){
 if(input?.version!==1||!Array.isArray(input.sets)||input.sets.length>2500)throw Error('Choose a Setbound TCG catalog pack.');
 const sets=input.sets.map(validateCatalogSet),ids=new Set();
 for(const set of sets){const key=set.game+':'+set.id;if(ids.has(key))throw Error('Duplicate set: '+key);ids.add(key);}
 return sets;
}
