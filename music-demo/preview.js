import '../player/moltrax-music.js?v=2';

// A fully local example. No requests to a music account or an external receiver.
const tracks=[
  ['Clair de lune','Claude Debussy'],
  ['Gymnopédie No. 1','Erik Satie'],
  ['Nocturne in E-flat','Frédéric Chopin'],
  ['The Blue Danube','Johann Strauss II'],
  ['Spiegel im Spiegel','Arvo Pärt'],
  ['Spring','Antonio Vivaldi']
].map(([title,artist],i)=>({title,artist,cover:String(i)}));
const elapsed=performance.now();
class Sample extends customElements.get('moltrax-music'){
  async readFeed(){
    return {
      current:{...tracks[0],durationMs:302000,positionMs:Math.round(87000+performance.now()-elapsed)%302000},
      recent:tracks.slice(1),ttl:90
    };
  }
  artwork(song){
    return song.cover==='0'?new URL('nocturne.svg',import.meta.url).href:'';
  }
}
customElements.define('music-sample',Sample);
const change=document.querySelector('button');
const sample=document.querySelector('music-sample');
change.addEventListener('click',()=>{
  const light=sample.getAttribute('theme')!=='light';
  sample.setAttribute('theme',light?'light':'dark');
  change.textContent=light?'Dark player':'Light player';
  change.setAttribute('aria-label','Use '+change.textContent.toLowerCase());
  change.setAttribute('aria-pressed',String(light));
});
