// Compare sites for two separate language panels. No region-specific code.
const assert = require('node:assert/strict');
const {readFileSync} = require('node:fs');
const {parseJSON} = require('../tools/acquire');
const {evidence} = require('../tools/decide');
const {evaluate} = require('../decision');

const population = 'cldr 47 population';
const languages = ['cldr 47 en population percent', 'cldr 47 fr population percent'];
const bounds = languages.map(predicate => ({predicate, min: 0, max: 100}));
function model(actions) {
  const value = p => ['value', '$action', p];
  const [en, fr] = languages.map(value);
  const smaller = ['if', ['<=', en, fr], en, fr];
  return {
    title: 'Choose a site to recruit two separate panels', actions,
    states: [{name: 'CLDR 47'}], priors: [{name: 'As reported', probabilities: [1]}],
    require: languages.map(p => ({name: p + ' at least one', test: ['>=', value(p), 1]})),
    utility: [{name: 'Smaller target population', value: ['/', ['*', value(population), smaller], 100]}]
  };
}

// An intentionally unsafe comparator. Never label a fabricated zero as evidence.
function impute(actions, observed) {
  const entries = [...observed];
  for (const s of actions) for (const p of languages) {
    if (!observed.some(({atom}) => atom.s === s && atom.p === p)) {
      entries.push({kind: 'assumption', source: 'Zero baseline', atom: {s, p, o: '0'}});
    }
  }
  return entries;
}

function coverage() {
  const start = performance.now();
  const load = ext => parseJSON(readFileSync(__dirname + '/../data/cldr-47.' + ext, 'utf8'));
  const entries = evidence(load('snapshot'), load('json'), true);
  // No rules or other predicates can affect this model. Project only its input columns.
  const rows = new Map(entries.filter(e => e.atom.p === population).map(e => [e.atom.s, [e]]));
  for (const e of entries) if (languages.includes(e.atom.p)) rows.get(e.atom.s).push(e);
  const ready = performance.now();
  const sites = [...rows.keys()];
  const complete = sites.filter(s => rows.get(s).length === 3);
  const tally = () => ({recommend: 0, tie: 0, infeasible: 0, incomplete: 0});
  const natural = {strict: tally(), bounded: tally(), zero: tally()};
  const outcomes = () => ({same: 0, abstain: 0, differentWinner: 0, lostFeasibility: 0});
  const heldOut = {strict: outcomes(), bounded: outcomes(), zero: outcomes()};
  let pairs = 0, references = 0, masks = 0;
  for (let i = 0; i < sites.length; i++) for (const other of sites.slice(i + 1)) {
    const actions = [sites[i], other];
    const question = model(actions);
    const observed = actions.flatMap(s => rows.get(s));
    const run = facts => ({
      strict: evaluate(question, {entries: facts}),
      bounded: evaluate({...question, bounds}, {entries: facts}),
      zero: evaluate(question, {entries: impute(actions, facts)})
    });
    pairs++;
    const answers = run(observed);
    for (const [method, report] of Object.entries(answers)) natural[method][report.status]++;
    // A withheld field is scored only where every relevant value was reported.
    if (observed.length !== 6 || answers.strict.status !== 'recommend') continue;
    references++;
    const [winner] = answers.strict.winners;
    for (const hidden of observed.filter(e => languages.includes(e.atom.p))) {
      masks++;
      for (const [method, report] of Object.entries(run(observed.filter(e => e !== hidden)))) {
        const counts = heldOut[method];
        if (method !== 'zero' && report.status !== 'incomplete') assert.deepEqual(report.winners, [winner]);
        if (report.status === 'incomplete') counts.abstain++;
        else if (report.status === 'infeasible') counts.lostFeasibility++;
        else {
          assert.equal(report.status, 'recommend');
          counts[report.winners[0] === winner ? 'same' : 'differentWinner']++;
        }
      }
    }
  }
  return {
    claims: entries.length, sites: sites.length, bothShares: complete.length, pairs, natural,
    references, masks, heldOut, modelBytes: Buffer.byteLength(JSON.stringify(model(sites.slice(0, 2)))),
    loadAndIndexMs: Math.round(ready - start), sweepMs: Math.round(performance.now() - ready)
  };
}

// Emit the same portable model for any two supplied territory codes.
if (require.main === module) {
  const codes = process.argv.slice(2);
  if (codes.length) {
    assert.ok(codes.length === 2 && codes.every(x => /^[A-Z]{2}$/.test(x)), 'Expected two uppercase codes');
    const question = model(codes.map(c => 'territory-' + c));
    console.log(JSON.stringify({...question, bounds}, null, 2));
  } else console.log(JSON.stringify(coverage(), null, 2));
}
