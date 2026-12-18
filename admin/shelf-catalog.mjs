// Public, read-only catalogs. Only the query and the selected provider ID leave this editor.
const CINEMA = 'https://v3-cinemeta.strem.io';
const TV = 'https://api.tvmaze.com';
const IMDB = /^tt[0-9]{6,12}$/;
const text = value => typeof value === 'string' ? value.trim().slice(0,240) : '';
const small = value => Number.isSafeInteger(value) && value>0 && value<=1000000;
const year = value => {
  const n=Number(String(value || '').slice(0,4));
  return n>=1880 && n<=2200 && Number.isInteger(n) ? n : undefined;
};
export const normalize = value => text(value).normalize('NFKD').replace(/\p{M}/gu,'').toLowerCase()
  .replaceAll('ı','i').replace(/[^\p{L}\p{N}]+/gu,' ').trim();

const imdbUrl = id => 'https://www.imdb.com/title/'+id+'/';
const imdbCover = id => ({url:'https://images.metahub.space/poster/medium/'+id+'/img',
  provider:'MetaHub',source:imdbUrl(id)});
function image(url, provider, source, domains) {
  if(!url)return;
  try {
    const u=new URL(url);
    if(u.protocol==='https:' && !u.username && !u.password && domains.includes(u.hostname))
      return {url:u.href,provider,source};
  } catch {}
}
async function request(url,signal,ms=6500) {
  const controller=new AbortController();
  const stop=()=>controller.abort();
  if (signal?.aborted) throw new DOMException('Canceled','AbortError');
  signal?.addEventListener('abort',stop,{once:true});
  const timer=setTimeout(stop,ms);
  try {
    const r=await fetch(url,{signal:controller.signal,referrerPolicy:'no-referrer',credentials:'omit'});
    if(!r.ok)throw new Error('Catalog temporarily unavailable');
    return await r.json();
  } finally {
    clearTimeout(timer);
    signal?.removeEventListener('abort',stop);
  }
}
function fromShow(show) {
  if(!small(show?.id)||!text(show.name))return;
  const imdb=IMDB.test(show.externals?.imdb) ? show.externals.imdb : undefined;
  const credit='https://www.tvmaze.com/shows/'+show.id;
  return {id:imdb ? 'imdb-'+imdb : 'tvmaze-'+show.id, title:text(show.name),kind:'series',
    year:year(show.premiered), imdb, tvmaze:show.id, url:imdb ? imdbUrl(imdb) : credit, credit,
    genres:show.genres?.map(text).filter(Boolean).join(', ')||undefined,
    cover:image(show.image?.medium,'TVmaze',credit,['static.tvmaze.com']) || (imdb ? imdbCover(imdb) : undefined)};
}
function fromCinema(meta,kind) {
  const imdb=meta.imdb_id || meta.id;
  if(!IMDB.test(imdb) || !text(meta.name))return;
  const title=text(meta.name);
  return {id:'imdb-'+imdb,title,kind,year:year(meta.releaseInfo)||year(meta.year)||year(meta.released),
    imdb,url:imdbUrl(imdb),cover:imdbCover(imdb),
    genres:meta.genres?.map(text).filter(Boolean).join(', ')||undefined};
}
async function searchCinema(q,kind,signal) {
  const path=kind==='film'?'movie':'series';
  const data=await request(CINEMA+'/catalog/'+path+'/top/search='+q+'.json',signal,4800);
  return data.metas.slice(0,12).map(m=>fromCinema(m,kind)).filter(Boolean);
}
async function searchShows(q,signal) {
  const data=await request(TV+'/search/shows?q='+q,signal,4800);
  return data.slice(0,12).map(r=>fromShow(r.show)).filter(Boolean);
}
async function searchAnime(q,signal) {
  const data=await request('https://api.jikan.moe/v4/anime?limit=12&q='+q,signal);
  return data.data.flatMap(a=>{
    if(!small(a.mal_id) || !text(a.title))return [];
    const url='https://myanimelist.net/anime/'+a.mal_id+'/';
    return [{id:'mal-'+a.mal_id,kind:'anime',title:text(a.title_english)||text(a.title),
      originalTitle:text(a.title_english)&&a.title_english!==a.title ? text(a.title) : undefined,
      year:year(a.year)||year(a.aired?.from),url,genres:a.genres?.map(g=>text(g.name)).filter(Boolean).join(', '),
      total:a.type!=='Movie' && small(a.episodes) ? a.episodes : undefined,
      cover:image(a.images?.jpg?.large_image_url || a.images?.jpg?.image_url,'MyAnimeList',url,['cdn.myanimelist.net'])}];
  });
}
export async function searchCatalog(input, kind, signal) {
  const value=text(input).slice(0,100);
  if(!value)return [];
  const q=encodeURIComponent(value);
  const jobs=[];
  if(kind==='anime') jobs.push(searchAnime(q,signal));
  if(kind==='film'||kind==='all') jobs.push(searchCinema(q,'film',signal));
  if(kind==='series'||kind==='all') jobs.push(searchShows(q,signal),searchCinema(q,'series',signal));
  const results=await Promise.allSettled(jobs);
  if(signal?.aborted || !results.some(r=>r.status==='fulfilled'))throw new Error('Catalog unavailable');
  const rows=new Map();
  for(const result of results) for(const row of result.value||[]) {
    if(!rows.has(row.id))rows.set(row.id,row);
  }
  const title=normalize(value);
  const rank=row=>normalize(row.title)===title?0:normalize(row.title).startsWith(title+' ')?1:2;
  return [...rows.values()].sort((a,b)=>rank(a)-rank(b)).slice(0,16);
}
// Selection is useful even if a secondary metadata provider is offline.
export async function selectCatalog(item, signal) {
  const result={...item};
  if(item.kind==='film' && IMDB.test(item.imdb)) {
    const data=await request(CINEMA+'/meta/movie/'+item.imdb+'.json',signal,3600).catch(()=>null);
    const details=data?.meta && fromCinema(data.meta,'film');
    if(details?.id===item.id)Object.assign(result,details,{year:details.year||item.year});
  }
  if(item.kind==='series') {
    if(!result.tvmaze && IMDB.test(item.imdb)){
      const show=fromShow(await request(TV+'/lookup/shows?imdb='+item.imdb,signal,3100).catch(()=>null));
      if(show?.imdb===item.imdb)Object.assign(result,show,{year:show.year||item.year});
    }
    if(small(result.tvmaze)){
      const seasons=await request(TV+'/shows/'+result.tvmaze+'/seasons',signal,3400).catch(()=>null);
      if(Array.isArray(seasons)){
        const seen=new Set();
        result.seasons=[];
        for(const s of seasons) {
          if(!small(s.number)||seen.has(s.number))continue;
          seen.add(s.number);
          const url=image(s.image?.medium,'TVmaze',result.credit,['static.tvmaze.com'])?.url;
          result.seasons.push({number:s.number,...(small(s.episodeOrder)?{total:s.episodeOrder}:{}),...(url?{image:url}:{})});
        }
        if(!result.seasons.length)delete result.seasons;
      }
    }
  }
  if(signal?.aborted)throw new DOMException('Canceled','AbortError');
  return JSON.parse(JSON.stringify(result));
}
