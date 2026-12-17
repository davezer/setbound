// Source adapters normalize only collection fields. Prices, rules text,
// flavor text, purchase links, and binary images are never written to packs.
import { createHash } from 'node:crypto';
import { validateCatalogSet } from '../src/lib/tcg-catalog.js';
const clean=value=>String(value??'').trim().replace(/\s+/g,' ');
const strings=value=>Array.isArray(value)?value.map(clean).filter(Boolean):value?[clean(value)]:[];
const rarity=value=>clean(value)||null;
const titleCase=value=>clean(value).replace(/(^|[ -])([a-z])/g,(_,a,b)=>a+b.toUpperCase());
const variants=[['normal','Standard'],['holo','Holo'],['reverse','Reverse holo'],['firstEdition','First edition'],['wPromo','Promo variant']];
export function japaneseCard(card,brief,set){
 if(!card||card.id!==brief.id||card.set?.id!==set.id||clean(card.name)!==clean(brief.name))throw Error('Japanese card metadata does not match '+brief.id);
 const number=clean(brief.localId);
 if(!number||!(clean(card.localId)===number||(/^\d+$/.test(number)&&/^\d+$/.test(clean(card.localId))&&Number(card.localId)===Number(number))))throw Error('Collector number mismatch '+brief.id);
 const category=card.category==='Pokemon'?'Pokémon':clean(card.category);
 if(!['Pokémon','Trainer','Energy'].includes(category))throw Error('Unknown category '+category);
 const finishes=variants.filter(([flag])=>card.variants?.[flag]===true).map(([,label])=>label);
 for(const v of card.variants_detailed||[]){
   if(v?.foil==='pokeball')finishes.push('Poké Ball reverse holo');
   if(v?.foil==='masterball')finishes.push('Master Ball reverse holo');
   if(v?.subtype==='no-rarity')finishes.push('No rarity symbol');
 }
 return {id:brief.id,number,name:clean(brief.name),category,rarity:rarity(card.rarity),types:strings(card.types),finishes:[...new Set(finishes)],image:brief.image||card.image||null};
}
export function japaneseSet(set,cards){return validateCatalogSet({game:'pokemon-ja',language:'ja',id:set.id,name:set.name,series:set.serie?.name,releaseDate:set.releaseDate,officialCount:Number(set.cardCount?.official||0),sourceTotal:Number(set.cardCount?.total),fetchedAt:new Date().toISOString(),logo:set.logo,cards});}
export function onePieceCard(c){
 const id=clean(c.card_image_id),number=clean(c.card_set_id||c.don_id||'DON!!');
 if(!id)throw Error('Missing printing ID');
 const printLabel=id!==number?id.replace(new RegExp('^'+number.replace(/[.*+?^${}()|[\]\\]/g,'\\$&')+'_?','i'),'')||id:null;
 const name=clean(c.card_name),finishes=/jolly roger foil/i.test(name)?['Jolly Roger foil']:/\bfoil\b/i.test(name)?['Foil']:[];
 return {id,number,name,category:clean(c.card_type)||'Other',rarity:rarity(c.rarity),types:[...strings(c.card_color),...strings(c.sub_types)],finishes,image:c.card_image,printLabel};
}
export function onePieceSet(meta,raw,official,don=[]){
 const rows=[...raw,...don];
 const groups=new Map();
 for(const raw of rows){
  const card=onePieceCard(raw);
  if(!groups.has(card.id))groups.set(card.id,[]);
  groups.get(card.id).push(card);
 }
 const cards=[];let reused=0,removed=0;
 for(const [id,group] of groups){
  if(group.length===1){cards.push(group[0]);continue;}
  reused++;
  // The same upstream ID can describe distinct image/name printings. Keep
  // their identity stable, and surface ambiguous source images for review.
  const distinct=new Map();
  for(const c of group){
   let imagePath=c.image||'';try{imagePath=new URL(imagePath).pathname;}catch{}
   const fingerprint=JSON.stringify([c.name,c.number,imagePath]);
   if(!distinct.has(fingerprint))distinct.set(fingerprint,c);else removed++;
  }
  for(const [fingerprint,c] of distinct){
   if(distinct.size===1){cards.push(c);continue;}
   const hash=createHash('sha256').update(fingerprint).digest('hex').slice(0,16);
   const label=/\((?:[^)]*(?:alternate art|parallel|foil|full art|manga)[^)]*)\)/i.exec(c.name)?.[0];
   cards.push({...c,id:id+'~'+hash,printLabel:label?label.slice(1,-1):'Unverified source image · '+hash.slice(0,6)});
  }
 }
 const reviewReason=reused?reused+' source printing IDs were reused. Distinct name/image records are retained for review; '+removed+' repeated identity/image records were collapsed. Verify alternate artwork before publishing.':null;
 return validateCatalogSet({game:'one-piece',language:'en',id:meta.id,name:meta.name,series:meta.type,releaseDate:official.releaseDate,officialCount:0,sourceTotal:rows.length,fetchedAt:new Date().toISOString(),logo:official.image,cards,reviewReason});
}
export function lorcanaSet(meta,raw){
 const english=raw.filter(c=>c.lang==='en');
 if(english.some(c=>c.set?.id!==meta.id))throw Error('Lorcana card belongs to another set');
 const cards=english.map(c=>({id:c.id,number:clean(c.collector_number),name:[clean(c.name),clean(c.version)].filter(Boolean).join(' — '),category:strings(c.type)[0]||'Other',
  rarity:rarity(c.rarity),types:[...strings(c.type),...strings(c.inks||c.ink)],finishes:[],image:c.image_uris?.digital?.large||c.image_uris?.digital?.normal||null}));
 const counts=new Map();for(const c of cards)counts.set(c.number,(counts.get(c.number)||0)+1);
 for(const c of cards)if(counts.get(c.number)>1)c.printLabel=c.id.slice(-8);
 return validateCatalogSet({game:'lorcana',language:'en',id:meta.code,name:meta.name,series:'Disney Lorcana',releaseDate:meta.released_at,officialCount:0,sourceTotal:cards.length,fetchedAt:new Date().toISOString(),cards});
}
export function magicCard(c){
 const category=clean(c.type_line||c.card_faces?.[0]?.type_line).split(' — ')[0].split(' // ')[0]||'Other';
 const types=[...strings(c.type_line),...strings(c.colors).map(v=>({W:'White',U:'Blue',B:'Black',R:'Red',G:'Green'}[v]||v))];
 const finishMap={nonfoil:'Standard',foil:'Foil',etched:'Etched foil',glossy:'Glossy'};
 return {id:c.id,number:clean(c.collector_number),name:clean(c.name),category:category.length<=80?category:'Other',rarity:rarity(titleCase(c.rarity)),types:types.map(v=>v.slice(0,100)),finishes:strings(c.finishes).map(v=>finishMap[v]||titleCase(v)),image:c.image_uris?.normal||c.card_faces?.[0]?.image_uris?.normal||null,printLabel:c.variation?'Alternate printing':null};
}
export function magicSet(meta,cards){
 const counts=new Map();for(const c of cards)counts.set(c.number,(counts.get(c.number)||0)+1);
 for(const c of cards)if(counts.get(c.number)>1)c.printLabel=[c.printLabel,c.id.slice(0,8)].filter(Boolean).join(' · ');
 return validateCatalogSet({game:'magic',language:'en',id:meta.code,name:meta.name,series:titleCase(meta.set_type.replace(/_/g,' ')),releaseDate:meta.released_at,officialCount:0,sourceTotal:cards.length,fetchedAt:new Date().toISOString(),logo:meta.icon_svg_uri,cards});
}
export function parseOfficialOnePiece(html){
 const out=[];
 for(const match of html.matchAll(/<li\b[^>]*class="linkListColBox"[^>]*>([\s\S]*?)<\/li>/gi)){
  const block=match[1],title=block.match(/class="linkListColTitle"[^>]*>([\s\S]*?)<\/h4>/i)?.[1]||'';
  const code=title.match(/[\[【]([A-Z]+-?\d+(?:-[A-Z]+\d+)?)[\]】]/i)?.[1]?.toUpperCase();
  const releaseDate=block.match(/<time\b[^>]*datetime="(\d{4}-\d{2}-\d{2})"/i)?.[1];
  const path=block.match(/\bdata-src="([^"]+)"/)?.[1]?.replace(/&amp;/g,'&');
  if(code&&releaseDate){const image=path?.startsWith('https://en.onepiece-cardgame.com/')?path:path?.startsWith('/')?'https://en.onepiece-cardgame.com'+path:null;out.push({id:code,releaseDate,image});}
 }
 return out;
}
