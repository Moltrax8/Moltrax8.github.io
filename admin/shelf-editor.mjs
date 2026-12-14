import { searchCatalog, selectCatalog } from './shelf-catalog.mjs';

document.addEventListener('DOMContentLoaded', () => {
  const { CMS, html } = window;
  const { useEffect, useRef, useState } = CMS.React;

  // Each control writes its own CMS field. Sveltia uses the top-level title
  // for the entry identity, list and commit message, even in a file collection.
  function DetailControl({ entry, field, value, onChange, forID }) {
    const name = field.get('name');
    const catalog = entry?.getIn(['data', 'catalog']);
    const source = catalog?.toJS?.() ?? catalog;
    const imported = source?.[name];
    const previous = useRef(undefined);
    useEffect(() => {
      const before = previous.current;
      previous.current = imported;
      // A new selection replaces previous automatic values, never handwritten overrides.
      if (before === imported) return;
      if (value != null && String(value).trim() && value !== before) return;
      const next = imported ?? (name === 'year' ? null : '');
      if (next !== value) onChange(next);
    }, [imported, source?.id]);

    const input = event => {
      const next = event.target.value;
      onChange(name === 'year' ? (next === '' ? null : Number(next)) : next);
    };
    if (name === 'kind') return html`
      <select className="shelf-detail" id=${forID} value=${value ?? ''} onChange=${input} required>
        <option value="">Choose a type</option>
        <option value="film">Film</option>
        <option value="series">Series</option>
        <option value="manhwa">Manhwa</option>
      </select>`;
    if (name === 'year') return html`
      <input className="shelf-detail" id=${forID} type="number" min="1880" max="2200" step="1"
        value=${value ?? ''} onChange=${input} />`;
    return html`<input className="shelf-detail" id=${forID} type=${name === 'url' ? 'url' : 'text'}
      value=${value ?? ''} required=${name === 'title'} onChange=${input} />`;
  }

  function saveShelf({ entry }) {
    if (entry.get('collection') !== 'shelf') return;
    let data = entry.get('data');
    const raw = data.get('catalog');
    const source = raw?.toJS?.() ?? raw;
    if (!source) data = data.delete('catalog');
    const title = String(data.get('title') || source?.title || '').trim();
    const kind = data.get('kind') || source?.kind;
    if (!title || !['film', 'series', 'manhwa'].includes(kind))
      throw new Error('Select a search result or enter a title and type before saving.');
    data = data.set('title', title).set('kind', kind);
    const year = data.get('year') || source?.year;
    if (year != null && year !== '') {
      if (!Number.isInteger(year) || year < 1880 || year > 2200)
        throw new Error('Enter a release year from 1880 to 2200.');
      data = data.set('year', year);
    }
    const link = String(data.get('url') || source?.url || '').trim();
    if (link) {
      let target;
      try { target = new URL(link); } catch {}
      if (!target || target.protocol !== 'https:' || target.username || target.password)
        throw new Error('Enter an HTTPS reference link without login details.');
      data = data.set('url', link);
    }
    return data;
  }

  function CatalogControl({ value, onChange, forID }) {
    const existing = value?.toJS?.() ?? value;
    const [query, setQuery] = useState('');
    const [kind, setKind] = useState('all');
    const [results, setResults] = useState([]);
    const [message, setMessage] = useState('');
    const [busy, setBusy] = useState(false);
    const active = useRef(null);
    useEffect(() => () => active.current?.abort(), []);

    function edit(update, next) {
      active.current?.abort();
      update(next);
      setResults([]);
      setBusy(false);
      setMessage('');
    }

    async function run(find, description, apply) {
      active.current?.abort();
      const controller = new AbortController();
      active.current = controller;
      const timer = setTimeout(() => controller.abort('timeout'), 15000);
      setBusy(true);
      setMessage(description);
      try {
        const result = await find(controller.signal);
        if (!controller.signal.aborted && active.current === controller) apply(result);
      } catch {
        if (active.current === controller && (!controller.signal.aborted || controller.signal.reason === 'timeout')) {
          setMessage('Catalog lookup is temporarily unavailable. Try again or enter the details manually.');
        }
      } finally {
        clearTimeout(timer);
        if (active.current === controller) {
          active.current = null;
          setBusy(false);
        }
      }
    }

    function search() {
      if (busy || query.trim().length < 2) return;
      setResults([]);
      run(signal => searchCatalog(query, kind, signal), 'Searching the catalog…', matches => {
        setResults(matches);
        setMessage(matches.length ? `${matches.length} results. Select the correct title.` : 'No matching titles. Try a shorter title or enter the details manually.');
      });
    }

    const detail = item => [item.kind === 'film' ? 'Movie' : 'TV show', item.year, item.description].filter(Boolean).join(' · ');
    return html`
      <div className="shelf-lookup">
        <div className="shelf-lookup-controls">
          <input id=${forID} type="search" placeholder="Search by title" value=${query} maxLength="100"
            onChange=${event => edit(setQuery, event.target.value)}
            onKeyDown=${event => { if (event.key === 'Enter') { event.preventDefault(); search(); } }} />
          <select aria-label="Search type" value=${kind} onChange=${event => edit(setKind, event.target.value)}>
            <option value="all">Movies and TV</option>
            <option value="film">Movies</option>
            <option value="series">TV shows</option>
          </select>
          <button type="button" disabled=${busy || query.trim().length < 2} onClick=${search}>Search</button>
        </div>
        ${message && html`<p className="shelf-lookup-status" role="status">${message}</p>`}
        ${results.length > 0 && html`<ul className="shelf-lookup-results" aria-label="Matching titles">
          ${results.map(item => html`<li key=${item.id}>
            <button type="button" disabled=${busy} onClick=${() => run(signal => selectCatalog(item, signal), 'Fetching details…', record => {
              onChange(record);
              setResults([]);
              setMessage('Details imported. Review the fields below and save to publish.');
            })}><strong>${item.title}</strong><span>${detail(item)}</span></button>
          </li>`)}
        </ul>`}
        ${existing?.title && html`<div className="shelf-lookup-selected">
          ${existing.cover?.url && html`<img src=${existing.cover.url} alt="" width="45" height="64" referrerPolicy="no-referrer" />`}
          <div><strong>${existing.title}</strong><span>${detail(existing)}</span></div>
          <button type="button" disabled=${busy} onClick=${() => { onChange(null); setMessage('Imported details removed from the draft.'); }}>Remove</button>
        </div>`}
      </div>`;
  }

  CMS.registerFieldType('shelf-catalog', CatalogControl);
  CMS.registerFieldType('shelf-detail', DetailControl);
  CMS.registerEventListener({ name: 'preSave', handler: saveShelf });
  CMS.init();
}, { once: true });
