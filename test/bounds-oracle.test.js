// A certificate over an interval must hold on every integer grid point inside it.
// A conservative evaluator may decline to issue a certificate.
const {test} = require('node:test');
const assert = require('node:assert/strict');
const {evaluate} = require('../decision');

const actions = ['Red', 'Blue'];
const states = ['East', 'West'];
const weights = [[2, 1], [1, 2]];
const grid = [-1, 0, 1, 2];
const value = p => ['value', '$action', p];

function encode({base, rate, cap, mode}) {
  const x = value('change');
  const c = value('rate');
  const limit = value('limit');
  const t = ['value', '$state', 'target'];
  const terms = [
    ['*', c, x],
    ['*', c, ['*', x, x]],
    ['/', ['*', c, 12], ['+', x, 2]],
    ['/', ['*', c, 12], ['-', x, 3]],
    ['if', ['>', x, t], ['*', c, 5], ['*', x, t]],
    ['if', ['or', ['<=', x, t], ['>=', x, limit]], x, ['*', c, 4]],
    ['if', ['not', ['=', x, 0]], ['-', c, x], ['-', 0, c]],
    ['*', ['-', c, x], ['-', x, t]]
  ];
  return {
    title: 'Bounded score audit', actions,
    states: states.map((name, i) => ({name, facts: [[name, 'target', String(i)]]})),
    priors: weights.map(([a, b], i) => ({name: 'Forecast ' + i, probabilities: [a + '/3', b + '/3']})),
    facts: actions.flatMap((a, i) => [
      [a, 'base', String(base[i])], [a, 'rate', String(rate[i])], [a, 'limit', String(cap[i])]
    ]),
    bounds: [{predicate: 'change', min: -1, max: 2}],
    require: [{name: 'Within limit', test: ['<=', x, limit]}],
    utility: [{name: 'Starting value', value: value('base')}, {name: 'Change', value: terms[mode]}]
  };
}

// Independent, ordinary integer arithmetic. The two reciprocal cases use
// denominators in ±{1,2,3,4}, so no rounding or tolerance is needed.
function payoff({mode, base, rate, cap}, i, t, x) {
  const c = rate[i];
  const adjustment = [
    c * x, c * x ** 2, 12 * c / (2 + x), 12 * c / (x - 3),
    x > t ? 5 * c : t * x,
    x <= t || x >= cap[i] ? x : 4 * c,
    x === 0 ? -c : c - x,
    (c - x) * (x - t)
  ][mode];
  return base[i] + adjustment;
}

function oracle(world) {
  const possible = weights.map(() => new Set(actions));
  const extrema = weights.map(() => actions.map(() => [Infinity, -Infinity]));
  let anyFeasible = false;
  // Independent quantities per action and state. Prior denominators cancel.
  for (const a of grid) for (const b of grid) for (const c of grid) for (const d of grid) {
    const rows = [[a, b], [c, d]];
    const allowed = rows.map((row, i) => row.every(x => x <= world.cap[i]));
    anyFeasible ||= allowed.some(Boolean);
    for (const [j, [u, v]] of weights.entries()) {
      const scores = rows.map(([x, y], i) => u * payoff(world, i, 0, x) + v * payoff(world, i, 1, y));
      for (const i of [0, 1]) {
        const rival = 1 - i;
        if (!allowed[i] || (allowed[rival] && scores[i] <= scores[rival])) possible[j].delete(actions[i]);
        if (!allowed[i]) continue;
        const range = extrema[j][i];
        range[0] = Math.min(range[0], scores[i]);
        range[1] = Math.max(range[1], scores[i]);
      }
    }
  }
  const winners = actions.filter(a => possible.every(set => set.has(a)));
  return {winners, possible, extrema, anyFeasible};
}

function triples(label) {
  const [n, d = 1] = label.split('/').map(Number);
  return 3 * n / d;
}

test('every interval recommendation survives all 256 integer completions and both priors', t => {
  let seed = 23883197;
  const draw = n => {
    seed = (Math.imul(1664525, seed) + 1013904223) >>> 0;
    return Math.floor(seed * n / 2 ** 32);
  };
  let certified = 0, gridWinners = 0;
  const rate = () => [-3, -2, -1, 1, 2, 3][draw(6)];
  for (let trial = 0; trial < 240; trial++) {
    const cap = [draw(5) - 2, draw(5) - 2];
    if (trial % 3) cap[draw(2)] = 2;
    const world = {mode: trial % 8, base: [draw(51) - 25, draw(51) - 25], rate: [rate(), rate()], cap};
    const {winners, possible, extrema, anyFeasible} = oracle(world);
    const result = evaluate(encode(world));
    const label = JSON.stringify(world);
    gridWinners += winners.length;
    for (const [j, prior] of result.priors.entries()) {
      for (const a of prior.winners) assert.ok(possible[j].has(a), label);
      for (const row of result.results) {
        if (!row.ranges) continue;
        const [lo, hi] = row.ranges[j].map(triples);
        const [smallest, largest] = extrema[j][actions.indexOf(row.action)];
        assert.ok(lo <= smallest && hi >= largest, label);
      }
    }
    if (result.status === 'recommend') {
      certified++;
      assert.equal(result.winners.length, 1, label);
      assert.deepEqual(result.winners, winners, label);
    }
    if (result.status === 'infeasible') assert.equal(anyFeasible, false, label);
  }
  t.diagnostic(certified + ' certificates, ' + gridWinners + ' strict winners on the integer grid');
});

test('endpoint checks miss an interior reversal in a nonmonotone utility', () => {
  const x = value('share');
  const model = {
    title: 'Interior witness', actions, states: [{name: 'Only'}],
    priors: [{name: 'Fixed', probabilities: [1]}],
    facts: [['Red', 'base', '0'], ['Blue', 'base', '1/8'], ['Blue', 'share', '0']],
    bounds: [{predicate: 'share', min: 0, max: 1}],
    utility: [{name: 'Balance', value: ['+', value('base'), ['*', x, ['-', 1, x]]]}]
  };
  // Red earns zero at either endpoint and 1/4 at the midpoint. Blue earns 1/8.
  assert.equal(evaluate(model).status, 'incomplete');
  for (const share of ['0', '1/2', '1']) {
    const facts = [...model.facts, ['Red', 'share', share]];
    assert.deepEqual(evaluate({...model, facts}).winners, [share === '1/2' ? 'Red' : 'Blue']);
  }
});
