<script>
  let {src=null,fallbackSrc=null,alt='',label='Image unavailable',kind='card',lazy=true}=$props();
  let failed=$state(null);
  let failedFallback=$state(null);
  const current=$derived(src && failed!==src ? src : fallbackSrc && failedFallback!==fallbackSrc ? fallbackSrc : null);
</script>

<div class="pokemon-art" class:logo={kind==='logo'}>
  {#if current}
    <img src={current} {alt} loading={lazy?'lazy':'eager'} decoding="async" referrerpolicy="no-referrer"
      onerror={()=>{if(current===src)failed=src;else failedFallback=current;}} />
  {:else}
    <div class="no-image"><span>{label}</span></div>
  {/if}
</div>

<style>
  .pokemon-art{width:100%;height:100%;display:grid;place-items:center;overflow:hidden}
  img{display:block;width:100%;height:100%;object-fit:contain}
  .logo img{padding:12%;box-sizing:border-box}
  .no-image{width:100%;height:100%;min-height:30px;display:grid;place-items:center;background:linear-gradient(150deg,#f5f5f4,#e9edf0);color:#677481;text-align:center;border-radius:inherit;padding:.3rem;box-sizing:border-box}
  .no-image span{font-size:.67rem;line-height:1.25;overflow-wrap:anywhere}
</style>
