// API supplies extensionless asset references. Only recognize English Pokémon
// asset paths and paths corresponding to the validated set/card identity.
export function assetBase(value, setId, number = null) {
  if (typeof value !== 'string' || value.length > 256) return null;
  const match = /^https:\/\/assets\.tcgdex\.net\/en\/([a-zA-Z0-9\-]+)\/([a-zA-Z0-9.\-]+)\/([a-zA-Z0-9.\-]+)$/.exec(value);
  if (!match || match[2] !== setId || ['.','..'].includes(match[2]) || ['.','..'].includes(match[3])) return null;
  const same = number == null ? match[3] === 'logo' : (
    match[3] === String(number) ||
    (/^\d+$/.test(match[3]) && /^\d+$/.test(String(number)) && Number(match[3]) === Number(number))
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
