import { searchCatalog, selectCatalog } from './shelf-catalog.mjs';

document.addEventListener('DOMContentLoaded', () => {
  const { CMS, html } = window;
  const { useEffect, useRef, useState } = CMS.React;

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
              setMessage('Details added to the draft. Save to publish the entry.');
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
  CMS.init();
}, { once: true });
