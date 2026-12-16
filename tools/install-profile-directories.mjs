import { readFileSync, writeFileSync, existsSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
const root = new URL('../', import.meta.url);
const layout = fileURLToPath(new URL('src/routes/+layout.svelte', root));
const ids = fileURLToPath(new URL('src/lib/server/profile-sitemap-ids.json', root));
if (!existsSync(ids)) throw new Error('Install and generate the profile sitemaps first.');
const profiles = JSON.parse(readFileSync(ids, 'utf8'));
if (!['players', 'teams'].every(key => Array.isArray(profiles[key]) && profiles[key].length && profiles[key].every(id => Number.isSafeInteger(id) && id > 0))) throw new Error('Invalid profile sitemap IDs.');
const original = readFileSync(layout, 'utf8');
const anchor = '<a href="/contact"';
const marker = '<a href="/directory/players"';
if (original.includes(marker)) {
  console.log('Directory footer links already installed.');
} else {
  if (original.split(anchor).length !== 2) throw new Error('Footer has changed. Add links to /directory/players and /directory/teams manually.');
  const updated = original.replace(anchor, '<a href="/directory/players" style="margin-right: 1rem">Players</a><a href="/directory/teams" style="margin-right: 1rem">Teams</a>' + anchor);
  writeFileSync(layout, updated, 'utf8');
  console.log('Added directory links to the footer.');
}
console.log('Run npm run build and deploy normally.');
