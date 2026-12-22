// A finite, function-free rule language. Only ?-prefixed terms are variables.
const Logic = (() => {
  const variable = term => term.startsWith('?');
  const polarity = a => (a.neg ? '!' : '') + a.p;
  const key = a => JSON.stringify([polarity(a), a.s.toLowerCase(), a.o.toLowerCase()]);
  const opposite = a => ({ ...a, neg: !a.neg });
  const ground = (a, env) => ({ ...a, s: env.get(a.s) ?? a.s, o: env.get(a.o) ?? a.o });
  const id = entry => entry.atom ? key(entry.atom) : JSON.stringify([...entry.if, entry.then].map(key));

  function unify(pattern, fact, bindings = new Map()) {
    // An intransitive verb has no object to bind to a variable.
    if (polarity(pattern) !== polarity(fact) || (pattern.o === '') !== (fact.o === '')) return null;
    const env = new Map(bindings);
    for (const pos of ['s', 'o']) {
      const term = pattern[pos];
      if (variable(term) && !env.has(term)) env.set(term, fact[pos]);
      else if ((env.get(term) ?? term).toLowerCase() !== fact[pos].toLowerCase()) return null;
    }
    return env;
  }

  // These axioms go through the same joins and provenance tracking as typed rules.
  const axioms = [];
  function relation(p, inverse) {
    const xy = { s: '?x', p, o: '?y' };
    const rule = (text, conditions, then) => axioms.push({ kind: 'rule', builtin: true, text, if: conditions, then });
    rule(`“${p}” is transitive`, [xy, { s: '?y', p, o: '?z' }], { s: '?x', p, o: '?z' });
    if (inverse) {
      rule(`“${p}” reverses “${inverse}”`, [xy], { s: '?y', p: inverse, o: '?x' });
    }
    rule(`“${p}” cannot hold in both directions`, [xy], { s: '?y', p, o: '?x', neg: true });
  }
  relation('is in');
  for (const [a, b] of [['older', 'younger'], ['taller', 'shorter'], ['heavier', 'lighter'], ['larger', 'smaller'], ['faster', 'slower']]) {
    relation(`is ${a} than`, `is ${b} than`);
    relation(`is ${b} than`, `is ${a} than`);
  }
  relation('is before', 'is after');
  relation('is after', 'is before');

  function saturate(entries) {
    const facts = new Map();
    const queue = [];
    const triggers = new Map();
    const seen = new Map();
    let work = 0;
    const limit = () => { throw new RangeError('This proof got too large. Try fewer facts or more specific rules.'); };
    const add = proof => {
      const k = key(proof.atom);
      if (facts.has(k)) return;
      if (facts.size >= 800 || proof.depth > 80) limit();
      facts.set(k, proof);
      queue.push(proof);
    };
    const rules = entries.filter(e => e.kind === 'rule');
    for (const rule of [...rules, ...axioms]) {
      rule.if.forEach((a, index) => {
        const p = polarity(a);
        if (!triggers.has(p)) triggers.set(p, []);
        triggers.get(p).push({ rule, index });
      });
    }
    for (const entry of entries) if (entry.atom) add({ ...entry, depth: 0 });

    // A join is complete when the last of its premises leaves the queue. Keeping
    // the first proof per signed atom makes recursion terminate, even on cycles.
    for (const proof of queue) {
      const p = polarity(proof.atom);
      if (!seen.has(p)) seen.set(p, []);
      seen.get(p).push(proof);
      for (const { rule, index } of triggers.get(p) ?? []) {
        const start = unify(rule.if[index], proof.atom);
        if (!start) continue;
        const parents = [];
        function join(i, env) {
          if (++work > 100000) limit();
          if (i === rule.if.length) {
            const depth = 1 + Math.max(...parents.map(f => f.depth));
            add({ kind: 'inference', atom: ground(rule.then, env), parents: [...parents, rule], depth });
            return;
          }
          if (i === index) {
            parents[i] = proof;
            return join(i + 1, env);
          }
          for (const f of seen.get(polarity(rule.if[i])) ?? []) {
            if (++work > 100000) limit();
            const next = unify(rule.if[i], f.atom, env);
            if (next) {
              parents[i] = f;
              join(i + 1, next);
            }
          }
        }
        join(0, start);
      }
    }
    return { facts, rules };
  }

  // Offer a testable missing premise, not a guess. Never invent a binding.
  function gap({ facts, rules }, goal) {
    for (const rule of rules) {
      const env = unify(rule.then, goal);
      if (!env) continue;
      const conditions = rule.if.map(a => ground(a, env));
      if (conditions.some(a => variable(a.s) || variable(a.o) || facts.has(key(opposite(a))))) continue;
      const missing = conditions.filter(a => !facts.has(key(a)));
      if (missing.length !== 1 || key(missing[0]) === key(goal)) continue;
      const parents = conditions.map(a => facts.get(key(a)) ?? { kind: 'missing', atom: a });
      return { atom: missing[0], parents: [...parents, rule] };
    }
  }

  function walk(roots) {
    const visited = new Set();
    function visit(node) {
      if (visited.has(node)) return;
      for (const p of node.parents ?? []) visit(p);
      visited.add(node);
    }
    roots.forEach(visit);
    return [...visited];
  }

  return { key, id, opposite, unify, saturate, gap, walk };
})();

if (typeof module !== 'undefined') module.exports = Logic;
