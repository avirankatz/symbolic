// Goal-directed information gathering. Routing is an over-approximation
// used only to choose reads. Only the signed proof engine establishes truth.
const Online = (() => {
  const node = typeof module !== 'undefined';
  const sources = node ? require('./sources') : Sources;
  const forecast = node ? require('./lookahead') : Lookahead;
  const decision = node ? require('./decision') : Decision;
  const { compile, number, compare, sub } = node ? require('./model') : DecisionModel;
  const { unify, saturate } = node ? require('./logic') : Logic;
  const slot = (s, p) => JSON.stringify([s.toLowerCase(), p]);
  const variable = x => x.startsWith('?');
  const format = 'symbolic-evidence-1';
  const maxRequests = 8;

  // Plain observation goals let callers acquire a measurement without
  // manufacturing alternatives, utilities or a preference for a value.
  function observationPlan(model) {
    const targets = new Map(), endpoints = new Map();
    if (Object.keys(model).some(k => !['title','readings'].includes(k)) ||
        typeof model.title !== 'string' || !model.title.trim() || model.title.length > 160 ||
        !Array.isArray(model.readings) || !model.readings.length || model.readings.length > 250)
      throw new Error('Provide a title and 1–250 numeric readings.');
    for (const pair of model.readings) {
      if (!Array.isArray(pair) || pair.length !== 2 || pair.some(x => typeof x !== 'string' || x.length > 160))
        throw new Error('Supply a subject and predicate for each reading.');
      const [s,p] = pair;
      const spec = sources.match(s,p);
      if (!spec || p === 'version' || p === 'declared license')
        throw new Error('No numeric source for ' + s + ' / ' + p);
      targets.set(slot(s,p), pair);
      if (!endpoints.has(spec)) endpoints.set(spec, new Map());
      endpoints.get(spec).set(slot(s,p), pair);
      if (endpoints.size > 32) throw new RangeError('Use at most 32 distinct online sources.');
    }
    const possible = destinations(endpoints);
    function evaluate(entries) {
      const db = saturate(entries, { maxFacts: 25000, maxWork: 2000000 });
      const index = (node ? require('./readings') : Readings).index(db);
      const readings = [...targets.values()].map(([s,p]) => {
        const { status, value, roots } = index.lookup(s,p);
        return { s, p, status, value: value?.label, roots };
      });
      return { title: model.title, status: readings.every(r => r.status === 'known') ? 'found' : 'incomplete', readings };
    }
    return { endpoints, possible, evaluate };
  }
  function destinations(endpoints) {
    return [...endpoints].map(([spec, slots]) => ({ ...sources.describe(spec), fields: [...slots.values()] }));
  }

  // Close the set of possible destinations *before* seeing any response.
  // A rule can supply the subject directly or through an explicit model
  // join, e.g. Canada -> territory-CA -> a language percentage. Never
  // enumerate objects from chat, external data or arbitrary URLs.
  function catalog(input) {
    if (Object.hasOwn(input, 'readings')) return observationPlan(input);
    const forecasting = Object.hasOwn(input, 'forecast');
    if (forecasting && (!input.decision || Object.keys(input).length !== 2))
      throw new SyntaxError('A forecast needs a decision and forecast envelope.');
    const model = forecasting ? input.decision : input;
    const program = compile(model);
    const rules = program.entries.filter(e => e.kind === 'rule');
    const facts = [...program.entries, ...program.states.flatMap(s => s.entries)]
      .filter(e => e.atom).map(e => e.atom);
    const routes = new Map(), endpoints = new Map();
    let work = 500000;
    function spend() {
      if (--work < 0) throw new RangeError('The evidence plan is too large. Simplify the model.');
    }
    function resolve(s, p) {
      const key = slot(s, p);
      if (routes.has(key)) return;
      const leaves = new Map();
      routes.set(key, leaves);
      const open = new Map([[key, [s, p]]]);
      for (const [k, [subject, predicate]] of open) {
        spend();
        const spec = sources.match(subject, predicate);
        if (spec) {
          if (!endpoints.has(spec)) endpoints.set(spec, new Map());
          if (endpoints.size > 32) throw new RangeError('Use at most 32 distinct online sources.');
          endpoints.get(spec).set(k, [subject, predicate]);
          leaves.set(k, spec);
        }
        for (const rule of rules) {
          spend();
          const head = rule.then;
          if (head.p !== predicate || (!variable(head.s) && head.s.toLowerCase() !== subject.toLowerCase())) continue;
          // Propagate possible bindings through static links in either order.
          const bindings = new Map();
          function bind(term, value) {
            if (!variable(term)) return false;
            if (!bindings.has(term)) bindings.set(term, new Set());
            const set = bindings.get(term);
            value = value.toLowerCase();
            if (set.has(value)) return false;
            set.add(value);
            return true;
          }
          bind(head.s, subject);
          let changed;
          do {
            changed = false;
            for (const pattern of rule.if) {
              const [a, b] = [pattern.s, pattern.o];
              if (!variable(a) && !variable(b)) continue;
              for (const fact of facts) {
                spend();
                if (fact.p !== pattern.p) continue;
                const env = unify(pattern, fact);
                if (!env) continue;
                if (variable(head.s) && env.has(head.s) && env.get(head.s).toLowerCase() !== subject.toLowerCase()) continue;
                for (const [x, y] of [[a,b],[b,a]]) {
                  if (!variable(y)) continue;
                  if (!variable(x) || bindings.get(x)?.has(env.get(x).toLowerCase())) changed = bind(y, env.get(y)) || changed;
                }
              }
            }
          } while (changed);
          for (const a of rule.if) {
            for (const name of variable(a.s) ? bindings.get(a.s) ?? [] : [a.s]) {
              spend();
              if (name) open.set(slot(name, a.p), [name, a.p]);
            }
          }
        }
      }
    }
    function visit(expr) {
      spend();
      if (!Array.isArray(expr)) return;
      const [op, s, p] = expr;
      if (['holds','attribute','value'].includes(op)) {
        const subjects = s === '$action' ? program.actions : s === '$state' ? program.states.map(t => t.name) : [s];
        for (const name of subjects) resolve(name, p);
      } else for (const child of expr.slice(1)) visit(child);
    }
    for (const r of program.requirements) visit(r.test);
    for (const u of program.utility) visit(u.value);
    return { routes, endpoints, possible: destinations(endpoints),
      forecast: forecasting ? forecast.compile(input.forecast, endpoints) : undefined,
      evaluate: entries => decision.evaluate(model, { entries }) };
  }

  // For every prior, take the greatest utility already guaranteed by any
  // feasible action. Rank bounded contenders by their largest possible gain
  // over that floor. A negative gain under every prior means dominated.
  function potential(results, priors) {
    const score = (r, i, side) => number(r.ranges ? r.ranges[i][side] : r.expected[i]);
    const max = values => values.reduce((a,b) => compare(a,b) > 0n ? a : b);
    const feasible = results.filter(r => r.status === 'eligible');
    const floors = feasible.length && priors.map((_, i) => max(feasible.map(r => score(r, i, 0))));
    return r => {
      if (!floors || r.status === 'unresolved') return null;
      return max(floors.map((floor, i) => sub(score(r, i, 1), floor)));
    };
  }
  function rank(answer, catalog, attempted) {
    if (answer.status !== 'incomplete') return [];
    if (answer.readings) {
      const gaps = new Set(answer.readings.filter(r => r.status === 'unknown').map(r => slot(r.s,r.p)));
      return catalog.possible.filter(s => !attempted.has(s.spec)).map(({ fields, ...source }) => ({
        ...source, requirements: [], actions: [], potentialGain: null,
        gaps: fields.filter(pair => gaps.has(slot(...pair)))
      })).filter(s => s.gaps.length).sort((a,b) => b.gaps.length - a.gaps.length);
    }
    const candidates = new Map();
    const gain = potential(answer.results, answer.priors);
    for (const action of answer.results) {
      if (action.status === 'excluded') continue;
      const upside = gain(action);
      if (upside?.n < 0n) continue;
      for (const state of action.states) {
        for (const hard of [true, false]) {
          for (const term of (hard ? state.checks : state.terms ?? [])) {
            if (term.value !== null && term.value !== 'maybe' && !Array.isArray(term.value)) continue;
            for (const input of term.inputs) {
              if (!['unknown','bounded'].includes(input.status)) continue;
              const [,s,p] = input.query;
              const key = slot(s, p);
              for (const spec of new Set(catalog.routes.get(key)?.values())) {
                if (attempted.has(spec)) continue;
                if (!candidates.has(spec)) candidates.set(spec, {
                  spec, requirements: new Set(), gaps: new Map(), actions: new Set(), upside
                });
                const row = candidates.get(spec);
                if (hard) row.requirements.add(action.action);
                row.gaps.set(key, [s,p]);
                row.actions.add(action.action);
                if (row.upside && (!upside || compare(upside, row.upside) > 0n)) row.upside = upside;
              }
            }
          }
        }
      }
    }
    function order(a,b) {
      const constraints = b.requirements.size - a.requirements.size;
      if (constraints) return constraints;
      if ((a.upside === null) !== (b.upside === null)) return a.upside ? 1 : -1;
      if (a.upside && compare(a.upside,b.upside)) return compare(a.upside,b.upside) > 0n ? -1 : 1;
      return b.actions.size - a.actions.size || b.gaps.size - a.gaps.size || (a.spec < b.spec ? -1 : 1);
    }
    return [...candidates.values()].sort(order).map(c => ({
      ...sources.describe(c.spec), requirements: [...c.requirements], actions: [...c.actions],
      gaps: [...c.gaps.values()], potentialGain: c.upside?.label ?? null
    }));
  }

  function priority(catalogued, answer, entries, steps, budget) {
    const attempted = new Set(steps.map(step => step.spec));
    const candidates = rank(answer, catalogued, attempted);
    const remaining = budget - steps.length;
    if (!catalogued.forecast || !candidates.length || remaining <= 0) return candidates;
    const rows = catalogued.forecast.condition(steps);
    if (!rows.length) return candidates;
    return forecast.order({ candidates, rows, budget:remaining, attempted,
      evaluate: assumptions => catalogued.evaluate([...entries,...assumptions]),
      rank: (report, tried) => rank(report,catalogued,tried) });
  }
  function validateBudget(budget) {
    if (!Number.isInteger(budget) || budget < 0 || budget > maxRequests)
      throw new RangeError('Choose a request limit between 0 and ' + maxRequests + '.');
  }
  function plan(model, { entries = [], budget = 3 } = {}) {
    validateBudget(budget);
    const catalogued = catalog(model);
    const answer = catalogued.evaluate(entries);
    return { answer, possible: catalogued.possible, candidates: priority(catalogued, answer, entries, [], budget) };
  }

  async function seek(model, { entries = [], budget = 3, online = false, archive, request,
                              signal, progress = () => {} } = {}) {
    validateBudget(budget);
    if (online !== true && archive === undefined) throw new Error('Choose online acquisition or offline replay.');
    if (archive !== undefined && (online || archive?.format !== format || !Array.isArray(archive.snapshots)
        || archive.snapshots.length > maxRequests)) throw new Error('Invalid evidence archive or ambiguous network mode.');
    const replay = archive !== undefined;
    const catalogued = catalog(model);
    const steps = [], snapshots = [], accepted = [];
    const evaluate = () => catalogued.evaluate([...entries, ...accepted]);
    let answer = evaluate();
    const initial = answer.status;
    function finish(stop, next) {
      const discardedForecast = catalogued.forecast && !catalogued.forecast.condition(steps).length;
      return { answer, audit: { initial, replay, budget, steps, stop, next, discardedForecast },
        archive: { format, snapshots } };
    }
    while (true) {
      signal?.throwIfAborted();
      if (answer.status !== 'incomplete') return finish('settled');
      const ranked = priority(catalogued, answer, [...entries,...accepted], steps, budget);
      const [next] = ranked;
      if (!next) return finish('no further source');
      if (steps.length >= budget) return finish('budget reached', next);
      const { spec, url } = next;
      const step = { ...next, before: answer.status };
      if (next.forecast) step.alternatives = ranked.map(({spec,forecast}) => ({spec,...forecast}));
      progress({ ...step, number: steps.length + 1 });
      const fields = catalogued.endpoints.get(spec);
      let snapshot;
      if (replay) {
        const matches = archive.snapshots.filter(s => s?.source === url);
        if (matches.length > 1) throw new Error('Duplicate archive source.');
        if (!matches.length) {
          steps.push({ ...step, error: 'No snapshot for this source in the archive.', after: answer.status });
          continue;
        }
        snapshot = matches[0];
      }
      let result;
      try {
        result = await sources.read(spec, { signal, request, snapshot, include: (s,p) => fields.has(slot(s,p)) });
      } catch (error) {
        signal?.throwIfAborted();
        if (replay) throw error; // Invalid archives cannot fall back to the network.
        steps.push({ ...step, error: error.message, after: answer.status });
        continue;
      }
      signal?.throwIfAborted();
      const { retrieved, digest, claims } = result.pack;
      snapshots.push(result.snapshot);
      const found = new Set();
      for (const { atom, locator } of claims) {
        found.add(slot(atom.s, atom.p));
        accepted.push({ kind: 'fact', atom, locator, source: url, retrieved, digest, historical: false });
      }
      // Rebuild all worlds and proofs, never mutate or overwrite a local fact.
      answer = evaluate();
      const missing = [...fields].filter(([k]) => !found.has(k)).map(([,pair]) => pair);
      steps.push({ ...step, retrieved, digest, claims, missing, after: answer.status });
    }
  }
  return { plan, seek, maxRequests };
})();
if (typeof module !== 'undefined') module.exports = Online;
