import { readFileSync, readdirSync, existsSync, unlinkSync } from 'node:fs';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
const root=fileURLToPath(new URL('../',import.meta.url));
const file=relative=>resolve(root,relative);
const seed=JSON.parse(readFileSync(file('src/lib/server/profile-sitemap-ids.json'),'utf8'));
for(const kind of ['players','teams']){
  const ids=seed[kind];
  if(!Array.isArray(ids)||!ids.length||!ids.every((n,i)=>Number.isSafeInteger(n)&&n>0&&(i===0||n>ids[i-1])))throw Error('Missing or invalid existing '+kind+' snapshot; stop before deployment.');
}
for(const path of ['src/routes/sitemap.xml/+server.js','src/routes/[sitemap=sitemap]/+server.js','wrangler.sitemaps.toml','workers/sitemap-refresh.js']){
  if(!existsSync(file(path)))throw Error('Copy the entire patch into the repo first: '+path);
}
const staticDir=file('static');
const names=existsSync(staticDir)?readdirSync(staticDir):[];
if(names.includes('sitemap.xml'))throw Error('Unexpected static/sitemap.xml. Move it out of static before installing.');
const obsolete=names.filter(n=>/^sitemap-(players|teams)(?:-[1-9]\d*)?\.xml$/.test(n));
// Verify each active legacy root against the fallback manifest before removing its static assets.
for(const kind of ['players','teams']){
  const base='sitemap-'+kind+'.xml';
  if(!obsolete.includes(base)){
    if(obsolete.some(n=>n.startsWith('sitemap-'+kind+'-')))throw Error('Incomplete legacy '+kind+' sitemap; no files removed.');
    continue;
  }
  const rootXml=readFileSync(file('static/'+base),'utf8');
  let docs=[rootXml];
  if(/<sitemapindex\b/.test(rootXml)){
    const child=[...rootXml.matchAll(new RegExp('<loc>https://setbound\\.app/(sitemap-'+kind+'-[1-9]\\d*\\.xml)</loc>','g'))].map(m=>m[1]);
    if(!child.length||child.length!==[...rootXml.matchAll(/<loc>/g)].length)throw Error('Invalid legacy index: '+base);
    docs=child.map(n=>readFileSync(file('static/'+n),'utf8'));
  }
  const pattern=new RegExp('<loc>https://setbound\\.app/'+(kind==='players'?'subjects':'teams')+'/([1-9]\\d*)</loc>','g');
  const ids=docs.flatMap(xml=>{
    const matched=[...xml.matchAll(pattern)];
    if(!/<urlset\b/.test(xml)||matched.length!==[...xml.matchAll(/<loc>/g)].length)throw Error('Unexpected legacy XML: '+base);
    return matched.map(m=>Number(m[1]));
  }).sort((a,b)=>a-b);
  if(JSON.stringify(ids)!==JSON.stringify(seed[kind]))throw Error('Legacy XML differs from fallback manifest: '+base+'. No files removed.');
}
for(const name of obsolete){unlinkSync(file('static/'+name));console.log('Replaced static asset with managed route:',name);}
console.log('Profile fallback validated:',seed.players.length,'subjects,',seed.teams.length,'affiliations.');
console.log('No database rows changed. Run the tests/build, then deploy the site and the scheduler.');
