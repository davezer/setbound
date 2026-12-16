<script>
  let { data } = $props();
  const pageTitle = $derived(`${data.title} Card Checklist Directory${data.page > 1 ? ` – Page ${data.page}` : ''} | Setbound`);
  const description = $derived(`Browse Setbound's ${data.title.toLowerCase()} card checklist directory, discover cards and sets, and track your collection.`);
  const href = (number) => number === 1 ? data.base : `${data.base}/${number}`;
</script>

<svelte:head>
  <title>{pageTitle}</title>
  <meta name="description" content={description} />
  <meta name="robots" content={data.profiles.length ? 'index,follow' : 'noindex,follow'} />
  <link rel="canonical" href={data.canonical} />
</svelte:head>

<section class="shell directory">
  <nav class="crumb" aria-label="Breadcrumb"><a href="/">Home</a><span>/</span><span>Directory</span><span>/</span><span>{data.title}</span></nav>
  <header class="intro">
    <div class="eyebrow">Setbound directory</div>
    <h1>{data.title}</h1>
    <p>Explore card checklists across sets, discover new cards and keep track of your collection.</p>
    <div class="tabs">
      <a href="/directory/players" class:active={data.kind === 'players'} aria-current={data.kind === 'players' ? 'page' : undefined}>Players &amp; subjects</a>
      <a href="/directory/teams" class:active={data.kind === 'teams'} aria-current={data.kind === 'teams' ? 'page' : undefined}>Teams &amp; affiliations</a>
      <a href="/sets">Browse sets</a>
    </div>
  </header>
  <div class="summary">
    <span>{data.snapshotCount.toLocaleString()} profiles in the directory snapshot · Page {data.page} of {data.totalPages}</span>
    <a href="/search">Looking for a specific {data.singular}? Search Setbound →</a>
  </div>
  {#if data.profiles.length}
    <ul class="profiles">
      {#each data.profiles as profile (profile.id)}
        <li><a href={profile.href}><span>{profile.name}</span><span class="arrow" aria-hidden="true">→</span></a></li>
      {/each}
    </ul>
  {:else}
    <p>No active profiles on this page. Browse another page or use search.</p>
  {/if}
  {#if data.totalPages > 1}
    <nav class="pagination" aria-label="Directory pages">
      {#if data.page > 1}<a href={href(data.page - 1)}>← Previous</a>{/if}
      {#each data.navigation as number, index}
        {#if index > 0 && number > data.navigation[index - 1] + 1}<span aria-hidden="true">…</span>{/if}
        {#if number === data.page}<span class="current" aria-current="page">{number}</span>{:else}<a href={href(number)}>{number}</a>{/if}
      {/each}
      {#if data.page < data.totalPages}<a href={href(data.page + 1)}>Next →</a>{/if}
    </nav>
  {/if}
</section>

<style>
  .directory{padding-top:3rem;padding-bottom:5rem}
  .crumb{display:flex;flex-wrap:wrap;gap:.45rem;color:var(--muted);font-size:.78rem}
  .crumb a{color:inherit}
  .intro{padding:2rem 0 1.5rem;border-bottom:1px solid var(--line)}
  .eyebrow{font-size:.7rem;letter-spacing:.12em;text-transform:uppercase;color:var(--muted);font-weight:750}
  h1{font-family:var(--display);font-size:clamp(2.5rem,6vw,5rem);font-weight:500;letter-spacing:-.055em;line-height:1.03;margin:.5rem 0 .8rem;color:var(--ink)}
  .intro p{color:var(--muted);margin:0 0 1.5rem}
  .tabs{display:flex;flex-wrap:wrap;gap:.55rem}
  .tabs a,.pagination a,.pagination .current{display:inline-block;border:1px solid var(--line);border-radius:.6rem;padding:.65rem .85rem;text-decoration:none;color:var(--ink);font-weight:650;font-size:.84rem}
  .tabs a.active,.pagination .current{background:var(--ink);color:white;border-color:var(--ink)}
  .tabs a:hover,.pagination a:hover{background:var(--soft);color:var(--ink)}
  .summary{display:flex;justify-content:space-between;flex-wrap:wrap;gap:.7rem;padding:1.3rem 0;font-size:.8rem;color:var(--muted)}
  .summary a{color:var(--blue)}
  .profiles{display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:.65rem;list-style:none;margin:0;padding:0}
  .profiles a{display:flex;align-items:center;justify-content:space-between;gap:.8rem;padding:1rem;border:1px solid var(--line);border-radius:.65rem;color:var(--ink);text-decoration:none;font-weight:650;min-height:3.4rem;background:white;overflow-wrap:anywhere}
  .profiles a:hover,.profiles a:focus-visible{border-color:var(--blue);color:var(--blue)}
  .arrow{color:var(--blue);flex:none}
  .pagination{display:flex;flex-wrap:wrap;align-items:center;justify-content:center;gap:.45rem;margin-top:2rem}
  @media(max-width:850px){.profiles{grid-template-columns:repeat(2,minmax(0,1fr))}}
  @media(max-width:480px){.profiles{grid-template-columns:1fr}.directory{padding-top:2rem}}
</style>
