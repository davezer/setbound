import { error, fail } from '@sveltejs/kit'; // SETBOUND_SEO_DASHBOARD_V2
import { db } from '$lib/server/db';
import { loadSeoDashboard } from '$lib/server/seo-dashboard.js';
import fallbackProfiles from '$lib/server/profile-sitemap-ids.json';
import { getSetSnapshot,getProfileState,currentProfiles } from '$lib/server/managed-sitemaps.js';

const VALID_PATH = /^\/(?:sets\/[a-z0-9]+(?:-[a-z0-9]+)*|subjects\/[1-9][0-9]*)$/;

function parsePath(input) {
  let value = String(input || '').trim();
  if (value.startsWith('https://setbound.app/')) {
    try {
      const parsed = new URL(value);
      if (parsed.search || parsed.hash) return null;
      value = parsed.pathname;
    } catch { return null; }
  }
  return VALID_PATH.test(value) ? value : null;
}

async function liveTarget(database, path) {
  if (path.startsWith('/sets/')) {
    return Boolean(await database.prepare(`
      SELECT id FROM products WHERE slug = ? AND published = 1 LIMIT 1
    `).bind(path.slice('/sets/'.length)).first());
  }
  return Boolean(await database.prepare(`
    SELECT sub.id FROM subjects sub
    JOIN cards c ON c.subject_id = sub.id
    JOIN products p ON p.id = c.product_id AND p.published = 1
    WHERE sub.id = ? LIMIT 1
  `).bind(Number(path.slice('/subjects/'.length))).first());
}

export async function load({ platform, locals, url, setHeaders }) {
  if (!locals.isAdmin) throw error(403, 'Admin access required');
  setHeaders({ 'Cache-Control': 'private, no-store', 'X-Robots-Tag': 'noindex, nofollow, noarchive' });
  const raw = Object.fromEntries(['issue', 'q', 'page', 'profile_kind', 'profile_id']
    .map(name => [name, url.searchParams.get(name)]));
  const [sets,state] = await Promise.all([getSetSnapshot(platform),getProfileState(platform)]);
  const snapshot = currentProfiles(state,fallbackProfiles);
  return loadSeoDashboard(db(platform), snapshot, raw, sets, state);
}

export const actions = {
  addRedirect: async ({ platform, request, locals }) => {
    if (!locals.isAdmin) throw error(403, 'Admin access required');
    const form = await request.formData();
    const oldPath = parsePath(form.get('old_path'));
    const newPath = parsePath(form.get('new_path'));
    if (!oldPath || !newPath || oldPath === newPath) {
      return fail(400, { message: 'Enter two different valid /sets/slug or /subjects/123 paths.' });
    }
    if (oldPath.split('/')[1] !== newPath.split('/')[1]) {
      return fail(400, { message: 'Redirects must remain in the same page category.' });
    }
    const database = db(platform);
    if (await liveTarget(database, oldPath)) {
      return fail(409, { message: 'The old URL still has a live page; it should not be redirected.' });
    }
    if (!(await liveTarget(database, newPath))) {
      return fail(400, { message: 'The destination must be an existing, published page with cards.' });
    }
    // The destination is live, so it will not be resolved through the redirect lookup.
    await database.prepare(`
      INSERT INTO seo_redirects(old_path,new_path,reason)
      VALUES(?,?, 'manual-reviewed')
      ON CONFLICT(old_path) DO UPDATE SET
        new_path=excluded.new_path, reason=excluded.reason, updated_at=datetime('now')
    `).bind(oldPath, newPath).run();
    return { ok: true, message: `Saved permanent redirect: ${oldPath} → ${newPath}` };
  }
};


