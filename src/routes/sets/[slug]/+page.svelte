<script>
  import { onMount } from 'svelte'; // SETBOUND_SEO_RECOVERY_V1
  import { afterNavigate } from '$app/navigation';
  import { readSetFilter } from '$lib/set-filter-url.js'; // SETBOUND_FILTER_URL_CONSOLIDATION_V2
	import { getOwned, setOwned } from '$lib/client/collection.js';
  import BreakerNameExport from '$lib/components/BreakerNameExport.svelte';
  import PokemonArtwork from '$lib/components/PokemonArtwork.svelte';
  import { catalogGroup, catalogGroupInfo } from '$lib/catalog-groups.js';
  import { languageLabel } from '$lib/tcg-catalog.js';
  import { cardImage, logoImage } from '$lib/pokemon-art.js';

	let { data } = $props();
	const isTcg = $derived(Boolean(data.tcg));
  const isPokemon = $derived(data.product.sport_slug==='pokemon');
  const group = $derived(catalogGroupInfo(catalogGroup(data.product.sport_slug)));
  const language = $derived(languageLabel(data.tcg?.language));
  const hasCardArtwork = $derived(isTcg && data.cards.some(card=>Boolean(card.tcg_image)));
  const setLogo = $derived(isTcg ? logoImage(data.tcg.logo_url) : null);
  let viewMode=$state('list');
  let previewId=$state(null);
  let previewDialog=$state();
  const previewCard=$derived(data.cards.find(card=>card.id===previewId));
  function openCard(card) {
    if(!card.tcg_image || !previewDialog)return;
    previewId=card.id;
    if(!previewDialog.open)previewDialog.showModal();
  }
  function closeCard() {
    previewDialog?.close();
    previewId=null;
  }
  function shiftCard(direction) {
    let index=previewIndex+direction;
    while(index>=0&&index<visible.length) {
      if(visible[index].tcg_image){previewId=visible[index].id;return;}
      index+=direction;
    }
  }
	let tcgRarity = $state('All rarities');
	let tcgFinish = $state('All finishes');
	const tcgRarities = $derived(['All rarities', ...[...new Set(data.cards.map(card => card.tcg_rarity || 'Unknown'))].sort()]);
	const tcgFinishes = $derived(['All finishes', ...[...new Set(data.cards.flatMap(card => card.tcg_finishes || []))].sort(), 'Not verified']);
	const tcgStats = $derived.by(() => ({
		reverse: data.cards.filter(card => card.tcg_finishes?.includes('Reverse holo')).length,
		holo: data.cards.filter(card => card.tcg_finishes?.includes('Holo')).length,
		secret: data.tcg?.official_count>0 ? data.cards.filter(card => /^\d+$/.test(card.card_number) && Number(card.card_number) > Number(data.tcg?.official_count || 0)).length : 0
	}));
	function collectorNumber(card) {
		return isPokemon && isTcg && data.tcg?.official_count>0 && !/promo|trainer kit|energy|jumbo|sample/i.test(data.product.name) && /^\d+$/.test(card.card_number) ? card.card_number + '/' + data.tcg.official_count : card.card_number;
	}
	const websiteSchema = JSON.stringify({
	'@context': 'https://schema.org',
	'@type': 'WebSite',
	name: 'Setbound',
	url: 'https://setbound.app/',
	potentialAction: {
		'@type': 'SearchAction',
		target: 'https://setbound.app/search?q={search_term_string}',
		'query-input': 'required name=search_term_string'
	}
});
	// SEO-PASS:setbound
	const fullProductTitle = $derived(String(data.product.year) + ' ' + data.product.name);
	const seoTitle = $derived(fullProductTitle + ' Checklist, Cards & Set Details | Setbound');
	const seoDescription = $derived.by(() => {
		const fallback = isTcg ? 'Browse the ' + fullProductTitle + ' '+language+' trading card checklist with collector numbers, rarities and known finishes. Track your collection.' : 'Browse the complete ' + fullProductTitle + ' checklist with ' + data.cards.length.toLocaleString() + ' cards across ' + data.checklists.length + ' checklists. Search players, card numbers and affiliations and track your collection.';
		const source = String(data.product.product_notes || fallback).replace(/\s+/g, ' ').trim();
		return source.length > 158 ? source.slice(0, 155).trimEnd() + '…' : source;
	});
	// SETBOUND_RELATED_CHECKLISTS_V2: counts describe the actual checklist rows loaded, not unique printed cards.
	const checklistStats = $derived.by(() => {
		const ids = new Set();
		let rookies = 0, autographs = 0, memorabilia = 0, numbered = 0;
		for (const card of data.cards) {
			if (card.subject_id != null) ids.add(card.subject_id);
			if (card.rookie) rookies++;
			if (card.autograph) autographs++;
			if (card.memorabilia) memorabilia++;
			if (card.serial_number) numbered++;
		}
		return { subjects: ids.size, rookies, autographs, memorabilia, numbered };
	});
	const canonicalUrl = $derived('https://setbound.app/sets/' + data.product.slug);
	const socialImage = $derived(data.product.image_key ? 'https://setbound.app/media/set/' + data.product.slug : setLogo);

	let active = $state('All');
  let parallelSection = $state('all');
  const parallelSections = $derived(data.checklists.filter(c => c.parallels?.length));
  const visibleParallelSections = $derived(parallelSection === 'all' ? parallelSections : parallelSections.filter(c => String(c.id) === parallelSection));
  const parallelCount = $derived(visibleParallelSections.reduce((sum, c) => sum + c.parallels.length, 0));
	let query = $state(data.initialQuery || '');
  // Apply the URL filter on initial load and client-side navigation, including a cleared fragment.
  afterNavigate(({ to, from }) => {
    if (to?.url) query = readSetFilter(to.url);
    if (from?.url.pathname !== to?.url.pathname) {
      closeCard();
      viewMode='list';
      active = 'All';
      team = 'All teams';
      statusFilter = 'All cards';
      tcgRarity = 'All rarities';
      tcgFinish = 'All finishes';
      statuses = new Map(data.cards.filter(c => c.collection_status).map(c => [String(c.id), c.collection_status]));
    }
  });
  onMount(() => {
    const syncHash = () => { query = readSetFilter(new URL(window.location.href)); };
    syncHash();
    window.addEventListener('hashchange', syncHash);
    return () => window.removeEventListener('hashchange', syncHash);
  });
	let team = $state('All teams');
	let statusFilter = $state('All cards');
	let checklistBrowserOpen = $state(false);
	let checklistQuery = $state('');
	let scrollY = $state(0);
	let oddsBrowserOpen = $state(false);
	let oddsQuery = $state('');
	let oddsFormat = $state('All formats');
	let guestOwned = $state(new Set());
	let statuses = $state(new Map(data.cards.filter((c) => c.collection_status).map((c) => [String(c.id), c.collection_status])));
	let saving = $state(new Set());

	$effect(() => {
		if (!data.preview && !data.user) guestOwned = getOwned();
	});

	const teams = $derived([
		'All teams',
		...[...new Set(data.cards.map((card) => card.franchise_name || card.affiliation_name))].sort((a, b) => a.localeCompare(b))
	]);

	const activeChecklist = $derived(active === 'All' ? null : data.checklists.find((checklist) => checklist.name === active));
	const filteredChecklists = $derived(data.checklists.filter((checklist) => !checklistQuery || checklist.name.toLowerCase().includes(checklistQuery.toLowerCase())));

	function cardStatus(card) {
		if (data.preview) return null;
		if (data.user) return statuses.get(String(card.id)) || null;
		return guestOwned.has(String(card.id)) ? 'owned' : null;
	}

	const visible = $derived(data.cards.filter((card) => {
		const status = cardStatus(card);
		return (
			(active === 'All' || card.checklist_name === active) &&
			(isTcg ? ((tcgRarity === 'All rarities' || (card.tcg_rarity || 'Unknown') === tcgRarity) &&
				(tcgFinish === 'All finishes' || (tcgFinish === 'Not verified' ? !card.tcg_finishes?.length : card.tcg_finishes?.includes(tcgFinish)))) : (team === 'All teams' || (card.franchise_name || card.affiliation_name) === team)) &&
			(statusFilter === 'All cards' ||
				(statusFilter === 'Owned' && status === 'owned') ||
				(statusFilter === 'Wanted' && status === 'wanted') ||
				(statusFilter === 'Missing' && status !== 'owned')) &&
			(!query || `${collectorNumber(card)} ${card.card_number} ${card.subject_name} ${isTcg ? [card.tcg_rarity || '', card.tcg_print_label || '', ...(card.tcg_types || []), ...(card.tcg_finishes || [])].join(' ') : (card.affiliation_name + ' ' + (card.franchise_name || ''))} ${card.checklist_name}`.toLowerCase().includes(query.toLowerCase()))
		);
	}));

  const previewIndex=$derived(visible.findIndex(card=>card.id===previewId));
  const canPrevious=$derived(previewIndex>0 && visible.slice(0,previewIndex).some(card=>card.tcg_image));
  const canNext=$derived(previewIndex>=0 && visible.slice(previewIndex+1).some(card=>card.tcg_image));

	const visibleGroups = $derived.by(() => {
		const map = new Map();
		for (const card of visible) {
			if (!map.has(card.checklist_name)) map.set(card.checklist_name, []);
			map.get(card.checklist_name).push(card);
		}
		const order = new Map(data.checklists.map((checklist, index) => [checklist.name, index]));
		return [...map.entries()]
			.sort(([a], [b]) => (order.get(a) ?? 9999) - (order.get(b) ?? 9999))
			.map(([name, cards]) => ({
				name,
				cards,
				checklist: data.checklists.find((checklist) => checklist.name === name)
			}));
	});

	const ownedCount = $derived(data.cards.filter((card) => cardStatus(card) === 'owned').length);
	const wantedCount = $derived(data.cards.filter((card) => cardStatus(card) === 'wanted').length);
	const percentComplete = $derived(data.cards.length ? Math.round(ownedCount / data.cards.length * 100) : 0);

	const filteredOdds = $derived(
		data.odds.filter((row) => {
			const queryMatch = !oddsQuery || row.name.toLowerCase().includes(oddsQuery.toLowerCase());

			if (!queryMatch) return false;
			if (oddsFormat === 'All formats') return true;

			const format = data.oddsFormats.find((item) => item.name === oddsFormat);
			if (!format) return true;

			return Boolean(row.values[String(format.id)]);
		})
	);

	function chooseChecklist(name) {
		active = name;
		checklistBrowserOpen = false;
		checklistQuery = '';
	}

	async function setStatus(cardId, nextStatus) {
		if (data.preview) return;
		const key = String(cardId);

		if (!data.user) {
			if (nextStatus === 'wanted') {
				location.href = `/auth/register?next=${encodeURIComponent(location.pathname)}`;
				return;
			}
			const next = new Set(guestOwned);
			nextStatus === 'owned' ? next.add(key) : next.delete(key);
			guestOwned = next;
			setOwned(next);
			return;
		}

		const previous = statuses.get(key) || null;
		const nextMap = new Map(statuses);
		nextStatus ? nextMap.set(key, nextStatus) : nextMap.delete(key);
		statuses = nextMap;

		const busy = new Set(saving);
		busy.add(key);
		saving = busy;

		try {
			const response = await fetch(`/api/collection/${cardId}`, {
				method: 'PUT',
				headers: { 'content-type': 'application/json' },
				body: JSON.stringify({ status: nextStatus })
			});
			if (!response.ok) throw new Error('Save failed');
		} catch {
			const rollback = new Map(statuses);
			previous ? rollback.set(key, previous) : rollback.delete(key);
			statuses = rollback;
		} finally {
			const done = new Set(saving);
			done.delete(key);
			saving = done;
		}
	}
</script>

<svelte:head>
	<title>{data.preview ? 'Draft preview | ' + seoTitle : seoTitle}</title>
	<meta name="description" content={seoDescription} />
	<meta name="robots" content={data.preview ? "noindex,nofollow,noarchive" : (data.cards.length ? "index,follow" : "noindex,follow")} />
	{#if !data.preview}<link rel="canonical" href={canonicalUrl} />{/if}
	<meta property="og:type" content="website" />
	<meta property="og:site_name" content="Setbound" />
	<meta property="og:title" content={seoTitle} />
	<meta property="og:description" content={seoDescription} />
	<meta property="og:url" content={canonicalUrl} />
	{#if socialImage}<meta property="og:image" content={socialImage} />{/if}
	<meta name="twitter:card" content={socialImage ? 'summary_large_image' : 'summary'} />
	{#if !data.preview}{@html `<script type="application/ld+json">${websiteSchema}</script>`}{/if}
</svelte:head>
<svelte:window bind:scrollY />

<section class="shell page">
	{#if data.preview}
		<div class="draft-preview-banner" role="status"><strong>DRAFT PREVIEW · ADMIN ONLY</strong><span>This set is not publicly visible. Collection controls are disabled.</span><a href="/admin/sets">← Back to Manage Sets</a></div>
	{/if}
	<div class="crumb"><a href="/sets">Sets</a><span>/</span><a href={'/sets/'+group.slug}>{group.name}</a><span>/</span><a href={'/sets/sport/'+data.product.sport_slug}>{data.product.sport_name}</a><span>/</span>{data.product.year} {data.product.name}</div>

	<section class="hero">
		<div class="hero-copy">
			<div class="eyebrow">{#if isTcg}{data.product.sport_name} TCG · {data.tcg.series} · {language}{:else}{data.product.manufacturer_name} · {data.product.sport_name}{/if}</div>
			<h1>{data.product.year} {data.product.name}</h1>

			<div class="meta-line">
				<span><strong>{data.cards.length.toLocaleString()}</strong> {isTcg ? 'listed cards' : 'cards'}</span>
				{#if isTcg}{#if data.tcg.official_count>0}<span><strong>{data.tcg.official_count}</strong> source set size</span>{/if}{:else}<span><strong>{data.checklists.length}</strong> checklists</span>{/if}
				{#if data.product.release_date}
					<span>Released <strong>{new Date(`${data.product.release_date}T00:00:00`).toLocaleDateString()}</strong></span>
				{/if}
			</div>

			{#if data.product.product_notes}
				<p class="summary">{data.product.product_notes}</p>
			{/if}
		</div>

		<aside class="hero-side">
			{#if data.product.image_key}
				<div class="artwork">
					{#if isTcg}
            <PokemonArtwork src={data.preview?'/api/admin/products/artwork/'+data.product.slug:'/media/set/'+data.product.slug} fallbackSrc={setLogo} alt={fullProductTitle} label={data.product.name} lazy={false}/>
          {:else}<img src={`/media/set/${data.product.slug}`} alt={`${data.product.year} ${data.product.name}`} />{/if}
				</div>
			{:else if setLogo}
        <div class="artwork tcg-logo"><PokemonArtwork src={setLogo} alt={fullProductTitle+' logo'} label={data.product.name} kind="logo" lazy={false} /></div>
			{/if}

			{#if isTcg && !data.product.image_key && !setLogo}
				<div class="tcg-set-metadata"><span>{data.tcg.series} · {language}</span><strong>{data.cards.length.toLocaleString()} cards</strong><small>Numbered checklist with known foil variants</small></div>
			{/if}
			<div class="collection-progress">
				<div class="progress-head">
					<div>
						<strong>{ownedCount} / {data.cards.length}</strong>
						<span>{isTcg ? 'distinct cards in your collection' : 'in your collection'}</span>
					</div>
					<b>{percentComplete}%</b>
				</div>

				<div class="progress-bar"><i style={`width:${percentComplete}%`}></i></div>

				<div class="progress-foot">
					<span>{wantedCount} wanted</span>
					{#if !data.user}<a href="/auth/register">Sync your collection →</a>{/if}
				</div>
			</div>
		</aside>
	</section>

  {#if isTcg && data.product.sport_slug==='magic-the-gathering'}
  <p class="tcg-rights">Setbound is unofficial fan content and is not approved or endorsed by Wizards of the Coast. Portions of the materials are property of Wizards of the Coast. © Wizards of the Coast LLC.</p>
  {:else if isTcg && data.product.sport_slug==='lorcana'}
  <p class="tcg-rights">© Disney. Unofficial collector checklist; not endorsed by Disney or Ravensburger.</p>
  {:else if isTcg && data.product.sport_slug==='one-piece'}
  <p class="tcg-rights">One Piece card artwork and trademarks belong to their respective owners. Setbound is an unofficial collector resource.</p>
  {/if}
	{#if isTcg && data.cards.length}
		<section class="seo-checklist-overview" aria-labelledby="tcg-overview-title">
			<h2 id="tcg-overview-title">Checklist at a glance</h2>
			<dl>
				{#if data.tcg.official_count>0}<div><dt>Source set size</dt><dd>{data.tcg.official_count.toLocaleString()}</dd></div>{/if}
				<div><dt>Listed cards</dt><dd>{data.cards.length.toLocaleString()}</dd></div>
				{#if isPokemon && data.tcg.official_count>0}<div><dt>Numbered beyond set size</dt><dd>{tcgStats.secret.toLocaleString()}</dd></div>{/if}
				{#if isPokemon}<div><dt>Known reverse holo cards</dt><dd>{tcgStats.reverse.toLocaleString()}</dd></div>
                <div><dt>Known holo cards</dt><dd>{tcgStats.holo.toLocaleString()}</dd></div>{:else}<div><dt>Cards with verified finishes</dt><dd>{data.cards.filter(card=>card.tcg_finishes?.length).length.toLocaleString()}</dd></div>{/if}
			</dl>
			<p>Track each {isPokemon ? 'listed card' : 'listed printing'}. Known finishes are shown for reference; finish-by-finish collection tracking and complete master set verification are not included yet.</p>
			{#if data.cards.length !== data.tcg.source_total}<small>Source listing count differs from the displayed checklist. This checklist may be incomplete.</small>{/if}
		</section>
	{:else if !data.preview && data.cards.length}
		<section class="seo-checklist-overview" aria-labelledby="checklist-overview-title">
			<h2 id="checklist-overview-title">Checklist at a glance</h2>
			<p>Explore the {fullProductTitle} checklist, including {data.cards.length.toLocaleString()} listed card entries across {data.checklists.length.toLocaleString()} checklist sections. Use the filters below to find specific subjects, card numbers and affiliations.</p>
			<dl>
				<div><dt>Subjects</dt><dd>{checklistStats.subjects.toLocaleString()}</dd></div>
				{#if checklistStats.rookies}<div><dt>Rookie entries</dt><dd>{checklistStats.rookies.toLocaleString()}</dd></div>{/if}
				{#if checklistStats.autographs}<div><dt>Autograph entries</dt><dd>{checklistStats.autographs.toLocaleString()}</dd></div>{/if}
				{#if checklistStats.memorabilia}<div><dt>Memorabilia entries</dt><dd>{checklistStats.memorabilia.toLocaleString()}</dd></div>{/if}
				{#if checklistStats.numbered}<div><dt>Numbered entries</dt><dd>{checklistStats.numbered.toLocaleString()}</dd></div>{/if}
			</dl>
			{#if data.cards.length >= 10000}<small>Counts reflect the entries loaded on this page.</small>{/if}
		</section>
	{/if}

	<div class="checklist-feedback">
		<span>Problems with this checklist? Let us know!</span>
		<a href={`mailto:hello.setbound@gmail.com?subject=${encodeURIComponent('Checklist correction: ' + data.product.year + ' ' + data.product.name + ' (' + data.product.slug + ')')}`}>hello.setbound@gmail.com ↗</a>
	</div>

	{#if data.formats.length}
		<section class="facts">
			{#each data.formats as format}
				<div class="fact">
					<span>{format.label}</span>
					<strong>{format.details}</strong>
				</div>
			{/each}
		</section>
	{/if}

  {#if data.checklists.some(c=>c.parallels?.length)}
    <details class="parallel-guide parallel-guide-refined">
      <summary>
        <span class="parallel-guide-title"><strong>Parallels & variations</strong><small>Serial numbering and release exclusives</small></span>
        <span class="parallel-guide-toggle">View parallels <span aria-hidden="true">⌄</span></span>
      </summary>
      <div class="parallel-ref-panel">
        <div class="parallel-ref-toolbar">
          <div class="parallel-ref-context"><span class="parallel-ref-eyebrow">CHECKLIST SECTION</span><strong>{parallelSection === 'all' ? 'All checklists' : (visibleParallelSections[0]?.name || 'Choose a checklist')}</strong></div>
          <div class="parallel-ref-select-wrap">
            <label for="parallel-set-choice" class="sr-only">Choose checklist section</label>
            <select id="parallel-set-choice" bind:value={parallelSection} aria-label="Choose checklist section">
              <option value="all">All checklists ({parallelCount})</option>
              {#each parallelSections as c (c.id)}
                <option value={String(c.id)}>{c.name} ({c.parallels.length})</option>
              {/each}
            </select>
          </div>
        </div>
        {#if visibleParallelSections.length}
          <div class="parallel-ref-heading"><span>PRINT RUN</span><span>PARALLEL</span><span class="parallel-ref-total">{parallelCount} total</span></div>
          <div class="parallel-ref-scroll">
            <div class="parallel-ref-rows">
              {#each visibleParallelSections as section (section.id)}
                {#if parallelSection === 'all'}
                  <div class="parallel-all-group"><strong>{section.name}</strong><small>{section.parallels.length} parallels</small></div>
                {/if}
                {#each section.parallels as item,i (i)}
                  <div class="parallel-ref-row">
                    <strong class="parallel-ref-run">{typeof item==='string'?'—':((item.number||item.serial_number||item.print_run||'Unnumbered')==='Unnumbered'?'—':(item.number||item.serial_number||item.print_run))}</strong>
                    <span class="parallel-ref-name">{typeof item==='string'?item:(item.name||item.label||'Parallel')}{#if typeof item==='object'&&item.availability}<small class="parallel-ref-exclusive">{item.availability}</small>{/if}</span>
                  </div>
                {/each}
              {/each}
            </div>
          </div>
        {/if}
      </div>
    </details>
  {/if}
	{#if data.canExport && !data.preview && !isTcg}
    <BreakerNameExport slugs={[data.product.slug]} />
  {/if}
  <section class="browser">
		<div class="browser-headline">
			<div>
				<div class="eyebrow">Checklist</div>
				<h2>{active === 'All' ? 'Browse the set' : active}</h2>
			</div>

			<div class="browser-meta">
				<span>{active === 'All' ? `${data.checklists.length} sections` : `${activeChecklist?.card_count || 0} cards`}</span>
				{#if data.odds.length}
					<button class="odds-button" onclick={() => oddsBrowserOpen = true}>
						Odds <b>{data.odds.length}</b>
					</button>
				{/if}
				<button class="browse-checklists" onclick={() => checklistBrowserOpen = true}>Browse checklists <b>⌘</b></button>
			</div>
		</div>

		<div class="filters" class:tcg-filters={isTcg}>
			<label><span>Search</span><input class="input" bind:value={query} placeholder={isTcg ? 'Card name, number, type…' : 'Player, card number, team, checklist…'} /></label>
			{#if isTcg}
				<label><span>Rarity</span><select class="input" bind:value={tcgRarity}>{#each tcgRarities as option}<option>{option}</option>{/each}</select></label>
				<label><span>Finish</span><select class="input" bind:value={tcgFinish}>{#each tcgFinishes as option}<option>{option}</option>{/each}</select></label>
			{:else}
				<label><span>Team / affiliation</span><select class="input" bind:value={team}>{#each teams as option}<option>{option}</option>{/each}</select></label>
			{/if}
			<label><span>Collection</span><select class="input" bind:value={statusFilter}><option>All cards</option><option>Owned</option><option>Wanted</option><option>Missing</option></select></label>
		</div>
	</section>

	{#if oddsBrowserOpen}
		<div class="browser-scrim" onclick={(event) => { if (event.target === event.currentTarget) oddsBrowserOpen = false; }}>
			<aside class="odds-browser">
				<div class="browser-panel-head">
					<div>
						<div class="eyebrow">Official odds</div>
						<h2>Pack odds</h2>
					</div>
					<button onclick={() => oddsBrowserOpen = false}>×</button>
				</div>

				<div class="odds-controls">
					<input class="input" bind:value={oddsQuery} placeholder="Search parallels, inserts, autographs…" />
					<select class="input" bind:value={oddsFormat}>
						<option>All formats</option>
						{#each data.oddsFormats as format}<option>{format.name}</option>{/each}
					</select>
				</div>

				<div class="odds-table-wrap">
					<table class="odds-table">
						<thead>
							<tr>
								<th>Card / parallel</th>
								{#each data.oddsFormats as format}<th>{format.name}</th>{/each}
							</tr>
						</thead>
						<tbody>
							{#each filteredOdds as row}
								<tr>
									<td><strong>{row.name}</strong></td>
									{#each data.oddsFormats as format}
										{@const value = row.values[String(format.id)]}
										<td class:unavailable={!value || value.text === '-'}>{value?.text || '—'}</td>
									{/each}
								</tr>
							{/each}
						</tbody>
					</table>
				</div>

				{#if data.oddsSource}
					<div class="odds-source-note">
						{#if data.oddsSource.disclaimer}<p>{data.oddsSource.disclaimer}</p>{/if}
						<div>
							<span>{data.oddsSource.original_filename || 'Official odds sheet'}</span>
							{#if data.oddsSource.source_url}
								<a href={data.oddsSource.source_url} target="_blank" rel="noreferrer">Official source ↗</a>
							{/if}
						</div>
					</div>
				{/if}
			</aside>
		</div>
	{/if}

	{#if checklistBrowserOpen}
		<div class="browser-scrim" onclick={(event) => { if (event.target === event.currentTarget) checklistBrowserOpen = false; }}>
			<aside class="checklist-browser">
				<div class="browser-panel-head">
					<div><div class="eyebrow">Browse product</div><h2>Choose a checklist</h2></div>
					<button onclick={() => checklistBrowserOpen = false}>×</button>
				</div>

				<input class="input" bind:value={checklistQuery} placeholder="Search checklist names…" autofocus />

				<div class="browser-list">
					<button class:active={active === 'All'} onclick={() => chooseChecklist('All')}><span>All checklists</span><span>{data.cards.length}</span></button>
					{#each filteredChecklists as checklist}
						<button class:active={active === checklist.name} onclick={() => chooseChecklist(checklist.name)}><span>{checklist.name}</span><span>{checklist.card_count}</span></button>
					{/each}
				</div>
			</aside>
		</div>
	{/if}

  {#if hasCardArtwork}
    <div class="view-toolbar">
      <span>{visible.length.toLocaleString()} matching cards</span>
      <div class="view-switch" role="group" aria-label="Checklist view">
        <button type="button" class:chosen={viewMode==='list'} aria-pressed={viewMode==='list'} onclick={()=>viewMode='list'}>List</button>
        <button type="button" class:chosen={viewMode==='gallery'} aria-pressed={viewMode==='gallery'} onclick={()=>viewMode='gallery'}>Gallery</button>
      </div>
    </div>
  {/if}
  {#if hasCardArtwork && viewMode==='gallery'}
    <div class="tcg-gallery">
      {#each visibleGroups as group (group.name)}
        <section class="gallery-section">
          {#if active==='All'}<div class="gallery-heading"><h3>{group.name} <small>{group.cards.length}</small></h3><button type="button" onclick={()=>chooseChecklist(group.name)}>View section →</button></div>{/if}
          <div class="gallery-grid">
            {#each group.cards as card (card.id)}
              {@const status=cardStatus(card)}
              <article class="gallery-card" class:owned={status==='owned'} class:wanted={status==='wanted'}>
                {#if card.tcg_image}
                  <button class="gallery-picture" type="button" aria-label={'Enlarge '+card.subject_name+' '+collectorNumber(card)} onclick={()=>openCard(card)}>
                    <PokemonArtwork src={cardImage(card.tcg_image)} alt={card.subject_name+' #'+collectorNumber(card)} />
                  </button>
                {:else}<div class="gallery-picture"><PokemonArtwork label="Image unavailable"/></div>{/if}
                <div class="gallery-info">
                  <div class="gallery-number">#{collectorNumber(card)}</div>
                  <strong>{card.subject_name}</strong>
                  <small>{card.tcg_rarity||'Unknown rarity'}{#if card.tcg_print_label} · {card.tcg_print_label}{/if}</small>
                </div>
                <div class="gallery-actions">
                  <button type="button" class="have-action" class:selected={status==='owned'} aria-pressed={status==='owned'} disabled={data.preview||saving.has(String(card.id))} onclick={()=>setStatus(card.id,status==='owned'?null:'owned')}>{status==='owned'?'✓ Have':'Have'}</button>
                  <button type="button" class="want-action" class:selected={status==='wanted'} aria-pressed={status==='wanted'} disabled={data.preview||saving.has(String(card.id))} onclick={()=>setStatus(card.id,status==='wanted'?null:'wanted')}>{status==='wanted'?'★ Want':'Want'}</button>
                </div>
              </article>
            {/each}
          </div>
        </section>
      {:else}<p class="gallery-empty">No matching cards. Try a different filter.</p>{/each}
    </div>
  {:else}
	<div class="table-wrap">
		<table>
			<thead><tr><th class="action-col">Have</th><th class="action-col">Want</th><th>#</th><th>{isTcg ? 'Card' : 'Subject'}</th><th>{isTcg ? 'Rarity' : 'Affiliation'}</th><th>{isTcg ? 'Known finishes' : 'Tags'}</th></tr></thead>

			{#each visibleGroups as group}
				<tbody>
					{#if active === 'All'}
						<tr class="group-heading"><td colspan="6"><button onclick={() => chooseChecklist(group.name)}><span><strong>{group.name}</strong><small>{group.cards.length} matching · {group.checklist?.card_count || 0} total</small></span><span>View checklist →</span></button></td></tr>
					{/if}

					{#each group.cards as card}
						{@const status = cardStatus(card)}
						<tr class:saving={saving.has(String(card.id))}>
							<td class="action-col"><button class="track have" class:active={status === 'owned'} disabled={data.preview || saving.has(String(card.id))} onclick={() => setStatus(card.id, status === 'owned' ? null : 'owned')} aria-label="Toggle owned">{status === 'owned' ? '✓' : ''}</button></td>
							<td class="action-col"><button class="track want" class:active={status === 'wanted'} disabled={data.preview || saving.has(String(card.id))} onclick={() => setStatus(card.id, status === 'wanted' ? null : 'wanted')} aria-label="Toggle wanted">{status === 'wanted' ? '★' : ''}</button></td>
							<td class="number">{collectorNumber(card)}</td>
							<td><div class:tcg-list-cell={hasCardArtwork}>{#if hasCardArtwork && card.tcg_image}<button class="list-image" type="button" aria-label={'Enlarge '+card.subject_name+' '+collectorNumber(card)} onclick={()=>openCard(card)}><PokemonArtwork src={cardImage(card.tcg_image)} alt={card.subject_name+' #'+collectorNumber(card)}/></button>{:else if hasCardArtwork}<div class="list-image"><PokemonArtwork label="No image"/></div>{/if}<div><strong>{#if card.profileSubjectLink}<a class="profile-link" href={`/subjects/${card.subject_id}`}>{card.subject_name}</a>{:else}{card.subject_name}{/if}</strong>{#if isTcg && card.tcg_types?.length}<small class="tcg-types">{card.tcg_types.join(' · ')}</small>{/if}{#if card.tcg_print_label}<small class="tcg-types">{card.tcg_print_label}</small>{/if}</div></div></td>
							{#if isTcg}
								<td>{card.tcg_rarity || 'Unknown'}</td>
								<td><div class="tags tcg-tags">{#each card.tcg_finishes || [] as finish}<span class:foil={finish === 'Reverse holo' || finish === 'Holo' || finish === 'Foil' || finish === 'Etched foil'}>{finish}</span>{:else}<small class="muted">Not verified</small>{/each}</div></td>
							{:else}
							<td class:muted={card.affiliation_name === 'NIL'}>{#if card.profileTeamLink && card.affiliation_name !== 'NIL'}<a class="profile-link" href={`/teams/${card.affiliation_id}`}>{card.affiliation_name}</a>{:else}{card.affiliation_name}{/if}</td>
							<td><div class="tags">{#if card.rookie}<span>RC</span>{/if}{#if card.autograph}<span>AU</span>{/if}{#if card.memorabilia}<span>MEM</span>{/if}{#if card.serial_number}<span>/{card.serial_number}</span>{/if}</div></td>
							{/if}
						</tr>
					{/each}
				</tbody>
			{/each}
      {#if isTcg && !visible.length}<tbody><tr><td colspan="6">No matching cards. Try a different filter.</td></tr></tbody>{/if}
		</table>
	</div>
  {/if}

  {#if isTcg}
    <dialog class="card-preview" bind:this={previewDialog} onclose={()=>previewId=null} aria-label="Card image preview"
      onkeydown={(event)=>{if(event.key==='ArrowLeft'){event.preventDefault();shiftCard(-1);}else if(event.key==='ArrowRight'){event.preventDefault();shiftCard(1);}}}>
      {#if previewCard}
        {@const status=cardStatus(previewCard)}
        <div class="preview-top"><span>Card preview</span><button type="button" class="close-preview" onclick={closeCard} aria-label="Close card preview">×</button></div>
        <div class="preview-content">
          <div class="preview-image"><PokemonArtwork src={cardImage(previewCard.tcg_image,true)} fallbackSrc={cardImage(previewCard.tcg_image)} alt={previewCard.subject_name+' #'+collectorNumber(previewCard)} lazy={false}/></div>
          <div class="preview-info">
            <span class="gallery-number">#{collectorNumber(previewCard)} · {previewCard.tcg_category}{#if previewCard.tcg_print_label} · {previewCard.tcg_print_label}{/if}</span>
            <h2>{previewCard.subject_name}</h2>
            <p>{previewCard.tcg_rarity||'Unknown rarity'}{#if previewCard.tcg_types?.length} · {previewCard.tcg_types.join(' · ')}{/if}</p>
            <div class="tags tcg-tags">{#each previewCard.tcg_finishes||[] as finish}<span class:foil={finish==='Reverse holo'||finish==='Holo'||finish==='Foil'||finish==='Etched foil'}>{finish}</span>{:else}<small>Finishes not verified</small>{/each}</div>
            <div class="gallery-actions">
              <button type="button" class="have-action" class:selected={status==='owned'} aria-pressed={status==='owned'} disabled={data.preview||saving.has(String(previewCard.id))} onclick={()=>setStatus(previewCard.id,status==='owned'?null:'owned')}>{status==='owned'?'✓ Have':'Have'}</button>
              <button type="button" class="want-action" class:selected={status==='wanted'} aria-pressed={status==='wanted'} disabled={data.preview||saving.has(String(previewCard.id))} onclick={()=>setStatus(previewCard.id,status==='wanted'?null:'wanted')}>{status==='wanted'?'★ Want':'Want'}</button>
            </div>
            <small>Reference image. Card finish may differ.</small>
          </div>
        </div>
        <div class="preview-nav"><button type="button" disabled={!canPrevious} onclick={()=>shiftCard(-1)}>← Previous</button><span>{previewIndex>=0?previewIndex+1:'—'} / {visible.length}</span><button type="button" disabled={!canNext} onclick={()=>shiftCard(1)}>Next →</button></div>
      {/if}
    </dialog>
  {/if}

	{#if !data.preview && data.relatedProducts?.length}
		<section class="seo-related-checklists" aria-labelledby="related-checklists-title">
			<div class="seo-related-heading"><div><h2 id="related-checklists-title">Related checklists</h2><p>Explore more {data.product.sport_name} sets from nearby release years.</p></div><a href="/sets">Browse all sets →</a></div>
			<div class="seo-related-grid">
				{#each data.relatedProducts as related (related.slug)}
					<a href={`/sets/${related.slug}`}><span><small>{related.manufacturer_name}</small><strong>{related.year} {related.name}</strong></span><span aria-hidden="true">→</span></a>
				{/each}
			</div>
		</section>
	{/if}

	<div class="source">
		<div>
			<div class="eyebrow">Source</div>
			<strong>{data.product.original_filename || 'Official checklist'}</strong>
			{#if data.product.source_url}<a href={data.product.source_url} target="_blank" rel="noreferrer">Open source ↗</a>{/if}
		</div>
		<span>Imported {data.product.imported_at ? new Date(data.product.imported_at).toLocaleDateString() : '—'}</span>
	</div>
</section>

{#if scrollY > 520}
	<button class="back-to-top" onclick={() => window.scrollTo({ top: 0, behavior: 'smooth' })}>↑ <span>Back to top</span></button>
{/if}

<style>
  .tcg-logo{aspect-ratio:16/9;min-height:120px;background:var(--soft)}
  .view-toolbar{display:flex;justify-content:space-between;align-items:center;gap:1rem;padding:.9rem 0;color:var(--muted);font-size:.8rem}
  .view-switch{display:flex;border:1px solid var(--line);padding:3px;border-radius:.55rem;background:#fff}
  .view-switch button{padding:.5rem 1rem;background:transparent;border:0;border-radius:.35rem;color:var(--muted);font:inherit;font-weight:750;cursor:pointer}
  .view-switch .chosen{background:var(--ink);color:#fff}
  .tcg-list-cell{display:flex;align-items:center;gap:.65rem}
  .list-image{width:44px;flex:0 0 44px;aspect-ratio:245/337;overflow:hidden;background:var(--soft);border:0;padding:0;border-radius:.3rem}
  button.list-image{cursor:zoom-in}
  .tcg-gallery{display:grid;gap:1.6rem;padding-bottom:1rem}
  .gallery-heading{display:flex;justify-content:space-between;align-items:center;gap:.5rem;margin:0 0 .65rem}
  .gallery-heading h3{font-size:1.05rem;margin:0}.gallery-heading small{color:var(--muted);font-size:.75rem;font-weight:500}
  .gallery-heading button{color:var(--blue);background:none;border:0;font-size:.75rem;font-weight:700;cursor:pointer}
  .gallery-grid{display:grid;grid-template-columns:repeat(auto-fill,minmax(164px,1fr));gap:.9rem}
  .gallery-card{min-width:0;display:flex;flex-direction:column;border:1px solid var(--line);border-radius:.75rem;background:#fff;overflow:hidden;padding:.65rem;gap:.5rem}
  .gallery-card.owned{border-color:var(--blue)}.gallery-card.wanted{border-color:var(--orange)}
  .gallery-picture{width:100%;aspect-ratio:245/337;display:block;padding:0;border:0;border-radius:.45rem;overflow:hidden;background:var(--soft)}
  button.gallery-picture{cursor:zoom-in;transition:transform .18s ease}button.gallery-picture:hover{transform:translateY(-2px)}
  .gallery-info{display:grid;gap:.25rem;min-width:0;flex:1}.gallery-info strong{font-size:.86rem;line-height:1.3;overflow-wrap:anywhere}.gallery-info small,.gallery-number{font-size:.7rem;color:var(--muted)}
  .gallery-actions{display:flex;gap:.35rem;margin-top:.2rem}.gallery-actions button{flex:1;background:#fff;border:1px solid var(--line);border-radius:.4rem;padding:.48rem .22rem;cursor:pointer;font-size:.72rem;font-weight:750;color:var(--ink)}
  .gallery-actions .have-action.selected{background:var(--blue);border-color:var(--blue);color:white}.gallery-actions .want-action.selected{background:var(--orange);border-color:var(--orange);color:white}
  .gallery-actions button:disabled,.preview-nav button:disabled{opacity:.5;cursor:not-allowed}
  .gallery-empty{color:var(--muted);padding:1rem;text-align:center}
  .card-preview{border:1px solid var(--line);border-radius:1rem;background:#fff;color:var(--ink);padding:1.1rem;width:min(680px,calc(100vw - 2rem));max-height:calc(100dvh - 2rem);box-sizing:border-box;overflow:auto}
  .card-preview::backdrop{background:rgba(21,34,46,.72)}
  .preview-top,.preview-nav{display:flex;justify-content:space-between;align-items:center;gap:.7rem;color:var(--muted);font-size:.77rem}
  .close-preview{border:0;background:var(--soft);color:var(--ink);width:36px;height:36px;border-radius:50%;font-size:1.45rem;line-height:1;cursor:pointer}
  .preview-content{display:grid;grid-template-columns:minmax(0,1fr) minmax(0,.85fr);align-items:center;gap:1rem;padding:1rem 0}
  .preview-image{aspect-ratio:245/337;max-height:60dvh;border-radius:.7rem;overflow:hidden;background:var(--soft)}
  .preview-info{display:grid;gap:.7rem;min-width:0}.preview-info h2{font-size:clamp(1.3rem,3vw,2rem);line-height:1.1;margin:0;overflow-wrap:anywhere}.preview-info p{color:var(--muted);font-size:.8rem;margin:0}.preview-info>small{color:var(--muted);font-size:.7rem}
  .preview-nav{border-top:1px solid var(--line);padding-top:.8rem}.preview-nav button{border:1px solid var(--line);border-radius:.4rem;background:white;padding:.45rem .6rem;cursor:pointer;font:inherit;color:var(--ink)}
  @media(max-width:540px){.gallery-grid{grid-template-columns:repeat(2,minmax(0,1fr));gap:.55rem}.gallery-card{padding:.42rem}.gallery-actions button{font-size:.67rem}.preview-content{grid-template-columns:1fr}.preview-image{max-height:44dvh;width:min(100%,32dvh);margin:auto}.card-preview{padding:.75rem}.gallery-info strong{font-size:.8rem}}

  .tcg-set-metadata{background:var(--soft);border:1px solid var(--line);border-radius:.75rem;padding:1.25rem;display:grid;gap:.35rem}.tcg-set-metadata span,.tcg-set-metadata small{font-size:.75rem;color:var(--muted)}.tcg-set-metadata strong{font-family:var(--display);font-size:1.6rem;letter-spacing:-.04em}.tcg-types{display:block;font-size:.7rem;color:var(--muted);margin-top:.25rem}.tags.tcg-tags{flex-wrap:wrap}.tcg-tags .foil{background:#e7eef5;color:#3b5670}.filters.tcg-filters{grid-template-columns:minmax(180px,1fr) minmax(150px,220px) minmax(132px,190px) 160px}@media(max-width:1050px){.filters.tcg-filters{grid-template-columns:repeat(2,minmax(0,1fr))}}@media(max-width:600px){.filters.tcg-filters{grid-template-columns:1fr}}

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

  /* SETBOUND_PROFILE_LINKS_V2 */
  .profile-link{color:inherit;text-decoration:underline;text-decoration-color:var(--line-strong);text-underline-offset:3px}
  .profile-link:hover,.profile-link:focus-visible{color:var(--blue);text-decoration-color:currentColor}
	.draft-preview-banner{display:flex;flex-wrap:wrap;align-items:center;gap:.65rem 1.1rem;padding:.85rem 1rem;margin-bottom:1.3rem;border:1px solid #baaa87;border-radius:.7rem;background:#fff9ed;font-size:.76rem}.draft-preview-banner strong{color:#674a21}.draft-preview-banner span{color:#695d4d;flex:1}.draft-preview-banner a{font-weight:850;color:#674a21}.track:disabled{cursor:not-allowed;opacity:.5}
	.page{padding-top:2.65rem;padding-bottom:5rem}
	.crumb{display:flex;gap:.55rem;color:var(--muted);font-size:.78rem;font-weight:700}
	.crumb a{text-decoration:none}
	.hero{display:grid;grid-template-columns:minmax(0,1.6fr) minmax(270px,.55fr);gap:3rem;align-items:start;padding:2.1rem 0 1.6rem}
	.hero-copy{padding-top:.15rem}
	.hero-copy h1{font-size:clamp(2.7rem,5.5vw,5rem);letter-spacing:-.064em;line-height:.92;margin:.45rem 0 .8rem}
	.meta-line{display:flex;flex-wrap:wrap;gap:.45rem 1rem;color:var(--muted);font-size:.74rem}
	.meta-line span{position:relative}.meta-line span+span::before{content:'·';position:absolute;left:-.62rem;color:#b7b1b4}.meta-line strong{color:var(--ink);font-weight:850}
	.summary{max-width:780px;margin:1.1rem 0 0;color:#3f3a3c;font-size:.9rem;line-height:1.62;white-space:pre-wrap}
	.hero-side{display:grid;gap:.85rem;align-self:start}
	.artwork{aspect-ratio:16/8.5;border-radius:.85rem;overflow:hidden;background:#f3f1ef;border:1px solid var(--line)}
	.artwork img{width:100%;height:100%;object-fit:cover;display:block}
	.collection-progress{padding-top:.1rem}.progress-head{display:flex;justify-content:space-between;align-items:end;gap:1rem}.progress-head>div{display:grid;gap:.08rem}.progress-head strong{font-size:1.12rem;letter-spacing:-.02em}.progress-head span{color:var(--muted);font-size:.66rem}.progress-head b{font-size:.74rem}
	.progress-bar{height:5px;margin:.62rem 0 .4rem;background:#f0eeee;border-radius:999px;overflow:hidden}.progress-bar i{display:block;height:100%;background:var(--orange)}
	.progress-foot{display:flex;justify-content:space-between;gap:1rem;color:var(--muted);font-size:.66rem}.progress-foot a{color:var(--blue);font-weight:800;text-decoration:none}
	.facts{display:grid;grid-template-columns:repeat(auto-fit,minmax(220px,1fr));border-top:1px solid var(--line);border-bottom:1px solid var(--line)}
	.fact{padding:.9rem 1rem .95rem 0;min-width:0}.fact+.fact{border-left:1px solid var(--line);padding-left:1rem}
	.fact span{display:block;margin-bottom:.28rem;color:var(--blue);font-size:.58rem;font-weight:900;text-transform:uppercase;letter-spacing:.085em}
	.fact strong{display:block;white-space:pre-line;font-size:.73rem;line-height:1.5;font-weight:650}
	.browser{padding:1.85rem 0 0}.browser-headline{display:flex;justify-content:space-between;align-items:end;gap:1rem;margin-bottom:.85rem}
	.browser-headline h2{margin:.18rem 0 0;font-family:var(--display);font-size:2rem;font-weight:500;letter-spacing:-.04em}
	.browser-meta{display:flex;align-items:center;gap:.8rem}.browser-meta>span{color:var(--muted);font-size:.7rem}
	.filters{display:grid;grid-template-columns:1fr 260px 190px;gap:.7rem}.filters label{display:grid;gap:.35rem}.filters label>span{font-size:.63rem;font-weight:900;text-transform:uppercase;letter-spacing:.08em;color:var(--muted)}
	.browse-checklists{border:1px solid var(--line-strong);background:white;border-radius:999px;padding:.6rem .75rem;font:inherit;font-size:.71rem;font-weight:850;cursor:pointer}.browse-checklists b{background:var(--ink);color:white;border-radius:50%;padding:.25rem .4rem;margin-left:.4rem}
	.browser-scrim{position:fixed;inset:0;z-index:80;background:rgba(18,16,14,.35);display:flex;justify-content:flex-end}
	.checklist-browser{width:min(520px,92vw);height:100%;background:#fcfcfc;padding:1.3rem;overflow:auto}
	.browser-panel-head{display:flex;justify-content:space-between;align-items:flex-start;margin-bottom:1rem}.browser-panel-head h2{margin:.25rem 0}.browser-panel-head button{border:1px solid var(--line);background:white;border-radius:50%;width:2rem;height:2rem;cursor:pointer}
	.browser-list{margin-top:.7rem}.browser-list button{width:100%;display:flex;justify-content:space-between;border:0;border-bottom:1px solid var(--line);background:transparent;padding:.8rem .4rem;text-align:left;cursor:pointer}.browser-list button.active{background:rgba(64,121,140,.07)}
	.details{border:1px solid var(--line);border-radius:.9rem;padding:1rem 1.1rem;margin:1rem 0}.details h2{margin:.25rem 0}.parallel{display:grid;gap:.25rem;margin-top:1rem;border-left:2px solid var(--orange);padding-left:.8rem}.parallel span{font-size:.78rem;color:var(--muted)}
	.results-line{display:flex;justify-content:space-between;align-items:center;padding:1rem 0 .75rem;font-size:.74rem;color:var(--muted)}
	.table-wrap{border:1px solid var(--line);border-radius:.9rem;overflow:auto;background:#fff}table{width:100%;border-collapse:collapse;min-width:900px}th,td{padding:.75rem .8rem;border-bottom:1px solid var(--line);text-align:left;font-size:.8rem}th{font-size:.64rem;text-transform:uppercase;letter-spacing:.08em;color:var(--muted)}
	.action-col{width:54px;text-align:center}.track{width:24px;height:24px;border:1px solid #d3d1d1;border-radius:6px;background:white;cursor:pointer;font-weight:900}.track.have.active{background:var(--blue);border-color:var(--blue);color:white}.track.want.active{background:var(--orange);border-color:var(--orange);color:white}
	.number{font-weight:900}.muted{color:var(--muted)}.tags{display:flex;gap:.3rem}.tags span{background:#f3f2f1;border-radius:.35rem;padding:.2rem .35rem;font-size:.64rem;font-weight:850}.saving{opacity:.6}
	.group-heading td{padding:0}.group-heading button{width:100%;border:0;background:#f6f7f7;padding:.7rem .85rem;display:flex;justify-content:space-between;text-align:left;cursor:pointer}.group-heading button>span:first-child{display:flex;align-items:baseline;gap:.6rem}.group-heading small{color:var(--muted)}
	.source{display:flex;justify-content:space-between;align-items:end;gap:1rem;border-top:1px solid var(--line);margin-top:1.5rem;padding:1.2rem 0}.source strong,.source a{display:block}.source a{margin-top:.25rem;color:var(--blue);font-size:.72rem}.source>span{color:var(--muted);font-size:.72rem}
	.back-to-top{position:fixed;right:14px;bottom:14px;border:1px solid var(--line-strong);background:rgba(255,255,255,.94);border-radius:999px;padding:.55rem .75rem;font:inherit;font-size:.7rem;font-weight:850;cursor:pointer}

	.odds-button{
		border:1px solid var(--line-strong);
		background:white;
		border-radius:999px;
		padding:.6rem .75rem;
		font:inherit;
		font-size:.71rem;
		font-weight:850;
		cursor:pointer;
	}

	.odds-button b{
		margin-left:.35rem;
		color:var(--orange);
	}

	.odds-browser{
		width:min(860px,96vw);
		height:100%;
		background:#fcfcfc;
		padding:1.3rem;
		overflow:auto;
	}

	.odds-controls{
		display:grid;
		grid-template-columns:1fr 190px;
		gap:.6rem;
		margin-bottom:.8rem;
	}

	.odds-table-wrap,
	.checklist-odds-table{
		overflow:auto;
		border:1px solid var(--line);
		border-radius:.8rem;
		background:white;
	}

	.odds-table{
		min-width:720px;
	}

	.odds-table th,
	.checklist-odds-table th{
		white-space:nowrap;
	}

	.odds-table td:not(:first-child),
	.checklist-odds-table td:not(:first-child){
		white-space:nowrap;
	}

	.unavailable{
		color:#aaa;
	}

	.odds-source-note{
		margin-top:1rem;
		padding-top:.8rem;
		border-top:1px solid var(--line);
		color:var(--muted);
		font-size:.7rem;
		line-height:1.5;
	}

	.odds-source-note p{
		margin:0 0 .7rem;
	}

	.odds-source-note>div{
		display:flex;
		justify-content:space-between;
		gap:1rem;
	}

	.odds-source-note a{
		color:var(--blue);
		font-weight:800;
		text-decoration:none;
	}

	.checklist-odds{
		margin:1rem 0;
		padding:1rem 0;
		border-top:1px solid var(--line);
	}

	.checklist-odds-head{
		display:flex;
		justify-content:space-between;
		align-items:end;
		gap:1rem;
		margin-bottom:.75rem;
	}

	.checklist-odds-head h2{
		margin:.2rem 0 0;
		font-size:1.25rem;
	}

	.checklist-odds-head button{
		border:0;
		background:transparent;
		color:var(--blue);
		font:inherit;
		font-size:.7rem;
		font-weight:850;
		cursor:pointer;
	}

	.checklist-odds-table table{
		min-width:720px;
	}

	@media(max-width:1050px){.hero{grid-template-columns:1fr;gap:1.35rem}.hero-side{grid-template-columns:minmax(0,1fr) minmax(240px,.7fr);align-items:end}}
	@media(max-width:800px){.filters{grid-template-columns:1fr}.odds-controls{grid-template-columns:1fr}.browser-headline{align-items:flex-start;flex-direction:column}.hero-side{grid-template-columns:1fr}}
	@media(max-width:560px){.fact+.fact{border-left:0;padding-left:0}}

	.checklist-feedback{display:flex;flex-wrap:wrap;align-items:center;gap:.35rem .65rem;margin-top:1.8rem;padding:1rem 0;border-top:1px solid var(--line);color:var(--muted);font-size:.82rem}
	.checklist-feedback a{font-weight:800;color:var(--ink);text-decoration:underline;text-decoration-color:var(--orange);text-underline-offset:3px}
	.checklist-feedback a:hover{color:var(--orange)}
  .parallel-guide{margin:1.7rem 0;border-block:1px solid var(--line);padding:1rem 0}.parallel-guide>summary{display:flex;align-items:center;justify-content:space-between;gap:1rem;cursor:pointer;list-style:none}.parallel-guide>summary::-webkit-details-marker{display:none}.parallel-guide>summary strong{display:block;font-family:var(--display);font-size:1.25rem}.parallel-guide>summary small{display:block;color:var(--muted);font-size:.76rem;margin-top:.2rem}.parallel-guide>summary>span:last-child{color:var(--blue);font-size:.77rem;font-weight:800}.parallel-inner{padding:1.2rem 0 .2rem}.parallel-group{margin-bottom:1.3rem}.parallel-group h3{font-size:1rem;margin:0 0 .5rem}.parallel-group h3 small{color:var(--muted);font-size:.72rem;font-weight:400;margin-left:.5rem}.parallel-items{display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:0 1.5rem}.parallel-items>div{display:flex;align-items:baseline;gap:.6rem;border-bottom:1px solid var(--line);padding:.55rem 0;font-size:.78rem}.parallel-items>div strong{flex:1;font-weight:650}.parallel-items>div span{font-weight:800;white-space:nowrap}.parallel-items>div small{color:var(--muted);font-size:.65rem}@media(max-width:850px){.parallel-items{grid-template-columns:repeat(2,1fr)}}@media(max-width:540px){.parallel-items{grid-template-columns:1fr}}

.parallel-table-wrap{overflow:auto}
.parallel-table{width:100%;border-collapse:collapse;font-size:.8rem}
.parallel-table th{font-size:.64rem;text-transform:uppercase;letter-spacing:.07em;text-align:left;color:var(--muted);border-bottom:1px solid var(--line);padding:.6rem .5rem}
.parallel-table td{padding:.64rem .5rem;border-bottom:1px solid var(--line);vertical-align:middle}
.parallel-table .parallel-run{width:125px;font-weight:800;color:var(--ink);white-space:nowrap}
.parallel-exclusive{display:inline-block;margin-left:.65rem;border:1px solid var(--line-strong);border-radius:999px;padding:.15rem .45rem;font-size:.65rem;color:var(--muted);white-space:nowrap}

/* Compact parallel reference: a single section at a time, capped scroll area. */
.compact-parallels{padding:1rem 0 .3rem;max-width:900px}
.compact-parallel-controls{display:flex;align-items:center;gap:.8rem;margin-bottom:.65rem}
.compact-parallel-controls label{font-size:.76rem;font-weight:800;white-space:nowrap}
.compact-parallel-controls select{width:min(100%,480px);max-width:100%}
.compact-parallel-count{margin:.35rem 0 .65rem;color:var(--muted);font-size:.73rem}
.compact-parallel-scroll{max-height:370px;overflow:auto;border:1px solid var(--line);border-radius:.5rem}
.compact-parallel-table{width:100%;border-collapse:collapse;font-size:.79rem}
.compact-parallel-table th{position:sticky;top:0;z-index:1;background:var(--soft);text-align:left;text-transform:uppercase;letter-spacing:.06em;font-size:.63rem;color:var(--muted);padding:.65rem .85rem;border-bottom:1px solid var(--line)}
.compact-parallel-table td{padding:.55rem .85rem;border-bottom:1px solid var(--line)}
.compact-parallel-table tr:last-child td{border-bottom:0}
.compact-parallel-run{width:115px;white-space:nowrap;font-weight:800}
@media(max-width:600px){.compact-parallel-controls{display:block}.compact-parallel-controls select{margin-top:.35rem;width:100%}.compact-parallel-scroll{max-height:330px}}

/* Refined, space-efficient parallel directory */
.parallel-guide-refined{margin:1.3rem 0 1.5rem;padding:.9rem 0;border-top:1px solid var(--line);border-bottom:1px solid var(--line)}
.parallel-guide-refined>summary{align-items:center;gap:1rem}
.parallel-guide-refined>summary .parallel-guide-title strong{font-size:1.15rem;letter-spacing:-.035em}
.parallel-guide-refined>summary .parallel-guide-title small{margin-top:.22rem;color:var(--muted);font-size:.75rem}
.parallel-guide-toggle{display:inline-flex;gap:.5rem;align-items:center;white-space:nowrap;font-weight:750;font-size:.76rem;color:var(--ink)}
.parallel-guide-toggle>span{font-size:1.15rem;transition:transform .15s}
.parallel-guide-refined[open] .parallel-guide-toggle>span{transform:rotate(180deg)}
.parallel-ref-panel{margin-top:1rem;max-width:100%;border:1px solid var(--line);border-radius:.75rem;overflow:hidden;background:white}
.parallel-ref-toolbar{display:flex;align-items:center;justify-content:space-between;gap:1rem;padding:.9rem 1.1rem;border-bottom:1px solid var(--line);background:var(--soft)}
.parallel-ref-context{display:grid;gap:.15rem;min-width:0}
.parallel-ref-eyebrow{font-size:.59rem;letter-spacing:.09em;color:var(--muted);font-weight:800}
.parallel-ref-context strong{font-size:.9rem;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.parallel-ref-select-wrap{width:min(360px,48%);flex-shrink:0;position:relative}
.parallel-ref-select-wrap select{appearance:none;width:100%;background:#fff;border:1px solid var(--line-strong);border-radius:.45rem;font:inherit;font-weight:650;color:var(--ink);font-size:.76rem;padding:.62rem 2rem .62rem .75rem;cursor:pointer}
.parallel-ref-select-wrap:after{content:'⌄';position:absolute;right:.75rem;top:50%;transform:translateY(-55%);pointer-events:none;color:var(--ink)}
.parallel-ref-heading{display:grid;grid-template-columns:115px minmax(0,1fr) auto;align-items:center;gap:.8rem;padding:.65rem 1.1rem;border-bottom:1px solid var(--line);font-size:.59rem;letter-spacing:.085em;font-weight:850;color:var(--muted)}
.parallel-ref-total{font-size:.67rem;letter-spacing:0;text-transform:none;font-weight:600}
.parallel-ref-scroll{max-height:340px;overflow-y:auto;overflow-x:hidden;overscroll-behavior:contain}
.parallel-ref-row{display:grid;grid-template-columns:115px minmax(0,1fr);gap:.8rem;align-items:center;padding:.63rem 1.1rem;border-bottom:1px solid var(--line);font-size:.78rem;line-height:1.5}
.parallel-ref-row:last-child{border-bottom:0}
.parallel-ref-row:hover{background:var(--soft)}
.parallel-ref-run{color:var(--ink);font-weight:800;font-variant-numeric:tabular-nums}
.parallel-ref-name{min-width:0;overflow-wrap:anywhere}
.parallel-ref-exclusive{display:inline-block;margin-left:.65rem;padding:.1rem .42rem;border-radius:999px;border:1px solid var(--line-strong);font-size:.62rem;font-weight:750;color:var(--muted);white-space:nowrap}
.sr-only{position:absolute;width:1px;height:1px;padding:0;margin:-1px;overflow:hidden;clip:rect(0,0,0,0);white-space:nowrap;border:0}
@media(max-width:640px){.parallel-ref-toolbar{align-items:stretch;flex-direction:column;gap:.6rem}.parallel-ref-select-wrap{width:100%}.parallel-ref-heading{grid-template-columns:88px minmax(0,1fr) auto;padding:.55rem .8rem}.parallel-ref-row{grid-template-columns:88px minmax(0,1fr);padding:.6rem .8rem}.parallel-ref-scroll{max-height:300px}}
/* All-checklist view: section headings inside the existing fixed-height viewer. */
.parallel-all-group{display:flex;align-items:center;justify-content:space-between;gap:1rem;padding:.65rem .9rem;background:var(--soft);border-top:1px solid var(--line);border-bottom:1px solid var(--line);font-size:.78rem}
.parallel-all-group strong{font-weight:800}
.parallel-all-group small{color:var(--muted);font-size:.7rem;white-space:nowrap}
  .tcg-rights{margin:.5rem 0 1rem;font-size:.69rem;color:var(--muted);line-height:1.5}
</style>

