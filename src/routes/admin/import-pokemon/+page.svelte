<script>
  import { validatePilotPack, pilotSummary, pilotTitle, safeSetId } from '$lib/pokemon-pilot.js';
  let { data } = $props();
  let items=$state([]);
  let issues=$state([]);
  let inventory=$state(null);
  let message=$state('');
  let busy=$state(false);
  let reading=$state(false);
  let stopRequested=$state(false);
  let active=$state('');
  let search=$state('');
  let setSearch=$state('');
  let filter=$state('all');
  let allowArtwork=$state(false);
  let updateExisting=$state(false);
  const coverage=set=>set.cards.filter(card=>card.image).length;
  let imported=$state(Object.fromEntries(data.imported.map(row=>[row.id,{id:row.product_id,slug:row.slug,name:row.name,published:!!row.published,cards:row.card_count,artwork_enabled:!!row.artwork_enabled,logo_url:row.logo_url,image_count:row.image_count,status:'existing'}])));
  const eligible=item=>item && (imported[item.set.id] ? allowArtwork && updateExisting && Boolean(item.set.logo||coverage(item.set)) : (!item.summary.mismatch||item.ack));
  const selected=$derived(items.filter(item=>item.selected&&eligible(item)));
  const activeItem=$derived(items.find(item=>item.set.id===active));
  const rows=$derived([...items.map(item=>({id:item.set.id,item,saved:imported[item.set.id]})),...Object.entries(imported).filter(([id])=>!items.some(item=>item.set.id===id)).map(([id,saved])=>({id,item:null,saved}))]);
  const visibleRows=$derived(rows.filter(row=>{
    if(filter==='new'&&row.saved)return false;
    if(filter==='review'&&(!row.item?.summary.mismatch||row.saved))return false;
    if(filter==='failed'&&!row.item?.error)return false;
    if(filter==='imported'&&!row.saved)return false;
    const q=setSearch.trim().toLowerCase();
    return !q||[row.item?.title.name,row.item?.set.series,row.id,row.saved?.name].join(' ').toLowerCase().includes(q);
  }));
  const totalCards=$derived(items.reduce((sum,item)=>sum+item.summary.listed,0));
  const newCount=$derived(items.filter(item=>!imported[item.set.id]).length);
  const reviewCount=$derived(items.filter(item=>!imported[item.set.id]&&item.summary.mismatch&&!item.ack).length);
  const previewRows=$derived((activeItem?.set.cards||[]).filter(card=>{
    const q=search.trim().toLowerCase();
    return !q||[card.number,card.name,card.category,card.rarity,...card.types,...card.finishes].join(' ').toLowerCase().includes(q);
  }));

  async function readFile(event) {
    const file=event.currentTarget.files?.[0];
    if(!file||busy)return;
    reading=true;message='';
    try {
      if(file.size>25_000_000)throw Error('Catalog file exceeds 25 MB. Download smaller groups using --sets and --output.');
      const pack=JSON.parse(await file.text());
      const sets=validatePilotPack(pack);
      items=sets.map(set=>({set,summary:pilotSummary(set),title:pilotTitle(set),selected:!imported[set.id],ack:false,error:''}));
      issues=Array.isArray(pack.issues)?pack.issues.slice(0,1000).filter(issue=>safeSetId(issue?.id)).map(issue=>({id:issue.id,name:String(issue.name||issue.id).slice(0,160),reason:String(issue.reason||'Unavailable').slice(0,300)})):[];
      inventory=pack.version===3&&pack.inventory?{physical:Number(pack.inventory.physical)||0,selected:Number(pack.inventory.selected)||0,processed:Number(pack.inventory.processed)||0,digital:Number(pack.inventory.digital)||0}:null;
      active=items[0]?.set.id||'';search='';setSearch='';filter='all';
      message=sets.length+' usable expansions loaded. Existing products are unchecked by default. Count discrepancies need individual review.';
    }catch(error){items=[];issues=[];inventory=null;active='';message=error?.message||'Could not read data file.';}
    finally{reading=false;}
  }
  function selectReady(){
    for(const item of items)item.selected=Boolean(eligible(item));
  }
  async function importSelected() {
    if(busy||!selected.length)return;
    const queue=[...selected];
    if(!confirm('Process '+queue.length+' Pokémon expansions? New sets become unpublished drafts; selected existing sets only receive approved artwork updates.'))return;
    busy=true;stopRequested=false;message='';
    let done=0,failed=0;
    try {
      for(const item of queue) {
        if(stopRequested)break;
        item.error='';
        message='Processing '+item.title.name+' ('+(done+failed+1)+' of '+queue.length+')…';
        try {
          const response=await fetch('/api/admin/pokemon-pilot',{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify({set:item.set,allowMismatch:item.ack,allowArtwork}),signal:AbortSignal.timeout(60000)});
          const result=await response.json();
          if(!response.ok||!result.ok)throw Error(result.message||'Import failed');
          imported={...imported,[item.set.id]:{...result,name:item.title.name}};
          item.selected=false;done++;
        }catch(error){item.error=error?.message||'Import failed';failed++;}
      }
      message=(stopRequested?'Paused. ':'Finished. ')+done+' succeeded, '+failed+' failed, '+(queue.length-done-failed)+' unprocessed. Failed sets remain selected for retry. Review drafts before publishing.';
    }finally{busy=false;stopRequested=false;}
  }
  async function toggleArtwork(row) {
    if(busy||!row.saved)return;
    const enabled=!row.saved.artwork_enabled;
    if(enabled&&!confirm('Enable external images for this set? Confirm that you have permission to display them.'))return;
    busy=true;message='';
    try {
      const response=await fetch('/api/admin/pokemon-pilot',{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify({action:'artwork-visibility',setId:row.id,enabled})});
      const result=await response.json();
      if(!response.ok||!result.ok)throw Error(result.message||'Could not update artwork visibility.');
      imported={...imported,[row.id]:{...result,name:row.item?.title.name||row.saved.name}};
      message='Artwork '+(enabled?'enabled':'disabled')+'.';
    }catch(error){message=error.message;}
    finally{busy=false;}
  }
</script>
<svelte:head><title>Pokémon import — Setbound admin</title><meta name="robots" content="noindex,nofollow"/></svelte:head>
<section class="shell page">
  <header class="head"><div><a class="back" href="/admin">← Admin dashboard</a><h1>Pokémon catalog import</h1><p>English physical checklists, from vintage sets to the latest releases. Digital Pocket sets are excluded.</p></div><a class="btn btn-secondary" href="/admin/sets">Manage sets →</a></header>
  <section class="panel">
    <h2>Load catalog data</h2>
    <p>Run this in your local Setbound project. Downloads are resumable and never write directly to D1.</p>
    <code>node tools/fetch-pokemon-catalog.mjs</code>
    <label class="upload"><span>Choose the generated <strong>pokemon-catalog-data.json</strong></span><input type="file" accept=".json,application/json" onchange={readFile} disabled={busy||reading}/></label>
    <label class="artwork-opt"><input type="checkbox" bind:checked={allowArtwork} disabled={busy||reading}/><span><strong>Include expansion logos and card artwork</strong><small>Enable only if you have permission to display these externally hosted images. Manual photos take precedence. Sets without images still import.</small></span></label>
    <label class="option"><input type="checkbox" bind:checked={updateExisting} disabled={busy||!allowArtwork}/> Allow selected existing sets to refresh artwork (cards and collection data are not reimported)</label>
    {#if message}<p class="notice" role="status">{message}</p>{/if}
  </section>
  {#if items.length||issues.length}
    <section class="panel catalog-summary">
      <div><small>Usable checklists</small><strong>{items.length.toLocaleString()}</strong></div>
      <div><small>Listed cards</small><strong>{totalCards.toLocaleString()}</strong></div>
      <div><small>Not imported yet</small><strong>{newCount}</strong></div>
      <div><small>Count review needed</small><strong>{reviewCount}</strong></div>
      <div><small>Unavailable</small><strong>{issues.length}</strong></div>
      {#if inventory}<p>Source inventory: {inventory.physical} physical listings · {inventory.digital} digital listings excluded · {inventory.processed}/{inventory.selected} processed in this file.</p>{/if}
    </section>
  {/if}
  {#if issues.length}
    <details class="panel">
      <summary><strong>{issues.length} source listings could not be prepared</strong> — inspect reasons</summary>
      <div class="issue-list">{#each issues as issue (issue.id)}<div><strong>{issue.name} ({issue.id})</strong><small>{issue.reason}</small></div>{/each}</div>
    </details>
  {/if}
  <section class="panel">
    <div class="section-head"><div><h2>Catalog checklists</h2><p>One entry per distinct card number; not a verified master set.</p></div><div class="actions"><button class="btn btn-secondary" onclick={selectReady} disabled={busy||reading||!items.length}>Select all ready</button><button class="btn btn-secondary" onclick={()=>items.forEach(item=>item.selected=false)} disabled={busy||!items.length}>Clear selection</button><button class="btn btn-primary" onclick={importSelected} disabled={busy||reading||!selected.length}>{busy?'Processing…':'Process '+selected.length+' sets'}</button>{#if busy}<button class="btn btn-secondary" onclick={()=>stopRequested=true} disabled={stopRequested}>{stopRequested?'Pausing…':'Pause after current'}</button>{/if}</div></div>
    <div class="filter-bar"><input class="input" placeholder="Search expansion, series or ID…" bind:value={setSearch} aria-label="Search expansions"/><select class="input" bind:value={filter} aria-label="Filter catalog status"><option value="all">All checklists</option><option value="new">New only</option><option value="imported">Imported</option><option value="review">Count discrepancy</option><option value="failed">Failed</option></select><span>{visibleRows.length} shown</span></div>
    <div class="table-wrap"><table><thead><tr><th>Import</th><th>Expansion</th><th>Listed / source</th><th>Reverse / holo</th><th>Artwork</th><th>Status</th></tr></thead><tbody>
    {#each visibleRows as row (row.id)}
      {@const item=row.item}
      {@const saved=row.saved}
      <tr class:current={active===row.id}>
        <td>{#if item&&(!saved||allowArtwork&&updateExisting)}<input type="checkbox" aria-label={'Select '+item.title.name} checked={item.selected} onchange={(event)=>{item.selected=event.currentTarget.checked;}} disabled={busy}/>{:else}—{/if}</td>
        <td><strong>{item?.title.name||saved?.name||row.id}</strong>{#if item}<small>{item.set.series} · {item.set.releaseDate}</small><button class="link" type="button" onclick={()=>{active=row.id;search='';}}>Review cards →</button>{/if}</td>
        <td>{#if item}<strong>{item.summary.listed} / {item.summary.expected}</strong><small>{item.set.officialCount?item.set.officialCount+' source set size':'Source set size not specified'}</small>{#if item.summary.mismatch&&!saved}<label class="warning"><input type="checkbox" checked={item.ack} onchange={(event)=>{item.ack=event.currentTarget.checked;}} disabled={busy}/> I reviewed the count discrepancy</label>{/if}{:else if saved}{saved.cards} cards{:else}—{/if}</td>
        <td>{item?item.summary.reverse+' / '+item.summary.holo:'—'}</td>
        <td>{#if item}<strong>{coverage(item.set)} / {item.set.cards.length} card images</strong><small>{item.set.logo?'Logo available':'No logo available'}</small>{/if}{#if saved}<small>{saved.image_count||0} stored · {saved.artwork_enabled?'Enabled':'Disabled'}</small>{#if saved.logo_url||saved.image_count}<button class="link" onclick={()=>toggleArtwork(row)} disabled={busy}>{saved.artwork_enabled?'Disable artwork':'Enable artwork'}</button>{/if}{/if}</td>
        <td>{#if saved}<span class="status good">{saved.published?'Published':'Draft created'}</span><a class="link" href={saved.published?'/sets/'+saved.slug:'/admin/sets/preview/'+saved.slug} target="_blank" rel="noreferrer">Open {saved.published?'set':'preview'} ↗</a>{:else if item}<span class="status">{item.summary.mismatch&&!item.ack?'Count review required':'Ready to import'}</span>{/if}{#if item?.error}<small class="warning">{item.error}</small>{/if}</td>
      </tr>
    {:else}<tr><td colspan="6">No matching checklists.</td></tr>{/each}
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
      <small>{previewRows.length} of {activeItem.summary.listed} listed cards shown. Image availability is based on returned asset references. No pricing is imported.</small>
    </section>
  {/if}
</section>
<style>
  .actions{display:flex;flex-wrap:wrap;gap:.4rem;justify-content:flex-end}.option{display:flex;align-items:center;gap:.4rem;font-size:.79rem;color:var(--muted)}
  .catalog-summary{display:flex;flex-wrap:wrap;gap:1.3rem}.catalog-summary div{display:grid;gap:.2rem;min-width:105px}.catalog-summary small{font-size:.73rem;color:var(--muted)}.catalog-summary strong{font-size:1.6rem;letter-spacing:-.04em}.catalog-summary p{flex-basis:100%}
  .filter-bar{display:flex;gap:.6rem;align-items:center;flex-wrap:wrap}.filter-bar input{max-width:350px}.filter-bar select{max-width:190px}.filter-bar span{font-size:.75rem;color:var(--muted)}
  .issue-list{display:grid;gap:.5rem}.issue-list div{padding:.5rem;background:#fff4e2;border-radius:.4rem;font-size:.8rem}.issue-list small{display:block;color:var(--muted);margin-top:.2rem}

  .artwork-opt{display:flex;align-items:flex-start;gap:.6rem;background:var(--soft);border:1px solid var(--line);border-radius:.6rem;padding:.8rem;font-size:.84rem}.artwork-opt small{display:block;color:var(--muted);font-size:.75rem;line-height:1.5;margin-top:.25rem}.artwork-opt input{margin-top:.2rem}.page{max-width:1260px;padding:2.5rem 0 5rem;display:grid;gap:1rem}.head,.section-head{display:flex;align-items:flex-start;justify-content:space-between;gap:1rem}.head h1{font-family:var(--display);font-size:clamp(2.2rem,4.5vw,3.7rem);margin:.35rem 0;letter-spacing:-.055em;line-height:1.1}.head p,.panel p{color:var(--muted);font-size:.85rem;line-height:1.5;margin:.35rem 0}.back,.link{font-size:.8rem;font-weight:800;color:var(--blue);text-decoration:none}.panel{border:1px solid var(--line);border-radius:.9rem;padding:1.15rem;display:grid;gap:.85rem;min-width:0}.panel h2{font-size:1.3rem;letter-spacing:-.03em;margin:0}.panel code{display:block;background:var(--soft);padding:.75rem;border:1px solid var(--line);border-radius:.5rem;overflow-wrap:anywhere}.upload{border:1px dashed var(--line-strong);border-radius:.7rem;padding:1rem;display:grid;gap:.6rem;color:var(--ink)}.upload input{max-width:100%}.notice{padding:.75rem;background:#edf4f7;border-radius:.5rem}.table-wrap{border-radius:.6rem}.table-wrap table{min-width:720px}td,th{font-size:.8rem;padding:.75rem}th{font-size:.67rem}.current{background:#f3f6f7}td small,.panel>small{display:block;margin-top:.2rem;color:var(--muted);font-size:.72rem}.link{display:block;border:0;padding:.25rem 0;background:none;cursor:pointer;text-align:left}.status{display:inline-block;padding:.35rem .45rem;border-radius:.4rem;background:var(--soft);font-size:.72rem;font-weight:800}.status.good{color:#285940;background:#eaf3eb}.status.warn,.warning{background:#fff0db;color:#814812}.warning{display:flex;align-items:center;gap:.4rem;padding:.35rem;margin-top:.5rem;border-radius:.35rem}.review{max-height:540px;overflow:auto}.review thead{position:sticky;top:0;z-index:1}.review-search{width:min(100%,280px)}button:disabled{opacity:.5;cursor:not-allowed}@media(max-width:650px){.head,.section-head{flex-direction:column}.panel{padding:.85rem}.review-search{width:100%}}
</style>
