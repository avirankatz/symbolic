// Explicit, version-pinned evidence acquisition. No packages are installed or run.
const { createHash } = require('node:crypto');
const { readFileSync, writeFileSync } = require('node:fs');
const { isDeepStrictEqual } = require('node:util');

const registry = 'https://registry.npmjs.org/';
const cldr = 'https://raw.githubusercontent.com/unicode-org/cldr-json/47.0.0/cldr-json/cldr-core/supplemental/territoryInfo.json';
const cldrDigest = '1fc8e5625dd4abe7b37f8261ee88c5295f3ca323526bd1ea590f046ddfb946fb';
const maxBytes = 1024 * 1024;
const maxAge = 30 * 86400000;
const sha256 = value => createHash('sha256').update(value).digest('hex');
const object = value => value !== null && typeof value === 'object' && !Array.isArray(value);

function check(ok, message) {
  if (!ok) throw new Error(message);
}

function endpoint(spec) {
  // Deliberately narrow. No arbitrary hosts, mutable tags, URL escapes or redirects.
  if (spec === 'cldr-47') return cldr;
  const match = /^([a-z0-9][a-z0-9._-]{0,213})@((?:0|[1-9]\d{0,8})(?:\.(?:0|[1-9]\d{0,8})){2})$/.exec(spec);
  check(match && match[0] === spec, 'Expected an unscoped package and exact stable version, e.g. ky@1.7.5');
  return registry + match[1] + '/' + match[2];
}

function parseJSON(body, manifest = false) {
  // First require valid JSON. Then reject repeated keys (including escaped
  // spellings) and inspect the spelling of counts before using JS numbers.
  const data = JSON.parse(body);
  const stack = [];
  for (const token of body.matchAll(/("(?:[^"\\]|\\.)*")\s*(:?)|[{}]/g)) {
    if (token[0] === '{') stack.push({ keys: new Set() });
    else if (token[0] === '}') stack.pop();
    else if (token[2]) {
      const level = stack.at(-1);
      level.key = JSON.parse(token[1]);
      check(!level.keys.has(level.key), 'Duplicate JSON key');
      level.keys.add(level.key);
      if (manifest && stack.length === 2 && stack[0].key === 'dist' &&
          ['fileCount', 'unpackedSize'].includes(level.key)) {
        const value = body.slice(token.index + token[0].length);
        check(/^\s*[1-9]\d*\s*[,}]/.test(value), 'Expected a positive integer numeric literal');
      }
    }
  }
  return data;
}

function project({ source, retrieved, digest, body }, now = Date.now()) {
  check(typeof body === 'string' && Buffer.byteLength(body) <= maxBytes, 'Invalid or oversized manifest');
  check(sha256(body) === digest, 'Manifest digest mismatch');
  const time = Date.parse(retrieved);
  check(Number.isFinite(now) && Number.isFinite(time) && new Date(time).toISOString() === retrieved
    && time <= now && now - time <= maxAge, 'Invalid, stale or future retrieval timestamp');

  const claims = source === cldr ? territories(body, digest) : npmClaims(body, source);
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
  check(endpoint(s) === source && !manifest.name.includes('@'), 'Manifest does not match the pinned URL');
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

async function acquire(spec, request = fetch) {
  const source = endpoint(spec);
  const response = await request(source, { redirect: 'error', signal: AbortSignal.timeout(20000),
    headers: { accept: 'application/json' } });
  check(response.status === 200 && response.url === source, 'Unexpected response or URL');
  const mime = response.headers.get('content-type')?.split(';')[0].toLowerCase();
  check(mime === 'application/json' || (source === cldr && mime === 'text/plain'), 'Expected JSON');
  let size = 0;
  const chunks = [];
  for await (const chunk of response.body) {
    size += chunk.byteLength;
    check(size <= maxBytes, 'Oversized manifest');
    chunks.push(chunk);
  }
  const bytes = Buffer.concat(chunks);
  const snapshot = { source, retrieved: new Date().toISOString(), digest: sha256(bytes),
    body: new TextDecoder('utf-8', { fatal: true, ignoreBOM: true }).decode(bytes) };
  project(snapshot);
  return snapshot;
}

function verify(snapshot, pack, now = Date.now()) {
  const expected = project(snapshot, now);
  check(isDeepStrictEqual(expected, pack), 'Evidence pack differs from the extracted claims or provenance');
  return expected;
}

function review(snapshot, previous, now = Date.now()) {
  const pack = project(snapshot, now);
  const old = previous === undefined ? null : project(previous, Date.parse(previous.retrieved));
  if (old) check(old.source === pack.source && old.retrieved <= pack.retrieved, 'Expected an earlier snapshot of the same version');
  const values = data => new Map(data?.claims.map(({ atom }) => [JSON.stringify([atom.s, atom.p]), atom.o]));
  const before = values(old), after = values(pack);
  const changes = [];
  for (const key of new Set([...before.keys(), ...after.keys()])) {
    const [s, p] = JSON.parse(key);
    if (before.get(key) !== after.get(key)) changes.push({ s, p, before: before.get(key) ?? null, after: after.get(key) ?? null });
  }
  // Bind approval to the exact reviewed claims, URL, retrieval time and digest.
  return { pack, changes, approval: sha256(JSON.stringify(pack)) };
}

async function main([operation, ...args], print = console.log) {
  const read = file => parseJSON(readFileSync(file, 'utf8'));
  const write = (file, data) => writeFileSync(file, JSON.stringify(data, null, data.claims?.length > 100 ? 0 : 2) + '\n', { flag: 'wx' });
  const [first, second, third] = args;
  if (operation === 'fetch' && args.length === 2) {
    require('node:http').setGlobalProxyFromEnv?.();
    write(second, await acquire(first));
  } else if (operation === 'review' && [1, 2].includes(args.length)) {
    print(JSON.stringify(review(read(first), second && read(second)), null, 2));
  } else if (operation === 'export' && args.length === 3) {
    const { pack, approval } = review(read(first));
    check(approval === second, 'Review the snapshot first and provide the exact approval value');
    write(third, pack);
  } else if (operation === 'verify' && (args.length === 2 || (args.length === 3 && third === '--historical'))) {
    const snapshot = read(first);
    verify(snapshot, read(second), third ? Date.parse(snapshot.retrieved) : Date.now());
    print(third ? 'Verified at the recorded retrieval time only.' : 'Verified within the freshness window.');
  } else {
    throw new Error('Usage: node tools/acquire.js fetch (name@version|cldr-47) snapshot | review snapshot [older-snapshot] | export snapshot approval output.json | verify snapshot output.json [--historical]');
  }
}

module.exports = { acquire, project, verify, review, main, parseJSON };
if (require.main === module) main(process.argv.slice(2)).catch(error => {
  console.error(error.message, error.cause?.message ?? '');
  process.exitCode = 1;
});
