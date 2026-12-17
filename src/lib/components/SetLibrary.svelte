<script>
	import { CATALOG_GROUPS, catalogGroup, catalogGroupInfo } from '$lib/catalog-groups.js';
	import SetCard from '$lib/components/SetCard.svelte';

	import { setArtwork } from '$lib/pokemon-art.js';
	import PokemonArtwork from '$lib/components/PokemonArtwork.svelte';
	let { data } = $props();
 const group=$derived(catalogGroupInfo(data.group));
 const pageTitle=$derived(group ? group.name+' & Checklists | Setbound' : 'Sports & Trading Card Checklists | Setbound');
 const description=$derived(group?.description || 'Browse sports, trading card games and non-sports checklists by category.');
 const canonical=$derived('https://setbound.app/sets'+(group?'/'+group.slug:''));
 const groups=$derived(group?[group]:CATALOG_GROUPS);

	function yearRange(category) {
		if (!category.first_year) return '';
		if (category.first_year === category.latest_year) return String(category.latest_year);
		return `${category.first_year}–${category.latest_year}`;
	}
</script>

<!-- SEO-PASS:setbound -->
<svelte:head>
  <title>{pageTitle}</title>
  <meta name="description" content={description}/>
  <meta name="robots" content={data.categories.length ? 'index,follow' : 'noindex,follow'} />
  <link rel="canonical" href={canonical}/>
  <meta property="og:type" content="website"/>
  <meta property="og:title" content={pageTitle}/>
  <meta property="og:description" content={description}/>
  <meta property="og:url" content={canonical}/>
</svelte:head>

<section class="shell page">
	<header class="hero">
		<div>
			<div class="eyebrow">Set library</div>
			<h1>{group?.name || 'Browse checklists'}</h1>
			<p>{description}</p>
		</div>

		<div class="total">
			<strong>{data.categories.reduce((sum, category) => sum + category.set_count, 0).toLocaleString()}</strong>
			<span>published sets</span>
		</div>
	</header>

	<nav class="group-nav" aria-label="Set library">
    <a href="/sets" class:active={!group} aria-current={!group?'page':undefined}>All Sets</a>
    {#each CATALOG_GROUPS as option}
      <a href={'/sets/'+option.slug} class:active={group?.slug===option.slug} aria-current={group?.slug===option.slug?'page':undefined}>{option.name}</a>
    {/each}
  </nav>
  {#each groups as item}
    {@const categories = data.categories.filter(category => catalogGroup(category.slug)===item.slug)}
    {#if !group}<div class="group-title"><h2>{item.name}</h2><a href={'/sets/'+item.slug}>Browse all →</a></div>{/if}
    {#if categories.length}
    <section class="category-grid" aria-label={item.name}>
		{#each categories as category}
			<a class="category" href={`/sets/sport/${category.slug}`}>
				<div class="category-art">
					{#if category.previews.length}
						<div class="art-stack" class:single={category.previews.length === 1 || catalogGroup(category.slug) === 'tcg'}>
							{#each (catalogGroup(category.slug)==='tcg'?category.previews.slice(0,1):category.previews) as product}
								<div class="mini-art">
									{#if !product.image_key && product.tcg_logo}<PokemonArtwork src={setArtwork(product)} alt="" label={product.name} kind="logo" />{:else}<img
										src={`/media/set/${product.slug}?v=${encodeURIComponent(product.image_key)}`}
										alt=""
										loading="lazy"
									/>{/if}
								</div>
							{/each}
						</div>
					{:else}
						<div class="category-fallback">
							<span>{category.name}</span>
						</div>
					{/if}
				</div>

				<div class="category-body">
					<div class="category-top">
						<div>
							<div class="eyebrow">{yearRange(category)}</div>
							<h2>{category.name}</h2>
						</div>
						<span class="arrow">→</span>
					</div>

					<div class="stats">
						<span><strong>{category.set_count.toLocaleString()}</strong> sets</span>
						<span><strong>{category.card_count.toLocaleString()}</strong> cards</span>
					</div>
				</div>
			</a>
		{/each}
	</section>
    {:else}<p class="group-empty">No published sets in this section yet.</p>{/if}
  {/each}

	{#if data.latest.length}
		<section class="latest">
			<div class="section-head">
				<div>
					<div class="eyebrow">Recently added</div>
					<h2>Latest checklists</h2>
				</div>
			</div>

			<div class="set-grid">
				{#each data.latest as set}
					<SetCard {set} />
				{/each}
			</div>
		</section>
	{/if}
</section>

<style>
	.page{padding-top:4rem;padding-bottom:6rem}
	.hero{display:flex;justify-content:space-between;align-items:end;gap:2rem;padding-bottom:2rem;border-bottom:1px solid var(--line)}
	.hero h1{font-family:var(--display);font-size:clamp(3.5rem,8vw,6.8rem);font-weight:500;letter-spacing:-.065em;line-height:.88;margin:.4rem 0 .8rem}
	.hero p{max-width:620px;margin:0;color:var(--muted);font-size:.95rem;line-height:1.55}
	.total{text-align:right;flex:0 0 auto}.total strong,.total span{display:block}.total strong{font-size:2.2rem;letter-spacing:-.04em}.total span{color:var(--muted);font-size:.7rem}
	.category-grid{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:1rem;padding-top:1.4rem}
	.category{display:grid;grid-template-columns:minmax(190px,.85fr) 1.15fr;min-height:260px;overflow:hidden;border:1px solid var(--line);border-radius:1rem;background:#fff;color:inherit;text-decoration:none;transition:transform .18s ease,border-color .18s ease,box-shadow .18s ease}
	.category:hover{transform:translateY(-3px);border-color:var(--line-strong);box-shadow:0 16px 44px rgba(18,16,14,.07)}
	.category-art{min-width:0;background:var(--soft);overflow:hidden}
	.art-stack{height:100%;display:grid;grid-template-columns:repeat(3,1fr);gap:2px;background:#ddd}
	.art-stack.single{grid-template-columns:1fr}
	.mini-art{min-width:0;overflow:hidden}.mini-art img{width:100%;height:100%;object-fit:cover;display:block;transition:transform .25s ease}.category:hover .mini-art img{transform:scale(1.025)}
	.category-fallback{height:100%;display:grid;place-items:center;background:linear-gradient(135deg,#faf9f6,#f0efeb)}.category-fallback span{font-family:var(--display);font-size:2rem;color:#9a9690}
	.category-body{display:flex;flex-direction:column;justify-content:space-between;padding:1.25rem}
	.category-top{display:flex;justify-content:space-between;gap:1rem;align-items:flex-start}.category h2{font-family:var(--display);font-weight:500;font-size:clamp(2rem,3.5vw,3.1rem);letter-spacing:-.05em;line-height:.95;margin:.35rem 0}.arrow{font-size:1.25rem;transition:transform .16s ease}.category:hover .arrow{transform:translateX(4px)}
	.stats{display:flex;gap:1.1rem;padding-top:1rem;border-top:1px solid var(--line);color:var(--muted);font-size:.7rem}.stats strong{color:var(--ink)}
	.latest{margin-top:4.5rem;padding-top:1.5rem;border-top:1px solid var(--line)}.section-head{display:flex;justify-content:space-between;align-items:end;margin-bottom:1rem}.section-head h2{font-family:var(--display);font-size:2.5rem;font-weight:500;letter-spacing:-.045em;margin:.35rem 0 0}
	.set-grid{display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:1rem}
	@media(max-width:1050px){.category-grid{grid-template-columns:1fr}.category{grid-template-columns:minmax(210px,.7fr) 1.3fr}.set-grid{grid-template-columns:repeat(2,1fr)}}
	@media(max-width:650px){.hero{align-items:flex-start;flex-direction:column}.total{text-align:left}.category{grid-template-columns:1fr;min-height:0}.category-art{height:180px}.set-grid{grid-template-columns:1fr}}
  .group-nav{display:flex;gap:.55rem;flex-wrap:wrap;margin-top:1.2rem}
  .group-nav a{padding:.62rem .85rem;border:1px solid var(--line);border-radius:999px;font-size:.78rem;font-weight:800;text-decoration:none;color:var(--ink)}
  .group-nav a.active{background:var(--ink);color:#fff;border-color:var(--ink)}
  .group-title{display:flex;justify-content:space-between;align-items:baseline;gap:1rem;margin-top:2rem}
  .group-title h2{font-size:1.75rem;font-weight:600;margin:0;letter-spacing:-.04em}
  .group-title a{font-size:.8rem;font-weight:800;color:var(--blue);text-decoration:none}
  .group-empty{padding:1rem 0;color:var(--muted)}
</style>

