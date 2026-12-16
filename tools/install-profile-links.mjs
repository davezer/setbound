import { readFileSync, writeFileSync, existsSync } from 'node:fs';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
const root = fileURLToPath(new URL('../', import.meta.url));
const read = path => readFileSync(resolve(root, path), 'utf8');
const serverPath = 'src/routes/sets/[slug]/+page.server.js';
const pagePath = 'src/routes/sets/[slug]/+page.svelte';
const generatorPath = 'tools/generate-profile-sitemaps.mjs';
const manifestPath = 'src/lib/server/profile-sitemap-ids.json';
function replaceOnce(text, before, after, label) {
  const parts = text.split(before);
  if (parts.length !== 2) throw new Error(`Expected one matching ${label}; no changes written. Check your current source.`);
  return parts.join(after);
}
function parse(type, route) {
  const base = `sitemap-${type}.xml`;
  const source = read(`static/${base}`);
  let xmls = [source];
  if (/<sitemapindex\b/.test(source)) {
    const children = [...source.matchAll(/<loc>https:\/\/setbound\.app\/(sitemap-(?:players|teams)-\d+\.xml)<\/loc>/g)].map(m=>m[1]);
    if (!children.length || children.some(x=>!x.startsWith(`sitemap-${type}-`))) throw new Error(`Invalid sitemap index: ${base}`);
    xmls = children.map(x => read(`static/${x}`));
  }
  const ids = new Set();
  const pattern = new RegExp(`<loc>https://setbound\\.app/${route}/([1-9]\\d*)</loc>`, 'g');
  for (const xml of xmls) {
    const matches = [...xml.matchAll(pattern)];
    if (!/<urlset\b/.test(xml) || !matches.length || matches.length !== [...xml.matchAll(/<loc>/g)].length) throw new Error(`Unexpected sitemap content: ${base}`);
    for (const m of matches) { const id = Number(m[1]); if (!Number.isSafeInteger(id)) throw new Error('Invalid profile ID'); ids.add(id); }
  }
  return [...ids].sort((a,b)=>a-b);
}
try {
  let server = read(serverPath).replace(/\r\n/g,'\n');
  let page = read(pagePath).replace(/\r\n/g,'\n');
  let generator = read(generatorPath).replace(/\r\n/g,'\n');
  const players = parse('players','subjects'), teams = parse('teams','teams');
  if (server.includes('SETBOUND_PROFILE_LINKS_V2') || page.includes('SETBOUND_PROFILE_LINKS_V2') || generator.includes('SETBOUND_PROFILE_LINKS_V2')) throw new Error('Patch already or partially installed. Do not apply twice.');
  server = replaceOnce(server, "import { productDisplayName } from '$lib/product-display.js';", "import { productDisplayName } from '$lib/product-display.js';\n// SETBOUND_PROFILE_LINKS_V2\nimport eligibleProfiles from '$lib/server/profile-sitemap-ids.json';\nconst eligiblePlayers = new Set(eligibleProfiles.players);\nconst eligibleTeams = new Set(eligibleProfiles.teams);", 'server imports');
  server = replaceOnce(server, 'sub.name AS subject_name,', 'sub.id AS subject_id,\n\t\t\t\ta.id AS affiliation_id,\n\t\t\t\tsub.name AS subject_name,', 'card SELECT');
  server = replaceOnce(server, 'cards: cards.results || [],', `cards: (cards.results || []).map((card) => ({\n\t\t\t...card,\n\t\t\tprofileSubjectLink: !preview && eligiblePlayers.has(Number(card.subject_id)),\n\t\t\tprofileTeamLink: !preview && eligibleTeams.has(Number(card.affiliation_id))\n\t\t})),`, 'card result');
  page = replaceOnce(page, '<td><strong>{card.subject_name}</strong></td>', '<td><strong>{#if card.profileSubjectLink}<a class="profile-link" href={`/subjects/${card.subject_id}`}>{card.subject_name}</a>{:else}{card.subject_name}{/if}</strong></td>', 'subject cell');
  page = replaceOnce(page, '<td class:muted={card.affiliation_name === \'NIL\'}>{card.affiliation_name}</td>', '<td class:muted={card.affiliation_name === \'NIL\'}>{#if card.profileTeamLink && card.affiliation_name !== \'NIL\'}<a class="profile-link" href={`/teams/${card.affiliation_id}`}>{card.affiliation_name}</a>{:else}{card.affiliation_name}{/if}</td>', 'team cell');
  page = replaceOnce(page, '<style>', '<style>\n  /* SETBOUND_PROFILE_LINKS_V2 */\n  .profile-link{color:inherit;text-decoration:underline;text-decoration-color:var(--line-strong);text-underline-offset:3px}\n  .profile-link:hover,.profile-link:focus-visible{color:var(--blue);text-decoration-color:currentColor}', 'style tag');
  const anchor = "  for (const [name, xml] of Object.entries(files)) writeFileSync(resolve(output, name), xml, 'utf8');";
  generator = replaceOnce(generator, anchor, anchor + "\n  // SETBOUND_PROFILE_LINKS_V2: keep internal link eligibility synchronized with generated sitemaps.\n  writeFileSync(resolve(ROOT, 'src/lib/server/profile-sitemap-ids.json'), JSON.stringify({ players, teams }) + '\\n', 'utf8');", 'generator output');
  if (existsSync(resolve(root,manifestPath))) throw new Error('Manifest already exists; no changes written.');
  // All checks above complete before writes. Git should be clean so the user can inspect or revert.
  for (const [path, contents] of [[manifestPath, JSON.stringify({players,teams})+'\n'], [serverPath,server], [pagePath,page], [generatorPath,generator]]) writeFileSync(resolve(root,path),contents,'utf8');
  console.log(`Installed eligible profile links: ${players.length} players, ${teams.length} teams. No D1 writes. Run npm run build, review git diff, then deploy.`);
} catch (e) { console.error(e.message); process.exitCode = 1; }
