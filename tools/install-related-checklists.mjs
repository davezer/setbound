import { readFileSync, writeFileSync, mkdirSync } from 'node:fs';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('../', import.meta.url));
const serverPath = resolve(root, 'src/routes/sets/[slug]/+page.server.js');
const pagePath = resolve(root, 'src/routes/sets/[slug]/+page.svelte');
const marker = 'SETBOUND_RELATED_CHECKLISTS_V2';
const server = readFileSync(serverPath, 'utf8').replace(/\r\n/g, '\n');
const page = readFileSync(pagePath, 'utf8').replace(/\r\n/g, '\n');
if (server.includes(marker) && page.includes(marker)) {
  console.log('Related checklist update already installed.');
  process.exit(0);
}
if (server.includes(marker) || page.includes(marker)) throw Error('Partial installation detected. Restore the original files before retrying.');
function once(input, anchor, replacement, label) {
  if (input.split(anchor).length !== 2) throw Error(`Could not find a unique ${label} anchor. No files have been changed.`);
  return input.replace(anchor, () => replacement);
}
const serverAnchor = '\tconst oddsFormatList = oddsFormats.results || [];';
let nextServer = once(server, serverAnchor, `\t// ${marker}: only published, populated sets in the same category.
\tlet relatedProducts = [];
\tif (!preview) {
\t\ttry {
\t\t\tconst related = await database.prepare(\`
\t\t\t\tSELECT p.slug, p.year, p.name, m.name AS manufacturer_name
\t\t\t\tFROM products p
\t\t\t\tJOIN manufacturers m ON m.id = p.manufacturer_id
\t\t\t\tWHERE p.published = 1 AND p.sport_id = ? AND p.id <> ?
\t\t\t\t  AND EXISTS (SELECT 1 FROM cards c WHERE c.product_id = p.id)
\t\t\t\tORDER BY CASE WHEN p.manufacturer_id = ? THEN 0 ELSE 1 END,
\t\t\t\t  ABS(p.year - ?), p.year DESC, p.name, p.id
\t\t\t\tLIMIT 6
\t\t\t\`).bind(product.sport_id, product.id, product.manufacturer_id, product.year).all();
\t\t\trelatedProducts = (related.results || []).map((row) => ({
\t\t\t\t...row, name: productDisplayName(row.name, row.year)
\t\t\t}));
\t\t} catch (err) {
\t\t\t// Recommendations are optional: never break a checklist if the lookup fails.
\t\t\tconsole.warn('Related checklists lookup failed', err?.message || err);
\t\t}
\t}

${serverAnchor}`, 'server query');
const returnAnchor = '\t\tpreview,\n\t\tproduct,';
nextServer = once(nextServer, returnAnchor, `${returnAnchor}\n\t\trelatedProducts,`, 'server return');
const scriptAnchor = '\tconst canonicalUrl = $derived(';
let nextPage = once(page, scriptAnchor, `\t// ${marker}: counts describe the actual checklist rows loaded, not unique printed cards.
\tconst checklistStats = $derived.by(() => {
\t\tconst ids = new Set();
\t\tlet rookies = 0, autographs = 0, memorabilia = 0, numbered = 0;
\t\tfor (const card of data.cards) {
\t\t\tif (card.subject_id != null) ids.add(card.subject_id);
\t\t\tif (card.rookie) rookies++;
\t\t\tif (card.autograph) autographs++;
\t\t\tif (card.memorabilia) memorabilia++;
\t\t\tif (card.serial_number) numbered++;
\t\t}
\t\treturn { subjects: ids.size, rookies, autographs, memorabilia, numbered };
\t});
${scriptAnchor}`, 'page script');
const feedbackAnchor = '\t<div class="checklist-feedback">';
nextPage = once(nextPage, feedbackAnchor, `\t{#if !data.preview && data.cards.length}
\t\t<section class="seo-checklist-overview" aria-labelledby="checklist-overview-title">
\t\t\t<h2 id="checklist-overview-title">Checklist at a glance</h2>
\t\t\t<p>Explore the {fullProductTitle} checklist, including {data.cards.length.toLocaleString()} listed card entries across {data.checklists.length.toLocaleString()} checklist sections. Use the filters below to find specific subjects, card numbers and affiliations.</p>
\t\t\t<dl>
\t\t\t\t<div><dt>Subjects</dt><dd>{checklistStats.subjects.toLocaleString()}</dd></div>
\t\t\t\t{#if checklistStats.rookies}<div><dt>Rookie entries</dt><dd>{checklistStats.rookies.toLocaleString()}</dd></div>{/if}
\t\t\t\t{#if checklistStats.autographs}<div><dt>Autograph entries</dt><dd>{checklistStats.autographs.toLocaleString()}</dd></div>{/if}
\t\t\t\t{#if checklistStats.memorabilia}<div><dt>Memorabilia entries</dt><dd>{checklistStats.memorabilia.toLocaleString()}</dd></div>{/if}
\t\t\t\t{#if checklistStats.numbered}<div><dt>Numbered entries</dt><dd>{checklistStats.numbered.toLocaleString()}</dd></div>{/if}
\t\t\t</dl>
\t\t\t{#if data.cards.length >= 10000}<small>Counts reflect the entries loaded on this page.</small>{/if}
\t\t</section>
\t{/if}

${feedbackAnchor}`, 'overview placement');
const sourceAnchor = '\t<div class="source">';
nextPage = once(nextPage, sourceAnchor, `\t{#if !data.preview && data.relatedProducts?.length}
\t\t<section class="seo-related-checklists" aria-labelledby="related-checklists-title">
\t\t\t<div class="seo-related-heading"><div><h2 id="related-checklists-title">Related checklists</h2><p>Explore more {data.product.sport_name} sets from nearby release years.</p></div><a href="/sets">Browse all sets →</a></div>
\t\t\t<div class="seo-related-grid">
\t\t\t\t{#each data.relatedProducts as related (related.slug)}
\t\t\t\t\t<a href={\x60/sets/\${related.slug}\x60}><span><small>{related.manufacturer_name}</small><strong>{related.year} {related.name}</strong></span><span aria-hidden="true">→</span></a>
\t\t\t\t{/each}
\t\t\t</div>
\t\t</section>
\t{/if}

${sourceAnchor}`, 'related section');
const styleAnchor = '<style>';
nextPage = once(nextPage, styleAnchor, `${styleAnchor}
  .seo-checklist-overview{border-block:1px solid var(--line);padding:1rem 0;margin:.25rem 0 1rem}
  .seo-checklist-overview h2,.seo-related-checklists h2{font-size:1.2rem;margin:0 0 .35rem;letter-spacing:-.025em}
  .seo-checklist-overview p,.seo-related-checklists p{color:var(--muted);font-size:.84rem;line-height:1.55;margin:0 0 .8rem}
  .seo-checklist-overview dl{display:flex;flex-wrap:wrap;gap:.6rem 1.6rem;margin:.5rem 0}
  .seo-checklist-overview dl div{display:grid;gap:.15rem}.seo-checklist-overview dt{font-size:.7rem;color:var(--muted)}.seo-checklist-overview dd{margin:0;font-weight:800;font-size:1rem}
  .seo-checklist-overview small{color:var(--muted);font-size:.72rem}
  .seo-related-checklists{padding:1.8rem 0;border-top:1px solid var(--line);margin-top:1.2rem}
  .seo-related-heading{display:flex;align-items:center;justify-content:space-between;gap:1rem;flex-wrap:wrap}.seo-related-heading>a{font-size:.78rem;color:var(--blue)}
  .seo-related-grid{display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:.65rem}
  .seo-related-grid>a{display:flex;align-items:center;justify-content:space-between;gap:.6rem;border:1px solid var(--line);border-radius:.65rem;padding:.85rem;text-decoration:none;color:inherit;min-width:0}
  .seo-related-grid>a:hover,.seo-related-grid>a:focus-visible{border-color:var(--blue);color:var(--blue)}
  .seo-related-grid strong,.seo-related-grid small{display:block}.seo-related-grid strong{font-size:.86rem;overflow-wrap:anywhere}.seo-related-grid small{font-size:.68rem;color:var(--muted);margin-bottom:.2rem}
  @media(max-width:800px){.seo-related-grid{grid-template-columns:repeat(2,minmax(0,1fr))}}@media(max-width:520px){.seo-related-grid{grid-template-columns:1fr}}
`, 'styles');
// Validate all anchors before writing either target. Keep backups out of src.
const backupDir = resolve(root, '.setbound-backups', `related-checklists-${Date.now()}`);
mkdirSync(backupDir, { recursive: true });
writeFileSync(resolve(backupDir, '+page.server.js'), server);
writeFileSync(resolve(backupDir, '+page.svelte'), page);
try {
  writeFileSync(serverPath, nextServer);
  writeFileSync(pagePath, nextPage);
} catch (err) {
  writeFileSync(serverPath, server);
  writeFileSync(pagePath, page);
  throw err;
}
console.log('Related checklists and data-driven overview installed.');
console.log(`Backups: ${backupDir}`);
console.log('Run npm run build, then commit and deploy normally.');
