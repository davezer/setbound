// SETBOUND_FILTER_URL_CONSOLIDATION_V2
// A legacy ?q= URL becomes a path plus a client-only fragment. Preserve other parameters.
export function legacySetFilterLocation(url, targetPath = url.pathname) {
  if (!targetPath.startsWith('/sets/') || !url.searchParams.has('q')) return null;
  const query = url.searchParams.get('q') || '';
  const remaining = new URLSearchParams(url.search);
  remaining.delete('q');
  const search = remaining.toString();
  return targetPath + (search ? '?' + search : '') +
    (query ? '#q=' + encodeURIComponent(query) : '');
}

// Keep the exact filter text used by existing card links; do not interpret '+' as a space in a fragment.
export function readSetFilter(url) {
  if (url.hash.startsWith('#q=')) {
    const raw = url.hash.slice(3);
    try { return decodeURIComponent(raw); }
    catch { return raw; }
  }
  return url.searchParams.get('q') || '';
}
