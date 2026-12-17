// Setbound SEO recovery: build static profile sitemaps from read-only D1 queries.
import { spawnSync } from 'node:child_process';
import { mkdirSync, writeFileSync, existsSync } from 'node:fs';
import { resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { SITE_URL } from '../src/lib/seo.js';
import { shouldIndexProfile } from '../src/lib/seo-policy.js';

const PAGE_SIZE = 250;
const XML_LIMIT = 25000;
const ROOT = fileURLToPath(new URL('../', import.meta.url));
const WRANGLER = resolve(ROOT, 'node_modules/wrangler/bin/wrangler.js');
const NS = 'http://www.sitemaps.org/schemas/sitemap/0.9';
const TYPES = {
  players: { table: 'subjects', fk: 'subject_id', path: 'subjects' },
  teams: { table: 'affiliations', fk: 'affiliation_id', path: 'teams' }
};

export function pageSql(type, cursor) {
  const t = TYPES[type];
  if (!t || !Number.isSafeInteger(cursor) || cursor < 0) throw new Error('Invalid page');
  return `WITH page AS (
    SELECT id FROM ${t.table} WHERE id > ${cursor}${type==='players' ? " AND subject_type <> 'tcg-card'" : ''} ORDER BY id LIMIT ${PAGE_SIZE}
  ) SELECT page.id, COUNT(p.id) AS card_count, COUNT(DISTINCT p.id) AS set_count
  FROM page
  LEFT JOIN cards c ON c.${t.fk} = page.id
  LEFT JOIN products p ON p.id = c.product_id AND p.published = 1
  GROUP BY page.id ORDER BY page.id`;
}

// Match the actual public page's 5,000-card display limit for very large profiles.
export function cappedSql(type, id) {
  const t = TYPES[type];
  if (!t || !Number.isSafeInteger(id) || id < 1) throw new Error('Invalid profile');
  const player = type === 'players';
  const extraJoin = player ? 'JOIN sports s ON s.id = p.sport_id' : 'JOIN subjects sub ON sub.id = c.subject_id';
  const order = player ? 'p.year DESC, p.name, cl.sort_order, c.sort_key' : 'p.year DESC, p.name, sub.name, cl.sort_order, c.sort_key';
  return `SELECT COUNT(*) AS card_count, COUNT(DISTINCT slug) AS set_count FROM (
    SELECT p.slug FROM cards c
    JOIN products p ON p.id = c.product_id
    JOIN manufacturers m ON m.id = p.manufacturer_id
    JOIN checklists cl ON cl.id = c.checklist_id
    ${extraJoin}
    WHERE c.${t.fk} = ${id} AND p.published = 1
    ORDER BY ${order} LIMIT 5000
  )`;
}

function remoteQuery(sql) {
  const run = spawnSync(process.execPath, [WRANGLER, 'd1', 'execute', 'setbound', '--remote', '--json', '--command', sql], {
    cwd: ROOT, encoding: 'utf8', maxBuffer: 8 * 1024 * 1024, timeout: 120000,
    env: { ...process.env, WRANGLER_SEND_METRICS: 'false' }, windowsHide: true
  });
  if (run.error) throw run.error;
  if (run.status !== 0) throw new Error(`Wrangler failed (exit ${run.status}): ${run.stderr || run.stdout}`);
  let data;
  try { data = JSON.parse(run.stdout); }
  catch { throw new Error(`Unexpected Wrangler JSON response: ${run.stdout.slice(0, 500)}`); }
  if (!Array.isArray(data) || data.length !== 1 || data[0].success !== true || !Array.isArray(data[0].results)) {
    throw new Error('D1 did not return a successful result array');
  }
  return data[0].results;
}

export function collect(type, query, log = () => {}) {
  let cursor = 0, scanned = 0;
  const eligible = [];
  for (;;) {
    const rows = query(pageSql(type, cursor));
    if (!rows.length) break;
    for (const row of rows) {
      const id = Number(row.id);
      const cards = Number(row.card_count), sets = Number(row.set_count);
      if (!Number.isSafeInteger(id) || id <= cursor || !Number.isSafeInteger(cards) || !Number.isSafeInteger(sets) || cards < 0 || sets < 0) throw new Error('Invalid or unordered D1 results');
      cursor = id;
      scanned++;
      if (!shouldIndexProfile(cards, sets)) continue;
      if (cards > 5000) {
        const [capped] = query(cappedSql(type, id));
        if (!capped) throw new Error(`Missing capped count for ${type}/${id}`);
        if (!shouldIndexProfile(capped.card_count, capped.set_count)) continue;
      }
      eligible.push(id);
    }
    log(`${type}: ${scanned} scanned, ${eligible.length} eligible`);
    if (rows.length < PAGE_SIZE) break;
  }
  if (!eligible.length) throw new Error(`No eligible ${type} found. Existing sitemap files have not been changed.`);
  return eligible;
}

const escapeXml = (value) => String(value).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&apos;');
const doc = (tag, contents) => `<?xml version="1.0" encoding="UTF-8"?>\n<${tag} xmlns="${NS}">\n${contents.join('\n')}\n</${tag}>\n`;
export function sitemapFiles(type, ids) {
  if (!TYPES[type] || !ids.length) throw new Error('Empty or invalid sitemap');
  const base = `sitemap-${type}`;
  const entries = ids.map(id => `<url><loc>${escapeXml(`${SITE_URL}/${TYPES[type].path}/${id}`)}</loc></url>`);
  if (entries.length <= XML_LIMIT) return { [`${base}.xml`]: doc('urlset', entries) };
  const files = {}, children = [];
  for (let i = 0; i < entries.length; i += XML_LIMIT) {
    const name = `${base}-${i / XML_LIMIT + 1}.xml`;
    files[name] = doc('urlset', entries.slice(i, i + XML_LIMIT));
    children.push(`<sitemap><loc>${escapeXml(`${SITE_URL}/${name}`)}</loc></sitemap>`);
  }
  files[`${base}.xml`] = doc('sitemapindex', children);
  return files;
}

function main() {
  if (!existsSync(WRANGLER)) throw new Error('Wrangler not found. Run npm install in the Setbound project root first.');
  console.log('Reading production D1 only. No database changes will be made.');
  const players = collect('players', remoteQuery, console.log);
  const teams = collect('teams', remoteQuery, console.log);
  const files = { ...sitemapFiles('players', players), ...sitemapFiles('teams', teams) };
  const output = resolve(ROOT, 'static');
  mkdirSync(output, { recursive: true });
  for (const [name, xml] of Object.entries(files)) writeFileSync(resolve(output, name), xml, 'utf8');
  // SETBOUND_PROFILE_LINKS_V2: keep internal link eligibility synchronized with generated sitemaps.
  writeFileSync(resolve(ROOT, 'src/lib/server/profile-sitemap-ids.json'), JSON.stringify({ players, teams, generatedAt: new Date().toISOString() }) + '\n', 'utf8'); // SETBOUND_SEO_DASHBOARD_V2
  console.log(`Generated ${players.length} player/subject URLs and ${teams.length} team/affiliation URLs.`);
  console.log('Review and commit the generated static/sitemap-*.xml files, then deploy normally.');
}

if (process.argv[1] && pathToFileURL(resolve(process.argv[1])).href === import.meta.url) {
  try { main(); } catch (e) { console.error(e.message); process.exitCode = 1; }
}
