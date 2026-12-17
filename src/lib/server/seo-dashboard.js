import { shouldIndexProfile, MIN_PROFILE_CARDS, MIN_PROFILE_SETS } from '../seo-policy.js';
import { SEO_SITEMAPS, pathDigest } from '../seo-dashboard.js';
import { catalogGroup } from '../catalog-groups.js';
import { setPaths,validProfiles } from './managed-sitemaps.js';

const HAS_CARDS = 'EXISTS (SELECT 1 FROM cards c WHERE c.product_id = p.id)';
const NO_NOTES = "NULLIF(TRIM(COALESCE(p.product_notes,'')), '') IS NULL";
const NO_ART = "NULLIF(TRIM(COALESCE(p.image_key,'')), '') IS NULL";
const NO_DATE = "NULLIF(TRIM(COALESCE(p.release_date,'')), '') IS NULL";
const LIVE = 'p.published = 1';
const READY = LIVE + ' AND ' + HAS_CARDS;
const EMPTY = LIVE + ' AND NOT ' + HAS_CARDS;
const FILTERS = {
  attention: LIVE + ' AND (NOT ' + HAS_CARDS + ' OR ' + NO_NOTES + ' OR ' + NO_ART + ' OR ' + NO_DATE + ')',
  empty: EMPTY,
  notes: READY + ' AND ' + NO_NOTES,
  artwork: READY + ' AND ' + NO_ART,
  date: READY + ' AND ' + NO_DATE,
  published: LIVE,
  drafts: 'p.published = 0'
};
const SEARCH = "instr(lower(p.year || ' ' || p.name || ' ' || p.slug || ' ' || m.name || ' ' || s.name), lower(?)) > 0";
const JOIN = 'FROM products p JOIN manufacturers m ON m.id=p.manufacturer_id JOIN sports s ON s.id=p.sport_id';
export const ISSUE_PAGE_SIZE = 40;
const PROFILE_CONFIG = {
  players: { table: 'subjects', foreignKey: 'subject_id', target: 'subjects',
    extraJoin: 'JOIN sports s ON s.id = p.sport_id',
    order: 'p.year DESC, p.name, cl.sort_order, c.sort_key' },
  teams: { table: 'affiliations', foreignKey: 'affiliation_id', target: 'teams',
    extraJoin: 'JOIN subjects sub ON sub.id = c.subject_id',
    order: 'p.year DESC, p.name, sub.name, cl.sort_order, c.sort_key' }
};

// All card checks are indexed EXISTS probes, not catalog-wide GROUP BY scans.
export const SUMMARY_SQL = `
  SELECT COUNT(*) AS total_sets,
    COALESCE(SUM(CASE WHEN ${LIVE} THEN 1 ELSE 0 END),0) AS published_sets,
    COALESCE(SUM(CASE WHEN ${EMPTY} THEN 1 ELSE 0 END),0) AS empty_sets,
    COALESCE(SUM(CASE WHEN ${READY} AND ${NO_NOTES} THEN 1 ELSE 0 END),0) AS missing_notes,
    COALESCE(SUM(CASE WHEN ${READY} AND ${NO_ART} THEN 1 ELSE 0 END),0) AS missing_artwork,
    COALESCE(SUM(CASE WHEN ${READY} AND ${NO_DATE} THEN 1 ELSE 0 END),0) AS missing_dates,
    (SELECT COUNT(*) FROM seo_redirects) AS redirects,
    (SELECT COUNT(*) FROM subjects) AS total_subjects,
    (SELECT COUNT(*) FROM affiliations) AS total_teams
  FROM products p
`;

// Match the current dynamic sitemap route, including sport landings for all published sets.
export const SET_PATHS_SQL = `
  SELECT '/sets/' || p.slug AS path FROM products p WHERE ${READY}
  UNION ALL
  SELECT '/sets/sport/' || s.slug AS path FROM sports s
    WHERE EXISTS (SELECT 1 FROM products p WHERE p.sport_id = s.id AND p.published = 1)
  UNION ALL SELECT '/'
  UNION ALL SELECT '/sets'
`;

export function issueQueries(raw) {
  const issue = Object.hasOwn(FILTERS, raw.issue || '') ? raw.issue : 'attention';
  const search = String(raw.q || '').trim().slice(0, 120);
  const page = /^[1-9]\d*$/.test(String(raw.page || '')) && Number.isSafeInteger(Number(raw.page)) ? Number(raw.page) : 1;
  const where = 'WHERE ' + FILTERS[issue] + (search ? ' AND ' + SEARCH : '');
  return {
    issue, search, page,
    params: search ? [search] : [],
    countSql: 'SELECT COUNT(*) AS count ' + JOIN + ' ' + where,
    rowsSql: `SELECT p.id,p.slug,p.year,p.name,p.published,m.name AS manufacturer_name,s.name AS sport_name,
      ${HAS_CARDS} AS has_cards, ${NO_NOTES} AS missing_notes, ${NO_ART} AS missing_artwork, ${NO_DATE} AS missing_date
      ${JOIN} ${where}
      ORDER BY CASE WHEN ${EMPTY} THEN 0 ELSE 1 END, p.year DESC, p.name COLLATE NOCASE, p.id
      LIMIT ? OFFSET ?`
  };
}

export function profileQueries(kind) {
  const config = PROFILE_CONFIG[kind];
  if (!Object.hasOwn(PROFILE_CONFIG, kind)) return null;
  return {
    identitySql: `SELECT id,name${kind==='players'?',subject_type':''} FROM ${config.table} WHERE id=?`,
    // Reproduce the public profile's joins, order and 5,000-card limit.
    statsSql: `SELECT COUNT(*) AS cards,COUNT(DISTINCT slug) AS sets FROM (
      SELECT p.slug FROM cards c
      JOIN products p ON p.id = c.product_id
      JOIN manufacturers m ON m.id = p.manufacturer_id
      JOIN checklists cl ON cl.id = c.checklist_id
      ${config.extraJoin}
      WHERE c.${config.foreignKey} = ? AND p.published = 1
      ORDER BY ${config.order} LIMIT 5000
    )`,
    href: id => '/' + config.target + '/' + id
  };
}

async function profileCheck(database, snapshot, raw) {
  const kind = raw.profile_kind === 'teams' ? 'teams' : 'players';
  const input = String(raw.profile_id || '').trim();
  if (!input) return { kind, input, result: null };
  if (!/^[1-9]\d*$/.test(input) || !Number.isSafeInteger(Number(input))) {
    return { kind, input, error: 'Enter a positive numeric profile ID.', result: null };
  }
  const id = Number(input);
  const query = profileQueries(kind);
  const inSnapshot = Array.isArray(snapshot[kind]) && snapshot[kind].includes(id);
  const identity = await database.prepare(query.identitySql).bind(id).first();
  if (!identity) return { kind, input, result: { id, exists: false, inSnapshot, eligible: false } };
  const stats = await database.prepare(query.statsSql).bind(id).first();
  const cards = Number(stats.cards), sets = Number(stats.sets);
  return { kind, input, result: { ...identity, exists: true, cards, sets, eligible: identity.subject_type !== 'tcg-card' && shouldIndexProfile(cards, sets), inSnapshot, href: query.href(id) } };
}

function bind(database, sql, params = []) {
  const statement = database.prepare(sql);
  return params.length ? statement.bind(...params) : statement;
}

export async function loadSeoDashboard(database, snapshot, raw, managedSets=null, profileState=null) {
  const queue = issueQueries(raw);
  const [counts, pathResults, recent, queueCount, profile] = await Promise.all([
    database.prepare(SUMMARY_SQL).first(),
    managedSets ? Promise.resolve(null) : database.prepare(SET_PATHS_SQL).all(),
    database.prepare('SELECT old_path,new_path,reason,created_at FROM seo_redirects ORDER BY updated_at DESC LIMIT 20').all(),
    bind(database, queue.countSql, queue.params).first(),
    profileCheck(database, snapshot, raw)
  ]);
  const total = Number(queueCount.count);
  const totalPages = Math.max(1, Math.ceil(total / ISSUE_PAGE_SIZE));
  const page = Math.min(queue.page, totalPages);
  const rows = await bind(database, queue.rowsSql, [...queue.params, ISSUE_PAGE_SIZE, (page - 1) * ISSUE_PAGE_SIZE]).all();

  const fallbackSetPaths = (pathResults?.results || []).map(row => row.path);
  for (const group of new Set(fallbackSetPaths.filter(p=>p.startsWith('/sets/sport/')).map(p=>catalogGroup(p.slice('/sets/sport/'.length))))) fallbackSetPaths.push('/sets/'+group);
  const paths = {
    sets: managedSets ? setPaths(managedSets) : fallbackSetPaths,
    players: (snapshot.players || []).map(id => '/subjects/' + id),
    teams: (snapshot.teams || []).map(id => '/teams/' + id)
  };
  const sitemaps = await Promise.all(SEO_SITEMAPS.map(async sitemap => {
    const urls = paths[sitemap.kind];
    return { ...sitemap, count: urls.length, digest: await pathDigest(urls) };
  }));
  const generatedAt = typeof snapshot.generatedAt === 'string' && Number.isFinite(Date.parse(snapshot.generatedAt)) ? snapshot.generatedAt : null;
  return {
    counts: { ...counts, ready_sets: Number(counts.published_sets) - Number(counts.empty_sets),
      draft_sets: Number(counts.total_sets) - Number(counts.published_sets) },
    sitemaps, generatedAt,
    automation: {setsGeneratedAt:managedSets?.generatedAt||null, profilesManaged:validProfiles(profileState?.complete), scan:profileState?.job ? {startedAt:profileState.job.startedAt,kind:profileState.job.kind,scanned:profileState.job.scanned,players:profileState.job.players.length,teams:profileState.job.teams.length} : null},
    checkedAt: new Date().toISOString(),
    minCards: MIN_PROFILE_CARDS, minSets: MIN_PROFILE_SETS,
    queue: { issue: queue.issue, search: queue.search, rows: rows.results || [], total, page, totalPages },
    profile, redirects: recent.results || []
  };
}

