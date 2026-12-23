// The model is data. Type check *every* branch before evaluating any state.
const DecisionModel = (() => {
  const { rational } = typeof module !== 'undefined' ? require('./arithmetic') : calculate;
  function check(ok, message) {
    if (!ok) throw new SyntaxError(message);
  }

  function number(raw) {
    if (Number.isSafeInteger(raw)) return rational(BigInt(raw));
    check(typeof raw === 'string' && raw.length <= 80 && /^-?(?:\d+(?:\.\d+|\/\d+)?|\.\d+)$/.test(raw),
      'Use safe integers or quoted decimals or fractions, e.g. "0.2" or "1/5".');
    const [n, d] = raw.split('/');
    return rational(BigInt(n.replace('.', '')), d ? BigInt(d) : 10n ** BigInt(n.split('.')[1]?.length ?? 0));
  }
  const add = (a, b) => rational(a.n*b.d + a.d*b.n, a.d*b.d);
  const sub = (a, b) => rational(a.n*b.d - a.d*b.n, a.d*b.d);
  const mul = (a, b) => rational(a.n*b.n, a.d*b.d);
  const div = (a, b) => rational(a.n*b.d, a.d*b.n);
  const compare = (a, b) => a.n*b.d - b.n*a.d;
  const sum = values => values.reduce(add, number(0));

  // JSON.parse alone accepts duplicate fields and may round numbers before validation.
  function parse(raw) {
    check(typeof raw === 'string' && raw.length <= 1000000, 'Expected a JSON model up to 1 million characters.');
    const model = JSON.parse(raw);
    const stack = [];
    for (const [token] of raw.matchAll(/"(?:[^"\\]|\\.)*"\s*:?|[{}]|-?\d+(?:\.\d+)?(?:[eE][+-]?\d+)?/g)) {
      if (token === '{') stack.push(new Set());
      else if (token === '}') stack.pop();
      else if (token.endsWith(':')) {
        const key = JSON.parse(token.slice(0, -1));
        check(!stack.at(-1).has(key), 'Duplicate JSON field “' + key + '”.');
        stack.at(-1).add(key);
      } else if (!token.startsWith('"')) {
        check(/^-?\d+$/.test(token) && Number.isSafeInteger(Number(token)), 'Quote decimal and large numeric inputs to preserve precision.');
      }
    }
    return model;
  }
  function fields(obj, keys) {
    check(obj && typeof obj === 'object' && !Array.isArray(obj), 'Expected an object with fields ' + keys);
    for (const key of Object.keys(obj)) check(keys.includes(key), 'Unexpected field “' + key + '”.');
  }
  function list(items, label, min = 1, max = 32) {
    check(Array.isArray(items) && items.length >= min && items.length <= max,
      'Expected ' + min + '–' + max + ' items for ' + label + '.');
    return items;
  }
  function name(x) {
    check(typeof x === 'string' && x.trim() === x && x.length && x.length <= 160 && !/^[?$]|[\x00-\x1f\x7f]/.test(x),
      'Use a nonempty name of up to 160 characters with no leading ? or $, control characters or surrounding whitespace.');
    return x;
  }
  function distinct(names) {
    const seen = new Set();
    for (const item of names) {
      const key = name(item).toLowerCase();
      check(!seen.has(key), 'Duplicate name “' + item + '”.');
      seen.add(key);
    }
  }
  function term(x, mode) {
    if (mode === 'query' && (x === '$action' || x === '$state')) return x;
    if (mode === 'rule' && typeof x === 'string' && /^\?[a-zA-Z]\w{0,30}$/.test(x)) return x;
    return name(x);
  }
  function atom(tuple, mode) {
    const [s, p, o, neg = false] = list(tuple, 'a signed triple', 3, 4);
    check(typeof neg === 'boolean', 'Negation must be a Boolean.');
    return { s: term(s, mode), p: name(p), o: o === '' ? '' : term(o, mode), neg };
  }
  function facts(tuples = [], source) {
    return list(tuples, 'facts', 0, 10000).map(t => ({ kind: 'fact', atom: atom(t), source }));
  }
  function rule(r, index) {
    fields(r, ['if', 'then']);
    const body = list(r.if, 'rule premises', 1, 12).map(x => atom(x, 'rule'));
    const then = atom(r.then, 'rule');
    for (const x of [then.s, then.o]) {
      check(!x.startsWith('?') || body.some(a => a.s === x || a.o === x), 'Unbound rule variable ' + x);
    }
    return { kind: 'rule', if: body, then, text: 'Model rule ' + (index + 1) };
  }
  function expression(x, type, bounds, depth = 0) {
    check(depth <= 24, 'Expressions may nest up to 24 levels.');
    const next = (item, t) => expression(item, t, bounds, depth + 1);
    if (type === 'number' && !Array.isArray(x)) return number(x);
    const [op, ...args] = list(x, 'expression', 2, 33);
    check(typeof op === 'string', 'Expected an operator name.');
    const arity = n => check(n === args.length, 'Wrong operand count for ' + op);
    if (type === 'boolean') {
      if (op === 'holds' || op === 'attribute')
        check(!bounds.has(args[1]), 'Bounded predicates can only appear in numeric lookups.');
      if (op === 'attribute') {
        arity(3);
        return atom(args, 'query');
      }
      if (op === 'holds') return atom(args, 'query');
      if (op === 'and' || op === 'or' || op === 'not') {
        if (op === 'not') arity(1);
        return args.forEach(v => next(v, 'boolean'));
      }
      check(['<', '<=', '=', '>=', '>'].includes(op), 'Expected Boolean operator, got ' + op);
    } else {
      if (op === 'value') {
        arity(2);
        term(args[0], 'query');
        return name(args[1]);
      }
      if (op === 'if') {
        arity(3);
        next(args.shift(), 'boolean');
      } else check(['+', '-', '*', '/'].includes(op), 'Expected numeric operator, got ' + op);
    }
    arity(2);
    args.forEach(v => next(v, 'number'));
  }
  function distribution(raw, count) {
    const row = list(raw, 'probabilities', count, count).map(number);
    check(row.every(x => x.n >= 0n) && sum(row).label === '1', 'Each probability row must be nonnegative and sum to exactly 1.');
    return row;
  }
  function named(items, label, keys, min = 1) {
    list(items, label, min).forEach(item => fields(item, ['name', ...keys]));
    distinct(items.map(item => item.name));
    return items;
  }
  function compile(m) {
    fields(m, ['title', 'actions', 'facts', 'rules', 'states', 'priors', 'require', 'utility', 'signals', 'bounds']);
    name(m.title);
    distinct(list(m.actions, 'actions', 2));
    const entries = [...facts(m.facts, 'Model'), ...list(m.rules === undefined ? [] : m.rules, 'rules', 0, 256).map(rule)];
    const states = named(m.states, 'states', ['facts']).map(s => ({ name: s.name, entries: facts(s.facts, s.name) }));
    const priors = named(m.priors, 'priors', ['probabilities']).map(p => ({
      name: p.name, probabilities: distribution(p.probabilities, states.length)
    }));
    check(states.every((_, i) => priors.some(p => p.probabilities[i].n > 0n)), 'Remove states with zero probability in every prior.');
    const signals = named(m.signals === undefined ? [] : m.signals, 'signals', ['outcomes', 'likelihoods', 'cost'], 0).map(s => {
      distinct(list(s.outcomes, 'signal outcomes'));
      const cost = number(s.cost === undefined ? 0 : s.cost);
      check(cost.n >= 0n, 'Signal costs must be nonnegative.');
      const rows = list(s.likelihoods, 'likelihoods', states.length, states.length);
      return { name: s.name, cost, outcomes: s.outcomes, likelihoods: rows.map(row => distribution(row, s.outcomes.length)) };
    });
    const bounds = new Map();
    for (const b of list(m.bounds === undefined ? [] : m.bounds, 'bounds', 0)) {
      fields(b, ['predicate', 'min', 'max']);
      const p = name(b.predicate), lo = number(b.min), hi = number(b.max);
      check(!bounds.has(p) && compare(lo, hi) < 0n, 'Supply one nonempty range per bounded predicate.');
      bounds.set(p, { lo, hi });
    }
    const requirements = named(m.require === undefined ? [] : m.require, 'requirements', ['test'], 0);
    requirements.forEach(r => expression(r.test, 'boolean', bounds));
    named(m.utility, 'utility', ['value']).forEach(u => expression(u.value, 'number', bounds));
    return { entries, states, priors, signals, bounds, requirements, utility: m.utility, actions: m.actions };
  }
  return { parse, compile, atom, number, add, sub, mul, div, sum, compare };
})();
if (typeof module !== 'undefined') module.exports = DecisionModel;
