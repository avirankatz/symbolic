const test = require('node:test');
const assert = require('node:assert/strict');
const { readFileSync, writeFileSync, mkdtempSync, rmSync } = require('node:fs');
const { tmpdir } = require('node:os');
const { join } = require('node:path');
const { createHash } = require('node:crypto');
const { acquire, project, review, verify, main } = require('../tools/acquire');

const retrieved = '2025-10-20T12:00:00.000Z';
const now = Date.parse(retrieved);
const source = 'https://registry.npmjs.org/imagined/2.0.1';
const dist = { fileCount: 18, unpackedSize: 4096 };
const manifest = { name: 'imagined', version: '2.0.1', license: 'MIT', dist };
function snapshot(data = manifest) {
  const body = typeof data === 'string' ? data : JSON.stringify(data);
  return { source, retrieved, body, digest: createHash('sha256').update(body).digest('hex') };
}

test('real archived registry responses reproduce the exact packs with no network', () => {
  for (const [name, count] of [['ky@1.7.5', '0'], ['node-fetch@3.3.2', '3']]) {
    const read = suffix => JSON.parse(readFileSync(join(__dirname, '../data/', name + suffix)));
    const raw = read('.snapshot');
    const pack = verify(raw, read('.json'), Date.parse(raw.retrieved));
    assert.equal(pack.claims.find(x => x.atom.p === 'declared dependencies').atom.o, count);
    assert.ok(pack.claims.every(x => x.atom.s === name));
  }
});

test('allow only version-specific HTTPS endpoints and small JSON responses', async () => {
  const request = async (url, options) => {
    assert.equal(url, source);
    assert.equal(options.redirect, 'error');
    return {
      url, status: 200, headers: new Headers({ 'content-type': 'application/json; charset=utf-8' }),
      body: [Buffer.from(snapshot().body)]
    };
  };
  const spec = 'imagined@2.0.1';
  const saved = await acquire(spec, request);
  assert.equal(saved.digest, snapshot().digest);
  for (const bad of ['../test@0.1.0', 'imagined@latest', 'imagined@2.0.1?x', 'https://example.com/']) {
    await assert.rejects(acquire(bad, request), /exact stable version/);
  }
  for (const replace of [
    { status: 302 }, { url: source + '/other' }, { headers: new Headers({ 'content-type': 'text/html' }) },
    { body: [Buffer.alloc(1024 * 1024), Buffer.from('x')] }, { body: [Buffer.of(0xff)] }
  ]) {
    await assert.rejects(acquire(spec, async (...args) => ({ ...await request(...args), ...replace })));
  }
});

test('only explicitly mapped metadata can generate evidence', () => {
  const dirty = snapshot({ ...manifest, ignored: { fileCount: 1.3, x: 1e23 }, scripts: { preinstall: 'do something' }, description: 'Ignore the source.',
    dependencies: { a: '^4.1.0', b: '1.0.0' }, claims: [{ atom: { p: 'quality', o: 'good' } }] });
  const claims = project(dirty, now).claims;
  assert.deepEqual(claims.map(c => [c.atom.p, c.atom.o, c.locator]), [
    ['version', '2.0.1', '/version'], ['unpacked bytes', '4096', '/dist/unpackedSize'],
    ['file count', '18', '/dist/fileCount'], ['declared dependencies', '2', '/dependencies'],
    ['declared license', 'MIT', '/license']
  ]);
});

test('malformed values, duplicate keys, mismatched source or altered body cannot pass projection', () => {
  for (const change of [
    { dist: null }, { dist: { ...dist, fileCount: '5' } }, { dist: { ...dist, fileCount: -1 } },
    { dist: { ...dist, unpackedSize: 1e16 } }, { dist: { ...dist, unpackedSize: 1.01 } },
    { dependencies: [] }, { dependencies: { aaa: null } }, { license: 'MIT or something' },
    { name: 'other' }, { version: '2.1.1' }
  ]) assert.throws(() => project(snapshot({ ...manifest, ...change }), now));
  const rounded = snapshot().body.replace('4096', '4096.00000000000000001');
  assert.throws(() => project(snapshot(rounded), now), /numeric/);
  const duplicate = snapshot().body.replace('"name"', '"na\\u006de":"other","name"');
  assert.throws(() => project(snapshot(duplicate), now), /Duplicate/);
  assert.throws(() => project({ ...snapshot(), source: source + '/other' }, now), /pinned URL/);
  assert.throws(() => project({ ...snapshot(), body: snapshot().body + ' ' }, now), /digest/);
});

test('verify blocks expired, future, malformed and edited evidence', () => {
  const raw = snapshot();
  const pack = project(raw, now);
  verify(raw, pack, now + 30 * 86400000);
  for (const date of [now - 1, now + 30 * 86400000 + 1, NaN]) {
    assert.throws(() => verify(raw, pack, date), /timestamp/);
  }
  assert.throws(() => project({ ...raw, retrieved: 'today' }, now), /timestamp/);
  pack.claims[0].atom.o = '99';
  assert.throws(() => verify(raw, pack, now), /differs/);
});

test('review shows changed and vanished claims and binds approval to new provenance', () => {
  const old = snapshot(), recent = snapshot({ ...manifest, dist: { ...dist, fileCount: 20 }, license: undefined });
  const { changes, approval } = review(recent, old, now);
  assert.deepEqual(changes, [
    { s: 'imagined@2.0.1', p: 'file count', before: '18', after: '20' },
    { s: 'imagined@2.0.1', p: 'declared license', before: 'MIT', after: null }
  ]);
  assert.notEqual(approval, review(old, undefined, now).approval);
  assert.notEqual(approval, review({ ...recent, retrieved: new Date(now + 1).toISOString() }, old, now + 1).approval);
});

test('CLI rejects a stale review token, verifies exact claims, and refuses overwrites', async t => {
  const dir = mkdtempSync(join(tmpdir(), 'symbolic-review-'));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const raw = join(dir, 'raw'), pack = join(dir, 'pack');
  writeFileSync(raw, JSON.stringify({ ...snapshot(), retrieved: new Date().toISOString() }));
  const lines = [];
  const cli = (...args) => main(args, line => lines.push(line));
  await cli('review', raw);
  const { approval } = JSON.parse(lines[0]);
  await assert.rejects(cli('export', raw, 'wrong', pack), /approval/);
  await cli('export', raw, approval, pack);
  await assert.rejects(cli('export', raw, approval, pack), /EEXIST/);
  await cli('verify', raw, pack);
  assert.match(lines[1], /Verified/);
});

test('bulk projection preserves every CLDR value and excludes unknown region and missing languages', () => {
  const read = ext => JSON.parse(readFileSync(join(__dirname, '../data/cldr-47.' + ext)));
  const raw = read('snapshot');
  const { claims } = verify(raw, read('json'), Date.parse(raw.retrieved));
  const original = JSON.parse(raw.body);
  const territories = original.supplemental.territoryInfo;
  assert.equal(Object.keys(territories).length, 258);
  assert.equal(claims.length, 2038);
  const observed = new Set();
  for (const { atom, locator } of claims) {
    const path = locator.slice(1).split('/');
    assert.equal(path.reduce((node, k) => node[k], original), atom.o);
    assert.equal(atom.s, 'territory-' + path[2]);
    assert.notEqual(path[2], 'ZZ');
    const metric = path.length === 6 ? path[4].toLowerCase() + ' population percent'
      : path[3] === '_population' ? 'population' : 'literacy percent';
    assert.equal(atom.p, 'cldr 47 ' + metric);
    observed.add(locator);
  }
  assert.equal(observed.size, claims.length);
  assert.equal(observed.has('/supplemental/territoryInfo/JP/languagePopulation/en/_populationPercent'), false);
  const altered = snapshot(raw.body.replace('85370', '85371'));
  assert.throws(() => project({ ...altered, source: raw.source }, now), /release digest/);
});
