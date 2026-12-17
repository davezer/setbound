// API supplies extensionless asset references. Only recognize the English Pokémon
// expansions and paths corresponding to the validated set/card identity.
export function assetBase(value, setId, number = null) {
  if (typeof value !== 'string' || value.length > 256) return null;
  const match = /^https:\/\/assets\.tcgdex\.net\/en\/sv\/([a-zA-Z0-9.\-]+)\/([a-zA-Z0-9.\-]+)$/.exec(value);
  if (!match || match[1] !== setId) return null;
  const same = number == null ? match[2] === 'logo' : (
    match[2] === String(number) ||
    (/^\d+$/.test(match[2]) && /^\d+$/.test(String(number)) && Number(match[2]) === Number(number))
  );
  return same ? value : null;
}
export function cardImage(base, high = false) {
  return base ? base + (high ? '/high.webp' : '/low.webp') : null;
}
export function logoImage(base) {
  return base ? base + '.webp' : null;
}
export function setArtwork(set) {
  return set?.image_key ? '/media/set/' + encodeURIComponent(set.slug) : logoImage(set?.tcg_logo);
}
