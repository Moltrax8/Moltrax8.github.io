import { searchCatalog, selectCatalog, normalize } from './shelf-catalog.mjs?v=4';
import { kindLabels, statuses, unpack, checkActivity, initialActivity, createActivityControl } from './shelf-activity.mjs?v=5';

const urlOK=value=>{
  try {const u=new URL(value);return u.protocol==='https:'&&!u.username&&!u.password;}
  catch {return false;}
};
const index=[];
function match(row,other) {
  return !!(row.id && other.id===row.id || row.kind===other.kind && (
    row.imdb && row.imdb===other.imdb && other.kind!=='anime' ||
    normalize(row.title)===normalize(other.title) && Number(row.year||0)===Number(other.year||0)
  ));
}
function boot() {
  const {CMS,html}=window;
  const {useEffect,useRef,useState}=CMS.React;
  const valueOf=(entry,name)=>unpack(entry?.getIn(['data',name]));
  const initial=new Map();
  const seenIndex=fetch('/shelf-index.json',{credentials:'omit',cache:'no-store',referrerPolicy:'no-referrer'})
    .then(r=>r.ok?r.json():[]).then(items=>{if(Array.isArray(items))index.push(...items);}).catch(()=>{});

  function DetailControl({ entry,field,value,onChange,forID }) {
    const name=field.get('name');
    const source=valueOf(entry,'catalog');
    const imported=source?.[name];
    const previous=useRef({imported,source:source?.id});
    useEffect(()=>{
      const before=previous.current;
      previous.current={imported,source:source?.id};
      if (name==='status' || !source?.id || before.source===source.id) return;
      if (value!=null && String(value).trim() && value!==before.imported && !before.source)return;
      const next=imported ?? (name==='year'?null:'');
      if (next!==value) onChange(next);
    },[source?.id,imported]);
    const input=event=>{
      const next=event.target.value;
      onChange(name==='year' ? (next===''?null:Number(next)) : next);
    };
    if(name==='kind'||name==='status'){
      const options=name==='kind'?kindLabels:statuses;
      return html`<select className="shelf-detail" id=${forID} data-detail=${name} value=${value||''} onChange=${input} required>
        ${name==='kind'&&html`<option value="">Choose a type</option>`}
        ${Object.entries(options).map(([v,label])=>html`<option key=${v} value=${v}>${label}</option>`)}
      </select>`;
    }
    if(name==='year')return html`<input className="shelf-detail" data-detail=${name} id=${forID} type="number"
      min="1880" max="2200" step="1" value=${value??''} onChange=${input} />`;
    return html`<input className="shelf-detail" id=${forID} data-detail=${name} type=${name==='url'?'url':'text'}
      value=${value??''} required=${name==='title'} onChange=${input} />`;
  }

  function saveShelf({entry}) {
    if(entry.get('collection')!=='shelf')return;
    let data=entry.get('data');
    const c=unpack(data.get('catalog'))||{};
    const title=String(data.get('title')||c.title||'').trim();
    const kind=data.get('kind')||c.kind;
    const year=data.get('year')||c.year;
    const status=data.get('status')||'completed';
    if(!title||!Object.hasOwn(kindLabels,kind))throw Error('Select a result or enter a title and type.');
    if(!Object.hasOwn(statuses,status))throw Error('Choose a watch or read status.');
    data=data.set('title',title).set('kind',kind).set('status',status);
    if(year!=null && year!==''){
      if(!Number.isInteger(year)||year<1880||year>2200)throw Error('Enter a release year from 1880 to 2200.');
      data=data.set('year',year);
    } else data=data.delete('year');
    const url=String(data.get('url')||c.url||'').trim();
    if(url&&!urlOK(url) || data.get('imageUrl')&&!urlOK(data.get('imageUrl')))
      throw Error('Use HTTPS links without embedded login details.');
    if(url)data=data.set('url',url);
    for(const key of ['genres','originalTitle'])if(!data.get(key)&&c[key])data=data.set(key,c[key]);
    const activity=unpack(data.get('activity')) || initialActivity(c,status);
    checkActivity(activity,status);
    if(!Object.keys(activity).length)data=data.delete('activity');
    else if(!data.get('activity'))data=data.set('activity',activity);
    if(c.id){
      const {seasons,total,...catalog}=c;
      data=data.set('catalog',catalog);
    }else if(!c.title)data=data.delete('catalog');
    const current=initial.get(location.hash);
    const other=index.find(x=>match({title,kind,year,...(c.id ? {id:c.id,imdb:c.imdb} : {})},x)&&!match(current||{},x));
    if(other)throw Error('Already on your shelf. Open “'+other.title+'” to update its activity.');
    return data;
  }

  function CatalogControl({entry,value,onChange,forID}) {
    const existing=unpack(value);
    const [query,setQuery]=useState('');
    const [kind,setKind]=useState('all');
    const [results,setResults]=useState([]);
    const [message,setMessage]=useState('');
    const [busy,setBusy]=useState(false);
    const active=useRef(null);
    const first=useRef({title:valueOf(entry,'title'),kind:valueOf(entry,'kind'),year:valueOf(entry,'year'),...existing});
    const key=location.hash;
    useEffect(()=>{
      initial.set(key,first.current);
      return ()=>{active.current?.abort();initial.delete(key);};
    },[key]);
    function edit(update,next) {
      active.current?.abort();
      update(next);setResults([]);setBusy(false);setMessage('');
    }
    async function run(find,description,apply) {
      active.current?.abort();
      const controller=new AbortController();
      active.current=controller;
      setBusy(true);setMessage(description);
      try {
        const result=await find(controller.signal);
        if(!controller.signal.aborted && active.current===controller)apply(result);
      } catch {
        if(!controller.signal.aborted && active.current===controller)
          setMessage('The catalog did not respond. Retry or fill in the fields manually.');
      } finally {
        if(active.current===controller){ active.current=null;setBusy(false); }
      }
    }
    function search(){
      if(busy||!query.trim())return;
      setResults([]);
      run(async signal=>{
        const [items]=await Promise.all([searchCatalog(query,kind,signal),seenIndex]);return items;
      },'Looking for posters and details…',items=>{
        setResults(items);
        setMessage(items.length?'Select a title to fill in its details.':'No titles found. Try the original title or enter the details below.');
      });
    }
    function select(item) {
      const duplicate=index.find(x=>match(item,x)&&!match(first.current,x));
      if(duplicate){setMessage('Already on your shelf. Edit “'+duplicate.title+'” to change its activity.');return;}
      if(existing?.id && item.id!==existing.id && valueOf(entry,'activity')?.count>0 &&
        !window.confirm('Replace this title and its progress in this draft?'))return;
      run(signal=>selectCatalog(item,signal),'Loading details…',record=>{
        onChange(record);
        setResults([]);
        setMessage(record.cover?.url?'Poster and details selected. Check the activity, then save.':'No poster available. Upload an image below.');
      });
    }
    const detail=item=>[kindLabels[item.kind],item.year,item.genres].filter(Boolean).join(' · ');
    const preview=(item,selected=false)=>item.cover?.url ? html`<img src=${item.cover.url} alt=${selected?'Selected poster for '+item.title:''}
      width=${selected?92:48} height=${selected?136:70} referrerPolicy="no-referrer" loading=${selected?'eager':'lazy'}
      onError=${e=>{e.currentTarget.hidden=true;if(selected)setMessage('Poster could not load. Use an alternative URL or upload a cover.');}} />`
      : html`<span className="missing-cover">No poster</span>`;
    return html`<div className="shelf-lookup">
      <div className="shelf-lookup-controls">
        <input id=${forID} type="search" placeholder="Search by title" value=${query} maxLength="100"
          onChange=${event=>edit(setQuery,event.target.value)}
          onKeyDown=${event=>{if(event.key==='Enter'){event.preventDefault();event.stopPropagation();search();}}} />
        <select aria-label="Search type" value=${kind} onChange=${event=>edit(setKind,event.target.value)}>
          <option value="all">Films and TV</option>
          <option value="film">Films</option>
          <option value="series">TV series</option>
          <option value="anime">Anime</option>
        </select>
        <button type="button" disabled=${busy||!query.trim()} onClick=${search}>Search</button>
      </div>
      ${message && html`<p className="shelf-lookup-status" role="status">${message}</p>`}
      ${results.length>0 && html`<ul className="shelf-lookup-results" aria-label="Matching titles">
        ${results.map(item=>html`<li key=${item.id}>
          <button type="button" disabled=${busy} onClick=${()=>select(item)}>
            ${preview(item)}<span><strong>${item.title}</strong><span>${detail(item)}</span>
            ${index.some(row=>match(item,row))&&html`<small>Already on the shelf</small>`}</span>
          </button>
        </li>`)}
      </ul>`}
      ${existing?.title && html`<div className="shelf-lookup-selected" key=${existing.id}>
        ${preview(existing,true)}
        <div><strong>${existing.title}</strong><span>${detail(existing)}</span></div>
        <button type="button" disabled=${busy} onClick=${()=>{onChange(null);setMessage('Catalog disconnected. You can edit the details and upload your own cover.');}}>Unlink</button>
      </div>`}
    </div>`;
  }

  function ShelfPreview({entry,getAsset}){
    const r=unpack(entry.get('data'));
    const c=r.catalog||{};
    const title=r.title||c.title;
    if(!title)return html`<p style=${{margin:'3rem 1.4rem',fontFamily:'system-ui'}}>Select a title to preview its cover and activity here.</p>`;
    const upload=r.image?getAsset(r.image):null;
    const image=upload?.url || (typeof upload==='string'?upload:null) || r.image || r.imageUrl || c.cover?.url;
    const a=r.activity || {};
    const reading=['manhwa','book'].includes(r.kind);
    const status=r.status==='in-progress' ? (reading?'Reading':'Watching') : r.status==='completed' ? (reading?'Read':'Watched') :
      r.status==='planned' ? (reading?'Plan to read':'Plan to watch') : statuses[r.status];
    const cover=image && (urlOK(image)||image.startsWith('blob:')||image.startsWith('data:image/')||image.startsWith('/images/'));
    return html`<article style=${{padding:'clamp(14px,4vw,32px)',fontFamily:'system-ui',lineHeight:'1.45',overflowWrap:'anywhere'}}>
      ${!r.visible && html`<p>Hidden from the public shelf</p>`}
      <div style=${{display:'flex',alignItems:'flex-start',flexWrap:'wrap',gap:'1.2rem'}}>
        ${cover && html`<img src=${image.startsWith('/')?location.origin+image:image} referrerPolicy="no-referrer"
          style=${{width:'min(40%,195px)',height:'auto',borderRadius:'6px',boxShadow:'0 8px 28px #0002'}} alt=${title+' poster'} />`}
        <div style=${{flex:'1 1 160px'}}>
          <small>${[kindLabels[r.kind],r.year,r.favorite?'Favorite':''].filter(Boolean).join(' · ')}</small>
          <h1 style=${{lineHeight:1.1,margin:'.4rem 0 .8rem',fontSize:'1.65rem'}}>${title}</h1>
          ${r.originalTitle&&html`<p>${r.originalTitle}</p>`}
          ${r.genres&&html`<p>${r.genres}</p>`}
          <strong>${status}${a.count!=null?' · '+a.count+(a.total?' of '+a.total:'')+(reading?' chapters':' episodes'):''}</strong>
          ${a.total&&a.count!=null?html`<progress style=${{display:'block',width:'100%',accentColor:'#a04020'}} max=${a.total} value=${a.count} />`:null}
          ${r.rating?html`<p>${r.rating}/10</p>`:null}
        </div>
      </div>
      ${!cover&&html`<p>No poster yet. Select a search result or upload a cover.</p>`}
      ${r.showNotes && r.notes && html`<p style=${{whiteSpace:'pre-line'}}>${r.notes}</p>`}
      ${a.seasons?.length>0 && html`<h2>By season</h2>`}
      ${a.seasons?.map(s=>html`<p key=${s.number}>Season ${s.number} · ${s.count}${s.total?' of '+s.total:''} episodes</p>`)}
      ${a.started&&html`<p>Started ${a.started}</p>`}
      ${a.last&&html`<p>Last activity ${a.last}</p>`}
      ${a.finished&&html`<p>Finished ${a.finished}</p>`}
    </article>`;
  }
  CMS.registerPreviewTemplate('shelf',ShelfPreview);
  CMS.registerFieldType('shelf-catalog',CatalogControl);
  CMS.registerFieldType('shelf-detail',DetailControl);
  CMS.registerFieldType('shelf-activity',createActivityControl(CMS,html));
  CMS.registerEventListener({name:'preSave',handler:saveShelf});
  CMS.init();
}
if(document.readyState==='loading'||!window.CMS)document.addEventListener('DOMContentLoaded',boot,{once:true});
else boot();
