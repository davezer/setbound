<script>
  import { PILOT_SETS, validatePilotPack, pilotSummary, pilotTitle } from '$lib/pokemon-pilot.js';
  let { data } = $props();
  let items=$state([]);
  let message=$state('');
  let busy=$state(false);
  let reading=$state(false);
  let active=$state('');
  let search=$state('');
  let allowArtwork=$state(false);
  const coverage=set=>set.cards.filter(card=>card.image).length;
  let imported=$state(Object.fromEntries(data.imported.map(row=>[row.id,{id:row.product_id,slug:row.slug,published:!!row.published,cards:row.card_count,artwork_enabled:!!row.artwork_enabled,logo_url:row.logo_url,image_count:row.image_count,status:'existing'}])));
  const selected=$derived(items.filter(item=>item.selected&&(imported[item.set.id] ? allowArtwork&&Boolean(item.set.logo||coverage(item.set)) : (!item.summary.mismatch||item.ack))));
  const activeItem=$derived(items.find(item=>item.set.id===active));
  const previewRows=$derived((activeItem?.set.cards||[]).filter(card=>{
    const q=search.trim().toLowerCase();
    return !q||[card.number,card.name,card.category,card.rarity,...card.types,...card.finishes].join(' ').toLowerCase().includes(q);
  }));

  async function readFile(event) {
    const file=event.currentTarget.files?.[0];
    if(!file||busy)return;
    reading=true;message='';
    try {
      if(file.size>4_000_000)throw Error('Pilot data file exceeds 4 MB.');
      const sets=validatePilotPack(JSON.parse(await file.text()));
      items=sets.map(set=>({set,summary:pilotSummary(set),title:pilotTitle(set),selected:true,ack:false,error:''}));
      active=items[0]?.set.id||'';search='';
      message='Five expansions loaded. Review counts and artwork coverage before importing or updating.';
    }catch(error){items=[];active='';message=error?.message||'Could not read data file.';}
    finally{reading=false;}
  }
  async function importSelected() {
    if(busy||!selected.length)return;
    const queue=[...selected];
    if(!confirm('Process '+queue.length+' Pokémon expansion(s)? New sets become drafts; existing sets only receive approved artwork updates. No checklist or collection data will be replaced.'))return;
    busy=true;message='';
    let done=0;
    try {
      for(const item of queue) {
        item.error='';
        message='Importing '+item.title.name+' ('+(done+1)+' of '+queue.length+')…';
        try {
          const response=await fetch('/api/admin/pokemon-pilot',{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify({set:item.set,allowMismatch:item.ack,allowArtwork})});
          const result=await response.json();
          if(!response.ok||!result.ok)throw Error(result.message||'Import failed');
          imported={...imported,[item.set.id]:result};
          item.selected=false;done++;
        }catch(error){item.error=error.message;message='Stopped after '+done+' of '+queue.length+'. '+error.message;return;}
      }
      message='Finished '+done+' expansion(s). Review the previews, then bulk publish any new drafts from Manage sets.';
    }finally{busy=false;}
  }
  async function toggleArtwork(config,saved) {
    if(busy)return;
    const enabled=!saved.artwork_enabled;
    if(enabled&&!confirm('Enable external images for this set? Confirm that you have permission to display them.'))return;
    busy=true;message='';
    try {
      const response=await fetch('/api/admin/pokemon-pilot',{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify({action:'artwork-visibility',setId:config.id,enabled})});
      const result=await response.json();
      if(!response.ok||!result.ok)throw Error(result.message||'Could not update artwork visibility.');
      imported={...imported,[config.id]:result};
      message='Artwork '+(enabled?'enabled':'disabled')+' for '+config.title+'.';
    }catch(error){message=error.message;}
    finally{busy=false;}
  }
</script>
<svelte:head><title>Pokémon import — Setbound admin</title><meta name="robots" content="noindex,nofollow"/></svelte:head>
<section class="shell page">
  <header class="head"><div><a class="back" href="/admin">← Admin dashboard</a><h1>Pokémon import</h1><p>Five English expansions. Import checklists, review image coverage, and safely update existing sets.</p></div><a class="btn btn-secondary" href="/admin/sets">Manage sets →</a></header>
  <section class="panel">
    <h2>Load pilot data</h2>
    <p>Run this in your local Setbound project. It downloads the five sets into your user folder and prints the file path. It does not write to D1.</p>
    <code>node tools/fetch-pokemon-pilot.mjs</code>
    <label class="upload"><span>Choose the generated <strong>pokemon-pilot-data.json</strong></span><input type="file" accept=".json,application/json" onchange={readFile} disabled={busy||reading}/></label>
    <label class="artwork-opt"><input type="checkbox" bind:checked={allowArtwork} disabled={busy||reading}/><span><strong>Include external expansion logos and card artwork</strong><small>Enable only if you have permission to display these images. They remain externally hosted, and manual set photos take precedence. Existing sets can be updated without reimporting cards.</small></span></label>
    {#if message}<p class="notice" role="status">{message}</p>{/if}
  </section>
  <section class="panel">
    <div class="section-head"><div><h2>Pilot expansions</h2><p>Collection tracking is one entry per distinct card. Known finishes are informational; this is not a verified master set.</p></div><button class="btn btn-primary" onclick={importSelected} disabled={busy||reading||!selected.length}>{busy?'Importing…':'Process '+selected.length+' sets'}</button></div>
    <div class="table-wrap"><table><thead><tr><th>Import</th><th>Expansion</th><th>Listed / source</th><th>Reverse / holo</th><th>Artwork</th><th>Status</th></tr></thead><tbody>
    {#each PILOT_SETS as config}
      {@const item=items.find(x=>x.set.id===config.id)}
      {@const saved=imported[config.id]}
      <tr class:current={active===config.id}>
        <td>{#if item&&(!saved||allowArtwork)}<input type="checkbox" aria-label={'Select '+config.title} checked={item.selected} onchange={(event)=>{item.selected=event.currentTarget.checked;}} disabled={busy}/>{:else}—{/if}</td>
        <td><strong>{item?.title.name||config.title}</strong>{#if item}<small>{item.set.series} · {item.set.releaseDate}</small><button class="link" type="button" onclick={()=>{active=config.id;search='';}}>Review cards →</button>{/if}</td>
        <td>{#if item}<strong>{item.summary.listed} / {item.summary.expected}</strong><small>{item.set.officialCount} official numbered cards</small>{#if item.summary.mismatch}<label class="warning"><input type="checkbox" checked={item.ack} onchange={(event)=>{item.ack=event.currentTarget.checked;}} disabled={busy}/> I reviewed the count discrepancy</label>{/if}{:else if saved}{saved.cards} cards{:else}—{/if}</td>
        <td>{item?item.summary.reverse+' / '+item.summary.holo:'—'}</td>
        <td>{#if item}<strong>{coverage(item.set)} / {item.set.cards.length} card images</strong><small>{item.set.logo?'Logo available':'No logo available'}</small>{/if}{#if saved}<small>{saved.image_count||0} stored · {saved.artwork_enabled?'Enabled':'Disabled'}</small>{#if saved.logo_url||saved.image_count}<button class="link" onclick={()=>toggleArtwork(config,saved)} disabled={busy}>{saved.artwork_enabled?'Disable artwork':'Enable artwork'}</button>{/if}{/if}</td>
      <td>{#if saved}<span class="status good">{saved.published?'Published':'Draft created'}</span><a class="link" href={saved.published?'/sets/'+saved.slug:'/admin/sets/preview/'+saved.slug} target="_blank" rel="noreferrer">Open {saved.published?'set':'preview'} ↗</a>{#if item?.error}<small class="warning">{item.error}</small>{/if}{:else if item?.error}<span class="status warn">{item.error}</span>{:else if item}<span class="status">Ready to review</span>{:else}<span class="status">Awaiting data</span>{/if}</td>
      </tr>
    {/each}
    </tbody></table></div>
  </section>
  {#if activeItem}
    <section class="panel">
      <div class="section-head"><div><h2>{activeItem.title.name}</h2><p>{activeItem.summary.listed} distinct cards · {activeItem.summary.unknownRarities} unknown rarities · {activeItem.summary.unknownFinishes} without finish data</p></div><input class="input review-search" bind:value={search} placeholder="Find card, rarity, type…" aria-label="Filter preview cards"/></div>
      <div class="table-wrap review"><table><thead><tr><th>Number</th><th>Card</th><th>Category</th><th>Rarity</th><th>Known finishes</th></tr></thead><tbody>
        {#each previewRows as card (card.id)}
          <tr><td>{card.number}</td><td><strong>{card.name}</strong>{#if card.types.length}<small>{card.types.join(' · ')}</small>{/if}</td><td>{card.category}</td><td>{card.rarity||'Unknown'}</td><td>{card.finishes.join(', ')||'Not verified'}</td></tr>
        {:else}<tr><td colspan="5">No matching cards.</td></tr>{/each}
      </tbody></table></div>
      <small>{previewRows.length} of {activeItem.summary.listed} listed cards shown. Image availability is based on the returned asset references, not a guarantee that every image loads. No pricing is imported.</small>
    </section>
  {/if}
</section>
<style>
  .artwork-opt{display:flex;align-items:flex-start;gap:.6rem;background:var(--soft);border:1px solid var(--line);border-radius:.6rem;padding:.8rem;font-size:.84rem}.artwork-opt small{display:block;color:var(--muted);font-size:.75rem;line-height:1.5;margin-top:.25rem}.artwork-opt input{margin-top:.2rem}.page{max-width:1260px;padding:2.5rem 0 5rem;display:grid;gap:1rem}.head,.section-head{display:flex;align-items:flex-start;justify-content:space-between;gap:1rem}.head h1{font-family:var(--display);font-size:clamp(2.2rem,4.5vw,3.7rem);margin:.35rem 0;letter-spacing:-.055em;line-height:1.1}.head p,.panel p{color:var(--muted);font-size:.85rem;line-height:1.5;margin:.35rem 0}.back,.link{font-size:.8rem;font-weight:800;color:var(--blue);text-decoration:none}.panel{border:1px solid var(--line);border-radius:.9rem;padding:1.15rem;display:grid;gap:.85rem;min-width:0}.panel h2{font-size:1.3rem;letter-spacing:-.03em;margin:0}.panel code{display:block;background:var(--soft);padding:.75rem;border:1px solid var(--line);border-radius:.5rem;overflow-wrap:anywhere}.upload{border:1px dashed var(--line-strong);border-radius:.7rem;padding:1rem;display:grid;gap:.6rem;color:var(--ink)}.upload input{max-width:100%}.notice{padding:.75rem;background:#edf4f7;border-radius:.5rem}.table-wrap{border-radius:.6rem}.table-wrap table{min-width:720px}td,th{font-size:.8rem;padding:.75rem}th{font-size:.67rem}.current{background:#f3f6f7}td small,.panel>small{display:block;margin-top:.2rem;color:var(--muted);font-size:.72rem}.link{display:block;border:0;padding:.25rem 0;background:none;cursor:pointer;text-align:left}.status{display:inline-block;padding:.35rem .45rem;border-radius:.4rem;background:var(--soft);font-size:.72rem;font-weight:800}.status.good{color:#285940;background:#eaf3eb}.status.warn,.warning{background:#fff0db;color:#814812}.warning{display:flex;align-items:center;gap:.4rem;padding:.35rem;margin-top:.5rem;border-radius:.35rem}.review{max-height:540px;overflow:auto}.review thead{position:sticky;top:0;z-index:1}.review-search{width:min(100%,280px)}button:disabled{opacity:.5;cursor:not-allowed}@media(max-width:650px){.head,.section-head{flex-direction:column}.panel{padding:.85rem}.review-search{width:100%}}
</style>
