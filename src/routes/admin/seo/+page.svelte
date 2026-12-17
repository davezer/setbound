<script>
  import { compareSitemap } from '$lib/seo-dashboard.js';
  import { SITE_URL } from '$lib/seo.js';
  import { productDisplayName } from '$lib/product-display.js';
  let { data, form } = $props();

  const counts = $derived(data.counts);
  const byKind = $derived(Object.fromEntries(data.sitemaps.map(item => [item.kind, item])));
  const totalExpected = $derived(data.sitemaps.reduce((total, item) => total + item.count, 0));
  const queue = $derived(data.queue);
  const profile = $derived(data.profile);
  const options = [
    ['attention', 'Needs review'], ['empty', 'Published without cards'],
    ['notes', 'Missing overview'], ['artwork', 'Missing artwork'],
    ['date', 'Missing release date'], ['published', 'All published sets'], ['drafts', 'Draft sets']
  ];
  const n = value => Number(value).toLocaleString('en-US');
  const utc = value => value ? value.slice(0, 16).replace('T', ' ') + ' UTC' : 'Not recorded yet';
  let checking = $state(false);
  let checks = $state({});
  let verifiedAt = $state('');
  $effect(() => {
    data.checkedAt;
    checks = {};
    verifiedAt = '';
  });

  function queueHref(page, issue = queue.issue, search = queue.search) {
    const params = new URLSearchParams({ issue });
    if (search) params.set('q', search);
    if (page !== 1) params.set('page', String(page));
    if (profile.input) {
      params.set('profile_kind', profile.kind);
      params.set('profile_id', profile.input);
    }
    return '/admin/seo?' + params.toString() + '#review';
  }

  async function fetchSitemap(root, kind, signal) {
    const seen = new Set();
    const locs = [];
    const namespace = 'http://www.sitemaps.org/schemas/sitemap/0.9';
    const childPattern = kind === 'players' ? /^\/sitemap-players-\d+\.xml$/ :
      kind === 'teams' ? /^\/sitemap-teams-\d+\.xml$/ : /^\/sitemap-[a-z0-9-]+\.xml$/;
    async function visit(path, depth = 0) {
      if (depth > 3 || seen.size >= 100 || seen.has(path)) throw Error('Too many sitemap files or a repeated sitemap reference.');
      seen.add(path);
      const response = await fetch(path, { cache: 'no-store', signal });
      if (!response.ok) throw Error('HTTP ' + response.status + ' from ' + path);
      const xml = await response.text();
      if (xml.length > 15_000_000) throw Error('Sitemap exceeds the dashboard check size limit.');
      const document = new DOMParser().parseFromString(xml, 'application/xml');
      const element = document.documentElement;
      if (document.querySelector('parsererror') || element.namespaceURI !== namespace ||
        !['urlset', 'sitemapindex'].includes(element.localName)) throw Error('Invalid sitemap XML in ' + path);
      const index = element.localName === 'sitemapindex';
      for (const child of Array.from(element.children)) {
        if (child.namespaceURI !== namespace || child.localName !== (index ? 'sitemap' : 'url')) throw Error('Unexpected sitemap entry in ' + path);
        const locations = Array.from(child.children).filter(node => node.localName === 'loc' && node.namespaceURI === namespace);
        if (locations.length !== 1 || !locations[0].textContent.trim()) throw Error('Missing or invalid <loc> in ' + path);
        const loc = locations[0].textContent.trim();
        if (index) {
          const nested = new URL(loc);
          if (nested.origin !== SITE_URL || nested.search || nested.hash || nested.username || nested.password || !childPattern.test(nested.pathname)) {
            throw Error('Unexpected child sitemap reference.');
          }
          await visit(nested.pathname, depth + 1);
        } else {
          locs.push(loc);
          if (locs.length > 150_000) throw Error('Sitemap exceeds the dashboard URL limit.');
        }
      }
    }
    await visit(root);
    return locs;
  }

  async function verifySitemaps() {
    if (checking) return;
    checking = true;
    checks = {};
    verifiedAt = '';
    const run = data.checkedAt;
    const expected = data.sitemaps;
    const signal = AbortSignal.timeout(30_000);
    try {
      const result = await Promise.all(expected.map(async item => {
        try {
          const locs = await fetchSitemap(item.path, item.kind, signal);
          const comparison = await compareSitemap(locs, item.kind, item, SITE_URL);
          return [item.kind, comparison];
        } catch (error) {
          return [item.kind, { error: error?.message || 'Could not check sitemap.' }];
        }
      }));
      if (data.checkedAt === run) {
        checks = Object.fromEntries(result);
        verifiedAt = new Date().toISOString();
      }
    } finally { checking = false; }
  }

  function profileStatus(result) {
    if (!result.exists) return result.inSnapshot ? 'Missing profile is still in the snapshot' : 'Profile does not exist';
    if (result.eligible && result.inSnapshot) return 'Eligible · listed in snapshot';
    if (result.eligible) return 'Eligible · missing from snapshot';
    if (result.inSnapshot) return 'Below threshold · still in snapshot';
    return 'Below threshold · not in snapshot';
  }
</script>

<svelte:head>
  <title>SEO health — Setbound Admin</title>
  <meta name="robots" content="noindex,nofollow,noarchive" />
</svelte:head>

<section class="shell seo">
  <header class="heading">
    <div>
      <a class="breadcrumb" href="/admin">← Admin dashboard</a>
      <h1>SEO health</h1>
      <p>Monitor Setbound’s indexable pages, sitemap consistency and content gaps.</p>
    </div>
    <a class="btn btn-secondary" href="https://search.google.com/search-console" target="_blank" rel="noreferrer">Open Search Console ↗</a>
  </header>

  <div class="notice">
    <div><strong>Site readiness, not Google indexing</strong><p>These counts describe Setbound’s own data and sitemap files. Google’s actual indexed pages, clicks and impressions are in Search Console.</p></div>
    <small>Data as of {utc(data.checkedAt)}</small>
  </div>

  <div class="metrics">
    <article class="metric"><span>Indexable set candidates</span><strong>{n(counts.ready_sets)}</strong><small>{n(counts.published_sets)} published · {n(counts.draft_sets)} drafts</small></article>
    <article class="metric"><span>Player / subject snapshot</span><strong>{n(byKind.players.count)}</strong><small>{n(counts.total_subjects)} total identities in D1</small></article>
    <article class="metric"><span>Team / affiliation snapshot</span><strong>{n(byKind.teams.count)}</strong><small>{n(counts.total_teams)} total identities in D1</small></article>
    <article class="metric accent"><span>Expected sitemap URLs</span><strong>{n(totalExpected)}</strong><small>Across three sitemap families</small></article>
  </div>

  <section class="panel">
    <div class="section-head">
      <div><h2>Sitemap health</h2><p>Compare the served XML against the expected URL lists.</p></div>
      <button class="btn btn-primary" type="button" onclick={verifySitemaps} disabled={checking}>{checking ? 'Checking sitemaps…' : 'Verify sitemaps'}</button>
    </div>
    <div class="table-wrap">
      <table class="sitemap-table">
        <thead><tr><th>Sitemap</th><th>Expected URLs</th><th>Served URLs</th><th>Status</th></tr></thead>
        <tbody>
          {#each data.sitemaps as item (item.kind)}
            {@const check = checks[item.kind]}
            <tr>
              <td><strong>{item.label}</strong><a class="sub-link" href={item.path} target="_blank" rel="noreferrer">{item.path} ↗</a></td>
              <td class="num">{n(item.count)}</td>
              <td class="num">{check && !check.error ? n(check.entries) : '—'}</td>
              <td>
                {#if check?.error}<span class="badge warn">Check failed</span><small class="sub-text">{check.error}</small>
                {:else if check?.sameUrls}<span class="badge ok">Exact match</span>
                {:else if check}<span class="badge warn">Mismatch</span><small class="sub-text">{n(check.invalid)} invalid · {n(check.duplicates)} duplicates. URL list differs.</small>
                {:else}<span class="badge neutral">Not checked</span>{/if}
              </td>
            </tr>
          {/each}
        </tbody>
      </table>
    </div>
    <div class="sitemap-bottom" aria-live="polite">
      <span>{verifiedAt ? 'Verified ' + utc(verifiedAt) : checking ? 'Checking XML and comparing URL lists…' : 'Verification runs only when you click the button.'}</span>
      <a href="/robots.txt" target="_blank" rel="noreferrer">View robots.txt ↗</a>
    </div>
    <div class="snapshot">
      <div><strong>Automatic sitemap refresh</strong>
        <p>Sets: {utc(data.automation.setsGeneratedAt)} · refreshed about every 15 minutes.</p>
        <p>Profiles: {utc(data.generatedAt)} · {data.automation.profilesManaged ? 'managed snapshot' : 'original deployment snapshot'}. Eligible profiles meet the {data.minCards}-card / {data.minSets}-set policy.</p>
        {#if data.automation.scan}
          <p role="status">Scan running: {n(data.automation.scan.scanned.players)} subjects and {n(data.automation.scan.scanned.teams)} affiliations checked; {n(data.automation.scan.players)} subjects and {n(data.automation.scan.teams)} affiliations eligible so far. Previous sitemap remains live.</p>
        {:else if !data.automation.profilesManaged}
          <p>Waiting for the first scheduled profile scan to complete.</p>
        {:else}
          <p>Profiles refresh daily in batches. No manual XML commits or deploys required.</p>
        {/if}
        {#if data.automation.setsGeneratedAt && Date.now()-Date.parse(data.automation.setsGeneratedAt)>60*60*1000}
          <p class="feedback warn">Set snapshot is over an hour old. Check the sitemap worker's cron logs.</p>
        {/if}
        {#if data.automation.profilesManaged && Date.now()-Date.parse(data.generatedAt)>30*60*60*1000}
          <p class="feedback warn">Profile snapshot is over 30 hours old. Check the sitemap worker's cron logs.</p>
        {/if}
      </div>
      <div class="command"><span>Background worker</span><code>setbound-sitemaps</code><small>Cloudflare Workers &amp; Pages → setbound-sitemaps → Logs</small></div>
    </div>
  </section>

  <section id="review" class="panel">
    <div class="section-head"><div><h2>Set review queue</h2><p>Missing cards exclude published sets from the sitemap. Other gaps are content improvements, not indexing errors.</p></div><a href="/admin/sets" class="text-link">Manage sets →</a></div>
    <div class="issue-grid">
      <a class:active={queue.issue === 'empty'} class="issue critical" href={queueHref(1,'empty','')}><span>Published without cards</span><strong>{n(counts.empty_sets)}</strong><small>Indexing blocker</small></a>
      <a class:active={queue.issue === 'notes'} class="issue" href={queueHref(1,'notes','')}><span>Missing overview</span><strong>{n(counts.missing_notes)}</strong><small>Content opportunity</small></a>
      <a class:active={queue.issue === 'artwork'} class="issue" href={queueHref(1,'artwork','')}><span>Missing artwork</span><strong>{n(counts.missing_artwork)}</strong><small>Content opportunity</small></a>
      <a class:active={queue.issue === 'date'} class="issue" href={queueHref(1,'date','')}><span>Missing release date</span><strong>{n(counts.missing_dates)}</strong><small>Content opportunity</small></a>
    </div>
    <form class="filters" method="GET" action="/admin/seo#review">
      <label>Review filter<select class="input" name="issue" value={queue.issue}>{#each options as option}<option value={option[0]}>{option[1]}</option>{/each}</select></label>
      <label>Search sets<input class="input" name="q" value={queue.search} placeholder="Year, product, manufacturer, sport…" maxlength="120" /></label>
      {#if profile.input}<input type="hidden" name="profile_kind" value={profile.kind}/><input type="hidden" name="profile_id" value={profile.input}/>{/if}
      <button class="btn btn-primary" type="submit">Apply filters</button>
      <a class="btn btn-secondary" href={queueHref(1,'attention','')}>Reset</a>
    </form>
    <div class="table-wrap">
      <table class="review-table">
        <thead><tr><th>Set</th><th>Status</th><th>Review items</th><th>Actions</th></tr></thead>
        <tbody>
          {#each queue.rows as row (row.id)}
            <tr>
              <td><strong>{row.year} {productDisplayName(row.name, row.year)}</strong><small class="sub-text">{row.sport_name} · {row.manufacturer_name}</small></td>
              <td>{#if !row.published}<span class="badge neutral">Draft</span>{:else if !row.has_cards}<span class="badge warn">Not indexable</span>{:else}<span class="badge ok">Candidate</span>{/if}</td>
              <td><div class="tags">
                {#if !row.has_cards}<span class="badge warn">No cards</span>{/if}
                {#if row.missing_notes}<span class="badge neutral">Overview</span>{/if}
                {#if row.missing_artwork}<span class="badge neutral">Artwork</span>{/if}
                {#if row.missing_date}<span class="badge neutral">Release date</span>{/if}
                {#if row.has_cards && !row.missing_notes && !row.missing_artwork && !row.missing_date}<span class="muted">No gaps in these checks</span>{/if}
              </div></td>
              <td><div class="row-actions"><a href={'/admin/product/' + row.id}>Edit</a>{#if row.published}<a href={'/sets/' + encodeURIComponent(row.slug)} target="_blank" rel="noreferrer">View ↗</a>{:else}<a href={'/admin/sets/preview/' + encodeURIComponent(row.slug)} target="_blank" rel="noreferrer">Preview ↗</a>{/if}</div></td>
            </tr>
          {:else}<tr><td colspan="4" class="empty">No sets match these filters.</td></tr>{/each}
        </tbody>
      </table>
    </div>
    <div class="pager">
      <span>{n(queue.total)} matching sets · Page {n(queue.page)} of {n(queue.totalPages)}</span>
      <div>{#if queue.page > 1}<a class="btn btn-secondary" href={queueHref(queue.page - 1)}>← Previous</a>{/if}{#if queue.page < queue.totalPages}<a class="btn btn-secondary" href={queueHref(queue.page + 1)}>Next →</a>{/if}</div>
    </div>
  </section>

  <section class="panel" id="profile-check">
    <div class="section-head"><div><h2>Check a profile</h2><p>Look up a subject or team ID to compare its current indexing eligibility with the deployed snapshot. No full profile scan runs on this page.</p></div></div>
    <form method="GET" action="/admin/seo#profile-check" class="profile-form">
      <input type="hidden" name="issue" value={queue.issue}/><input type="hidden" name="q" value={queue.search}/><input type="hidden" name="page" value={queue.page}/>
      <label>Profile type<select class="input" name="profile_kind" value={profile.kind}><option value="players">Player / subject</option><option value="teams">Team / affiliation</option></select></label>
      <label>Numeric profile ID<input class="input" name="profile_id" value={profile.input} inputmode="numeric" placeholder="e.g. 2716" required maxlength="16" /></label>
      <button class="btn btn-primary" type="submit">Check profile</button>
    </form>
    <small>Use the number from the end of a subject or team page URL.</small>
    {#if profile.error}<p class="feedback warn" role="alert">{profile.error}</p>{/if}
    {#if profile.result}
      {@const result = profile.result}
      <div class="profile-result">
        <div><strong>{result.exists ? result.name : 'Profile ' + result.id}</strong><p>{profileStatus(result)}</p>{#if result.exists}<a class="text-link" href={result.href} target="_blank" rel="noreferrer">View profile ↗</a>{/if}</div>
        {#if result.exists}<div><strong>{n(result.cards)}</strong><small>Public cards (up to 5,000)</small></div><div><strong>{n(result.sets)}</strong><small>Published sets</small></div>{/if}
        <div><strong>{result.inSnapshot ? 'Listed' : 'Not listed'}</strong><small>Profile manifest</small></div>
      </div>
      {#if result.eligible !== result.inSnapshot}<p class="feedback warn" role="status">Snapshot differs from current eligibility. The next successful automatic profile scan will synchronize it.</p>{/if}
    {/if}
  </section>

  <section class="panel">
    <div class="section-head">
      <div><h2>Legacy URL redirects</h2><p>Only register a missing URL when you know its actual replacement. This existing manual tool does not merge or delete records.</p></div>
      <span class="badge neutral">{n(counts.redirects)} saved</span>
    </div>
    {#if form?.message}<p class="feedback" class:success={form.ok} role="status">{form.message}</p>{/if}
    <form method="POST" action="?/addRedirect" class="redirect-form">
      <label>Missing old path<input class="input" name="old_path" placeholder="/sets/old-checklist-slug" required /></label>
      <label>Existing new path<input class="input" name="new_path" placeholder="/sets/new-checklist-slug" required /></label>
      <button class="btn btn-primary" type="submit">Save permanent redirect</button>
    </form>
    <small>Only matching /sets/... or /subjects/... paths are accepted.</small>
    <div class="table-wrap recent-table">
      <table><thead><tr><th>Old path</th><th>Destination</th><th>Reason</th></tr></thead><tbody>
        {#each data.redirects as row (row.old_path)}
          <tr><td>{row.old_path}</td><td>{row.new_path}</td><td>{row.reason}</td></tr>
        {:else}<tr><td colspan="3" class="empty">No redirects registered yet.</td></tr>{/each}
      </tbody></table>
    </div>
    <small>Showing the 20 most recently updated redirects.</small>
  </section>
</section>

<style>
  .seo{max-width:1420px;padding:2.25rem 0 4rem;display:grid;gap:1.25rem}
  .heading,.section-head{display:flex;align-items:flex-start;justify-content:space-between;gap:1rem}
  .heading{align-items:center}
  .heading h1{font-family:var(--display);font-size:clamp(2rem,4vw,3.3rem);margin:.35rem 0;letter-spacing:-.045em;line-height:1.1}
  .heading p,.section-head p,.snapshot p,.notice p,.profile-result p{color:var(--muted);line-height:1.55;margin:.35rem 0 0;font-size:.87rem}
  .breadcrumb,.text-link,.sitemap-bottom a,.sub-link,.row-actions a{color:var(--blue);font-weight:750;text-decoration:none;font-size:.8rem}
  .breadcrumb:hover,.text-link:hover,.sitemap-bottom a:hover,.sub-link:hover,.row-actions a:hover{text-decoration:underline}
  .notice{display:flex;align-items:center;justify-content:space-between;gap:1rem;background:var(--soft);border:1px solid var(--line);border-radius:.75rem;padding:1rem 1.15rem}
  .notice strong{font-size:.87rem}.notice p{font-size:.8rem}.notice small{white-space:nowrap}
  .metrics,.issue-grid{display:grid;grid-template-columns:repeat(4,minmax(0,1fr));gap:.75rem}
  .metric{background:#fff;border:1px solid var(--line);border-radius:.8rem;padding:1.1rem;display:grid;gap:.4rem;align-content:start}
  .metric strong,.issue strong{font-family:var(--display);font-size:clamp(1.6rem,3.2vw,2.5rem);line-height:1.1;letter-spacing:-.045em;font-variant-numeric:tabular-nums}
  .metric>span,.issue>span{font-size:.82rem;color:var(--muted);font-weight:750}.metric.accent{background:#edf3f6;border-color:#d7e2e7}
  .metric small,small,.sub-text{font-size:.76rem;line-height:1.45;color:var(--muted)}
  .panel{background:#fff;border:1px solid var(--line);border-radius:1rem;padding:1.3rem;display:grid;gap:1rem;scroll-margin-top:6rem;min-width:0}
  h2{font-family:var(--display);font-size:1.3rem;margin:0;letter-spacing:-.025em}
  .section-head .btn,.heading .btn{white-space:nowrap}
  .table-wrap{border-radius:.65rem;margin:0}
  .sitemap-table{min-width:640px}.review-table{min-width:710px}.recent-table table{min-width:550px}
  th,td{font-size:.82rem;padding:.75rem .9rem}th{font-size:.67rem}
  .num{font-variant-numeric:tabular-nums;white-space:nowrap;font-weight:750}
  .sub-link,.sub-text{display:block;margin-top:.2rem;overflow-wrap:anywhere}
  .badge{display:inline-block;border-radius:.38rem;font-size:.7rem;font-weight:800;padding:.33rem .48rem;white-space:nowrap}
  .badge.ok{color:#24563f;background:#e8f2ed}.badge.warn{color:#8c461c;background:#fff0dc}.badge.neutral{color:#4b6272;background:#edf1f3}
  .sitemap-bottom,.pager{display:flex;align-items:center;justify-content:space-between;gap:.75rem;font-size:.77rem;color:var(--muted)}
  .snapshot{background:var(--soft);border-radius:.65rem;padding:1rem;display:grid;grid-template-columns:1fr minmax(225px,auto);gap:1.2rem;align-items:center}
  .snapshot strong,.command span{font-size:.85rem;font-weight:800}
  .command{display:grid;gap:.35rem;min-width:0}.command code{font-size:.77rem;overflow-wrap:anywhere;background:#fff;border:1px solid var(--line);border-radius:.35rem;padding:.5rem;color:var(--ink)}
  .issue{border:1px solid var(--line);background:#fff;border-radius:.65rem;padding:.9rem;text-decoration:none;display:grid;gap:.35rem;transition:border-color .15s,background .15s}
  .issue:hover,.issue.active{border-color:var(--blue);background:#f0f5f7}.issue.critical strong{color:#a05a35}.issue small{font-size:.72rem}
  .issue strong{font-size:1.85rem}
  .filters,.profile-form,.redirect-form{display:grid;grid-template-columns:minmax(170px,1fr) minmax(210px,2fr) auto auto;align-items:end;gap:.7rem}
  .profile-form,.redirect-form{grid-template-columns:1fr 1fr auto}
  .filters .btn,.profile-form .btn,.redirect-form .btn{white-space:nowrap}
  .tags,.row-actions{display:flex;align-items:center;gap:.4rem;flex-wrap:wrap}
  .row-actions{gap:.85rem;white-space:nowrap}.pager>div{display:flex;gap:.5rem}
  .empty{text-align:center;color:var(--muted);padding:1.5rem}
  .profile-result{border:1px solid var(--line);padding:1rem;border-radius:.65rem;display:grid;grid-template-columns:2fr 1fr 1fr 1fr;gap:1rem;background:var(--soft)}
  .profile-result>div{display:grid;gap:.3rem;align-content:start;min-width:0}
  .profile-result strong{overflow-wrap:anywhere;font-size:1.1rem}
  .feedback{padding:.85rem;background:#fff4e2;color:#74491d;border-radius:.5rem;margin:0;font-size:.85rem;overflow-wrap:anywhere}
  .feedback.success{background:#e8f2ed;color:#24563f}
  button:disabled{opacity:.6;cursor:wait}
  td{overflow-wrap:anywhere}
  @media(max-width:950px){.metrics,.issue-grid{grid-template-columns:repeat(2,1fr)}.filters{grid-template-columns:1fr 1fr}.snapshot{grid-template-columns:1fr}.notice{align-items:flex-start;flex-direction:column}.profile-result{grid-template-columns:1fr 1fr}}
  @media(max-width:650px){.seo{padding:1.25rem 0 3rem;gap:.85rem}.heading,.section-head{flex-direction:column;align-items:stretch}.heading .btn,.section-head .btn{align-self:flex-start}.panel{padding:.85rem}.metrics,.issue-grid{gap:.5rem}.metric,.issue{padding:.75rem}.filters,.profile-form,.redirect-form{grid-template-columns:1fr}.pager{align-items:flex-start;flex-direction:column}.sitemap-bottom{align-items:flex-start;flex-direction:column}.profile-result{grid-template-columns:1fr 1fr}.notice small{white-space:normal}}
</style>

