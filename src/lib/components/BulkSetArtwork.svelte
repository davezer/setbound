<script>
  import { onDestroy } from 'svelte';
  let { products = [], onSaved = () => {} } = $props();
  let selectedIds = $state([]);
  let file = $state(null);
  let preview = $state('');
  let busy = $state(false);
  let progress = $state('');
  let error = $state('');
  let results = $state([]);
  const missing = $derived(products.filter(p => !String(p.image_key || '').trim() && !String(p.tcg_logo || '').trim()));
  const targets = $derived(missing.filter(p => selectedIds.includes(Number(p.id))));
  const allowed = ['image/jpeg', 'image/png', 'image/webp', 'image/avif'];

  function toggle(id, checked) {
    selectedIds = checked ? [...new Set([...selectedIds, id])] : selectedIds.filter(value => value !== id);
  }

  function choose(event) {
    if (preview) URL.revokeObjectURL(preview);
    preview = '';
    file = null;
    error = '';
    const chosen = event.currentTarget.files?.[0];
    if (!chosen) return;
    if (!allowed.includes(chosen.type) || chosen.size > 5 * 1024 * 1024 || !chosen.size) {
      error = 'Choose a JPG, PNG, WebP or AVIF image up to 5 MB.';
      event.currentTarget.value = '';
      return;
    }
    file = chosen;
    preview = URL.createObjectURL(chosen);
  }
  onDestroy(() => { if (preview) URL.revokeObjectURL(preview); });

  async function apply() {
    if (busy || !file || !targets.length) return;
    const queue = targets.map(p => ({ id: Number(p.id), name: p.name, published: Boolean(p.published) }));
    const live = queue.filter(p => p.published).length;
    if (!confirm('Apply this photo to ' + queue.length + ' sets without artwork?' +
      (live ? '\n' + live + ' live sets will receive the new photo immediately.' : '') +
      '\nExisting artwork will not be overwritten.')) return;

    const chosen = file;
    busy = true;
    error = '';
    results = [];
    progress = 'Starting upload…';
    let done = 0;
    try {
      for (let offset = 0; offset < queue.length; offset += 10) {
        const batch = queue.slice(offset, offset + 10);
        progress = 'Applying photo to sets ' + (offset + 1) + '–' + (offset + batch.length) + ' of ' + queue.length + '…';
        let output;
        try {
          const form = new FormData();
          form.set('product_ids', JSON.stringify(batch.map(p => p.id)));
          form.set('image', chosen);
          const response = await fetch('/api/admin/products/bulk-artwork', { method: 'POST', body: form });
          const body = await response.json();
          if (!response.ok || !body.ok || !Array.isArray(body.results)) throw Error(body.message || 'Upload failed.');
          output = body.results;
        } catch (err) {
          output = batch.map(p => ({ id: p.id, status: 'failed', message: err?.message || 'Upload failed.' }));
        }
        for (const p of batch) {
          const item = output.find(r => Number(r.id) === p.id);
          const result = item && ['updated', 'skipped', 'failed'].includes(item.status) && (item.status !== 'updated' || item.imageKey)
            ? { ...item, name: p.name }
            : { id: p.id, name: p.name, status: 'failed', message: 'No confirmed result. Retry this set.' };
          results = [...results, result];
          if (result.status !== 'failed') selectedIds = selectedIds.filter(id => id !== p.id);
          if (result.status === 'updated' || (result.status === 'skipped' && (result.imageKey || result.logo))) {
            onSaved({ productId: p.id, imageKey: result.imageKey || null, logo: result.logo });
          }
          done++;
        }
      }
    } finally {
      busy = false;
      progress = done + ' of ' + queue.length + ' processed.';
    }
  }

  const updated = $derived(results.filter(r => r.status === 'updated').length);
  const skipped = $derived(results.filter(r => r.status === 'skipped').length);
  const failed = $derived(results.filter(r => r.status === 'failed').length);
</script>

<details class="bulk-artwork">
  <summary>
    <span><strong>Bulk fallback photo</strong><small>{missing.length.toLocaleString()} visible sets without artwork</small></span>
    <span aria-hidden="true">⌄</span>
  </summary>
  <div class="content">
    <p>Apply one uploaded photo to multiple sets that do not have a product photo or an active set logo. Existing artwork is protected.</p>
    <div class="actions">
      <button type="button" onclick={() => selectedIds = missing.map(p => Number(p.id))} disabled={busy || !missing.length}>Select all visible ({missing.length})</button>
      <button type="button" onclick={() => selectedIds = []} disabled={busy || !selectedIds.length}>Clear selection</button>
      <strong>{targets.length} selected</strong>
    </div>
    {#if missing.length}
      <div class="set-list">
        {#each missing as product (product.id)}
          <label class="set-choice">
            <input type="checkbox" checked={selectedIds.includes(Number(product.id))} disabled={busy} onchange={e => toggle(Number(product.id), e.currentTarget.checked)} />
            <span>{product.name}</span>
            <small>{product.published ? 'Live' : 'Draft'}</small>
          </label>
        {/each}
      </div>
    {:else}
      <p>No visible sets need a photo. Change your filters to find more.</p>
    {/if}
    <div class="upload">
      {#if preview}<img src={preview} alt="Selected fallback artwork" />{/if}
      <label>
        <strong>Choose one image</strong>
        <input type="file" accept="image/jpeg,image/png,image/webp,image/avif" onchange={choose} disabled={busy} />
        <small>JPG, PNG, WebP or AVIF · Up to 5 MB</small>
      </label>
      <button type="button" class="primary" onclick={apply} disabled={busy || !file || !targets.length}>{busy ? 'Applying photo…' : 'Apply photo to ' + targets.length + ' sets'}</button>
    </div>
    {#if error}<p class="error" role="alert">{error}</p>{/if}
    {#if progress}
      <div class="status" aria-live="polite">
        <strong>{progress}</strong>
        <span>{updated} updated · {skipped} skipped · {failed} failed</span>
        {#if !busy && failed}<small>Failed sets remain selected for retry if they are still visible.</small>{/if}
        {#if !busy && skipped}<small>Skipped sets were not overwritten. Refresh the page if their artwork status changed during the upload.</small>{/if}
      </div>
    {/if}
    {#if results.some(r => r.status !== 'updated')}
      <div class="set-list">
        {#each results.filter(r => r.status !== 'updated') as result}
          <div class="result-row"><strong>{result.name}</strong><span>{result.status === 'failed' ? 'Failed' : 'Skipped'} — {result.message}</span></div>
        {/each}
      </div>
    {/if}
  </div>
</details>

<style>
  .bulk-artwork{border:1px solid var(--line-strong,#d5dadd);border-radius:.75rem;margin:.75rem 0;background:#faf9f7;font-size:.8rem;color:var(--ink,#142b3a)}
  summary{display:flex;align-items:center;justify-content:space-between;gap:.8rem;padding:.85rem 1rem;cursor:pointer;list-style:none}
  summary::-webkit-details-marker{display:none}
  summary strong,summary small{display:block}
  small,p{color:var(--muted,#64747b)}
  summary small{margin-top:.2rem;font-size:.72rem}
  .content{padding:.85rem 1rem 1rem;border-top:1px solid var(--line,#e1e4e6);display:grid;gap:.8rem}
  p{margin:0;line-height:1.5}
  .actions{display:flex;align-items:center;gap:.6rem;flex-wrap:wrap}
  button{cursor:pointer;border:1px solid var(--line-strong,#d5dadd);border-radius:.5rem;background:white;padding:.55rem .8rem;font:inherit;font-weight:800;color:inherit}
  button:disabled{cursor:not-allowed;opacity:.45}
  .set-list{max-height:260px;overflow:auto;border:1px solid var(--line,#e1e4e6);border-radius:.5rem;background:white}
  .set-choice{display:grid;grid-template-columns:auto minmax(0,1fr) auto;align-items:center;gap:.65rem;padding:.5rem .75rem;border-bottom:1px solid var(--line,#e1e4e6);cursor:pointer}
  .set-choice:last-child{border-bottom:0}
  .set-choice input{accent-color:var(--ink,#142b3a);width:16px;height:16px}
  .upload{display:flex;flex-wrap:wrap;gap:1rem;align-items:center}
  .upload label{display:grid;gap:.35rem;min-width:0}
  .upload input{max-width:100%;font:inherit}
  .upload img{width:120px;height:75px;object-fit:contain;border:1px solid var(--line,#e1e4e6);border-radius:.5rem;background:white}
  .primary{background:var(--ink,#142b3a);color:#fff;border-color:var(--ink,#142b3a)}
  .status{display:grid;gap:.3rem;background:#fff;border:1px solid var(--line,#e1e4e6);padding:.7rem;border-radius:.5rem}
  .error{color:#a12525}
  .result-row{display:grid;gap:.2rem;padding:.55rem .75rem;border-bottom:1px solid var(--line,#e1e4e6)}
  .result-row span{color:var(--muted,#64747b)}
</style>
