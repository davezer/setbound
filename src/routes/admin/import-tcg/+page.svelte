<script>
 import { gameFor, catalogTitle, catalogSummary, validateCatalogPack, languageLabel } from '$lib/tcg-catalog.js';
 let {data}=$props();
 let sets=$state.raw([]),issues=$state.raw([]),selected=$state.raw([]),results=$state.raw([]),imported=$state.raw([...data.imported]);
 let busy=$state(false),loading=$state(false),error=$state(''),progress=$state(''),allowArtwork=$state(false),allowMismatch=$state(false),allowLorcana=$state(false),gameFilter=$state('all');
 const key=s=>s.game+':'+s.id;
 const existingMap=$derived(new Map(imported.map(row=>[row.source_key+':'+row.language+':'+row.id,row])));
 const existing=s=>existingMap.get(gameFor(s.game).source+':'+s.language+':'+s.id);
 const summaries=$derived(new Map(sets.map(s=>[key(s),catalogSummary(s)])));
 const summaryFor=s=>summaries.get(key(s));
 const selectedSet=$derived(new Set(selected));
 const visible=$derived(sets.filter(s=>gameFilter==='all'||s.game===gameFilter));
 const selectable=$derived(visible.filter(s=>(!existing(s)||(allowArtwork&&!existing(s).artwork_enabled&&(s.logo||summaryFor(s)?.images)))&&(allowMismatch||!summaryFor(s)?.mismatch)&&(s.game!=='lorcana'||allowLorcana)));
 const selectableKeys=$derived(new Set(selectable.map(key)));
 const queue=$derived(selectable.filter(s=>selectedSet.has(key(s))));
 const games=$derived([...new Set(sets.map(s=>s.game))]);
 const totals=$derived({cards:sets.reduce((n,s)=>n+s.cards.length,0),review:sets.filter(s=>summaryFor(s)?.mismatch).length,pending:sets.filter(s=>!existing(s)).length});
 function toggle(s,checked){selected=checked?[...new Set([...selected,key(s)])]:selected.filter(k=>k!==key(s));}
 async function loadFiles(event){
  const input=event.currentTarget;const files=[...input.files||[]];if(!files.length)return;
  loading=true;error='';results=[];progress='';
  try{
   const map=new Map(sets.map(s=>[key(s),s])),nextIssues=[...issues];
   for(const file of files){
    if(file.size>40*1024*1024)throw Error(file.name+' exceeds 40 MB. Prepare smaller packs.');
    const raw=JSON.parse(await file.text());
    for(const s of validateCatalogPack(raw))map.set(key(s),s);
    for(const issue of Array.isArray(raw.issues)?raw.issues:[])nextIssues.push({name:String(issue.name||issue.id||'Listing'),reason:String(issue.reason||'Could not prepare')});
   }
   sets=[...map.values()];issues=nextIssues;selected=[];gameFilter='all';
  }catch(e){error=e.message||'Unable to load catalog.';}
  finally{loading=false;input.value='';}
 }
 async function hideArtwork(set){
  if(busy||!confirm('Hide source images for '+catalogTitle(set).name+'? Manual product photos and collection records are not changed.'))return;
  busy=true;error='';
  try{
   const response=await fetch('/api/admin/tcg-catalog',{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify({action:'artwork-visibility',game:set.game,setId:set.id,enabled:false})});
   const body=await response.json();
   if(!response.ok||!body.ok)throw Error(body.message||'Unable to hide artwork.');
   imported=imported.map(row=>row.source_key===gameFor(set.game).source&&row.language===set.language&&row.id===set.id?{...row,artwork_enabled:0}:row);
  }catch(e){error=e.message;}finally{busy=false;}
 }
 async function run(){
  if(busy||!queue.length)return;
  const snapshot=[...queue],artwork=allowArtwork,mismatch=allowMismatch;
  if(!confirm('Process '+snapshot.length+' sets? New sets will remain drafts. Existing checklists and collection records will not be replaced.'))return;
  busy=true;results=[];error='';
  try{
   for(let i=0;i<snapshot.length;i++){
    const set=snapshot[i];progress='Processing '+(i+1)+'/'+snapshot.length+' · '+catalogTitle(set).name;
    try{
     const response=await fetch('/api/admin/tcg-catalog',{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify({set,allowMismatch:mismatch,allowArtwork:artwork})});
     const body=await response.json();
     if(!response.ok||!body.ok){const err=Error(body.message||'Import failed');err.stop=[401,403,429,503].includes(response.status)||/daily row (?:read|write) limit|quota exceeded|exceeded.*limit/i.test(err.message);throw err;}
     imported=[...imported.filter(row=>!(row.source_key===gameFor(set.game).source&&row.language===set.language&&row.id===set.id)),{source_key:gameFor(set.game).source,language:set.language,id:set.id,product_id:body.id,slug:body.slug,published:body.published,artwork_enabled:body.artwork_enabled,card_count:body.cards,image_count:body.image_count}];
     results=[...results,{key:key(set),name:set.name,status:body.status,slug:body.slug}];
     selected=selected.filter(k=>k!==key(set));
    }catch(e){results=[...results,{key:key(set),name:set.name,status:'failed',message:e.message||'Unknown error'}];if(e.stop){error='Import paused: '+e.message+' Remaining selected sets can be retried later.';break;}}
   }
  }finally{busy=false;progress='Processed '+results.length+' sets.';}
 }
</script>
<svelte:head><title>TCG catalog import | Setbound Admin</title><meta name="robots" content="noindex,nofollow"/></svelte:head>
<section class="shell admin-tcg">
 <div class="eyebrow">Admin / Catalog</div>
 <h1>TCG catalog import</h1>
 <p>Load prepared catalog packs, review the counts, and import sets as drafts. Large catalogs can exceed daily database limits; a paused import can be resumed without replacing completed sets.</p>
 <a href="/admin">← Admin</a> · <a href="/admin/sets">Manage sets →</a>
 <div class="panel">
  <label class="file"><strong>Choose catalog pack files</strong><input type="file" accept=".json,application/json" multiple onchange={loadFiles} disabled={busy||loading}/></label>
  {#if loading}<p>Reading files…</p>{/if}
  {#if error}<p class="error" role="alert">{error}</p>{/if}
  <div class="stats">
   <div><small>Usable checklists</small><strong>{sets.length.toLocaleString()}</strong></div>
   <div><small>Listed cards</small><strong>{totals.cards.toLocaleString()}</strong></div>
   <div><small>Not imported</small><strong>{totals.pending.toLocaleString()}</strong></div>
   <div><small>Review needed</small><strong>{totals.review}</strong></div>
   <div><small>Unavailable</small><strong>{issues.length}</strong></div>
  </div>
 </div>
 {#if issues.length}<details class="panel"><summary><strong>{issues.length} source listings need review</strong></summary><div class="scroll">{#each issues as issue}<div class="issue"><strong>{issue.name}</strong><small>{issue.reason}</small></div>{/each}</div></details>{/if}
 {#if sets.length}
 <div class="panel">
  <div class="controls">
   <label>Game<select class="input" bind:value={gameFilter} disabled={busy}><option value="all">All games</option>{#each games as game}<option value={game}>{gameFor(game).label}</option>{/each}</select></label>
   <button type="button" onclick={()=>selected=selectable.map(key)} disabled={busy||!selectable.length}>Select all eligible ({selectable.length})</button>
   <button type="button" onclick={()=>selected=[]} disabled={busy||!selected.length}>Clear</button>
  </div>
  <label class="option"><input type="checkbox" bind:checked={allowArtwork} disabled={busy}/> Enable reference card images and set artwork (confirm you are permitted to display them)</label>
  <label class="option"><input type="checkbox" bind:checked={allowMismatch} disabled={busy}/> Allow reviewed source count or printing identity discrepancies</label>
  {#if games.includes('lorcana')}<label class="option"><input type="checkbox" bind:checked={allowLorcana} disabled={busy}/> I have reviewed the Disney Lorcana content usage terms before importing these drafts.</label>{/if}
  <div class="scroll set-list">
   {#each visible as s (key(s))}
    {@const summary=summaryFor(s)}
    {@const row=existing(s)}
    <div class="set-row"><label class="set-choice">
     <input type="checkbox" checked={selectedSet.has(key(s))} disabled={busy||!selectableKeys.has(key(s))} onchange={e=>toggle(s,e.currentTarget.checked)}/>
     <span><strong>{catalogTitle(s).name}</strong><small>{gameFor(s.game).label} · {languageLabel(s.language)} · {s.releaseDate} · {summary.listed} cards · {summary.images} images</small>{#if summary.mismatch}<small class="error">{s.reviewReason || ('Source count '+summary.expected+' differs from listed '+summary.listed+'.')}</small>{/if}</span>
     </label><div class="row-actions"><span class="badge">{row?(row.published?'Live':'Draft'):'New'}</span>{#if row?.artwork_enabled}<button type="button" onclick={()=>hideArtwork(s)} disabled={busy}>Hide source artwork</button>{/if}</div></div>
   {/each}
  </div>
  <button class="primary" type="button" onclick={run} disabled={busy||!queue.length}>{busy?'Importing…':'Process '+queue.length+' sets'}</button>
  {#if progress}<p aria-live="polite">{progress} {results.filter(x=>x.status!=='failed').length} succeeded · {results.filter(x=>x.status==='failed').length} failed.</p>{/if}
  {#if results.some(x=>x.status==='failed')}<div class="scroll">{#each results.filter(x=>x.status==='failed') as r}<div class="issue"><strong>{r.name}</strong><small>{r.message}</small></div>{/each}</div>{/if}
 </div>
 {/if}
</section>
<style>
 .admin-tcg{padding-top:2rem;padding-bottom:5rem;display:grid;gap:1rem}
 h1{font-family:var(--display);font-size:clamp(2rem,5vw,3.8rem);line-height:1.05;margin:0;letter-spacing:-.045em}
 p{margin:0;color:var(--muted)}a{color:var(--blue);font-weight:800;font-size:.8rem}
 .panel{border:1px solid var(--line);border-radius:.8rem;padding:1rem;display:grid;gap:1rem;background:white}
 .file{display:grid;gap:.5rem}.file input{font:inherit}
 .stats{display:grid;grid-template-columns:repeat(5,minmax(0,1fr));gap:.8rem}.stats>div{border:1px solid var(--line);border-radius:.55rem;padding:.75rem}.stats strong{display:block;font-size:1.55rem}.stats small,small{display:block;color:var(--muted);font-size:.73rem}
 .controls{display:flex;align-items:end;gap:.65rem;flex-wrap:wrap}.controls label{display:grid;gap:.25rem;font-size:.72rem;font-weight:800}
 .option{display:flex;align-items:center;gap:.55rem;font-size:.82rem}.option input,.set-row input{width:16px;height:16px;accent-color:var(--ink)}
 button{border:1px solid var(--line-strong);border-radius:.5rem;color:var(--ink);background:white;padding:.65rem .8rem;font:inherit;font-size:.78rem;font-weight:800;cursor:pointer}button:disabled{opacity:.4;cursor:not-allowed}.primary{background:var(--ink);color:white;justify-self:start}
 .scroll{max-height:420px;overflow:auto}.set-list{border:1px solid var(--line);border-radius:.55rem}.set-row{display:grid;grid-template-columns:minmax(0,1fr) auto;align-items:center;gap:.65rem;padding:.7rem;border-bottom:1px solid var(--line);font-size:.82rem}.set-choice{display:grid;grid-template-columns:auto minmax(0,1fr);gap:.65rem;align-items:center}.row-actions{display:flex;gap:.45rem;align-items:center;flex-wrap:wrap;justify-content:flex-end}.row-actions button{font-size:.65rem;padding:.3rem .45rem}.set-row small{margin-top:.2rem}.set-row:last-child{border-bottom:0}.badge{font-size:.7rem;border:1px solid var(--line);padding:.3rem .5rem;border-radius:.35rem}.issue{background:#fff4e2;padding:.65rem;margin:.4rem 0;border-radius:.4rem;font-size:.8rem}.error{color:#a12525}
 @media(max-width:720px){.stats{grid-template-columns:repeat(2,minmax(0,1fr))}}
</style>
