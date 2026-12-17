import { error, redirect } from '@sveltejs/kit';
import { db } from '$lib/server/db';
import fallbackProfiles from '$lib/server/profile-sitemap-ids.json';
import { getProfileState,currentProfiles } from '$lib/server/managed-sitemaps.js';
import { SITE_URL } from '$lib/seo.js';

const PAGE_SIZE = 60; // Stay below D1's 100 bound parameters per statement.
const types = {
  players: { table: 'subjects', foreignKey: 'subject_id', target: 'subjects', title: 'Players & subjects', singular: 'player or subject' },
  teams: { table: 'affiliations', foreignKey: 'affiliation_id', target: 'teams', title: 'Teams & affiliations', singular: 'team or affiliation' }
};

export async function load({ platform, params }) {
  const kind = params.kind;
  if (!Object.hasOwn(types, kind)) throw error(404, 'Directory not found');
  const config = types[kind];
  const base = `/directory/${kind}`;
  const rawPage = params.page;
  if (rawPage !== undefined && !/^[1-9]\d*$/.test(rawPage)) throw error(404, 'Page not found');
  const page = Number(rawPage ?? 1);
  const eligibleProfiles = currentProfiles(await getProfileState(platform),fallbackProfiles);
  const ids = eligibleProfiles[kind];
  const totalPages = Math.max(1, Math.ceil(ids.length / PAGE_SIZE));
  if (!Number.isSafeInteger(page) || page > totalPages) throw error(404, 'Page not found');
  if (rawPage === '1') throw redirect(308, base);
  const slice = ids.slice((page - 1) * PAGE_SIZE, page * PAGE_SIZE);
  let profiles = [];
  if (slice.length) {
    // IDs come from the sitemap snapshot. Skip removed or now-empty profiles.
    // No full-catalog grouping or scan on a public request.
    const result = await db(platform).prepare(`
      SELECT t.id, t.name
      FROM ${config.table} t
      WHERE t.id IN (${slice.map(() => '?').join(',')})
        AND EXISTS (
          SELECT 1 FROM cards c JOIN products p ON p.id = c.product_id
          WHERE c.${config.foreignKey} = t.id AND p.published = 1
        )
      ORDER BY t.name COLLATE NOCASE, t.id
    `).bind(...slice).all();
    profiles = (result.results || []).map(row => ({ id: row.id, name: row.name, href: `/${config.target}/${row.id}` }));
  }
  const canonical = SITE_URL + base + (page === 1 ? '' : `/${page}`);
  const navigation = [...new Set([1, page - 10, page - 2, page - 1, page, page + 1, page + 2, page + 10, totalPages])]
    .filter(n => n >= 1 && n <= totalPages).sort((a, b) => a - b);
  return { kind, title: config.title, singular: config.singular, base, canonical, page, totalPages, navigation, profiles, snapshotCount: ids.length };
}

