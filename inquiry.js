// Abduction over signed chat rules. Temporary missing premises never enter chat memory.
const Inquiry = (() => {
  const logic = typeof module !== 'undefined' ? require('./logic') : Logic;
  const language = typeof module !== 'undefined' ? require('./language') : Language;
  const { key, unify, opposite, inspect } = logic;
  const positive = a => ({ ...a, neg: false });
  const slot = a => key(positive(a));
  const subset = (a, b) => a.every(x => b.includes(x));
  const variable = x => x.startsWith('?');
  const MAX_WIDTH = 6;
  const examples = [
    ['Investigate missing evidence',
      'Investigate: All members are eligible. If someone is eligible and has a ticket then they can enter. If someone is invited and has a ticket then they can enter. Can Ada enter?'],
    ['Find a missing link',
      'Investigate: If X mentors Y and Y mentors Z then X trusts Z. Ada mentors Ben. Cleo mentors Tess. Does Ada trust Tess?']
  ];

  // Keep all incomparable explanations. Counting the number of premises alone
  // would discard longer but independent routes.
  function insert(sets, candidate, spend) {
    spend(sets.length + 1);
    if (sets.some(old => subset(old, candidate))) return false;
    for (let i = sets.length - 1; i >= 0; i--) {
      if (subset(candidate, sets[i])) sets.splice(i, 1);
    }
    sets.push(candidate);
    return true;
  }

  // Head matching may leave existential witnesses unbound. Bind these only
  // through real, undisputed matches. Try all orders so a missing first
  // premise doesn't hide a known second one.
  function groundBodies(rule, initial, db, spend, emit) {
    const seen = new Set();
    function bind(env) {
      spend();
      const id = JSON.stringify([...env].sort(([x], [y]) => x.localeCompare(y)));
      if (seen.has(id)) return;
      seen.add(id);
      const body = rule.if.map(a => ({ ...a, s: env.get(a.s) ?? a.s, o: env.get(a.o) ?? a.o }));
      const partial = body.filter(a => variable(a.s) || variable(a.o));
      if (!partial.length) return emit(body);
      for (const pattern of partial) {
        for (const { atom } of db.facts.values()) {
          spend();
          const next = unify(pattern, atom, env);
          if (next && inspect(db, atom).status === 'true') bind(next);
        }
      }
    }
    bind(initial);
  }

  function dependencies(db, goal, stats, spend) {
    const nodes = new Map();
    const clauses = [];
    function node(atom) {
      const id = key(atom);
      if (!nodes.has(id)) nodes.set(id, { atom, sets: [] });
      return nodes.get(id);
    }
    const targets = [node(goal), node(opposite(goal))];
    // Map iteration visits nodes added during the traversal. Each signed atom
    // gets expanded once, even in the presence of cycles.
    for (const [id, n] of nodes) {
      const status = inspect(db, n.atom).status;
      if (status === 'true') n.sets.push([]);
      if (status === 'conflict') stats.disputed++;
      if (status !== 'unknown') continue;
      let hasHead = false;
      for (const rule of db.rules) {
        spend();
        const env = unify(rule.then, n.atom);
        if (!env) continue;
        hasHead = true;
        let found = false;
        groundBodies(rule, env, db, spend, body => {
          found = true;
          clauses.push({ head: n, body: body.map(node) });
        });
        if (!found) stats.unbound++;
      }
      // No direct assumption of either sign of the question. Only unexplained
      // leaves, never intermediate conclusions or unsupported cycles.
      if (!hasHead && slot(n.atom) !== slot(goal)) n.sets.push([id]);
    }
    stats.atoms = nodes.size;
    stats.clauses = clauses.length;

    let changed;
    do {
      changed = false;
      for (const { head, body } of clauses) {
        spend();
        let combinations = [[]];
        for (const premise of body) {
          const joined = [];
          for (const left of combinations) for (const right of premise.sets) {
            const both = [...new Set([...left, ...right])];
            spend();
            if (both.length > MAX_WIDTH) stats.truncated = true;
            else insert(joined, both, spend);
          }
          combinations = joined;
          if (!combinations.length) break;
        }
        for (const path of combinations) {
          if (insert(head.sets, path, spend)) changed = true;
        }
      }
    } while (changed);
    return targets.map(n => n.sets.map(path => path.map(id => nodes.get(id).atom)));
  }

  // Test in a fresh closure. No candidate may introduce a new contradiction,
  // including an unrelated one. Old disputes remain subject to Logic.inspect.
  function verify(entries, db, goal, paths, stats, close) {
    const cache = new Map();
    const routes = [];
    function visit(atoms, yes) {
      const ids = atoms.map(key).sort();
      const id = JSON.stringify([yes, ids]);
      if (cache.has(id)) return cache.get(id);
      if (!atoms.length) return false;
      const trial = close([...entries, ...atoms.map(atom => ({kind: 'assumption', atom}))]);
      stats.trials++;
      const result = inspect(trial, goal);
      let valid = result.status === (yes ? 'true' : 'false');
      if (logic.newConflict(db,trial)) {
        stats.inconsistent++;
        valid = false;
      }
      cache.set(id, valid);
      if (!valid) return false;
      // Forward closure also includes built-ins. Delete redundant premises even
      // if the backward pass did not know that they follow from other leaves.
      let smaller = false;
      for (let i = 0; i < atoms.length; i++) {
        if (visit(atoms.filter((_, j) => i !== j), yes)) smaller = true;
      }
      if (!smaller) routes.push({ yes, missing: atoms, proof: result.roots[0] });
      return true;
    }
    paths.forEach((sets, i) => sets.forEach(set => visit(set, i === 0)));
    return routes.sort((a,b) => a.missing.length - b.missing.length || Number(b.yes) - Number(a.yes));
  }

  // A route is a conjunction of signed answers. A question removes routes
  // it contradicts and shortens routes it supports. Stop at the first complete
  // route or when none survives. Rebuild on each real reply, since the actual
  // rule base may have side effects this Boolean question game does not model.
  function choose(routes, skipped = []) {
    const active = routes.filter(r => !r.missing.some(a => skipped.includes(slot(a))));
    if (!active.length) return null;
    const atoms = new Map();
    for (const r of active) for (const a of r.missing) atoms.set(slot(a), positive(a));
    const keys = [...atoms.keys()].sort();
    const index = new Map(keys.map((k, i) => [k, i+1]));
    const sets = active.map(r => r.missing.map(a => (a.neg ? -1 : 1) * index.get(slot(a))));
    const branch = (sets, answer) => sets.filter(s => !s.includes(-answer)).map(s => s.filter(x => x !== answer));
    const done = sets => !sets.length || sets.some(s => !s.length);
    const volume = sets => done(sets) ? 0 : sets.reduce((n, s) => n+s.length, 0);
    const exact = keys.length <= 9 && sets.length <= 24;
    const memo = new Map();
    function solve(current) {
      if (done(current)) return { cost: 0 };
      const id = JSON.stringify(current);
      if (memo.has(id)) return memo.get(id);
      let best;
      for (const q of new Set(current.flat().map(Math.abs))) {
        const branches = [branch(current,q), branch(current,-q)];
        const sizes = branches.map(volume);
        const costs = exact ? branches.map(b => solve(b).cost) : sizes;
        const cost = 1 + Math.max(...costs);
        const work = sizes[0] + sizes[1];
        if (!best || cost < best.cost || cost === best.cost && (work < best.work || work === best.work && q < best.q)) {
          best = { q, cost, work };
        }
      }
      memo.set(id, best);
      return best;
    }
    const best = solve(sets);
    return { atom: atoms.get(keys[best.q-1]), method: exact ? 'minimax' : 'greedy', worst: exact ? best.cost : null };
  }

  function analyze(entries, goal, skipped = []) {
    const stats = { atoms:0, clauses:0, disputed:0, unbound:0, trials:0, inconsistent:0, truncated:false };
    const limit = () => { throw new RangeError('This investigation is too broad. Try fewer rules or provide another fact.'); };
    let remaining = 100000;
    const spend = (n = 1) => { if ((remaining -= n) < 0) limit(); };
    let work = 1500000, facts = 120000;
    function close(premises) {
      if (stats.trials >= 256 || (facts -= premises.length) < 0) limit();
      const result = logic.saturate(premises, {maxFacts:5000, maxWork:Math.min(500000,work)});
      work -= result.stats.work;
      if ((facts -= result.facts.size) < 0) limit();
      return result;
    }
    const db = close(entries);
    const result = inspect(db, goal);
    let routes = [];
    if (result.status === 'unknown') routes = verify(entries, db, goal, dependencies(db, goal, stats, spend), stats, close);
    return { ...result, goal, routes, stats, next: choose(routes, skipped) };
  }

  function format(state, report) {
    const { goal, status, roots, routes, next, stats } = report;
    const reply = { roots, suggestions: [], temporary: true, inquiry: report };
    const topic = language.say(goal);
    if (status === 'conflict') return { ...reply, status, title:'Conflicting evidence for “' + topic + '”.',
      body: 'The question or a premise has support on both sides. Review the conflicting proofs.' };
    if (status !== 'unknown') return { ...reply, status: status === 'true' ? 'proven' : 'refuted',
      title: (status === 'true' ? 'Yes. ' : 'No. ') + language.say(roots[0].atom) + '.',
      body:'This follows from the evidence in this investigation. See the proof for each step.' };
    const notes = [];
    if (stats.truncated) notes.push('Some paths needed more than six assumptions and were omitted.');
    if (stats.unbound) notes.push('Some rules lack evidence to identify a participant.');
    if (stats.disputed) notes.push('Disputed premises block some paths.');
    if (stats.inconsistent) notes.push('I discarded assumptions that introduced contradictions.');
    if (!routes.length) return { ...reply, status:'unknown', title:'I can’t settle “' + topic + '”.',
      roots:[{kind:'unknown', atom:goal}],
      body:['No grounded path to either answer survived. I won’t assume the conclusion.', ...notes].join(' ') };
    const lines = routes.slice(0,6).map((r,i) =>
      (i+1) + '. ' + (r.yes ? 'Yes' : 'No') + ' if ' + r.missing.map(language.say).join(' and ') + '.');
    if (routes.length > lines.length) lines.push('Showing six of ' + routes.length + ' possible paths.');
    lines.push(...notes);
    if (next) {
      lines.push('', language.askAbout(next.atom), 'Reply yes, no or skip for this investigation only.');
      reply.pending = { ...state, atom:next.atom };
      reply.suggestions = ['Yes','No','Skip'];
    } else lines.push('Every remaining path needs a skipped answer.');
    return { ...reply, status:'hypothesis', title:'What would settle “' + topic + '”?',
      roots:routes.slice(0,6).map(r => r.proof), body:lines.join('\n') };
  }

  function respond(text, chat) {
    const start = text.trim().match(/^investigate\s*:\s*([\s\S]*)$/i);
    let state;
    if (start) {
      const parsed = language.parse(start[1], chat.focus, chat.entries);
      if (parsed.query?.type !== 'check' || parsed.query.goals.length !== 1) {
        throw new SyntaxError('Use one yes/no question about a named subject, for example “Investigate: Can Ada enter?”');
      }
      const given = parsed.entries.map(entry => entry.atom ? { ...entry, kind:'assumption' } :
        { ...entry, source:'Temporary investigation rule' });
      state = { kind:'inquiry', goal:parsed.query.goals[0], given, skipped:[] };
    } else {
      const prev = chat.pending;
      const answer = text.trim().toLowerCase().replace(/[.!]$/, '');
      if (prev?.kind !== 'inquiry' || !['yes','no','skip','not sure',"i don't know",'i don’t know'].includes(answer)) return null;
      if (answer === 'yes' || answer === 'no') {
        const fact = { kind:'assumption', atom:{ ...prev.atom, neg:answer === 'no' } };
        state = { ...prev, given:[...prev.given, fact] };
      } else state = { ...prev, skipped:[...prev.skipped, slot(prev.atom)] };
    }
    return format(state, analyze([...chat.entries, ...state.given], state.goal, state.skipped));
  }
  return { analyze, choose, respond, examples };
})();

if (typeof module !== 'undefined') module.exports = Inquiry;
