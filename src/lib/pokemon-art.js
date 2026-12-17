// API supplies extensionless asset references. Only recognize English and Japanese Pokémon
// asset paths and paths corresponding to the validated set/card identity.
export function assetBase(value, setId, number = null, language = 'en') {
  if (typeof value !== 'string' || value.length > 256) return null;
  const match = /^https:\/\/assets\.tcgdex\.net\/(en|ja)\/([a-zA-Z0-9\-]+)\/([a-zA-Z0-9.\-]+)\/([a-zA-Z0-9.\-]+)$/.exec(value);
  if (!match || match[1] !== language || match[3] !== setId || ['.','..'].includes(match[3]) || ['.','..'].includes(match[4])) return null;
  const same = number == null ? match[4] === 'logo' : (
    match[4] === String(number) ||
    (/^\d+$/.test(match[4]) && /^\d+$/.test(String(number)) && Number(match[4]) === Number(number))
  );
  return same ? value : null;
}
export function cardImage(base, high = false) {
  return base ? (isPokemonBase(base) ? base + (high ? '/high.webp' : '/low.webp') : safeDirect(base,'card')) : null;
}
export function logoImage(base) {
  return base ? (isPokemonBase(base) ? base + '.webp' : safeDirect(base,'logo')) : null;
}
export function setArtwork(set) {
  return set?.image_key ? '/media/set/' + encodeURIComponent(set.slug) : logoImage(set?.tcg_logo);
}

function isPokemonBase(value){return typeof value==='string'&&/^https:\/\/assets\.tcgdex\.net\/(?:en|ja)\//.test(value);}
export function directArtwork(value,source,kind){
 if(typeof value!=='string'||value.length>650)return null;
 let url;try{url=new URL(value);}catch{return null;}
 if(url.protocol!=='https:'||url.username||url.password||url.port)return null;
 const host=url.hostname,path=url.pathname;
 if(source==='optcgapi'&&kind==='card'&&['optcgapi.com','www.optcgapi.com'].includes(host)&&/^\/media\/static\/Card_Images\/[a-zA-Z0-9_.%+-]+\.(?:jpg|png|webp)$/i.test(path))return url.href;
 if(source==='optcgapi'&&kind==='logo'&&host==='en.onepiece-cardgame.com'&&/^\/(?:onepiececg\/bccard|renewal\/images\/products)\/[^?#]+\.(?:webp|png|jpg)$/i.test(path))return url.href;
 if(source==='lorcast'&&kind==='card'&&host==='cards.lorcast.io'&&/^\/card\/digital\/(?:small|normal|large)\/crd_[a-z0-9]+\.avif$/i.test(path))return url.href;
 if(source==='scryfall'&&kind==='card'&&['cards.scryfall.io','c1.scryfall.com'].includes(host)&&/\.(?:jpg|png)$/i.test(path))return url.href;
 if(source==='scryfall'&&kind==='logo'&&host==='svgs.scryfall.io'&&/^\/sets\/[a-z0-9]+\.svg$/i.test(path))return url.href;
 return null;
}
function safeDirect(value,kind){for(const source of ['optcgapi','lorcast','scryfall']){const valid=directArtwork(value,source,kind);if(valid)return valid;}return null;}
