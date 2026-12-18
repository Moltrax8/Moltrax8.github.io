export const kindLabels={film:'Film',series:'TV series',anime:'Anime',manhwa:'Manhwa',book:'Book'};
export const statuses={completed:'Completed','in-progress':'In progress',hold:'On hold',planned:'Planned',dropped:'Dropped'};
export const unpack=value=>value?.toJS?.() ?? value;
const whole=value=>Number.isSafeInteger(value) && value>=0 && value<=1000000;
const number=value=>value==='' ? undefined : Number(value);
const compact=value=>JSON.parse(JSON.stringify(value));

export function combineSeasons(a, seasons) {
  const next={...a,seasons,season:undefined,episode:undefined};
  if(!seasons.length)return {...next,count:undefined,total:undefined,seasons:undefined};
  next.count=seasons.reduce((n,s)=>n+s.count,0);
  next.total=seasons.every(s=>s.total>0) ? seasons.reduce((n,s)=>n+s.total,0) : undefined;
  return next;
}
export function applyStatus(old,status) {
  const planned=status==='planned', completed=status==='completed';
  if(!planned&&!completed)return {...old,finished:undefined};
  const change=s=>({...s,count:planned ? 0 : (s.total ?? s.count),status:planned?'planned':'completed'});
  const next={...old};
  if (planned) {
    for(const key of ['season','episode','last','started','finished','repeats'])delete next[key];
  }
  if (old.seasons?.length)return combineSeasons(next,old.seasons.map(change));
  if (old.count!=null||old.total!=null)next.count=planned?0:old.total??old.count;
  return next;
}
export function initialActivity(source,status) {
  if(source?.seasons?.length) {
    return applyStatus(combineSeasons({},source.seasons.map(s=>({...s,count:0}))),status);
  }
  if(source?.total)return applyStatus({count:0,total:source.total},status);
  return {};
}
export function checkActivity(a,status) {
  if(!a)return;
  for(const field of ['count','total','repeats','episode','season']){
    if(a[field]!=null&&!whole(a[field]))throw Error('Use a whole number for '+field+'.');
  }
  if(a.total!=null && (a.total<1||a.count>a.total))throw Error('Progress exceeds the total.');
  if(status==='planned'&&a.count)throw Error('Change the status to In progress before adding activity.');
  if(status==='completed'&&a.total && a.count!==a.total)throw Error('Change the status to In progress, or finish the remaining episodes or chapters.');
  if(a.started && ((a.last&&a.started>a.last)||(a.finished&&a.started>a.finished)))throw Error('Start date must come first.');
  const seen=new Set();
  let sum=0;
  for (const s of a.seasons || []) {
    if(!whole(s.number)||seen.has(s.number))throw Error('Give each season a unique number.');
    seen.add(s.number);
    if(!whole(s.count)||s.total!=null&&(!whole(s.total)||s.total===0||s.count>s.total))throw Error('Check progress for season '+s.number+'.');
    if(s.status==='planned' && s.count)throw Error('Planned seasons cannot have watched episodes.');
    if(s.status==='completed' && s.total && s.count!==s.total)throw Error('Check the status for season '+s.number+'.');
    if(s.image && !/^https:\/\/[^@/]+\/[^\s<>]*$/i.test(s.image))throw Error('Use an HTTPS link for the season poster.');
    sum+=s.count;
  }
  if(seen.size && sum!==a.count)throw Error('Check the season totals.');
}
export function createActivityControl({React},html) {
  const {useEffect,useRef}=React;
  return function ActivityControl({entry,value,onChange}) {
    const data=entry.get('data');
    const source=unpack(data.get('catalog'));
    const kind=data.get('kind') || source?.kind;
    const status=data.get('status') || 'completed';
    const a=unpack(value) || {};
    const change=next=>onChange(compact(next));
    const previous=useRef({id:source?.id,status,kind});
    const selectedHere=useRef(null);
    const seasons=a.seasons || [];
    const serial=kind==='anime'||kind==='series';
    const reading=kind==='manhwa'||kind==='book';
    const unit=reading?'chapters':'episodes';
    useEffect(()=>{
      const before=previous.current;
      previous.current={id:source?.id,status,kind};
      if (before.id!==source?.id && source?.id) {
        selectedHere.current=source.id;
        change(initialActivity(source,status));
      } else if (status!==before.status) {
        const filled=selectedHere.current && selectedHere.current===source?.id && before.status==='completed'
          && a.total && a.count===a.total && !a.started && !a.last && !a.finished;
        change(filled && status==='in-progress' ? initialActivity(source,status) : applyStatus(a,status));
      } else if (before.kind && before.kind!==kind && !serial && !reading) {
        change({...a,count:undefined,total:undefined,seasons:undefined,season:undefined,episode:undefined});
      }
    },[source?.id,kind,status]);
    const set=(key,val)=>change({...a,[key]:val});
    const field=(key,label,min=0)=>html`<label>${label}
      <input type="number" min=${min} step="1" max="1000000" value=${a[key]??''}
        onChange=${e=>set(key,number(e.target.value))} /></label>`;
    const date=(key,label)=>html`<label>${label}<input type="date" value=${a[key]||''}
      onChange=${e=>set(key,e.target.value||undefined)} /></label>`;
    const update=(i,delta)=>{
      const s={...seasons[i],...delta};
      if('status' in delta) {
        if(s.status==='planned')s.count=0;
        if(s.status==='completed'&&s.total)s.count=s.total;
      } else if('count' in delta || 'total' in delta) {
        s.status=s.total&&s.count===s.total?'completed':s.count?'in-progress':undefined;
      }
      change(combineSeasons(a,seasons.map((item,n)=>n===i?s:item)));
    };
    const add=()=>{
      const number=Math.max(0,...seasons.map(s=>s.number||0))+1;
      const next={number,count:seasons.length ? 0 : a.count||0};
      if(!seasons.length && a.total)next.total=a.total;
      change(combineSeasons(a,[...seasons,next]));
    };
    const drop=i=>{
      if(seasons[i].count && !window.confirm('Remove season '+seasons[i].number+' and its episode counts from this draft?'))return;
      change(combineSeasons(a,seasons.filter((_,n)=>n!==i)));
    };
    let issue='';
    try {checkActivity(a,status);}catch(e){issue=e.message;}
    return html`<div className="shelf-lookup watch-progress">
      ${!kind && html`<p>Select a title or type to add progress.</p>`}
      ${(reading || serial) && !seasons.length && html`<div className="progress-grid">
        ${field('count',reading?'Chapters read':'Episodes watched')}
        ${field('total','Total '+unit,1)}
        ${serial && field('season','Last season')}
        ${serial && field('episode','Last episode')}
      </div>`}
      ${serial && seasons.length>0 && html`<div className="progress-seasons">
        <strong>${a.count||0}${a.total?' of '+a.total:''} episodes watched · ${seasons.length} seasons</strong>
        ${seasons.map((s,i)=>html`<div key=${i} className="progress-season">
          ${s.image && html`<img src=${s.image} alt="" width="44" height="64" loading="lazy" referrerPolicy="no-referrer" />`}
          <label>Season<input aria-label=${'Season number '+(i+1)} type="number" min="0" max="1000000"
            value=${s.number??''} onChange=${e=>update(i,{number:number(e.target.value)})} /></label>
          <label>Watched<input aria-label=${'Watched in season '+s.number} type="number" min="0" max=${s.total||1000000}
            value=${s.count??''} onChange=${e=>update(i,{count:number(e.target.value)??0})} /></label>
          <label>Total<input aria-label=${'Total in season '+s.number} type="number" min="1" max="1000000"
            value=${s.total??''} onChange=${e=>update(i,{total:number(e.target.value)})} /></label>
          <label>Activity<select aria-label=${'Activity for season '+s.number} value=${s.status||''}
            onChange=${e=>update(i,{status:e.target.value||undefined})}>
            <option value="">${s.total&&s.count===s.total?'Watched':s.count?'Watching':'Unwatched'}</option>
            ${Object.entries(statuses).map(([v,label])=>html`<option key=${v} value=${v}>${label}</option>`)}
          </select></label>
          <details><summary>Poster and options</summary>
            <label>Poster URL<input type="url" placeholder="https://" value=${s.image||''}
              onChange=${e=>update(i,{image:e.target.value.trim()||undefined})} /></label>
            <button type="button" onClick=${()=>drop(i)}>Remove season</button>
          </details>
        </div>`)}
      </div>`}
      ${serial && html`<button type="button" onClick=${add}>+ Add season</button>`}
      ${issue && html`<p role="alert">${issue}</p>`}
      <details>
        <summary>Dates and ${reading?'rereads':'rewatches'} (optional)</summary>
        <div className="progress-grid">
          ${date('started','Started')}${date('last','Last activity')}${date('finished','Finished')}
          ${field('repeats',reading?'Rereads':'Rewatches')}
        </div>
        <small>These fields appear on the public shelf when filled in.</small>
      </details>
    </div>`;
  };
}
