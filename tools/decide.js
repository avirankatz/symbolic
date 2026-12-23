// Offline evaluation. The only automatic imports here are explicitly
// supplied, re-verified evidence pairs. Raw manifests never become rules.
const { readFileSync } = require('node:fs');
const { verify, parseJSON } = require('./acquire');
const Decision = require('../decision');

function evidence(snapshot, pack, historical = false) {
  const now = historical ? Date.parse(snapshot.retrieved) : Date.now();
  const { source, retrieved, digest, claims } = verify(snapshot, pack, now);
  return claims.map(({ atom, locator }) => ({
    kind: 'fact', atom, source, retrieved, digest, locator, historical
  }));
}

function run(args) {
  const [file, ...options] = args;
  const read = path => readFileSync(path, 'utf8');
  const historical = options.includes('--historical');
  function argument() {
    const path = options.shift();
    if (!path || path.startsWith('--')) throw new Error('Expected a file path.');
    return read(path);
  }
  const entries = [];
  const sources = new Map();
  const usage = 'Usage: node tools/decide.js model.json [--profile facts.txt] [--evidence snapshot pack.json]... [--historical] [--json]';
  if (!file || (file.startsWith('-') && file !== '-')) throw new Error(usage);
  const model = Decision.parse(read(file === '-' ? 0 : file));
  let full = false;
  while (options.length) {
    const flag = options.shift();
    if (flag === '--profile' && options.length) {
      const profile = argument();
      entries.push(...Decision.profile(profile));
    } else if (flag === '--evidence' && options.length >= 2) {
      const snapshot = parseJSON(argument());
      const pack = parseJSON(argument());
      const verified = evidence(snapshot, pack, historical);
      if (sources.has(pack.source)) throw new Error('Choose just one reviewed snapshot per URL.');
      sources.set(pack.source, { source: pack.source, retrieved: pack.retrieved, digest: pack.digest, claims: verified.length });
      entries.push(...verified);
    } else if (flag === '--json') full = true;
    else if (flag !== '--historical') throw new Error(usage);
  }
  const report = Decision.evaluate(model, { entries });
  report.evidence = { historical, sources: [...sources.values()] };
  if (full) return JSON.stringify(report, null, 2);
  const lines = [report.title, historical ? 'Historical replay at recorded retrieval times.' : '',
    ...report.evidence.sources.map(s => s.claims + ' claims from ' + s.source + ' on ' + s.retrieved),
    [report.status.toUpperCase(), ...report.winners].join('  ')];
  for (const r of report.results) {
    const range = r.ranges?.map(pair => '[' + pair.join(', ') + ']').join(' / ');
    lines.push(r.action + '  ' + (r.expected?.join(' / ') ?? (range ? r.status + ' ' + range : r.status)));
    for (const state of r.states) {
      for (const term of [...state.checks, ...state.terms ?? []]) {
        if (term.value === false) lines.push('  ' + state.name + ' fails ' + term.name);
        if (term.value === null && r.status === 'unresolved') {
          for (const x of term.inputs.filter(x => x.value === undefined))
            lines.push('  ' + state.name + ' · ' + term.name + ' · ' + x.status + ' ' + JSON.stringify(x.query));
        }
      }
    }
  }
  for (const p of report.priors) {
    if (!p.winners.length) continue;
    lines.push(p.name + ' → ' + p.winners.join(', ') + (p.evpi === null ? ' · interval dominance' : ' · perfect information worth ' + p.evpi));
    for (const s of p.signals) {
      lines.push('  ' + s.name + ' · net ' + s.net);
      for (const c of s.policy) lines.push('    ' + c.outcome + ' → ' + c.winners.join(', '));
    }
  }
  if (report.sensitivity.length) lines.push('Optimal including ties when scaling one term at a time');
  for (const t of report.sensitivity) lines.push('  ' + t.name + ' × ' + t.lower + ' to ' + (t.upper ?? '∞'));
  return lines.filter(Boolean).join('\n');
}

module.exports = { run, evidence };
if (require.main === module) {
  try { console.log(run(process.argv.slice(2))); }
  catch (error) { console.error(error.message); process.exitCode = 1; }
}
