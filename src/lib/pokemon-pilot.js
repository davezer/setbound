import { assetBase } from './pokemon-art.js';
// Original five IDs keep their established public URLs. Future physical sets use deterministic catalog slugs.
export const PILOT_SETS = [
  { id: 'sv01', title: 'Scarlet & Violet', slug: 'pokemon-scarlet-and-violet' },
  { id: 'sv03.5', title: '151', slug: 'pokemon-scarlet-and-violet-151' },
  { id: 'sv04.5', title: 'Paldean Fates', slug: 'pokemon-paldean-fates' },
  { id: 'sv06', title: 'Twilight Masquerade', slug: 'pokemon-twilight-masquerade' },
  { id: 'sv08.5', title: 'Prismatic Evolutions', slug: 'pokemon-prismatic-evolutions' }
];
// Physical series discovered in the English API; Pocket never belongs here.
export const PHYSICAL_SERIES_IDS = new Set(['misc','base','gym','neo','lc','ecard','ex','pop','tk','dp','pl','hgss','col','bw','mc','xy','sm','swsh','sv','me']);
export const safeSetId = value => typeof value==='string' && /^[a-zA-Z0-9][a-zA-Z0-9.\-]{0,63}$/.test(value);
export const safeCardId = (id,setId) => typeof id==='string' && id.length<=80 && id.startsWith(setId+'-') && /^(?:[a-zA-Z0-9.\-]+|[a-zA-Z0-9.\-]+-(?:!|\?|%3F))$/i.test(id);
// Unseen Forces Unown includes literal ! and the source's encoded question mark.
export const displayNumber = value => String(value??'').replace(/^%3f$/i,'?');
export const FINISHES = [
  ['normal','Standard'],['holo','Holo'],['reverse','Reverse holo'],
  ['firstEdition','First edition'],['wPromo','Promo variant']
];
export const CATEGORIES = [
  {name:'Pokémon', slug:'pokemon', order:0},
  {name:'Trainer', slug:'trainer', order:1},
  {name:'Energy', slug:'energy', order:2}
];

const string = (value,max,label) => {
  if (typeof value !== 'string' || !value.trim() || value.trim().length > max) throw Error('Invalid '+label);
  return value.trim().replace(/\s+/g,' ');
};
const positive = (value, label) => {
  const number=Number(value);
  if(!Number.isSafeInteger(number)||number<1||number>1500) throw Error('Invalid '+label);
  return number;
};
const apiCategory = value => {
  if (value === 'Pokemon' || value === 'Pokémon') return 'Pokémon';
  if (value === 'Trainer' || value === 'Energy') return value;
  throw Error('Unknown card category: '+String(value));
};
const dateValue = value => {
  if(typeof value!=='string'||!/^\d{4}-\d{2}-\d{2}$/.test(value)||
     !Number.isFinite(Date.parse(value))||new Date(value).toISOString().slice(0,10)!==value) throw Error('Invalid release date');
  return value;
};
function official(value) {
  if(value===0) return 0;
  return positive(value,'official count');
}
function timestamp(value) {
  if (typeof value !== 'string' || !Number.isFinite(Date.parse(value))) throw Error('Invalid fetch timestamp');
  return new Date(value).toISOString();
}
function strings(value,maxItems,maxLength,label) {
  if (!Array.isArray(value)||value.length>maxItems) throw Error('Invalid '+label);
  return [...new Set(value.map(item=>string(item,maxLength,label)))];
}

export function apiCard(card, setId, brief) {
  if (!card || card.id !== brief.id || card.set?.id !== setId) throw Error('Card details do not belong to requested expansion: '+brief.id);
  const id=string(card.id,80,'card ID');
  const detailsNumber=string(displayNumber(card.localId),32,'collector number');
  const number=string(displayNumber(brief.localId),32,'collector number');
  if((detailsNumber!==number && !(/^\d+$/.test(detailsNumber)&&/^\d+$/.test(number)&&Number(detailsNumber)===Number(number))) || string(card.name,160,'card name')!==string(brief.name,160,'card name')) throw Error('Set list and card details disagree: '+id);
  return {
    id, number, image: assetBase(brief.image, setId, number) || assetBase(card.image, setId, number), name: string(card.name,160,'card name'),
    category: apiCategory(card.category),
    rarity: card.rarity == null || card.rarity === '' ? null : string(card.rarity,80,'rarity'),
    types: card.types == null ? [] : strings(card.types,8,40,'card type'),
    finishes: FINISHES.filter(([flag])=>card.variants?.[flag]===true).map(([,label])=>label)
  };
}

export function validatePilotSet(raw) {
  if(!raw||typeof raw!=='object') throw Error('Missing expansion data');
  const config=PILOT_SETS.find(item=>item.id===raw.id);
  if(!safeSetId(raw.id)||raw.language!=='en'||(!config&&!PHYSICAL_SERIES_IDS.has(raw.seriesId))||(raw.seriesId&&!PHYSICAL_SERIES_IDS.has(raw.seriesId))) throw Error('Not an English physical Pokémon catalog expansion');
  const name=string(raw.name,120,'set name');
  const series=string(raw.series,100,'series');
  const releaseDate=dateValue(raw.releaseDate);
  const officialCount=official(raw.officialCount);
  const sourceTotal=positive(raw.sourceTotal,'source total');
  if(sourceTotal<officialCount) throw Error('Source total is smaller than the official numbered set');
  const fetchedAt=timestamp(raw.fetchedAt);
  if(!Array.isArray(raw.cards)||!raw.cards.length||raw.cards.length>1500) throw Error('Invalid card list');
  const ids=new Set(),numbers=new Set();
  const cards=raw.cards.map(card=>{
    const id=string(card.id,80,'card ID');
    const number=string(displayNumber(card.number),32,'collector number');
    if(!safeCardId(id,raw.id)||!(/^[a-zA-Z0-9.\-]+$/.test(number)||number==='!'||number==='?')) throw Error('Unexpected card ID or number: '+id);
    const numberKey=/^\d+$/.test(number)?number.replace(/^0+(?=\d)/,''):number.toLowerCase();
    if(ids.has(id)||numbers.has(numberKey)) throw Error('Duplicate card ID or collector number: '+id);
    ids.add(id);numbers.add(numberKey);
    const category=apiCategory(card.category);
    const finishes=strings(card.finishes,FINISHES.length,40,'finish');
    if(finishes.some(label=>!FINISHES.some(([,known])=>known===label))) throw Error('Unknown finish for '+id);
    return {id,number,image:assetBase(card.image,raw.id,number),name:string(card.name,160,'card name'),category,
      rarity: card.rarity==null||card.rarity===''?null:string(card.rarity,80,'rarity'),
      types:strings(card.types,8,40,'type'),finishes};
  });
  // A mismatch is surfaced for review; it is never silently padded or called a complete master set.
  return {id:raw.id,language:'en',name,series,seriesId:raw.seriesId||(config?'sv':null),releaseDate,officialCount,sourceTotal,fetchedAt,logo:assetBase(raw.logo,raw.id),cards};
}

export function validatePilotPack(pack) {
  if(![1,2,3].includes(pack?.version)||!Array.isArray(pack.sets)||pack.sets.length>1000) throw Error('Expected a Pokémon catalog data file (version 1, 2 or 3).');
  const sets=pack.sets.map(validatePilotSet);
  if(new Set(sets.map(set=>set.id)).size!==sets.length) throw Error('An expansion is duplicated.');
  if(pack.version!==3&&(sets.length!==PILOT_SETS.length||sets.some(set=>!PILOT_SETS.some(p=>p.id===set.id)))) throw Error('An original pilot expansion is missing.');
  return sets;
}

export function pilotSummary(set) {
  return {
    listed:set.cards.length, expected:set.sourceTotal, mismatch:set.cards.length!==set.sourceTotal,
    unknownRarities:set.cards.filter(card=>!card.rarity).length,
    unknownFinishes:set.cards.filter(card=>!card.finishes.length).length,
    reverse:set.cards.filter(card=>card.finishes.includes('Reverse holo')).length,
    holo:set.cards.filter(card=>card.finishes.includes('Holo')).length,
    beyondOfficial:set.officialCount>0?set.cards.filter(card=>/^\d+$/.test(card.number)&&Number(card.number)>set.officialCount).length:0
  };
}

export function pilotTitle(set) {
  const config=PILOT_SETS.find(item=>item.id===set.id);
  const year=Number(set.releaseDate.slice(0,4));
  if(config)return {year,name:year+' Pokémon '+(set.id==='sv03.5'?'Scarlet & Violet — 151':config.title),slug:year+'-'+config.slug};
  const clean=value=>String(value).normalize('NFKD').replace(/\p{M}/gu,'').toLowerCase().replace(/[^a-z0-9]+/g,'-').replace(/^-|-$/g,'');
  return {year,name:year+' Pokémon '+set.name.replace(/^Pokémon\s+/i,''),slug:year+'-pokemon-'+(clean(set.name.replace(/^Pokémon\s+/i,''))||'set')+'-'+clean(set.id)};
}

export function subjectKey(card) {
  // Do not conflate Pokémon characters or Trainers with similarly named sports subjects.
  return 'pokemon:'+card.category.toLowerCase()+':'+card.name.normalize('NFKC').toLowerCase();
}
export function cardSortKey(number) {
  return number.replace(/\d+/g,digits=>digits.padStart(10,'0')).toLowerCase();
}
