import { error, redirect } from '@sveltejs/kit'; // SETBOUND_SEO_RECOVERY_V1
import { db } from '$lib/server/db';
import { lookupLegacyRedirect } from '$lib/server/seo-redirects.js';
import { catalogGroup } from '$lib/catalog-groups.js';
import { productDisplayName } from '$lib/product-display.js';
import { legacySetFilterLocation } from '$lib/set-filter-url.js'; // SETBOUND_FILTER_URL_CONSOLIDATION_V2
// SETBOUND_PROFILE_LINKS_V2
import fallbackProfiles from '$lib/server/profile-sitemap-ids.json';
import { getProfileState, currentProfiles } from '$lib/server/managed-sitemaps.js';

export async function load({ platform, params, locals, url }) {
	const preview = url.pathname.startsWith('/admin/sets/preview/');
	if (preview && !locals.isAdmin) throw error(403, 'Admin access required');
	const database = db(platform);

	const product = await database.prepare(`
		SELECT
			p.*,
			m.name AS manufacturer_name,
			s.name AS sport_name,
			s.slug AS sport_slug,
			src.original_filename,
			src.source_url,
			src.imported_at
		FROM products p
		JOIN manufacturers m ON m.id = p.manufacturer_id
		JOIN sports s ON s.id = p.sport_id
		LEFT JOIN sources src ON src.id = p.primary_source_id
		WHERE p.slug = ?
		  AND (p.published = 1 OR ? = 1)
	`).bind(params.slug, preview ? 1 : 0).first();

	if (!product) {
    const to = await lookupLegacyRedirect(database, url.pathname);
    if (to) {
      // Carry a legacy card filter through a renamed set in one redirect.
      throw redirect(308, !preview ? (legacySetFilterLocation(url, to) || to) : to);
    }
    throw error(404, 'Set not found');
  }

	// Only redirect a valid public product; draft previews remain unchanged.
	if (!preview) {
		const location = legacySetFilterLocation(url);
		if (location) throw redirect(308, location);
	}

	// Keep the canonical DB value intact, but expose the collector-facing
	// name to the public page without a duplicated year prefix.
	product.name = productDisplayName(product.name, product.year);

	// Pokémon pilot details are additive and queried only for Pokémon products.
	const tcg = catalogGroup(product.sport_slug) === 'tcg'
		? await database.prepare('SELECT source_key,series,language,CASE WHEN official_count_known=1 THEN official_count ELSE NULL END AS official_count,source_total,artwork_enabled,CASE WHEN artwork_enabled=1 THEN logo_url END AS logo_url FROM tcg_products WHERE product_id=?').bind(product.id).first()
		: null;
	const expandedTcg = tcg && !(tcg.source_key==='tcgdex' && tcg.language==='en');
	const tcgSelect = tcg ? ', tc.category AS tcg_category, tc.rarity AS tcg_rarity, tc.types_json AS tcg_types_json, tc.variants_json AS tcg_finishes_json' + (tcg.artwork_enabled ? ', tc.image_base AS tcg_image' : ', NULL AS tcg_image') + (expandedTcg ? ', tc.print_label AS tcg_print_label' : ', NULL AS tcg_print_label') : '';
	const tcgJoin = tcg ? (expandedTcg ? 'LEFT JOIN tcg_catalog_cards tc ON tc.card_id=c.id' : 'LEFT JOIN tcg_cards tc ON tc.card_id=c.id') : '';

	const collectionJoin = !preview && locals.user
		? `LEFT JOIN collection_cards uc ON uc.card_id = c.id AND uc.user_id = ${Number(locals.user.id)}`
		: '';

	const collectionSelect = !preview && locals.user
		? ', uc.status AS collection_status'
		: ', NULL AS collection_status';

	const [checklists, cards, formats, oddsSource, oddsFormats, oddsRows] = await Promise.all([
		database.prepare(`
			SELECT
				cl.id,
				cl.name,
				cl.kind,
				COUNT(c.id) AS card_count,
				cd.card_count_declared,
				cd.parallels_json,
				cd.notes_json
			FROM checklists cl
			LEFT JOIN cards c ON c.checklist_id = cl.id
			LEFT JOIN checklist_details cd ON cd.checklist_id = cl.id
			WHERE cl.product_id = ?
			GROUP BY cl.id
			ORDER BY cl.sort_order, cl.name
		`).bind(product.id).all(),

		database.prepare(`
			SELECT
				c.id,
				c.card_number,
				c.rookie,
				c.autograph,
				c.memorabilia,
				c.serial_number,
				c.confidence,
				sub.id AS subject_id,
				a.id AS affiliation_id,
				sub.name AS subject_name,
				COALESCE(c.affiliation_label, a.name, 'NIL') AS affiliation_name,
				COALESCE(a.name, 'NIL') AS franchise_name,
				cl.name AS checklist_name
				${tcgSelect}
				${collectionSelect}
			FROM cards c
			JOIN subjects sub ON sub.id = c.subject_id
			JOIN checklists cl ON cl.id = c.checklist_id
			LEFT JOIN affiliations a ON a.id = c.affiliation_id
			${tcgJoin}
			${collectionJoin}
			WHERE c.product_id = ?
			ORDER BY cl.sort_order, c.sort_key, c.card_number
			LIMIT 10000
		`).bind(product.id).all(),

		database.prepare(`
			SELECT format_key, label, details, sort_order
			FROM product_formats
			WHERE product_id = ?
			  AND TRIM(details) != ''
			ORDER BY sort_order, id
		`).bind(product.id).all(),

		database.prepare(`
			SELECT id, original_filename, source_url, disclaimer, imported_at
			FROM odds_sources
			WHERE product_id = ?
			ORDER BY imported_at DESC
			LIMIT 1
		`).bind(product.id).first(),

		database.prepare(`
			SELECT ofm.id, ofm.name, ofm.sort_order
			FROM odds_formats ofm
			JOIN odds_sources os ON os.id = ofm.source_id
			WHERE os.product_id = ?
			ORDER BY ofm.sort_order, ofm.id
		`).bind(product.id).all(),

		database.prepare(`
			SELECT
				oe.id,
				oe.checklist_id,
				oe.name,
				oe.sort_order,
				ov.format_id,
				ov.odds_text,
				ov.denominator
			FROM odds_entries oe
			JOIN odds_sources os ON os.id = oe.source_id
			LEFT JOIN odds_values ov ON ov.entry_id = oe.id
			WHERE os.product_id = ?
			ORDER BY oe.sort_order, oe.id
		`).bind(product.id).all()
	]);

	// SETBOUND_RELATED_CHECKLISTS_V2: only published, populated sets in the same category.
	let relatedProducts = [];
	if (!preview) {
		try {
			const related = await database.prepare(`
				SELECT p.slug, p.year, p.name, m.name AS manufacturer_name
				FROM products p
				JOIN manufacturers m ON m.id = p.manufacturer_id
				WHERE p.published = 1 AND p.sport_id = ? AND p.id <> ?
				  AND EXISTS (SELECT 1 FROM cards c WHERE c.product_id = p.id)
				ORDER BY CASE WHEN p.manufacturer_id = ? THEN 0 ELSE 1 END,
				  ABS(p.year - ?), p.year DESC, p.name, p.id
				LIMIT 6
			`).bind(product.sport_id, product.id, product.manufacturer_id, product.year).all();
			relatedProducts = (related.results || []).map((row) => ({
				...row, name: productDisplayName(row.name, row.year)
			}));
		} catch (err) {
			// Recommendations are optional: never break a checklist if the lookup fails.
			console.warn('Related checklists lookup failed', err?.message || err);
		}
	}

	const oddsFormatList = oddsFormats.results || [];
	const oddsFormatMap = new Map(oddsFormatList.map((format) => [Number(format.id), format]));

	const oddsEntryMap = new Map();

	for (const row of oddsRows.results || []) {
		const id = Number(row.id);

		if (!oddsEntryMap.has(id)) {
			oddsEntryMap.set(id, {
				id,
				checklist_id: row.checklist_id ? Number(row.checklist_id) : null,
				name: row.name,
				sort_order: Number(row.sort_order || 0),
				values: {}
			});
		}

		if (row.format_id) {
			const format = oddsFormatMap.get(Number(row.format_id));
			if (format) {
				oddsEntryMap.get(id).values[String(format.id)] = {
					text: row.odds_text,
					denominator: row.denominator == null ? null : Number(row.denominator)
				};
			}
		}
	}

	// Use exactly the same published profile snapshot as XML and directories.
	const eligibleProfiles = preview || tcg ? {players:[],teams:[]} : currentProfiles(await getProfileState(platform),fallbackProfiles);
	const eligiblePlayers = new Set(eligibleProfiles.players);
	const eligibleTeams = new Set(eligibleProfiles.teams);
	return {
        canExport: Boolean(locals.isAdmin || locals.user?.is_admin || locals.user?.is_breaker),
		preview,
		product,
		tcg: tcg ? (({source_key,...info})=>info)(tcg) : null,
		relatedProducts,
		formats: formats.results || [],
		oddsSource: oddsSource || null,
		oddsFormats: oddsFormatList,
		odds: [...oddsEntryMap.values()],
		checklists: (checklists.results || []).map((row) => ({
			...row,
			parallels: safeJson(row.parallels_json),
			notes: safeJson(row.notes_json)
		})),
		cards: (cards.results || []).map((card) => ({
			...card,
			...(tcg ? { tcg_types: safeJson(card.tcg_types_json), tcg_finishes: safeJson(card.tcg_finishes_json) } : {}),
			profileSubjectLink: !preview && eligiblePlayers.has(Number(card.subject_id)),
			profileTeamLink: !preview && eligibleTeams.has(Number(card.affiliation_id))
		})),
		initialQuery: url.searchParams.get('q') || ''
	};
}

function safeJson(value) {
	if (!value) return [];
	try {
		return JSON.parse(value);
	} catch {
		return [];
	}
}


