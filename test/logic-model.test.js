// Independent finite oracle: enumerate ground substitutions before any inference.
// No use of the engine's keys, matching, agenda, indexing or proof machinery.
const test = require('node:test');
const assert = require('node:assert/strict');
const { inspect, saturate, walk } = require('../logic');

const names = ['a','b','c'];
const predicates = ['p','q','r'];
const universe = predicates.flatMap(p => names.flatMap(s =>
  [...names,''].flatMap(o => [false,true].map(neg => ({ s, p, o, neg })))));
const token = ({ s,p,o,neg }) => [neg ? '-' : '+', p, s.toLowerCase(), o.toLowerCase()].join(':');
const inverse = t => (t[0] === '+' ? '-' : '+') + t.slice(1);

function reference(entries) {
  const seeds = entries.filter(e => e.atom).map(e => token(e.atom));
  const instances = [];
  for (const rule of entries.filter(e => e.if)) {
    // Exhaust all assignments even if some variables are unused.
    for (const x of names) for (const y of names) for (const z of names) {
      const env = { '?x': x, '?y': y, '?z': z };
      const ground = a => token({ ...a, s: env[a.s] ?? a.s, o: env[a.o] ?? a.o });
      instances.push({ inputs: rule.if.map(ground), output: ground(rule.then), rule });
    }
  }
  function closure(exclude) {
    const atoms = new Set(seeds.filter(t => !exclude.has(t)));
    let before;
    do {
      before = atoms.size;
      for (const { inputs, output } of instances) {
        if (!exclude.has(output) && inputs.every(t => atoms.has(t))) atoms.add(output);
      }
    } while (before < atoms.size);
    return atoms;
  }
  const full = closure(new Set());
  const contested = new Set([...full].filter(t => full.has(inverse(t))));
  const clean = closure(contested);
  function status(t) {
    if (clean.has(t)) return 'true';
    if (clean.has(inverse(t))) return 'false';
    return full.has(t) || full.has(inverse(t)) ? 'conflict' : 'unknown';
  }
  return { full, status, instances };
}

function program(seed) {
  let state = seed;
  function pick(values) {
    state = (1664525 * state + 1013904223) >>> 0;
    return values[Math.floor(state / 2**32 * values.length)];
  }
  const entries = [];
  for (let i = 0; i < 14; i++) entries.push({ kind: 'fact', atom: pick(universe) });
  for (let i = 0; i < 10; i++) {
    function literal(vars) {
      const terms = [...vars, ...vars, 'A', 'c'];
      return { p: pick(predicates), s: pick(terms), o: pick([...terms,'','']), neg: pick([true,false]) };
    }
    const body = Array.from({ length: pick([1,2,3]) }, () => literal(['?x','?y','?z']));
    const vars = body.flatMap(a => [a.s,a.o]).filter(v => v.startsWith('?'));
    entries.push({ kind: 'rule', if: body, then: literal(vars) });
  }
  return entries;
}

test('indexed closure, proof witnesses and all four statuses match exhaustive grounding', () => {
  for (let seed = 1; seed <= 150; seed++) {
    const input = program(seed);
    const oracle = reference(input);
    const db = saturate(input);
    const label = 'seed ' + seed;
    const path = walk([...db.facts.values()]);
    assert.deepEqual(new Set([...db.facts.values()].map(e => token(e.atom))), oracle.full, label);
    for (const proof of path) {
      if (!proof.parents) continue;
      const head = token(proof.atom);
      const body = proof.parents.slice(0,-1).map(p => token(p.atom));
      assert.ok(oracle.instances.some(({ inputs, output, rule }) =>
        rule === proof.parents.at(-1) && output === head && body.length === inputs.length &&
        inputs.every((t,i) => t === body[i])), label + ' unsupported ' + head);
    }
    for (const a of universe) {
      const goal = token(a);
      assert.equal(inspect(db, a).status, oracle.status(goal), label + ' ' + goal);
    }
  }
});
