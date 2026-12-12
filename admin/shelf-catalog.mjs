const WIKIDATA = 'https://www.wikidata.org/w/api.php';
const COMMONS = 'https://commons.wikimedia.org/w/api.php';
const FILM = 'Q11424';
const SERIES = ['Q5398426', 'Q1259759'];

async function request(endpoint, params, signal) {
  const url = new URL(endpoint);
  url.search = new URLSearchParams({ format: 'json', origin: '*', ...params });
  const response = await fetch(url, { signal, credentials: 'omit', referrerPolicy: 'no-referrer' });
  if (!response.ok) throw new Error('Catalog request failed');
  const data = await response.json();
  if (data.error) throw new Error('Catalog request failed');
  return data;
}

function values(entity, property) {
  return (entity.claims?.[property] ?? [])
    .filter(claim => claim.rank !== 'deprecated')
    .map(claim => claim.mainsnak?.datavalue?.value)
    .filter(Boolean);
}

function releaseYear(entity, kind) {
  const dates = kind === 'film' ? values(entity, 'P577') : [
    ...values(entity, 'P580'), ...values(entity, 'P577'), ...values(entity, 'P571'),
  ];
  const years = dates.flatMap(date => {
    const year = date.precision >= 9 ? Number(/^\+(\d{4})-/.exec(date.time ?? '')?.[1]) : NaN;
    return year >= 1880 && year <= 2200 ? [year] : [];
  });
  return years.length ? Math.min(...years) : undefined;
}

export async function searchCatalog(input, kind, signal) {
  const query = input.replace(/[:"\\<>]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 100);
  if (query.length < 2) return [];
  const types = kind === 'film' ? [FILM] : kind === 'series' ? SERIES : [FILM, ...SERIES];
  const matches = await Promise.all(types.map(type => request(WIKIDATA, {
    action: 'query', list: 'search', srlimit: '6', srprop: '',
    srsearch: `${query} haswbstatement:P31=${type}`,
  }, signal)));
  const rows = matches.map(result => result.query?.search ?? []);
  const ids = [...new Set(Array.from({ length: 6 }, (_, i) => rows.map(row => row[i]?.title)).flat())]
    .filter(id => /^Q[1-9]\d*$/.test(id ?? '')).slice(0, 12);
  if (!ids.length) return [];
  const { entities } = await request(WIKIDATA, {
    action: 'wbgetentities', ids: ids.join('|'), props: 'labels|descriptions|claims',
    languages: 'en', languagefallback: '1',
  }, signal);

  return ids.flatMap(id => {
    const entity = entities?.[id];
    if (!entity) return [];
    const instances = values(entity, 'P31').map(value => value.id);
    const type = instances.includes(FILM) ? 'film' : instances.some(id => SERIES.includes(id)) ? 'series' : undefined;
    const title = entity.labels?.en?.value || values(entity, 'P1476')[0]?.text;
    if (!type || !title) return [];
    const imdb = values(entity, 'P345').find(id => /^tt\d+$/.test(id));
    return [{
      id, title, kind: type, year: releaseYear(entity, type),
      description: entity.descriptions?.en?.value,
      url: imdb ? `https://www.imdb.com/title/${imdb}/` : `https://www.wikidata.org/wiki/${id}`,
      commonsFile: values(entity, 'P18').find(name => typeof name === 'string'),
    }];
  });
}

export async function selectCatalog(result, signal) {
  const { commonsFile, ...record } = result;
  if (!commonsFile) return record;
  let data;
  try {
    data = await request(COMMONS, {
      action: 'query', formatversion: '2', titles: `File:${commonsFile}`, prop: 'imageinfo',
      iiprop: 'url|extmetadata', iiurlwidth: '400', iiextmetadatafilter: 'Artist|License|LicenseShortName|LicenseUrl|AttributionRequired',
    }, signal);
  } catch (error) {
    if (signal.aborted) throw error;
    return record;
  }
  const image = data.query?.pages?.[0]?.imageinfo?.[0];
  const metadata = image?.extmetadata;
  const license = metadata?.License?.value ?? '';
  const attributionRequired = /^cc-by(?:-sa)?-\d/.test(license) || metadata?.AttributionRequired?.value === 'true';
  if (!/^(?:cc-by(?:-sa)?-\d|cc-zero|pd(?:-|$))/.test(license)) return record;
  if (!/^https:\/\/upload\.wikimedia\.org\//.test(image?.thumburl ?? '') ||
      !/^https:\/\/commons\.wikimedia\.org\//.test(image?.descriptionurl ?? '')) return record;
  const author = new DOMParser().parseFromString(metadata?.Artist?.value ?? '', 'text/html')
    .body.textContent?.replace(/\s+/g, ' ').trim().slice(0, 240);
  const licenseUrl = metadata?.LicenseUrl?.value?.replace(/^http:/, 'https:');
  if (attributionRequired && (!author || !/^https:\/\/creativecommons\.org\//.test(licenseUrl ?? ''))) return record;
  return { ...record, cover: {
    url: image.thumburl, source: image.descriptionurl, author,
    license: metadata?.LicenseShortName?.value || 'Public domain',
    licenseUrl: /^https:\/\/creativecommons\.org\//.test(licenseUrl ?? '') ? licenseUrl : undefined,
  } };
}
