// Shared, pure sitemap comparison helpers for the admin dashboard.
export const SEO_SITEMAPS = [
  { kind: 'sets', label: 'Sets & landing pages', path: '/sitemap.xml' },
  { kind: 'players', label: 'Players & subjects', path: '/sitemap-players.xml' },
  { kind: 'teams', label: 'Teams & affiliations', path: '/sitemap-teams.xml' }
];

export async function pathDigest(paths) {
  const canonical = [...paths].sort().join('\n');
  const bytes = await globalThis.crypto.subtle.digest('SHA-256', new TextEncoder().encode(canonical));
  return [...new Uint8Array(bytes)].map(byte => byte.toString(16).padStart(2, '0')).join('');
}

export function validateLoc(value, kind, siteUrl) {
  try {
    const url = new URL(value);
    if (url.origin !== new URL(siteUrl).origin || url.username || url.password || url.search || url.hash) return null;
    const p = url.pathname;
    if (kind === 'players') return /^\/subjects\/[1-9]\d*$/.test(p) ? p : null;
    if (kind === 'teams') return /^\/teams\/[1-9]\d*$/.test(p) ? p : null;
    if (kind === 'sets') return p === '/' || p === '/sets' || /^\/sets\/(?:sport\/)?[a-z0-9-]+$/.test(p) ? p : null;
  } catch { /* Invalid URL */ }
  return null;
}

export async function compareSitemap(locs, kind, expected, siteUrl) {
  const paths = locs.map(loc => validateLoc(loc, kind, siteUrl));
  const valid = paths.filter(path => path !== null);
  const unique = [...new Set(valid)];
  const invalid = paths.length - valid.length;
  const duplicates = valid.length - unique.length;
  const sameUrls = !invalid && !duplicates && unique.length === expected.count &&
    await pathDigest(unique) === expected.digest;
  return { entries: locs.length, unique: unique.length, invalid, duplicates, sameUrls };
}
