// Independent oracle for bounded signed propositional programs. Every primitive
// can be present, explicitly negated, or absent. No chat engine code is called
// until the expected solutions and question costs have been computed.
const assert = require('node:assert/strict');

function generate(seed) {
  let state = Math.imul(seed, 2654435761) >>> 0;
  const pick = n => {
    state = (Math.imul(state, 1664525) + 1013904223) >>> 0;
    return Math.floor(state * n / 2 ** 32);
  };
  const n = 3 + pick(4), goal = n + 4, known = [], rules = [];
  const sign = x => pick(2) ? x : -x;
  for (let i = 1; i <= n; i++) if (!pick(4)) known.push(sign(i));
  // Positive intermediate atoms guarantee that the only leaves are primitive.
  // Both signs of the target can be supported, sometimes by the same input.
  for (let i = n+1; i <= goal; i++) {
    const count = i === goal ? 2+pick(3) : 1+pick(2);
    for (let j = 0; j < count; j++) {
      const body = Array.from({length:1+pick(3)}, () => {
        const x = 1+pick(i-1);
        return x <= n ? sign(x) : x;
      });
      if (i === goal && j === 0) body.push(goal-1);
      rules.push({ body, head:i === goal ? sign(i) : i });
    }
  }
  return {n, goal, known, rules};
}

function truth({n,goal,known,rules}) {
  function close(assumptions) {
    const facts = new Set([...known,...assumptions]);
    // Rules are generated topologically. One scan suffices.
    for (const {head,body} of rules) if (body.every(x => facts.has(x))) facts.add(head);
    return facts.has(goal) ? (facts.has(-goal) ? 'conflict' : 'true') :
      facts.has(-goal) ? 'false' : 'unknown';
  }
  const status = close([]);
  const routes = [];
  if (status !== 'unknown') return {status, routes};
  const unknown = Array.from({length:n},(_,i) => i+1).filter(i => !known.includes(i) && !known.includes(-i));
  function search(i, given) {
    if (i < unknown.length) {
      for (const fact of [0, unknown[i], -unknown[i]]) search(i+1, fact ? [...given, fact] : given);
      return;
    }
    const result = close(given);
    if (result !== 'true' && result !== 'false') return;
    if (given.some(x => close(given.filter(v => v !== x)) === result)) return;
    routes.push({yes: result === 'true', terms:given});
  }
  search(0, []);
  return {status, routes};
}

// Reference decision tree over current Boolean routes. Keep chosen answers
// explicitly and search the entire tree, without the engine's set reduction.
function worst(routes) {
  const memo = new Map();
  function depth(answers) {
    const id = [...answers].sort().join(',');
    if (memo.has(id)) return memo.get(id);
    const viable = routes.filter(r => !r.terms.some(x => answers.includes(-x)));
    if (!viable.length || viable.some(r => r.terms.every(x => answers.includes(x)))) return 0;
    const questions = [...new Set(viable.flatMap(r => r.terms.map(Math.abs)))].filter(x =>
      !answers.includes(x) && !answers.includes(-x));
    const result = 1+Math.min(...questions.map(x =>
      Math.max(depth([...answers,x]),depth([...answers,-x]))));
    memo.set(id,result);
    return result;
  }
  const optimum = routes.length ? depth([]) : null;
  const first = [...new Set(routes.flatMap(r => r.terms.map(Math.abs)))].filter(q =>
    1+Math.max(depth([q]),depth([-q])) === optimum);
  return {optimum, first};
}

const atom = (x,s='Pat') => ({s, p:'indicator', o:String(Math.abs(x)), neg:x < 0});
function encode({known,rules}) {
  return [
    ...known.map(x => ({kind:'fact',atom:atom(x)})),
    ...rules.map(r => ({kind:'rule', if:r.body.map(x=>atom(x,'?x')), then:atom(r.head,'?x')}))
  ];
}

function benchmark(analyze, seed = 381, count = 400) {
  const totals = {seed, count, unknown:0, solved:0, conflicts:0, routes:0, games:0, bothSigns:0};
  const normalize = routes => routes.map(r => (r.yes ? '+' : '-') + [...r.terms].sort().join(',')).sort();
  for (let i = 0; i < count; i++) {
    const world = generate(seed + i);
    const target = truth(world);
    const {optimum, first} = worst(target.routes);
    const report = analyze(encode(world), atom(world.goal));
    const label = 'seed ' + (seed+i);
    const decoded = report.routes.map(r => ({
      yes:r.yes, terms:r.missing.map(a => Number(a.o) * (a.neg ? -1 : 1))
    }));
    assert.equal(report.status, target.status, label);
    assert.deepEqual(normalize(decoded), normalize(target.routes), label);
    assert.equal(report.next?.worst ?? null, optimum, label);
    if (first.length) assert.ok(first.includes(Number(report.next.atom.o)), label);
    totals.routes += target.routes.length;
    if (target.status === 'unknown') totals.unknown++;
    else if (target.status === 'conflict') totals.conflicts++;
    else totals.solved++;
    if (target.routes.length) totals.games++;
    if (new Set(target.routes.map(r => r.yes)).size === 2) totals.bothSigns++;
  }
  return totals;
}

module.exports = benchmark;
if (require.main === module) {
  const [seed = 381,count = 400] = process.argv.slice(2).map(Number);
  if (!Number.isSafeInteger(seed) || !Number.isSafeInteger(count) || count < 1) throw new Error('Expected seed and count.');
  console.log(JSON.stringify(benchmark(require('../inquiry').analyze,seed,count),null,2));
}
