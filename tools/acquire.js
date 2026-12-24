// Explicit, structured evidence acquisition. No packages are installed or run.
const { createHash } = require('node:crypto');
const { readFileSync, writeFileSync } = require('node:fs');
const { isDeepStrictEqual } = require('node:util');

const Sources = require('../sources');
const { parseJSON } = Sources;
const sha256 = value => createHash('sha256').update(value).digest('hex');

function check(ok, message) {
  if (!ok) throw new Error(message);
}

function project(snapshot, now = Date.now()) {
  return Sources.project(snapshot, typeof snapshot.body === 'string' && sha256(snapshot.body), now);
}

async function acquire(spec, request = fetch) {
  return (await Sources.read(spec, { request })).snapshot;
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
    throw new Error('Usage: node tools/acquire.js fetch (name@version|cldr-47|wb-population|wb-gdp|owid-energy) snapshot | review snapshot [older-snapshot] | export snapshot approval output.json | verify snapshot output.json [--historical]');
  }
}

module.exports = { acquire, project, verify, review, main, parseJSON };
if (require.main === module) main(process.argv.slice(2)).catch(error => {
  console.error(error.message, error.cause?.message ?? '');
  process.exitCode = 1;
});
