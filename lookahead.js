// Exact finite-horizon source selection. A forecast is a distribution
// over JOINT response patterns. Forecasts never enter the real proof graph.
const Lookahead = (() => {
  const { number, sum, add, mul, div, compare } = typeof module !== 'undefined'
    ? require('./model') : DecisionModel;
  const sources = typeof module !== 'undefined' ? require('./sources') : Sources;
  const zero = number(0), one = number(1);
  function check(condition, message) {
    if (!condition) throw new SyntaxError('Evidence forecast · ' + message);
  }
  function keys(obj, names) {
    check(obj && typeof obj === 'object' && !Array.isArray(obj) &&
      Object.keys(obj).length === names.length && names.every(k => Object.hasOwn(obj,k)),
    'Expected exactly ' + names.join(', ') + '.');
  }
  const slot = (s,p) => JSON.stringify([s.toLowerCase(),p]);

  function compile(forecast, endpoints) {
    keys(forecast,['fields','cases']);
    const { fields, cases } = forecast;
    check(endpoints.size && endpoints.size <= 4, 'Use 1–4 possible sources.');
    check(Array.isArray(fields) && fields.length && fields.length <= 64, 'Use 1–64 numeric fields.');
    check(Array.isArray(cases) && cases.length && cases.length <= 16, 'Use 1–16 joint cases.');
    const columns = new Map();
    for (const [i,pair] of fields.entries()) {
      check(Array.isArray(pair) && pair.length === 2 && pair.every(x => typeof x === 'string') &&
        !['declared license','version'].includes(pair[1]), 'Expected numeric subject and predicate pairs.');
      const key = slot(...pair);
      check(!columns.has(key), 'Duplicate field.');
      columns.set(key, i);
    }
    const layout = new Map();
    let total = 0;
    for (const [spec, targets] of endpoints) {
      const group = [];
      for (const [key,[s,p]] of targets) {
        check(columns.has(key), 'Missing a field for ' + s + ' / ' + p);
        group.push({ key, s, p, index: columns.get(key) });
        total++;
      }
      layout.set(spec,group);
    }
    check(total === fields.length, 'Only fields from the decision plan may appear.');
    const rows = cases.map((item, id) => {
      keys(item,['probability','values']);
      const mass = number(item.probability);
      check(mass.n > 0n, 'Every probability must be positive.');
      check(Array.isArray(item.values) && item.values.length === fields.length, 'Specify one value for every field.');
      const observations = new Map();
      for (const [spec, group] of layout) {
        const facts = [];
        const values = group.map(({s,p,index}) => {
          const v = item.values[index];
          if (v === null) return null;
          const o = String(v);
          check((Number.isSafeInteger(v) || typeof v === 'string') &&
            sources.fits(spec,p,o), 'Use values in the source format or null for absence.');
          facts.push({kind:'assumption',atom:{s,p,o}});
          return o;
        });
        observations.set(spec, { signature:JSON.stringify(values), facts });
      }
      return { id, mass, observations };
    });
    check(!compare(sum(rows.map(r => r.mass)),one), 'Case probabilities must sum to one.');

    // Do not infer correlated facts. A real response only filters which
    // cases are possible for scheduling subsequent reads.
    function condition(steps) {
      let possible = rows;
      for (const step of steps) {
        if (step.error) return [];
        const data = new Map(step.claims.map(({atom})=>[slot(atom.s,atom.p),atom.o]));
        const signature = JSON.stringify(layout.get(step.spec).map(({key})=>data.get(key) ?? null));
        possible = possible.filter(row=>row.observations.get(step.spec).signature === signature);
      }
      return possible;
    }
    return { condition };
  }

  function prefer(a,b) {
    const gain = compare(a.chance,b.chance);
    if (gain) return gain > 0n ? -1 : 1;
    const cost = compare(a.cost,b.cost);
    return cost < 0n ? -1 : cost > 0n ? 1 : 0;
  }

  // Backward induction. Partition by what a read will reveal. Every
  // decision below a branch sees exactly its observations, never the row ID.
  function order({ candidates, rows, budget, attempted, evaluate, rank }) {
    const memo = new Map();
    function choose(options, possible, depth, tried, extra) {
      const total = sum(possible.map(row => row.mass));
      return options.map(candidate => {
        const { spec } = candidate;
        const seen = new Set(tried).add(spec);
        const groups = new Map();
        for (const row of possible) {
          const observed = row.observations.get(spec);
          if (!groups.has(observed.signature)) groups.set(observed.signature, { facts:observed.facts, cases:[] });
          groups.get(observed.signature).cases.push(row);
        }
        let chance = zero, cost = one;
        for (const group of groups.values()) {
          const subset = group.cases;
          // For fixed joint cases, tried sources plus the surviving rows
          // determine all simulated facts and how much budget remains.
          const key = JSON.stringify([[...seen].sort(),subset.map(r => r.id)]);
          if (!memo.has(key)) {
            const facts = [...extra, ...group.facts];
            const answer = evaluate(facts);
            let best = { chance: answer.status === 'incomplete' ? zero : one, cost: zero };
            if (!best.chance.n && depth > 1) {
              const next = rank(answer,seen);
              if (next.length) [best] = choose(next, subset, depth - 1, seen, facts);
            }
            memo.set(key,best);
          }
          const probability = div(sum(subset.map(r => r.mass)),total);
          const best = memo.get(key);
          chance = add(chance,mul(probability,best.chance));
          cost = add(cost,mul(probability,best.cost));
        }
        return { candidate, chance, cost };
      }).sort(prefer);
    }
    return choose(candidates, rows, budget, attempted, []).map(({candidate,chance,cost}) => ({
      ...candidate, forecast: { chance: chance.label, expectedRequests: cost.label, cases: rows.length, horizon: budget }
    }));
  }
  return { compile, order };
})();
if (typeof module !== 'undefined') module.exports = Lookahead;
