// A black-box differential check. Generate a world *before* encoding it in the DSL.
// The oracle knows nothing about triples, query evaluation or the engine's math.
const assert = require('node:assert/strict');

function draw(seed) {
  // Mulberry32. Each case has its own replay key.
  return limit => {
    seed = (seed + 0x6d2b79f5) >>> 0;
    let x = Math.imul(seed ^ (seed >>> 15), seed | 1);
    x ^= x + Math.imul(x ^ (x >>> 7), x | 61);
    return Math.floor((((x ^ (x >>> 14)) >>> 0) / 2 ** 32) * limit);
  };
}
const range = n => Array.from({length: n}, (_, i) => i);
const sum = xs => xs.reduce((x, y) => x + y, 0);

function generate(seed) {
  const random = draw(seed);
  const name = () => 'z' + random(2 ** 31).toString(36);
  const states = range(2 + random(3));
  const actions = range(2 + random(5)).map(i => ({
    name: name() + 'a' + i,
    fee: random(6),
    outcomes: states.map(() => ({
      permit: random(8) !== 0,
      success: random(4) !== 0,
      yield: random(8)
    }))
  }));
  const priors = range(1 + random(3)).map(i => {
    const weights = states.map(() => random(4) + (i ? 0 : 1));
    if (!sum(weights)) weights[random(states.length)]++;
    return {name: name() + 'p' + i, weights};
  });
  return {actions, priors, states, budget: 2 + random(4), prefix: name()};
}

// Expectations use small integers. All payoffs in the oracle are in half-points.
// Only the final rendering requires reducing a ratio.
function ratio(n, d) {
  assert.ok(Number.isSafeInteger(n) && Number.isSafeInteger(d) && d > 0);
  for (let k = d; k > 1; k--) {
    if (d % k === 0 && n % k === 0) return d === k ? String(n / k) : n / k + '/' + d / k;
  }
  return d === 1 ? String(n) : n + '/' + d;
}

function oracle({actions, priors, states, budget}, scale = 1, shift = 0) {
  const allowed = actions.filter(a => a.fee <= budget && a.outcomes.every(o => o.permit));
  const winners = [];
  const feasible = allowed.length > 0;
  const expected = new Map(allowed.map(a => [a, []]));
  const perPrior = priors.map(({name, weights}) => {
    if (!feasible) return {name, winners: [], evpi: null};
    const units = 2 * sum(weights);
    const payoff = (a, i) => {
      const o = a.outcomes[i];
      const half = (o.success ? 2 * o.yield : -3) - a.fee;
      return weights[i] * (scale * half + 2 * shift);
    };
    const scores = allowed.map(a => sum(states.map(i => payoff(a, i))));
    scores.forEach((n, j) => expected.get(allowed[j]).push(ratio(n, units)));
    const best = Math.max(...scores);
    const optimal = allowed.filter((_, j) => scores[j] === best).map(a => a.name).sort();
    winners.push(optimal);

    // Enumerate *every* contingent policy, including constant ones. Restrict
    // choices to the same globally eligible actions before and after learning.
    let informed = -Infinity;
    function enumerate(i, score) {
      if (i === states.length) informed = Math.max(informed, score);
      else for (const action of allowed) enumerate(i + 1, score + payoff(action, i));
    }
    enumerate(0, 0);
    return {name, winners: optimal, evpi: ratio(informed - best, units)};
  });
  const common = allowed.map(a => a.name).filter(n => winners.every(ws => ws.includes(n))).sort();
  const status = !feasible ? 'infeasible' : !common.length ? 'sensitive' : common.length === 1 ? 'recommend' : 'tie';
  return {
    status, winners: common, priors: perPrior,
    results: actions.map(a => ({
      action: a.name, status: expected.has(a) ? 'eligible' : 'excluded', expected: expected.get(a) ?? null
    }))
  };
}

function encode({actions, priors, states, budget, prefix}) {
  const [fee, permit, links, valid, success, gain] = range(6).map(i => prefix + 'r' + i);
  const license = a => prefix + a.name;
  const sign = (s, p, o, ok) => ok ? [s, p, o] : [s, p, o, true];
  return {
    title: prefix, actions: actions.map(a => a.name),
    facts: actions.flatMap(a => [[a.name, fee, String(a.fee)], [a.name, links, license(a)]]),
    states: states.map(i => ({
      name: prefix + 's' + i,
      facts: actions.flatMap(a => {
        const o = a.outcomes[i];
        return [
          sign(license(a), permit, prefix + 's' + i, o.permit),
          sign(a.name, success, prefix + 's' + i, o.success),
          [a.name, gain, String(o.yield)]
        ];
      })
    })),
    priors: priors.map(({name, weights}) => ({
      name, probabilities: weights.map(n => ratio(n, sum(weights)))
    })),
    rules: [true, false].map(ok => ({
      if: [['?a', links, '?b'], sign('?b', permit, '?c', ok)],
      then: sign('?a', valid, '?c', ok)
    })),
    require: [
      {name: 'limit', test: ['<=', ['value', '$action', fee], budget]},
      {name: 'license', test: ['holds', '$action', valid, '$state']}
    ],
    utility: [
      {name: 'gross', value: ['if', ['holds', '$action', success, '$state'], ['value', '$action', gain], '-3/2']},
      {name: 'fee', value: ['/', ['value', '$action', fee], -2]}
    ]
  };
}

function compare({status, winners, priors, results}, reference) {
  assert.deepEqual({status, winners: [...winners].sort()}, {status: reference.status, winners: reference.winners});
  assert.equal(results.length, reference.results.length);
  for (const row of reference.results) {
    const item = results.find(r => r.action === row.action);
    assert.equal(item?.status, row.status, row.action);
    if (row.expected) assert.deepEqual(item.expected, row.expected);
  }
  assert.equal(priors.length, reference.priors.length);
  for (const [i, row] of reference.priors.entries()) {
    const actual = priors[i];
    assert.equal(actual.name, row.name);
    assert.deepEqual([...actual.winners].sort(), row.winners);
    assert.equal(actual.evpi, row.evpi);
  }
}

function challenge(evaluate, seed, trials) {
  const counts = {recommend: 0, tie: 0, sensitive: 0, infeasible: 0};
  let checks = 0, abstentions = 0, caseSeed, variant;
  function check(label, model, expected) {
    variant = label;
    checks++;
    const snapshot = structuredClone(model);
    const report = evaluate(model);
    assert.deepEqual(model, snapshot, 'mutation of input model');
    if (expected) return compare(report, expected);
    assert.equal(report.status, 'incomplete');
    assert.deepEqual(report.winners, []);
    assert.ok(report.priors.every(p => !p.winners.length && p.evpi === null));
    abstentions++;
  }
  try {
    for (let i = 0; i < trials; i++) {
      caseSeed = (seed + i) >>> 0;
      const world = generate(caseSeed);
      const model = encode(world);
      const target = oracle(world);
      counts[target.status]++;
      check('direct', model, target);

      const reordered = structuredClone(model);
      for (const key of ['states', 'actions', 'rules', 'facts', 'utility', 'require']) reordered[key].reverse();
      for (const state of reordered.states) state.facts.reverse();
      for (const prior of reordered.priors) prior.probabilities.reverse();
      check('permutation', reordered, target);

      const noise = structuredClone(model);
      noise.facts.push(['spare', 'ignores', 'it'], ['spare', 'ignores', 'it', true]);
      check('unrelated contradiction', noise, target);

      const scaled = structuredClone(model);
      for (const term of scaled.utility) term.value = ['*', 3, term.value];
      scaled.utility.push({name: 'constant', value: -7});
      check('positive affine utility', scaled, oracle(world, 3, -7));

      const index = target.results.findIndex(r => r.status === 'eligible');
      if (index < 0) continue;
      const permit = 3 * index;
      const missing = structuredClone(model);
      missing.states[0].facts.splice(permit, 1);
      check('missing prerequisite', missing);
      const disputed = structuredClone(model);
      const facts = disputed.states[0].facts;
      facts.push([...facts[permit], true]);
      check('disputed prerequisite', disputed);
      const ambiguous = structuredClone(model);
      const [s, p] = ambiguous.facts[2 * index];
      ambiguous.facts.push([s, p, '6']);
      check('disputed cost', ambiguous);
    }
  } catch (err) {
    err.message = 'Replay with node research/challenge.js ' + caseSeed + ' 1 (' + variant + ')\n' + err.message;
    throw err;
  }
  return {seed, trials, counts, checks, abstentions};
}

if (require.main === module) {
  const seed = Number(process.argv[2] ?? 29173);
  const trials = Number(process.argv[3] ?? 512);
  assert.ok(Number.isSafeInteger(seed) && seed >= 0 && seed < 2 ** 32);
  assert.ok(Number.isSafeInteger(trials) && trials > 0 && trials <= 2 ** 32);
  console.log(JSON.stringify(challenge(require('../decision').evaluate, seed, trials), null, 2));
}

module.exports = {generate, oracle, encode, challenge};
