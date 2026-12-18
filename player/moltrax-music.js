// Moltrax Music. This read-only web component never receives a device key.
const icons={
  collapse:'M5 12h14',
  close:'M5 5l14 14M5 19 19 5',
  out:'M5 19 19 5M6 5h13v13',
  history:'M4 4v6h5m-4.8-.8A8.5 8.5 0 1 1 4 15M12 7v5l3 2',
  drag:'M8 5h.6M8 12h.6M8 19h.6M15 5h.6M15 12h.6M15 19h.6',
  note:'M9 18V5l12-2v13M9 18a3.5 3 0 1 1-7 0a3.5 3 0 0 1 7 0m12-2a3.5 3 0 1 1-7 0a3.5 3 0 0 1 7 0',
  corner:'M5 15V5h10M5 5l13 13',
  reset:'M4 4v6h6M4 10a8 8 0 1 1 1.1 6.4'
};
const icon=(name,size=19)=>`<svg width="${size}" height="${size}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="${name==='drag'?3.6:1.9}" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="${icons[name]}" /></svg>`;
const bars='<span class="bars" aria-hidden="true"><i></i><i></i><i></i><i></i><i></i></span>';
const record=`<span class="record" aria-hidden="true">
  <span class="grooves"></span>
  <span class="label">${icon('note',27)}<img alt="" referrerpolicy="no-referrer" hidden /></span>
  <span class="listen">${icon('out',24)}</span>
</span>`;
const shell=`
  <aside class="stage" aria-label="Music" hidden>
    <div class="float">
      <div class="surface">
        <button class="mini" aria-label="Show music panel" hidden>${record}${bars}</button>
        <div class="deck">
          <a class="art" target="_blank" rel="noopener noreferrer" draggable="false" aria-label="Find track on Spotify">${record}</a>
          <div class="content">
            <div class="eyebrow">${bars}<span data-status></span></div>
            <div class="metadata" role="status" aria-atomic="true">
              <strong dir="auto"></strong><span dir="auto"></span>
            </div>
            <div class="timing" hidden>
              <span data-at></span><span class="track"><i></i></span><span data-end></span>
            </div>
            <a class="find" target="_blank" rel="noopener noreferrer" draggable="false">Find on Spotify ${icon('out',12)}</a>
          </div>
          <div class="actions">
            <button class="collapse" title="Minimize" aria-label="Minimize music panel">${icon('collapse')}</button>
            <button class="move" title="Drag, use arrow keys or choose a corner" aria-label="Move music panel" aria-controls="placement" aria-expanded="false" aria-describedby="hint">${icon('drag',17)}</button>
            <button class="history" title="Recent tracks" aria-controls="recent" aria-expanded="false" aria-label="Recent tracks">${icon('history')}</button>
          </div>
          <span id="hint" class="sr">Drag anywhere on the panel, press arrow keys to move or select a position. Home resets the position.</span>
        </div>
      </div>
      <section class="drawer" id="recent" aria-labelledby="recent-title" hidden>
        <header><h2 id="recent-title">Recent tracks</h2><button aria-label="Close recent tracks">${icon('close',17)}</button></header>
        <ol></ol>
      </section>
      <section class="drawer" id="placement" aria-labelledby="placement-title" hidden>
        <header><h2 id="placement-title">Move to a corner</h2><button aria-label="Close positions">${icon('close',17)}</button></header>
        <div class="positions">
          ${['Top left','Top right','Bottom left','Bottom right'].map((a,i)=>`<button data-corner="${i}" aria-label="${a}" title="${a}">${icon('corner')}</button>`).join('')}
        </div>
        <div class="utility">
          <button class="reset">${icon('reset',15)} Reset</button>
          <button class="hide" hidden>Hide panel</button>
        </div>
      </section>
    </div>
  </aside>`;
const clamp=(x,min,max)=>Math.max(min,Math.min(x,max));
const time=ms=>Math.floor(ms/60000)+':'+String(Math.floor(ms/1000)%60).padStart(2,'0');
const valid=s=>s && [s.artist,s.title].every(x=>typeof x==='string' && x.trim() && x.length<=200);
const id=s=>JSON.stringify([s.title,s.artist,s.cover||'']);
function picture(image,src) {
  if(image.getAttribute('src')===src)return;
  image.hidden=true;
  if(!src){image.removeAttribute('src');return;}
  image.onload=()=>{image.hidden=false;};
  image.onerror=()=>{image.hidden=true;};
  image.src=src;
}
class MoltraxMusic extends HTMLElement {
  constructor(){
    super();
    const root=this.attachShadow({mode:'open'});
    root.innerHTML=shell;
    const sheet=document.createElement('link');
    sheet.rel='stylesheet';
    sheet.href=new URL('./moltrax-music.css?v=1',import.meta.url).href;
    this.ready=new Promise(resolve=>{sheet.onload=()=>resolve(true);sheet.onerror=()=>resolve(false);});
    root.prepend(sheet);
  }
  async connectedCallback(){
    this.session?.abort();
    const session=this.session=new AbortController();
    if(await this.ready && !session.signal.aborted)this.start(session.signal);
  }
  disconnectedCallback(){this.session?.abort();}
  async readFeed(url,signal){
    const response=await fetch(url,{cache:'no-store',credentials:'omit',mode:'cors',redirect:'error',referrerPolicy:'no-referrer',signal});
    if(!response.ok)throw Error();
    return response.json();
  }
  artwork(song,url){
    return /^[a-f0-9]{64}$/.test(song.cover)?new URL('/art/'+song.cover+'.jpg',url).href:'';
  }
  start(signal){
    const host=this;
    let url;
    try{url=new URL(this.getAttribute('src'));}catch{return;}
    if(url.protocol!=='https:'||url.search||url.hash||url.username||url.password||url.port||url.pathname!=='/music')return;
    const root=this.shadowRoot;
    const $=s=>root.querySelector(s);
    const on=(el,event,fn,options={})=>el.addEventListener(event,fn,{...options,signal});
    const stage=$('.stage'),panel=$('.float'),face=$('.surface'),deck=$('.deck'),mini=$('.mini');
    const grip=$('.move'),history=$('.history'),collapse=$('.collapse'),reset=$('.reset');
    const recent=$('#recent'),placement=$('#placement');
    const restore=document.getElementById(this.getAttribute('restore')||'');
    const docks=(this.getAttribute('dock')||'').split(/\s+/).filter(Boolean).map(v=>document.getElementById(v)).filter(Boolean);
    const dark=matchMedia('(prefers-color-scheme:dark)');
    const reduced=matchMedia('(prefers-reduced-motion:reduce)');
    const doc=document.documentElement;
    const motion=()=>!reduced.matches&&!doc.hasAttribute('data-still')&&!document.hidden;
    const scheme=()=>{
      const mode=this.getAttribute('theme')||doc.dataset.scene||doc.dataset.theme;
      this.toggleAttribute('light',mode==='light'||(mode!=='dark'&&!dark.matches));
      this.toggleAttribute('still',!motion());
      if(!motion()){for(const a of root.getAnimations?.()||[])a.cancel();}
    };
    const observe=new MutationObserver(scheme);
    observe.observe(doc,{attributes:true,attributeFilter:['data-theme','data-scene','data-still']});
    observe.observe(this,{attributes:true,attributeFilter:['theme']});
    on(dark,'change',scheme);on(reduced,'change',scheme);scheme();
    const key='moltrax-music:position:1'+(host.localName==='music-sample'?':sample':'');
    let preferences={};
    try{preferences=JSON.parse(localStorage.getItem(key)||'{}')||{};}catch{}
    const save=()=>{
      try{localStorage.setItem(key,JSON.stringify({x:ratio?.x,y:ratio?.y,mini:small,hide:hidden}));}catch{}
    };
    let ratio=[preferences.x,preferences.y].every(Number.isFinite)?
      {x:clamp(preferences.x,0,1),y:clamp(preferences.y,0,1)}:null;
    let small=typeof preferences.mini==='boolean'?preferences.mini:this.hasAttribute('compact');
    let hidden=!!restore&&preferences.hide===true;
    let coords={x:0,y:0},drag=null,limit={x:0,y:0},drawer=null,focusReturn=null;
    let available=false, request, next=0, expire=0, tick=0, retry=30000, lastSong='', lastList='';
    let liveUntil=0, start=0,live=null,prior=[];
    let pendingFrame=0,settle,entrance,suppressClick=0;
    const cover=s=>host.artwork(s,url);
    const search=s=>'https://open.spotify.com/search/'+encodeURIComponent(s.title+' '+s.artist);
    function place(x,y){
      coords={x:clamp(Math.round(x),0,limit.x),y:clamp(Math.round(y),0,limit.y)};
      panel.style.transform='translate3d('+coords.x+'px,'+coords.y+'px,0)';
    }
    function bounds(){
      limit={x:Math.max(0,stage.clientWidth-panel.offsetWidth),y:Math.max(0,stage.clientHeight-face.offsetHeight)};
    }
    function align(){
      if(stage.hidden)return;
      const docked=docks.length>0&&!ratio&&!small&&!hidden;
      if(host.hasAttribute('docked')!==docked)host.toggleAttribute('docked',docked);
      bounds();
      const target=ratio||{x:1,y:1};
      const dock=docked&&docks.find(el=>el.getClientRects().length);
      if(dock&&window.scrollY<220){
        const rect=dock.getBoundingClientRect();
        const y=rect.top+rect.height/2+window.scrollY-stage.getBoundingClientRect().top-face.offsetHeight/2;
        const f=clamp((window.scrollY-45)/175,0,1);
        const blend=motion()?f*f*(3-2*f):Number(f>0.5);
        place(limit.x*(.5+blend*.5),Math.min(limit.y,y)*(1-blend)+limit.y*blend);
      }else place(limit.x*target.x,limit.y*target.y);
      if(drawer){
        const above=coords.y,below=limit.y-coords.y;
        const up=above>=below;
        const space=Math.max(above,below);
        const tight=space<Math.min(210,drawer.scrollHeight+10);
        drawer.toggleAttribute('data-up',up);
        drawer.toggleAttribute('data-overlay',tight);
        drawer.style.maxHeight=(tight?stage.clientHeight:space-9)+'px';
        if(tight){
          const off=clamp(coords.y,0,stage.clientHeight-drawer.offsetHeight);
          drawer.style.top=(off-coords.y)+'px';
        }else drawer.style.removeProperty('top');
      }
    }
    function position(){
      pendingFrame=0;
      const viewport=window.visualViewport;
      if(viewport){
        stage.style.setProperty('--vw',viewport.width+'px');
        stage.style.setProperty('--vh',viewport.height+'px');
        stage.style.setProperty('--vx',viewport.offsetLeft+'px');
        stage.style.setProperty('--vy',viewport.offsetTop+'px');
      }
      if(!drag)align();
    }
    function schedule(){
      if(!pendingFrame)pendingFrame=requestAnimationFrame(position);
    }
    const observer=new ResizeObserver(schedule);
    observer.observe(face);observer.observe(stage);
    on(window,'resize',schedule);
    if(docks.length){
      let past=window.scrollY>=220;
      on(window,'scroll',()=>{
        if(!ratio&&!small&&!drawer && (!past||window.scrollY<220))schedule();
        past=window.scrollY>=220;
      },{passive:true});
      document.fonts?.ready.then(()=>{if(!signal.aborted)schedule();});
    }
    if(window.visualViewport){
      on(visualViewport,'resize',schedule);on(visualViewport,'scroll',schedule);
    }
    function remember(){
      ratio={x:limit.x?coords.x/limit.x:.5,y:limit.y?coords.y/limit.y:.5};
      host.removeAttribute('docked');
      save();
    }
    function land(old,kind='slide'){
      settle?.cancel();
      if(!motion())return;
      const dx=old.x-coords.x,dy=old.y-coords.y;
      const tilt=kind==='drop'?clamp(dx*.07,-3,3):0;
      if(kind==='slide' && !dx && !dy)return;
      settle=face.animate([
        {transform:'translate('+dx+'px,'+dy+'px) rotate('+tilt+'deg) scale('+(kind==='drop'?'1.034':'1')+')'},
        {transform:'translate(0,0) scale(1)'}
      ],{duration:kind==='drop'?300:285,easing:kind==='drop'?'cubic-bezier(.18,.92,.3,1.16)':'cubic-bezier(.2,.85,.28,1)'});
    }
    function close(back=false){
      if(!drawer)return;
      drawer.hidden=true;
      drawer=null;
      focusReturn.setAttribute('aria-expanded','false');
      if(back)focusReturn.focus({preventScroll:true});
      focusReturn=null;
    }
    function open(el,trigger){
      if(drawer===el){close(true);return;}
      close();
      focusReturn=trigger;drawer=el;
      trigger.setAttribute('aria-expanded','true');
      el.hidden=false;el.scrollTop=0;align();
      el.querySelector('button').focus({preventScroll:true});
    }
    on(grip,'click',()=>open(placement,grip));
    on(history,'click',()=>open(recent,history));
    for(const b of root.querySelectorAll('.drawer header button'))on(b,'click',()=>close(true));
    on(document,'pointerdown',e=>{if(drawer&&!e.composedPath().includes(this))close();});
    on(document,'keydown',e=>{if(e.key==='Escape' && drawer){e.preventDefault();close(true);}});
    for(const button of root.querySelectorAll('[data-corner]')){
      on(button,'click',()=>{
        close(true);const old=coords;const n=Number(button.dataset.corner);
        ratio={x:n%2,y:Math.floor(n/2)};align();save();land(old);
      });
    }
    function home(){
      close(true);const old=coords;ratio=null;align();save();land(old);
    }
    on(reset,'click',home);
    function show(){
      const was=stage.hidden;
      stage.hidden=!available||hidden;
      if(restore)restore.hidden=!available||!hidden;
      if(stage.hidden){host.removeAttribute('docked');close();return;}
      mini.hidden=!small;deck.hidden=small;panel.toggleAttribute('data-mini',small);
      position();
      if(was && motion()){
        entrance?.cancel();
        entrance=face.animate([{transform:'translateY(10px) scale(.95)',opacity:0},{transform:'none',opacity:1}],{duration:360,easing:'cubic-bezier(.16,.85,.32,1.12)'});
      }
    }
    function toggleMini(value){
      const old=coords;
      close();small=value;show();save();
      (small?mini:grip).focus({preventScroll:true});land(old);
    }
    on(collapse,'click',()=>toggleMini(true));on(mini,'click',()=>toggleMini(false));
    if(restore){
      $('.hide').hidden=false;
      on($('.hide'),'click',()=>{close();hidden=true;show();save();restore.focus({preventScroll:true});});
      on(restore,'click',()=>{hidden=false;small=false;show();save();grip.focus({preventScroll:true});});
    }
    const keys={ArrowLeft:[-1,0],ArrowRight:[1,0],ArrowUp:[0,-1],ArrowDown:[0,1]};
    for(const el of [grip,mini])on(el,'keydown',e=>{
      if(e.altKey||e.metaKey||e.ctrlKey)return;
      if(e.key==='Home'){e.preventDefault();home();return;}
      const v=keys[e.key];if(!v)return;
      e.preventDefault();close();settle?.cancel();
      const delta=e.shiftKey?48:12;
      place(coords.x+v[0]*delta,coords.y+v[1]*delta);remember();
    });
    on(face,'dragstart',e=>e.preventDefault());
    on(face,'pointerdown',e=>{
      if(!e.isPrimary||e.button!==0||drag||e.target.closest('.history,.collapse'))return;
      if(!e.target.closest('.move'))close();
      const rect=face.getBoundingClientRect(),box=stage.getBoundingClientRect();
      settle?.cancel();entrance?.cancel();
      if(!drawer)place(rect.left-box.left,rect.top-box.top);
      drag={id:e.pointerId,x:e.clientX,y:e.clientY,ox:coords.x,oy:coords.y,px:e.clientX,py:e.clientY,stamp:e.timeStamp,vx:0,vy:0,moved:false};
    });
    on(window,'pointermove',e=>{
      if(!drag||drag.id!==e.pointerId)return;
      const d=drag,dx=e.clientX-d.x,dy=e.clientY-d.y;
      if(!d.moved && Math.hypot(dx,dy)<5)return;
      if(!d.moved){
        close();d.moved=true;
        face.setPointerCapture(e.pointerId);
        panel.setAttribute('data-grab','');
      }
      const dt=Math.max(10,e.timeStamp-d.stamp);
      d.vx=.35*d.vx+.65*(e.clientX-d.px)/dt;
      d.vy=.35*d.vy+.65*(e.clientY-d.py)/dt;
      d.px=e.clientX;d.py=e.clientY;d.stamp=e.timeStamp;
      place(d.ox+dx,d.oy+dy);
      if(motion())face.style.setProperty('--tilt',clamp(d.vx*2,-3,3)+'deg');
    });
    function release(e){
      if(!drag||e.pointerId!=null&&e.pointerId!==drag.id)return;
      const d=drag;drag=null;
      if(!d.moved)return;
      panel.removeAttribute('data-grab');face.style.removeProperty('--tilt');
      suppressClick=performance.now()+280;
      const old=coords;
      if(e.type==='pointerup'&&motion()&&e.timeStamp-d.stamp<90){
        place(coords.x+clamp(d.vx*36,-52,52),coords.y+clamp(d.vy*36,-52,52));
      }
      remember();land(old,'drop');
    }
    for(const name of ['pointerup','pointercancel','blur'])on(window,name,release);
    // A touch starts with implicit capture on the exact child under the finger.
    // Moving capture to the surface releases that child and bubbles a second event.
    on(face,'lostpointercapture',e=>{if(e.target===face)release(e);});
    on(face,'click',e=>{
      if(e.detail && performance.now()<suppressClick){e.preventDefault();e.stopImmediatePropagation();suppressClick=0;}
    },{capture:true});
    // Avoid hiding focused controls behind the floating panel.
    on(document,'focusin',e=>{
      if(e.composedPath().includes(this)||stage.hidden)return;
      close();
      const el=e.target;
      if(!el?.matches?.(':focus-visible') || el.closest('dialog') || el===document.body)return;
      requestAnimationFrame(()=>{
        if(stage.hidden||drag)return;
        const r=el.getBoundingClientRect(),b=face.getBoundingClientRect();
        if(r.height<b.height*2.5 && r.bottom>b.top && r.top<b.bottom && r.right>b.left && r.left<b.right)
          place(coords.x,coords.y>limit.y/2?0:limit.y);
      });
    });

    const timing=$('.timing'),track=$('.track i'),at=$('[data-at]'),end=$('[data-end]');
    const showTime=()=>{
      clearTimeout(tick);
      if(document.hidden||!live||timing.hidden||hidden||small)return;
      const elapsed=clamp(Math.round(performance.now()-start),0,live.durationMs);
      at.textContent=time(elapsed);
      track.style.transform='scaleX('+(elapsed/live.durationMs)+')';
      if(elapsed<live.durationMs)tick=window.setTimeout(showTime,1020-elapsed%1000);
    };
    function draw(song,songs){
      live=song;prior=songs;
      const selected=song||songs[0];
      available=!!selected;
      if(!selected){
        clearTimeout(tick);lastSong=lastList='';show();
        root.querySelectorAll('img').forEach(img=>picture(img,''));
        $('.metadata strong').textContent=$('.metadata span').textContent='';
        $('.art').removeAttribute('href');$('.find').removeAttribute('href');
        $('ol').replaceChildren();return;
      }
      panel.toggleAttribute('data-live',!!song);
      const status=song?'Now playing':'Last played';
      $('[data-status]').textContent=status;
      const fingerprint=id(selected);
      if(lastSong!==fingerprint){
        const label=selected.title+' · '+selected.artist;
        $('.metadata strong').textContent=selected.title;
        $('.metadata span').textContent=selected.artist;
        $('.metadata').title=label;
        $('.art').href=$('.find').href=search(selected);
        $('.art').title='Find on Spotify · '+label;
        $('.art').setAttribute('aria-label','Find '+label+' on Spotify (opens in a new tab)');
        mini.setAttribute('aria-label','Show music panel · '+label);
        for(const img of root.querySelectorAll('.record img'))picture(img,cover(selected));
        if(lastSong&&motion()&&!stage.hidden&&!small){
          for(const el of root.querySelectorAll('.metadata,.art .label')){
            el.getAnimations().forEach(a=>a.cancel());
            el.animate([{opacity:.25,transform:'translateY(4px)'},{opacity:1,transform:'none'}],{duration:275,easing:'ease-out'});
          }
        }
        lastSong=fingerprint;
      }
      const timed=song&&Number.isSafeInteger(song.durationMs)&&song.durationMs>=1000&&song.durationMs<=86400000
        &&Number.isSafeInteger(song.positionMs)&&song.positionMs>=0&&song.positionMs<=song.durationMs;
      timing.hidden=!timed;
      $('.find').hidden=!!timed;
      if(timed){start=performance.now()-song.positionMs;end.textContent=time(song.durationMs);}
      const rest=songs.slice(song?0:1,5);
      const key=rest.map(id).join();
      if(key!==lastList){
        lastList=key;
        const items=rest.map(s=>{
          const li=document.createElement('li'),a=document.createElement('a');
          const art=document.createElement('span'),img=new Image();
          art.className='tiny';art.innerHTML=icon('note',17);img.referrerPolicy='no-referrer';img.alt='';img.hidden=true;
          art.append(img);picture(img,cover(s));
          const copy=document.createElement('span'),title=document.createElement('strong'),artist=document.createElement('span');
          title.dir=artist.dir='auto';title.textContent=s.title;artist.textContent=s.artist;
          copy.className='tiny-info';copy.append(title,artist);
          a.href=search(s);a.target='_blank';a.rel='noopener noreferrer';
          a.title='Find on Spotify · '+s.title+' · '+s.artist;a.setAttribute('aria-label',a.title+' (opens in a new tab)');
          a.append(art,copy);a.insertAdjacentHTML('beforeend',icon('out',15));li.append(a);return li;
        });
        const focused=$('ol').contains(root.activeElement);
        $('ol').replaceChildren(...items);
        if(focused)recent.querySelector('button').focus({preventScroll:true});
      }
      if(!rest.length&&drawer===recent)close(true);
      history.disabled=!rest.length;
      show();showTime();
    }
    const expiry=()=>{
      if(live&&Date.now()>=liveUntil){
        const finished=live;
        draw(null,[finished,...prior.filter(s=>id(s)!==id(finished))].slice(0,5));
      }
    };
    async function refresh(){
      clearTimeout(next);request?.abort();
      if(document.hidden||signal.aborted)return;
      expiry();
      const current=request=new AbortController();
      const timer=window.setTimeout(()=>current.abort(),6500);
      let delay=retry;
      try{
        const data=await host.readFeed(url,current.signal);
        if(current!==request||current.signal.aborted)return;
        if(!Array.isArray(data?.recent))throw Error();
        const ttl=clamp(Number(data.ttl)||0,0,90);
        const song=valid(data.current)&&ttl>0?data.current:null;
        liveUntil=Date.now()+ttl*1000;clearTimeout(expire);
        draw(song,data.recent.filter(valid).slice(0,5));
        if(song)expire=window.setTimeout(expiry,ttl*1000+100);
        retry=30000;
        delay=hidden?90000:song?20000:45000;
      }catch{
        if(current!==request)return;
        retry=Math.min(180000,retry*2);
      }finally{
        clearTimeout(timer);
        if(current===request&&!document.hidden&&!signal.aborted)next=window.setTimeout(refresh,delay);
      }
    }
    on(mini,'click',showTime);
    if(restore)on(restore,'click',refresh);
    on(document,'visibilitychange',()=>{scheme();showTime();refresh();});
    on(window,'pagehide',()=>{clearTimeout(next);clearTimeout(tick);request?.abort();});
    on(window,'pageshow',e=>{if(e.persisted){position();refresh();}});
    on(window,'online',refresh);
    signal.addEventListener('abort',()=>{
      observe.disconnect();observer.disconnect();
      clearTimeout(next);clearTimeout(tick);clearTimeout(expire);request?.abort();
      cancelAnimationFrame(pendingFrame);
      if(restore)restore.hidden=true;
    },{once:true});
    refresh();
  }
}
if(!customElements.get('moltrax-music'))customElements.define('moltrax-music',MoltraxMusic);
