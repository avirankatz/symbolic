// A finite, function-free rule language. Only ?-prefixed terms are variables.
const Logic = (() => {
  const variable = term => term.startsWith('?');
  const polarity = a => (a.neg ? '!' : '+') + a.p;
  const canonical = term => variable(term) ? term : term.toLowerCase();
  const key = a => JSON.stringify([polarity(a), canonical(a.s), canonical(a.o)]);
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

  function validate(atom, groundOnly = false) {
    if (!atom || typeof atom.s !== 'string' || !atom.s || typeof atom.p !== 'string' ||
        !atom.p || variable(atom.p) || typeof atom.o !== 'string' ||
        (atom.neg !== undefined && typeof atom.neg !== 'boolean')) throw new SyntaxError('Invalid signed atom.');
    if (groundOnly && (variable(atom.s) || variable(atom.o))) throw new SyntaxError('Expected a ground atom.');
  }

  function append(map, k, value) {
    if (!map.has(k)) map.set(k, []);
    map.get(k).push(value);
  }

  // Index only dequeued facts, so each join is triggered by its last premise.
  function index() {
    const predicates = new Map();
    const exact = new Map();
    function add(proof) {
      const a = proof.atom;
      const p = polarity(a);
      if (!predicates.has(p)) predicates.set(p, { all: [], s: new Map(), o: new Map() });
      const bucket = predicates.get(p);
      bucket.all.push(proof);
      append(bucket.s, canonical(a.s), proof);
      append(bucket.o, canonical(a.o), proof);
      exact.set(key(a), proof);
    }
    function candidates(pattern, env) {
      const bucket = predicates.get(polarity(pattern));
      if (!bucket) return [];
      const a = ground(pattern, env);
      if (variable(a.s)) return variable(a.o) ? bucket.all : bucket.o.get(canonical(a.o)) ?? [];
      if (variable(a.o)) return bucket.s.get(canonical(a.s)) ?? [];
      const match = exact.get(key(a));
      return match ? [match] : [];
    }
    return { add, candidates };
  }

  function saturate(entries, { maxFacts = 800, maxDepth = 80, maxWork = 100000 } = {}) {
    for (const bound of [maxFacts, maxDepth, maxWork]) {
      if (!Number.isSafeInteger(bound) || bound < 0) throw new RangeError('Expected a nonnegative integer limit.');
    }
    const stats = { work: 0, facts: 0, depth: 0 };
    const limit = () => { throw new RangeError('This proof got too large. Try fewer facts or more specific rules.'); };
    const spend = (amount = 1) => { if ((stats.work += amount) > maxWork) limit(); };
    function match(pattern, fact, env) {
      // Charge for visiting a candidate, copying bindings and checking both terms.
      spend(1 + (env?.size ?? 0) + 2);
      return unify(pattern, fact, env);
    }
    const rules = [];
    const seeds = [];
    for (const entry of entries) {
      if (entry.parents || (entry.kind === 'rule' && entry.atom)) throw new SyntaxError('Expected a fact or a rule.');
      if (entry.kind !== 'rule') {
        validate(entry.atom, true);
        seeds.push({ ...entry, depth: 0 });
        continue;
      }
      if (!Array.isArray(entry.if) || !entry.if.length) throw new SyntaxError('Expected at least one rule premise.');
      const terms = new Set();
      for (const a of entry.if) {
        validate(a);
        terms.add(a.s).add(a.o);
      }
      validate(entry.then);
      for (const t of [entry.then.s, entry.then.o]) {
        if (variable(t) && !terms.has(t)) throw new SyntaxError('Unbound variable in rule conclusion.');
      }
      rules.push(entry);
    }
    const triggers = new Map();
    for (const rule of [...rules, ...axioms]) {
      rule.if.forEach((a, index) => append(triggers, polarity(a), { rule, index }));
    }

    function close(excluded) {
      const facts = new Map();
      const queue = [];
      const seen = index();
      function add(proof) {
        const k = key(proof.atom);
        if (facts.has(k) || excluded?.has(k)) return;
        if (facts.size >= maxFacts || proof.depth > maxDepth) limit();
        stats.depth = Math.max(stats.depth, proof.depth);
        facts.set(k, proof);
        queue.push(proof);
      }
      seeds.forEach(add);

      for (const proof of queue) {
        const matches = triggers.get(polarity(proof.atom));
        if (!matches) continue;
        seen.add(proof);
        for (const { rule, index } of matches) {
          const start = match(rule.if[index], proof.atom);
          if (!start) continue;
          const parents = new Array(rule.if.length);
          parents[index] = proof;
          function join(remaining, env) {
            spend();
            if (!remaining) {
              spend(parents.length);
              const depth = 1 + Math.max(...parents.map(f => f.depth));
              add({ kind: 'inference', atom: ground(rule.then, env), parents: [...parents, rule], depth });
              return;
            }
            // Join the narrowest bucket next, preserving original premise order
            // in the proof. A late trigger can bind the end of a long chain.
            let choices, pos;
            for (let i = 0; i < rule.if.length; i++) {
              spend();
              if (parents[i]) continue;
              const bucket = seen.candidates(rule.if[i], env);
              if (!bucket.length) return;
              if (!choices || bucket.length < choices.length) {
                choices = bucket;
                pos = i;
              }
            }
            for (const f of choices) {
              const next = match(rule.if[pos], f.atom, env);
              if (!next) continue;
              parents[pos] = f;
              join(remaining - 1, next);
              parents[pos] = undefined;
            }
          }
          join(rule.if.length - 1, start);
        }
      }
      return facts;
    }

    const facts = close();
    stats.facts = facts.size;
    const disputed = new Set();
    for (const [k, proof] of facts) {
      if (facts.has(key(opposite(proof.atom)))) disputed.add(k);
    }
    // A contradiction may surface after its consequences. Re-derive with
    // both signs of every disputed atom excluded to recover independent proofs.
    if (disputed.size) for (const [k, proof] of close(disputed)) facts.set(k, proof);
    return { facts, rules, stats };
  }

  function inspect({ facts }, atom) {
    validate(atom, true);
    const yes = facts.get(key(atom));
    const no = facts.get(key(opposite(atom)));
    if (yes && no) return { status: 'conflict', roots: [yes, no] };
    if (!yes && !no) return { status: 'unknown', roots: [] };
    const root = yes ?? no;
    for (const node of walk([root])) {
      if (!node.atom) continue;
      const other = facts.get(key(opposite(node.atom)));
      if (other) return { status: 'conflict', roots: [root, other] };
    }
    return { status: yes ? 'true' : 'false', roots: [root] };
  }

  // A local extension may coexist with old disputes. Detect a NEW pair
  // of opposing conclusions anywhere in the extension, with both proofs.
  function newConflict(before, after) {
    for (const [k,n] of after.facts) {
      if (before.facts.has(k)) continue;
      const other = after.facts.get(key(opposite(n.atom)));
      if (other) return [n,other];
    }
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
    const pending = roots.slice().reverse();
    const expanded = new Set();
    while (pending.length) {
      const node = pending.at(-1);
      if (!expanded.has(node) && node.parents?.length) {
        expanded.add(node);
        for (let i = node.parents.length - 1; i >= 0; i--) pending.push(node.parents[i]);
      } else {
        visited.add(pending.pop());
      }
    }
    return [...visited];
  }

  const builtinPredicate = p => axioms.some(rule => rule.if.some(a => a.p === p));
  return { key, id, opposite, unify, saturate, inspect, newConflict, gap, walk, builtinPredicate };
})();

if (typeof module !== 'undefined') module.exports = Logic;
