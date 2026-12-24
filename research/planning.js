// An independent finite-state reference. Bellman relaxation over integer masks
// never calls the symbolic unifier, closure, queue, or transition implementation.
const assert = require('node:assert/strict');
const Planner = require('../planner');

function generate(seed) {
  function pick(n) {
    seed = (Math.imul(1664525, seed) + 1013904223) >>> 0;
    return Math.floor(seed * n / 2 ** 32);
  }
  const bits = 2 + pick(4);
  const count = 2 ** bits;
  const mask = () => ({ flags: pick(count - 1) + 1, values: pick(count) });
  const start = pick(count);
  const keep = { flags: pick(3) ? 0 : 1 << pick(bits), values: start };
  const goal = mask();
  const actions = Array.from({length: 3 + pick(9)}, (_, id) => ({
    name: 'choice' + id, cost: pick(9), when: pick(4) ? mask() : { flags: 0, values: 0 }, writes: mask()
  }));
  return { bits, count, start, keep, goal, actions };
}

const matches = (s, test) => !((s ^ test.values) & test.flags);
const apply = (s, a) => (s & ~a.writes.flags) | (a.writes.values & a.writes.flags);

function reference({count, start, keep, goal, actions}) {
  const distance = Array(count).fill(Infinity);
  distance[start] = 0;
  for (let iteration = 1; iteration < count; iteration++) {
    let changed = false;
    for (let s = 0; s < count; s++) {
      for (const a of actions) {
        if (!matches(s, a.when)) continue;
        const next = apply(s, a);
        if (matches(next, keep) && distance[s] + a.cost < distance[next]) {
          distance[next] = distance[s] + a.cost;
          changed = true;
        }
      }
    }
    if (!changed) break;
  }
  return Math.min(...distance.filter((_, s) => matches(s, goal)));
}

function encode(world) {
  const { bits, count, start, keep, goal, actions } = world;
  function atoms({flags, values}) {
    const literals = [];
    for (let i = 0; i < bits; i++) {
      if (flags & (1 << i)) literals.push({s: 'item' + i, p:'is', o:'lit', neg: !(values & (1 << i))});
    }
    return literals;
  }
  return {
    goals: atoms(goal), keep: atoms(keep),
    entries: atoms({ flags: count - 1, values: start }).map(atom => ({kind:'fact', atom})),
    actions: actions.map(a => ({name:a.name, cost:a.cost, if:atoms(a.when), then:atoms(a.writes)}))
  };
}

// For each required bit, encode two alternative paths through a second
// bit of opposite polarity. All bits have explicit truth values at every
// step, so both encodings have precisely the same goal states.
function throughRules(problem, bits) {
  const entries = [...problem.entries];
  const goals = problem.goals.map((wanted,i) => {
    const extra = {s:'item'+((i+1)%bits),p:'is',o:'lit'};
    const link = {s:wanted.s,p:'is',o:'available'};
    const goal = {s:wanted.s,p:'is',o:'ready'};
    entries.push({kind:'rule',if:[wanted,extra],then:link},
      {kind:'rule',if:[link],then:goal},
      {kind:'rule',if:[wanted,{...extra,neg:true}],then:goal});
    return goal;
  });
  return {...problem,entries,goals};
}

function check(first, count) {
  const results = { first, count, alreadySatisfied:0, reachable:0, unreachable:0, longest:0 };
  for (let i = 0; i < count; i++) {
    const seed = (first + Math.imul(2654435761, i)) >>> 0;
    const world = generate(seed);
    const expected = reference(world);
    const problem = encode(world);
    const actual = Planner.solve(problem);
    const label = 'seed ' + seed;
    const baseline = Planner.solve(problem, {strategy:'uniform'});
    assert.equal(actual.status, Number.isFinite(expected) ? 'solved' : 'exhausted', label);
    assert.equal(baseline.status, actual.status, label);
    assert.equal(baseline.cost, actual.cost, label);
    const indirect = throughRules(problem,world.bits);
    const viaRules = Planner.solve(indirect);
    assert.equal(viaRules.status, actual.status, label);
    assert.equal(viaRules.cost, actual.cost, label);
    if (!Number.isFinite(expected)) {
      results.unreachable++;
      continue;
    }
    assert.equal(Planner.replay(indirect,viaRules.steps).cost, expected, label);
    const {steps} = actual;
    assert.equal(actual.cost, expected, label);
    assert.equal(Planner.replay(problem, steps).cost, expected, label);
    let state = world.start, cost = 0;
    for (const step of steps) {
      const a = world.actions.find(a => a.name === step.name);
      assert.ok(matches(state, a.when), label);
      state = apply(state, a);
      assert.ok(matches(state, world.keep), label);
      cost += a.cost;
    }
    assert.ok(matches(state, world.goal), label);
    assert.equal(cost, expected, label);
    if (!steps.length) results.alreadySatisfied++;
    else results.reachable++;
    results.longest = Math.max(results.longest, steps.length);
  }
  return results;
}

// Perfectly independent tasks are particularly bad for uniform-cost search.
// Every partial subset is cheaper than completing all n tasks.
function stress(n, strategy = 'astar', derived = false) {
  const goals = Array.from({length:n}, (_, i) => ({s:'item' + i,p:'is',o:'ready'}));
  const actions = goals.map(a => ({name:'Prepare ' + a.s, cost:1, if:[], then:[a]}));
  const entries = [];
  if (derived === 'schema') {
    for (const a of goals) entries.push({kind:'fact',atom:{...a,o:'idle'}});
    actions.length = 0;
    actions.push({name:'Prepare',cost:1,if:[{s:'?x',p:'is',o:'idle'}],then:[{s:'?x',p:'is',o:'ready'}]});
  } else if (derived) {
    for (const action of actions) {
      const [then] = action.then;
      action.then = [{ ...then, p:'marked' }];
      entries.push({kind:'rule', if:action.then, then});
    }
  }
  const { status, stats, cost, reason } = Planner.solve({goals, keep:[], entries, actions}, {strategy});
  if (status === 'solved') assert.equal(cost, n);
  else assert.equal(status, 'cutoff');
  return {n, strategy, derived, status, cost, reason, ...stats};
}

module.exports = {check, stress};
if (require.main === module) {
  const [first=20971, count=1000] = process.argv.slice(2).map(Number);
  assert.ok([first,count].every(Number.isSafeInteger) && count > 0);
  console.log(JSON.stringify({worlds:check(first, count), scaling:[
    ...[6,10,11,12].flatMap(n => [stress(n, 'uniform'), stress(n)]), stress(32),
    stress(12, 'astar', true), stress(32, 'astar', true), stress(12, 'astar', 'schema')
  ]}, null, 2));
}
