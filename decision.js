// Finite acts over shared, exogenous states. No guesses about the user's
// trade-offs, priors, or the truth of missing literals.
const Decision = (() => {
  const logic = typeof module !== 'undefined' ? require('./logic') : Logic;
  const model = typeof module !== 'undefined' ? require('./model') : DecisionModel;
  const { compile, number, add, sub, mul, div, compare, sum } = model;
  const label = x => x.label;
  const dot = (a, b) => sum(a.map((x, i) => mul(x, b[i])));
  const best = xs => xs.reduce((a, b) => compare(a, b) >= 0n ? a : b);
  const slot = (s, p) => JSON.stringify([s.toLowerCase(), p]);

  // Closed intervals enclose all numeric completions. The symbol 'maybe'
  // means both Boolean results are possible, distinct from unavailable input.
  const low = x => x.lo ?? x;
  const high = x => x.hi ?? x;
  const show = x => x?.lo ? [x.lo.label, x.hi.label] : x?.label ?? x;
  const endpoint = (v, i) => number(Array.isArray(v) ? v[i] : v);
  const maybe = 'maybe';
  function hull(points) {
    const lo = points.reduce((a, b) => compare(a, b) <= 0n ? a : b);
    const hi = best(points);
    return compare(lo, hi) ? { lo, hi } : lo;
  }
  const operations = new Map([['+', add], ['-', sub], ['*', mul], ['/', div]]);
  function binary(op, a, b) {
    if (operations.has(op)) {
      const f = operations.get(op);
      if (!a.lo && !b.lo) return f(a, b);
      if (op === '/' && low(b).n <= 0n && high(b).n >= 0n)
        throw new RangeError('Divisor interval contains zero.');
      return hull([f(low(a), low(b)), f(low(a), high(b)), f(high(a), low(b)), f(high(a), high(b))]);
    }
    const min = compare(low(a), high(b)), max = compare(high(a), low(b));
    switch (op) {
      case '<': return max < 0n ? true : min >= 0n ? false : maybe;
      case '<=': return max <= 0n ? true : min > 0n ? false : maybe;
      case '=': return !min && !max ? true : min > 0n || max < 0n ? false : maybe;
      case '>=': return min >= 0n ? true : max < 0n ? false : maybe;
      case '>': return min > 0n ? true : max <= 0n ? false : maybe;
      default: throw new SyntaxError('Unrecognized operation.');
    }
  }

  // Export each node once, in dependency order, even for diamond-shaped proofs.
  function proofTable() {
    const ids = new Map(), nodes = [];
    function record(roots) {
      for (const item of logic.walk(roots)) {
        if (ids.has(item)) continue;
        const { parents, ...node } = item;
        if (parents) node.parents = parents.map(p => ids.get(p));
        if (nodes.length >= 25000) throw new RangeError('Too many proof steps.');
        ids.set(item, nodes.length);
        nodes.push(node);
      }
      return roots.map(r => ids.get(r));
    }
    return { record, nodes };
  }

  function numeric(db, candidates, read = a => a.o) {
    let status, roots, value;
    // A numeric lookup is a claim of functionality. Don't average or
    // cherry-pick inconsistent observations, even from the same source.
    const matches = candidates.filter(a => !a.neg);
    roots = [];
    status = matches.length ? 'known' : 'unknown';
    for (const a of matches) {
      const result = logic.inspect(db, a);
      roots.push(...result.roots);
      if (result.status !== 'true') status = 'conflict';
      try {
        const n = number(read(a));
        if (value && compare(value, n)) status = 'conflict';
        value = n;
      } catch {
        if (status !== 'conflict') status = 'nonnumeric';
      }
    }
    // Signs are lexical in rules, but 2 and 2.0 denote the same
    // number at a numeric boundary. Include explicit denials of aliases.
    for (const a of candidates) {
      if (!a.neg || !value) continue;
      let denied;
      try { denied = number(read(a)); } catch {
        if (status !== 'conflict') status = 'nonnumeric';
        roots.push(...logic.inspect(db, a).roots);
        continue;
      }
      if (!compare(value, denied)) {
        status = 'conflict';
        roots.push(...logic.inspect(db, a).roots);
      }
    }
    roots = [...new Set(roots)];
    if (status !== 'known') value = undefined;
    return {status, roots, value};
  }

  function world(entries, state, proofs, limits, bounds) {
    const db = logic.saturate([...entries, ...state.entries], limits);
    const slots = new Map();
    for (const { atom } of db.facts.values()) {
      const k = slot(atom.s, atom.p);
      if (!slots.has(k)) slots.set(k, []);
      slots.get(k).push(atom);
    }
    const cache = new Map();
    function lookup(query) {
      const k = JSON.stringify(query);
      if (cache.has(k)) return cache.get(k);
      const [op, s, p, ...tail] = query;
      let status, roots, value;
      if (op === 'holds') {
        ({ status, roots } = logic.inspect(db, model.atom([s, p, ...tail])));
        if (status === 'true' || status === 'false') value = status === 'true';
      } else if (op === 'attribute') {
        // Unlike a relation, an attribute explicitly promises a unique value.
        const matches = (slots.get(slot(s, p)) ?? []).filter(a => !a.neg);
        const answers = matches.map(a => logic.inspect(db, a));
        roots = answers.flatMap(a => a.roots);
        if (!matches.length) status = 'unknown';
        else if (matches.length !== 1 || answers[0].status !== 'true') status = 'conflict';
        else {
          value = matches[0].o.toLowerCase() === tail[0].toLowerCase();
          status = String(value);
        }
      } else {
        const candidates = slots.get(slot(s, p)) ?? [];
        ({status, roots, value} = numeric(db, candidates));
        const bound = bounds.get(p);
        if (bound && !candidates.length) {
          value = bound;
          status = 'bounded';
        } else if (bound && value && (compare(value, bound.lo) < 0n || compare(value, bound.hi) > 0n)) {
          status = 'out of bounds';
          value = undefined;
        }
      }
      const input = { query, status, value: show(value), roots: proofs.record(roots) };
      const result = { value, input };
      cache.set(k, result);
      return result;
    }
    return { state: state.name, lookup, stats: db.stats };
  }

  function evaluateTerm(expr, action, world, budget) {
    const inputs = new Set();
    function bind(x) { return x === '$action' ? action : x === '$state' ? world.state : x; }
    function visit(x) {
      if (--budget.remaining < 0) throw new RangeError('Too many expression evaluations.');
      if (!Array.isArray(x)) return number(x);
      const [op, ...args] = x;
      if (op === 'holds' || op === 'value' || op === 'attribute') {
        const { input, value } = world.lookup([op, ...args.map(bind)]);
        budget.references -= 1 + input.roots.length;
        if (budget.references < 0) throw new RangeError('Too many proof references.');
        inputs.add(input);
        return value;
      }
      // Lazy branches prevent unchosen consequences from demanding evidence.
      if (op === 'if') {
        const condition = visit(args[0]);
        if (condition === undefined) return undefined;
        if (condition !== maybe) return visit(args[condition ? 1 : 2]);
        const yes = visit(args[1]), no = visit(args[2]);
        if (yes === undefined || no === undefined) return undefined;
        return hull([low(yes), high(yes), low(no), high(no)]);
      }
      if (op === 'and' || op === 'or') {
        const decisive = op === 'or';
        let result = !decisive;
        for (const arg of args) {
          const v = visit(arg);
          if (v === decisive) return decisive;
          if (v === undefined) result = undefined;
          else if (v === maybe && result !== undefined) result = maybe;
        }
        return result;
      }
      const a = visit(args[0]);
      if (op === 'not') return typeof a === 'boolean' ? !a : a;
      const b = visit(args[1]);
      if (a === undefined || b === undefined) return undefined;
      return binary(op, a, b);
    }
    const v = visit(expr);
    return { value: show(v) ?? null, inputs: [...inputs] };
  }

  function assess(action, worlds, program, budget) {
    const states = worlds.map(w => ({
      name: w.state,
      checks: program.requirements.map(r => ({ name: r.name, ...evaluateTerm(r.test, action, w, budget) }))
    }));
    const checks = states.flatMap(s => s.checks);
    const base = { action, states, expected: null };
    if (checks.some(c => c.value === false)) return { ...base, status: 'excluded' };
    if (checks.some(c => c.value === null)) return { ...base, status: 'unresolved' };
    states.forEach((s, i) => {
      s.terms = program.utility.map(u => ({ name: u.name, ...evaluateTerm(u.value, action, worlds[i], budget) }));
      if (s.terms.some(t => t.value === null)) s.total = null;
      else if (s.terms.some(t => Array.isArray(t.value)))
        s.total = [0, 1].map(i => sum(s.terms.map(t => endpoint(t.value, i))).label);
      else s.total = sum(s.terms.map(t => number(t.value))).label;
    });
    if (states.some(s => s.total === null)) return { ...base, status: 'unresolved' };
    const conditional = checks.some(c => c.value === maybe);
    if (conditional || states.some(s => Array.isArray(s.total))) {
      const ranges = program.priors.map(p => [0, 1].map(i =>
        dot(p.probabilities, states.map(s => endpoint(s.total, i))).label));
      return { ...base, status: conditional ? 'conditional' : 'eligible', ranges };
    }
    const totals = states.map(s => number(s.total));
    return { ...base, status: 'eligible', expected: program.priors.map(p => dot(p.probabilities, totals).label) };
  }

  // A sufficient certificate only. Treat even a conditionally feasible
  // competitor as available at its optimistic endpoint.
  function dominates(results, i) {
    const possible = results.filter(r => r.status !== 'excluded');
    const score = (r, side) => number(r.ranges ? r.ranges[i][side] : r.expected[i]);
    const strict = possible.filter(a => a.status === 'eligible' &&
      possible.every(b => a === b || compare(score(a, 0), score(b, 1)) > 0n)).map(r => r.action);
    if (strict.length) return strict;
    // Exact leaders can tie even while an outsider's score is unknown.
    // Certify the entire tied set only if no outsider can even join it.
    const exact = possible.filter(r => r.expected);
    if (exact.length < 2) return [];
    const top = best(exact.map(r => score(r,0)));
    const tied = exact.filter(r => !compare(score(r,0),top));
    return tied.length > 1 && possible.every(r => tied.includes(r) || compare(score(r,1),top) < 0n)
      ? tied.map(r => r.action) : [];
  }

  function optimum(actions, scores) {
    const value = best(scores);
    const winners = actions.filter((_, i) => !compare(scores[i], value));
    return { value, winners };
  }
  function observe(signal, probabilities, actions, payoffs, baseline) {
    // P(s, y) = P(s) P(y | s). Each nonzero observation gives a new
    // posterior and hence a contingent choice, before subtracting cost.
    const policy = [];
    let value = number(0);
    signal.outcomes.forEach((outcome, j) => {
      const joint = probabilities.map((p, i) => mul(p, signal.likelihoods[i][j]));
      const mass = sum(joint);
      if (!mass.n) return;
      const posterior = joint.map(x => div(x, mass));
      const choice = optimum(actions, payoffs.map(row => dot(row, posterior)));
      value = add(value, mul(mass, choice.value));
      policy.push({ outcome, probability: mass.label, posterior: posterior.map(label),
        winners: choice.winners, value: choice.value.label });
    });
    const gain = sub(value, baseline);
    return { name: signal.name, policy, gain: gain.label, cost: signal.cost.label, net: sub(gain, signal.cost).label };
  }
  function analyze(prior, eligible, signals) {
    const { name, probabilities } = prior;
    const base = { name, probabilities: probabilities.map(label) };
    if (!eligible.length) return { ...base, winners: [], evpi: null, signals: [] };
    const actions = eligible.map(r => r.action);
    const payoffs = eligible.map(r => r.states.map(s => number(s.total)));
    const scores = payoffs.map(row => dot(row, probabilities));
    const { value, winners } = optimum(actions, scores);
    const perfect = probabilities.map((_, i) => best(payoffs.map(row => row[i])));
    return { ...base, winners, value: value.label, evpi: sub(dot(perfect, probabilities), value).label,
      signals: signals.map(s => observe(s, probabilities, actions, payoffs, value)) };
  }

  // Vary just one utility multiplier t, leaving feasibility and all
  // other weights fixed. Each competitor/prior imposes a half-line
  // margin + (t - 1) * slope >= 0. Their intersection is exact.
  function stability(winner, eligible, program) {
    const one = number(1);
    const selected = eligible.find(r => r.action === winner);
    return program.utility.map(({ name }, index) => {
      let lower = number(0), upper;
      const bounds = {};
      for (const [i, prior] of program.priors.entries()) {
        const contribution = r => dot(prior.probabilities, r.states.map(s => number(s.terms[index].value)));
        const score = contribution(selected);
        for (const other of eligible) {
          if (other === selected) continue;
          const slope = sub(score, contribution(other));
          if (!slope.n) continue;
          const margin = sub(number(selected.expected[i]), number(other.expected[i]));
          const boundary = sub(one, div(margin, slope));
          const witness = { action: other.action, prior: prior.name };
          if (slope.n > 0n && compare(boundary, lower) >= 0n) {
            lower = boundary;
            bounds.lower = witness;
          }
          if (slope.n < 0n && (!upper || compare(boundary, upper) < 0n)) {
            upper = boundary;
            bounds.upper = witness;
          }
        }
      }
      return { name, lower: lower.label, upper: upper?.label ?? null, bounds };
    });
  }

  function evaluate(input, { entries = [] } = {}) {
    const program = compile(input);
    const cells = program.actions.length * program.states.length;
    const outcomes = program.signals.reduce((n, s) => n + s.outcomes.length, 0);
    if (cells * program.priors.length * (2 + program.utility.length + outcomes) > 500000)
      throw new RangeError('Too many combinations of alternatives, states, priors and outcomes.');
    const proofs = proofTable();
    const limits = { maxFacts: 25000, maxWork: 2000000 };
    const base = [...entries, ...program.entries];
    // A completed reading must never change the rules or the sign of
    // another premise. Restrict interval declarations to numeric leaves.
    for (const p of program.bounds.keys()) {
      if (logic.builtinPredicate(p) || base.some(r => r.kind === 'rule' &&
          (r.then.p === p || r.if.some(a => a.p === p))))
        throw new SyntaxError('Bounded predicates cannot participate in rules: ' + p);
    }
    let capacity = 100000;
    const worlds = program.states.map(s => {
      limits.maxFacts = Math.min(limits.maxFacts, capacity);
      const w = world(base, s, proofs, limits, program.bounds);
      limits.maxWork -= w.stats.work;
      capacity -= w.stats.facts;
      return w;
    });
    const budget = { remaining: 500000, references: 100000 };
    const results = program.actions.map(a => assess(a, worlds, program, budget));
    const incomplete = results.some(r => r.status === 'unresolved');
    const bounded = results.some(r => r.ranges);
    const eligible = incomplete || bounded ? [] : results.filter(r => r.status === 'eligible');
    const priors = program.priors.map((p, i) => {
      const report = analyze(p, eligible, program.signals);
      if (bounded && !incomplete) report.winners = dominates(results, i);
      return report;
    });
    const winners = program.actions.filter(a => priors.every(p => p.winners.includes(a)));
    const status = incomplete ? 'incomplete' : bounded ? (winners.length > 1 ? 'tie' : winners.length ? 'recommend' : 'incomplete')
      : !eligible.length ? 'infeasible'
      : !winners.length ? 'sensitive' : winners.length > 1 ? 'tie' : 'recommend';
    const sensitivity = status === 'recommend' && !bounded ? stability(winners[0], eligible, program) : [];
    return { title: input.title, status, bounded, winners, results, priors, sensitivity, proofs: proofs.nodes,
      stats: worlds.map(w => ({ state: w.state, ...w.stats })) };
  }
  function profile(text) {
    if (!text.trim()) return [];
    if (text.length > 1500) throw new RangeError('Use up to 1,500 characters of profile statements.');
    const language = typeof module !== 'undefined' ? require('./language') : Language;
    const turn = language.parse(text);
    if (turn.temporary || turn.query || !turn.entries.length)
      throw new SyntaxError('Use only factual statements and rules in a profile.');
    return turn.entries.map(e => ({ ...e, source: e.source ?? 'Local profile' }));
  }
  return { evaluate, profile, numeric, parse: model.parse };
})();
if (typeof module !== 'undefined') module.exports = Decision;
