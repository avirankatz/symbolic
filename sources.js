// Shared byte, identity, schema and provenance checks for the lab and CLI.
const Sources = (() => {
  const indicators = typeof module !== 'undefined' ? require('./indicators') : Indicators;
  const { tables } = indicators;
  const registry = 'https://registry.npmjs.org/';
  const cldr = 'https://raw.githubusercontent.com/unicode-org/cldr-json/47.0.0/cldr-json/cldr-core/supplemental/territoryInfo.json';
  const cldrDigest = '1fc8e5625dd4abe7b37f8261ee88c5295f3ca323526bd1ea590f046ddfb946fb';
  const maxBytes = 1024 * 1024;
  const maxAge = 30 * 86400000;
  const limit = source => source === tables['owid-energy'].url ? 12 * maxBytes : maxBytes;
  const tableByURL = new Map(Object.entries(tables).map(([id, table]) => [table.url, id]));
  const object = value => value !== null && typeof value === 'object' && !Array.isArray(value);

  function check(ok, message) {
    if (!ok) throw new Error(message);
  }

  function endpoint(spec) {
    // Only registry coordinates from a closed grammar can change a path.
    check(typeof spec === 'string', 'Expected a source identifier');
    if (Object.hasOwn(tables, spec)) return tables[spec].url;
    if (spec === 'cldr-47') return cldr;
    const match = /^([a-z0-9][a-z0-9._-]{0,213})@((?:0|[1-9]\d{0,8})(?:\.(?:0|[1-9]\d{0,8})){2})$/.exec(spec);
    check(match && match[0] === spec, 'Expected an unscoped package and exact stable version, e.g. ky@1.7.5');
    return registry + match[1] + '/' + match[2];
  }

  function parseJSON(body, manifest = false) {
    // First require valid JSON. Then reject repeated keys (including escaped
    // spellings) and inspect the spelling of counts before using JS numbers.
    check(typeof body === 'string', 'Expected a JSON string');
    const data = JSON.parse(body);
    const stack = [];
    // Skip string values iteratively. An archived CSV can be a single
    // multi-megabyte JSON string with tens of thousands of escapes.
    for (let i = 0; i < body.length; i++) {
      if (body[i] === '{') stack.push({ keys: new Set() });
      else if (body[i] === '}') stack.pop();
      else if (body[i] === '"') {
        const start = i;
        while (body[++i] !== '"') if (body[i] === '\\') i++;
        const end = i + 1;
        while (/\s/.test(body[i + 1])) i++;
        if (body[i + 1] !== ':') continue;
        const level = stack.at(-1);
        level.key = JSON.parse(body.slice(start, end));
        check(!level.keys.has(level.key), 'Duplicate JSON key');
        level.keys.add(level.key);
        if (manifest && stack.length === 2 && stack[0].key === 'dist' &&
            ['fileCount', 'unpackedSize'].includes(level.key)) {
          const value = body.slice(i + 2);
          check(/^\s*[1-9]\d*\s*[,}]/.test(value), 'Expected a positive integer numeric literal');
        }
      }
    }
    return data;
  }

  function project({ source, retrieved, digest, body }, checksum, now, include = () => true) {
    check(typeof body === 'string' && body.length <= limit(source) && new TextEncoder().encode(body).length <= limit(source), 'Invalid or oversized manifest');
    check(typeof digest === 'string' && checksum === digest, 'Manifest digest mismatch');
    const time = Date.parse(retrieved);
    check(Number.isFinite(now) && Number.isFinite(time) && new Date(time).toISOString() === retrieved
      && time <= now && now - time <= maxAge, 'Invalid, stale or future retrieval timestamp');

    const table = tableByURL.get(source);
    let claims;
    if (table) {
      const pin = tables[table].digest;
      check(!pin || pin === digest, 'Unexpected dataset release digest');
      claims = indicators.extract(table, body, include);
    } else {
      claims = (source === cldr ? territories(body, digest) : npmClaims(body, source))
        .filter(({ atom }) => include(atom.s, atom.p));
    }
    return { source, retrieved, digest, claims };
  }

  function territories(body, digest) {
    // Pin the release bytes independently of the digest supplied by the snapshot.
    check(digest === cldrDigest, 'Unexpected CLDR release digest');
    const data = parseJSON(body).supplemental;
    check(data.version._cldrVersion === '47' && object(data.territoryInfo), 'Expected CLDR 47 territory data');
    const claims = [];
    for (const [code, row] of Object.entries(data.territoryInfo)) {
      if (code === 'ZZ') continue; // CLDR's Unknown Region sentinel.
      check(/^[A-Z]{2}$/.test(code) && object(row.languagePopulation), 'Unexpected territory');
      function add(metric, o, path, count = false) {
        const valid = count ? /^[1-9]\d*$/.test(o) && Number.isSafeInteger(Number(o))
          : /^(?:0|[1-9]\d?)(?:\.\d*[1-9])?$|^100$/.test(o);
        check(typeof o === 'string' && valid, 'Invalid CLDR count or percentage');
        const atom = { s: 'territory-' + code, p: 'cldr 47 ' + metric, o };
        claims.push({ atom, locator: '/supplemental/territoryInfo/' + code + '/' + path });
      }
      add('population', row._population, '_population', true);
      add('literacy percent', row._literacyPercent, '_literacyPercent');
      for (const [lang, value] of Object.entries(row.languagePopulation)) {
        check(/^[a-z]{2,3}(_[A-Z][a-z]{3})?$/.test(lang), 'Unexpected language code');
        add(lang.toLowerCase() + ' population percent', value._populationPercent,
          'languagePopulation/' + lang + '/_populationPercent');
      }
    }
    return claims;
  }

  function npmClaims(body, source) {
    const manifest = parseJSON(body, true);
    check(object(manifest) && typeof manifest.name === 'string' && typeof manifest.version === 'string',
      'Invalid manifest identity');
    const s = manifest.name + '@' + manifest.version;
    check(source.startsWith(registry) && endpoint(s) === source && !manifest.name.includes('@'), 'Manifest does not match the pinned URL');
    const { dist, dependencies, license } = manifest;
    check(object(dist) && [dist.unpackedSize, dist.fileCount].every(x => Number.isSafeInteger(x) && x > 0),
      'Expected positive integer unpackedSize (bytes) and fileCount');
    check(dependencies === undefined || (object(dependencies) &&
      Object.entries(dependencies).every(([k, v]) => k && typeof v === 'string' && v.trim())),
      'Invalid dependencies map');
    check(license === undefined || (typeof license === 'string' && /^[a-zA-Z0-9][a-zA-Z0-9.+-]{0,79}$/.test(license)),
      'Expected a single declared license token');

    const claim = (p, value, locator) => ({ atom: { s, p, o: String(value) }, locator });
    const claims = [
      claim('version', manifest.version, '/version'),
      claim('unpacked bytes', dist.unpackedSize, '/dist/unpackedSize'),
      claim('file count', dist.fileCount, '/dist/fileCount'),
      claim('declared dependencies', Object.keys(dependencies ?? {}).length, dependencies ? '/dependencies' : '')
    ];
    if (license !== undefined) claims.push(claim('declared license', license, '/license'));
    return claims;
  }

  const npmFields = new Set(['version', 'unpacked bytes', 'file count', 'declared dependencies', 'declared license']);
  function match(s, p) {
    const table = indicators.match(s, p);
    if (table) return table;
    if (/^territory-[a-z]{2}$/i.test(s) &&
        /^cldr 47 (population|literacy percent|[a-z]{2,3}(?:_[a-z]{4})? population percent)$/.test(p)) return 'cldr-47';
    if (npmFields.has(p) && s.includes('@')) {
      const spec = s.toLowerCase();
      try { endpoint(spec); return spec; } catch { return; }
    }
  }
  function describe(spec) {
    const url = endpoint(spec);
    const label = spec === 'cldr-47' ? 'Unicode CLDR · Release 47'
      : tables[spec]?.label ?? 'npm · ' + spec;
    return { spec, label, url, maxBytes: limit(url) };
  }

  async function hash(body) {
    check(globalThis.crypto?.subtle, 'Evidence checks need Web Crypto. Use HTTPS, localhost or the standalone file.');
    const bytes = await globalThis.crypto.subtle.digest('SHA-256', new TextEncoder().encode(body));
    return Array.from(new Uint8Array(bytes), b => b.toString(16).padStart(2, '0')).join('');
  }

  async function download(source, request, signal) {
    const table = tableByURL.has(source);
    const controller = new AbortController();
    const cancel = () => controller.abort();
    signal?.throwIfAborted();
    signal?.addEventListener('abort', cancel, { once: true });
    const timer = setTimeout(cancel, 20000);
    try {
      const response = await request(source, {
        method: 'GET', redirect: 'error', signal: controller.signal,
        credentials: 'omit', referrerPolicy: 'no-referrer', cache: 'no-store',
        headers: { accept: table ? 'text/csv, text/plain' : 'application/json, text/plain' }
      });
      check(response.status === 200 && response.url === source && !response.redirected, 'Unexpected response or URL');
      const mime = response.headers.get('content-type')?.split(';')[0].trim().toLowerCase();
      check(table ? ['text/plain','text/csv'].includes(mime)
        : mime === 'application/json' || (source === cldr && mime === 'text/plain'), 'Unexpected response type');
      let size = 0;
      const decoder = new TextDecoder('utf-8', { fatal: true, ignoreBOM: true });
      const chunks = [];
      for await (const chunk of response.body) {
        size += chunk.byteLength;
        check(size <= limit(source), 'Oversized manifest');
        chunks.push(decoder.decode(chunk, { stream: true }));
      }
      chunks.push(decoder.decode());
      controller.signal.throwIfAborted();
      return chunks.join('');
    } finally {
      clearTimeout(timer);
      signal?.removeEventListener('abort', cancel);
      controller.abort();
    }
  }

  // Replays enter at the same verification boundary as new responses.
  async function read(spec, { request = fetch, snapshot, signal, include, now } = {}) {
    const source = endpoint(spec);
    if (snapshot === undefined) {
      const body = await download(source, request, signal);
      snapshot = { source, body, retrieved: new Date().toISOString(), digest: await hash(body) };
      return { snapshot, pack: project(snapshot, snapshot.digest, now ?? Date.now(), include) };
    }
    check(snapshot?.source === source, 'Snapshot does not match the requested URL');
    check(typeof snapshot.body === 'string' && snapshot.body.length <= limit(source), 'Invalid or oversized manifest');
    const checksum = await hash(snapshot.body);
    return { snapshot, pack: project(snapshot, checksum, now ?? Date.now(), include) };
  }
  function fits(spec, p, o) {
    if (typeof o !== 'string') return false;
    if (Object.hasOwn(tables,spec)) return indicators.valid(spec, p.slice(0,-5), o);
    if (p === 'declared license') return /^[a-zA-Z0-9][a-zA-Z0-9.+-]{0,79}$/.test(o);
    if (p === 'version') return spec.endsWith('@' + o) && /^\d+\.\d+\.\d+$/.test(o);
    if (spec === 'cldr-47' && p.endsWith(' percent'))
      return /^(?:0|[1-9]\d?)(?:\.\d*[1-9])?$|^100$/.test(o);
    if (p === 'declared dependencies' && o === '0') return true;
    return /^[1-9]\d*$/.test(o) && Number.isSafeInteger(Number(o));
  }

  // A saved chat note is a user-accepted historical premise. Its citation
  // describes a past reading. Only read() rechecks actual response bytes.
  function notes(records) {
    check(Array.isArray(records) && records.length > 0 && records.length <= 250, 'Review 1–250 observations at a time.');
    return records.map(({ spec, digest, retrieved, locator, atom: { s, p, o } }) => {
      const source = endpoint(spec);
      check([s,p,o,locator,retrieved,digest].every(x => typeof x === 'string' && x.length <= 256) &&
        match(s,p) === spec && /^[a-f0-9]{64}$/.test(digest) &&
        Number.isFinite(Date.parse(retrieved)) && new Date(retrieved).toISOString() === retrieved &&
        !/[\x00-\x1f]/.test(locator), 'Invalid observation or citation.');
      check(fits(spec,p,o), 'Expected a typed observation.');
      return { kind: 'fact', atom: { s, p, o }, historical: true, reviewed: true,
        source, retrieved, digest, locator };
    });
  }
  return { parseJSON, endpoint, match, describe, project, read, notes, fits };
})();
if (typeof module !== 'undefined') module.exports = Sources;
