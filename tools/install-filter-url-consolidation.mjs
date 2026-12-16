import { readFileSync, writeFileSync, existsSync } from 'node:fs';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('../', import.meta.url));
const serverPath = resolve(root, 'src/routes/sets/[slug]/+page.server.js');
const pagePath = resolve(root, 'src/routes/sets/[slug]/+page.svelte');
const helperPath = resolve(root, 'src/lib/set-filter-url.js');
const marker = 'SETBOUND_FILTER_URL_CONSOLIDATION_V2';
const helper = `// ${marker}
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
`;
const server = readFileSync(serverPath, 'utf8').replace(/\r\n/g, '\n');
const page = readFileSync(pagePath, 'utf8').replace(/\r\n/g, '\n');
if (server.includes(marker) && page.includes(marker) && existsSync(helperPath) &&
    readFileSync(helperPath, 'utf8').replace(/\r\n/g, '\n') === helper) {
  console.log('Filter URL consolidation already installed.');
  process.exit(0);
}
if (server.includes(marker) || page.includes(marker) || existsSync(helperPath)) {
  throw Error('Existing or partial filter URL installation detected. No files changed.');
}
function replaceOnce(input, anchor, replacement, label) {
  if (input.split(anchor).length !== 2) {
    throw Error('Expected exactly one ' + label + ' anchor. No files changed.');
  }
  return input.replace(anchor, () => replacement);
}

const serverImport = "import { productDisplayName } from '$lib/product-display.js';";
let nextServer = replaceOnce(server, serverImport,
  serverImport + "\nimport { legacySetFilterLocation } from '$lib/set-filter-url.js'; // " + marker,
  'server import');
const legacyAnchor = "    if (to) throw redirect(308, to);";
nextServer = replaceOnce(nextServer, legacyAnchor,
  "    if (to) {\n      // Carry a legacy card filter through a renamed set in one redirect.\n      throw redirect(308, !preview ? (legacySetFilterLocation(url, to) || to) : to);\n    }",
  'legacy redirect');
const canonicalAnchor = "\t// Keep the canonical DB value intact, but expose the collector-facing";
nextServer = replaceOnce(nextServer, canonicalAnchor,
  "\t// Only redirect a valid public product; draft previews remain unchanged.\n\tif (!preview) {\n\t\tconst location = legacySetFilterLocation(url);\n\t\tif (location) throw redirect(308, location);\n\t}\n\n" + canonicalAnchor,
  'public product location');

const pageImport = "import { onMount } from 'svelte'; // SETBOUND_SEO_RECOVERY_V1";
let nextPage = replaceOnce(page, pageImport,
  pageImport + "\n  import { afterNavigate } from '$app/navigation';\n  import { readSetFilter } from '$lib/set-filter-url.js'; // " + marker,
  'page import');
const oldSync = `  // Retain old ?q= links, but use non-crawlable fragments for NEW card links.
  onMount(() => {
    const syncHash = () => {
      const raw = window.location.hash;
      if (!raw.startsWith('#q=')) return;
      try { query = decodeURIComponent(raw.slice(3)); }
      catch { query = raw.slice(3); }
    };
    syncHash();
    window.addEventListener('hashchange', syncHash);
    return () => window.removeEventListener('hashchange', syncHash);
  });`;
const newSync = `  // Apply the URL filter on initial load and client-side navigation, including a cleared fragment.
  afterNavigate(({ to }) => {
    if (to?.url) query = readSetFilter(to.url);
  });
  onMount(() => {
    const syncHash = () => { query = readSetFilter(new URL(window.location.href)); };
    syncHash();
    window.addEventListener('hashchange', syncHash);
    return () => window.removeEventListener('hashchange', syncHash);
  });`;
nextPage = replaceOnce(nextPage, oldSync, newSync, 'filter synchronization');

// All anchors have been validated before any write.
writeFileSync(helperPath, helper);
writeFileSync(serverPath, nextServer);
writeFileSync(pagePath, nextPage);
console.log('Filter URL consolidation installed. Run npm run build, then commit and deploy.');
