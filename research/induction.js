// A label-efficiency experiment over exhaustive, finite synthetic worlds.
// The teacher has a hidden mechanism. The learner receives only sentences.
const assert = require('node:assert/strict');
const {parse} = require('../language');
const logic = require('../logic');
const {discover} = require('../induction');

const traits = ['striped', 'amber', 'round', 'smooth'];
const all = 2 ** traits.length - 1;
const masks = Array.from({length:all-1}, (_,i) => i+1);
const feature = (name, mask) => traits.map((word,i) =>
  name + ' is ' + ((mask & (1 << i)) ? '' : 'not ') + word + '.').join(' ');
const target = (name, glow) => name + (glow ? ' can' : ' cannot') + ' glow.';
const label = (mask, truth) => target('Item' + mask, truth(mask));
const conjunction = (subset, mask) => (subset & mask) === subset;

// Uniform sampling without replacement. The first k labels form a uniformly
// random k-element subset. Sum P(more than k labels needed) over k.
function passive(subset) {
  const n = masks.length;
  const total = Array(n+1).fill(0), ambiguous = Array(n+1).fill(0);
  const changes = masks.filter(h => h !== subset).map(h =>
    masks.reduce((bits, m, i) => bits | ((conjunction(h,m) !== conjunction(subset,m)) << i),0));
  for (let seen = 0; seen < 2**n; seen++) {
    let count = 0;
    for (let x = seen; x; x &= x-1) count++;
    total[count]++;
    if (changes.some(bits => !(seen & bits))) ambiguous[count]++;
  }
  return ambiguous.reduce((e,x,k) => e+x/total[k],0);
}

function trial(truth) {
  const entries = [];
  function teach(line) { entries.push(...parse(line).entries); }
  for (const name of ['SeedA','SeedB']) {
    teach(feature(name,all));
    teach(target(name,true));
  }
  teach(feature('SeedC',0));
  teach(target('SeedC',false));
  for (const m of masks) teach(feature('Item'+m,m));
  let result = discover('X can glow',entries);
  assert.equal(result.models.length,masks.length);
  let questions = 0;
  const seen = new Set();
  while (result.models?.length > 1) {
    const probe = result.probe;
    assert.ok(probe && !probe.synthetic);
    const m = Number(probe.name.slice(4));
    assert.ok(masks.includes(m) && !seen.has(m));
    seen.add(m);
    questions++;
    teach(label(m,truth));
    result = discover('X can glow',entries,result.models);
  }
  if (!result.models) return {questions, exhausted:true};
  // Interpret a copy of the proposed rule(s) in the normal prover, testing
  // whether they fire for new names at every point of the feature cube.
  const rules = result.models[0].rules;
  const compiled = rules.flatMap(r => parse(r).entries);
  let mismatches = 0, falseFirings = 0, firstMismatch;
  for (let m = 0; m <= all; m++) {
    const db = logic.saturate([...compiled,...parse(feature('Fresh',m)).entries]);
    const fired = logic.inspect(db,{s:'Fresh',p:'can',o:'glow'}).status === 'true';
    if (fired !== truth(m)) {
      mismatches++;
      if (fired) falseFirings++;
      firstMismatch ??= feature('Fresh',m);
    }
  }
  // After the initial stopping condition, try to refute the implication
  // and to find missed positives. Record the cost of these extra labels.
  let auditLabels = 0, positiveChecks = 0;
  while (result.probe?.audit) {
    const m = Number(result.probe.name.slice(4));
    assert.ok(masks.includes(m) && !seen.has(m));
    seen.add(m);
    auditLabels++;
    positiveChecks += result.probe.yes;
    teach(label(m,truth));
    result = discover('X can glow',entries,result.models);
  }
  return {questions, mismatches, falseFirings, firstMismatch, rules, auditLabels, positiveChecks,
    rejectedClassifier: !result.models};
}

function experiment() {
  const runs = masks.map(subset => {
    const run = trial(m => conjunction(subset,m));
    assert.equal(run.mismatches,0);
    assert.equal(run.rejectedClassifier,false);
    return {subset, active:run.questions, random:passive(subset), auditLabels:run.auditLabels};
  });
  const mean = k => runs.reduce((s,r)=>s+r[k],0)/runs.length;
  // An unseen mechanism agrees with the three seed labels yet cannot be
  // represented by any of the initially supported hypotheses.
  const shift = trial(m => !!(m & 3));
  // All 28 single-exception mechanisms consistent with the seeds,
  // avoiding selection of one especially easy or hard exception.
  const failures = {worlds:0, exhausted:0, incorrect:0, falseFirings:0, rejectedClassifier:0, rejectedByFirst:0, positiveChecks:0, auditLabels:0};
  for (const bit of [1,2,4,8]) for (const missed of masks.filter(m => m & bit)) {
    failures.worlds++;
    const result = trial(m => !!(m & bit) && m !== missed);
    failures.auditLabels += result.auditLabels ?? 0;
    failures.positiveChecks += result.positiveChecks ?? 0;
    if (result.rejectedClassifier) {
      failures.rejectedClassifier++;
      if (result.auditLabels === 1) failures.rejectedByFirst++;
    }
    if (result.exhausted) failures.exhausted++;
    else if (result.mismatches) {
      failures.incorrect++;
      if (result.falseFirings) failures.falseFirings++;
    }
  }
  return {runs, activeMean:mean('active'), randomMean:mean('random'), auditMean:mean('auditLabels'), shift, failures};
}
if (require.main === module) console.log(JSON.stringify(experiment(),null,2));
module.exports = {experiment};
