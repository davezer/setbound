// Public browsing taxonomy only. Existing category and product URLs stay canonical.
export const CATALOG_GROUPS = [
  {slug:'sports',name:'Sports Sets',description:'Browse sports trading card checklists by sport.'},
  {slug:'tcg',name:'TCG Sets',description:'Browse trading card game checklists by game and language.'},
  {slug:'non-sports',name:'Non-Sports Sets',description:'Browse entertainment and other non-sports trading card checklists.'}
];
const sports=new Set(['baseball','basketball','football','hockey','soccer','golf','mma','boxing','racing','tennis','lacrosse','cricket','multi-sport','wrestling','rugby','volleyball','cycling','motorsport','olympics','esports']);
const tcg=new Set(['pokemon','one-piece','lorcana','magic-the-gathering','yu-gi-oh','digimon','dragon-ball','flesh-and-blood','star-wars-unlimited','union-arena','gundam','tcg']);
export function catalogGroup(slug){return tcg.has(slug)?'tcg':sports.has(slug)?'sports':'non-sports';}
export function catalogGroupInfo(slug){return CATALOG_GROUPS.find(g=>g.slug===slug)||null;}
export function catalogGroupHref(slug){return '/sets/'+catalogGroup(slug);}
export function groupPredicate(group,alias='s'){
  // Inputs are internal constants, not request parameters.
  const list=values=>[...values].map(v=>"'"+v+"'").join(',');
  return group==='sports'?alias+'.slug IN ('+list(sports)+')':
    group==='tcg'?alias+'.slug IN ('+list(tcg)+')':
    group==='non-sports'?alias+'.slug NOT IN ('+list([...sports,...tcg])+')':'1=1';
}
