// Finite deterministic planning over the same signed facts and rules as chat.
// No inferred facts persist across transitions. Only explicit assignments do.
const Planner = (() => {
  const node = typeof module !== 'undefined';
  const logic = node ? require('./logic') : Logic;
  const language = node ? require('./language') : Language;
  const { say, notation } = language;
  const examples = [
    ['Plan a commute in minutes', `Plan: I am at Campus.
Start: I am at Home.
Check: I have a pass.
Rule: If I have a pass and I am at Station then I can board.
Buy pass (4): I am at Home -> I have a pass.
Walk (6): I am at Home -> I am not at Home and I am at Station.
Train (10): I am at Station and I can board -> I am not at Station and I am at Campus.
Taxi (22): I am at Home -> I am not at Home and I am at Campus.`],
    ['Plan a route with a reusable action', `Plan: Rover is at Harbor.
Start: Rover is at Depot. Depot links Park. Park links Harbor.
Ride (2): Rover is at X and X links Y -> Rover is not at X and Rover is at Y.
Taxi (7): Rover is at Depot -> Rover is not at Depot and Rover is at Harbor.`]
  ];

  function requireThat(ok, message) {
    if (!ok) throw new SyntaxError(message);
  }
  const isVar = t => typeof t === 'string' && t.startsWith('?');
  const vars = atoms => new Set(atoms.flatMap(a => [a.s, a.o]).filter(isVar));
  const ground = (a, env) => ({ ...a, s: env.get(a.s) ?? a.s, o: env.get(a.o) ?? a.o });
  const slot = a => logic.key({ ...a, neg: false });

  function assertions(text, rule = false) {
    const turn = language.parse(text);
    const kind = rule ? 'rule' : 'fact';
    requireThat(!turn.query && !turn.temporary && turn.entries.length && turn.entries.every(e => e.kind === kind),
      'Expected only ' + (rule ? 'rules' : 'specific facts') + ' here.');
    return turn.entries;
  }

  function parse(text) {
    const lines = text.trim().split(/\r?\n/).map(s => s.trim()).filter(Boolean);
    const header = lines.shift()?.match(/^plan:\s*(.+)$/i);
    requireThat(header, 'Start with “Plan: I am at Campus.” on its own line.');
    const goals = assertions(header[1]).map(e => e.atom);
    const problem = { goals, keep: [], entries: [], actions: [] };
    for (const line of lines) {
      const context = line.match(/^(Start|Keep|Rule|Check):\s*(.+)$/i);
      if (context) {
        const kind = context[1].toLowerCase();
        const entries = assertions(context[2], kind === 'rule');
        if (kind === 'check') {
          requireThat(!problem.check && entries.length === 1 && !entries[0].atom.neg,
            'Check one positive fact, e.g. “Check: I have a pass.”');
          problem.check = entries[0].atom;
        } else if (kind === 'keep') problem.keep.push(...entries.map(e => e.atom));
        else for (const e of entries) problem.entries.push(e.atom ? { kind: 'assumption', atom: e.atom } : e);
        continue;
      }
      const action = line.match(/^([^():]+?)\s*\((\d+)\):\s*(.+?)\s*(?:->|→)\s*(.+?)\.?$/);
      requireThat(action && !/[,;.!?]|\bthen\b/i.test(action[3] + ' ' + action[4]),
        'Use one line per action, e.g. “Buy pass (4): I am at Home -> I have a pass.”');
      const [, name, cost, before, after] = action;
      const always = /^always$/i.test(before);
      const parsed = always ? assertions(after) : assertions('If ' + before + ' then ' + after, true);
      if (always) requireThat(parsed.every(e => ![e.atom.s,e.atom.o].some(t => /^[xyz]$/i.test(t))),
        'An unconditional action cannot bind X, Y or Z.');
      problem.actions.push({
        name, cost: Number(cost), if: always ? [] : parsed[0].if,
        then: parsed.map(e => always ? e.atom : e.then)
      });
    }
    return problem;
  }

  function validate({ goals, keep, entries, actions }) {
    const list = (items, lo, hi) => Array.isArray(items) && items.length >= lo && items.length <= hi;
    requireThat(list(goals, 1, 32) && list(keep, 0, 32) && list(actions, 0, 64) && Array.isArray(entries),
      'Use 1–32 goals, up to 32 invariants and up to 64 actions.');
    function validateAtom(a, ground) {
      requireThat(a && typeof a.s === 'string' && a.s && typeof a.p === 'string' && a.p &&
        !isVar(a.p) && typeof a.o === 'string' && (!ground || (!isVar(a.s) && !isVar(a.o))) &&
        (a.neg === undefined || typeof a.neg === 'boolean'), 'Invalid ' + (ground ? 'ground ' : '') + 'literal.');
    }
    for (const a of [...goals, ...keep]) validateAtom(a, true);
    const names = new Set();
    for (const a of actions) {
      requireThat(a && typeof a.name === 'string' && a.name.trim() && a.name.length <= 80 && !names.has(a.name.toLowerCase()),
        'Give each action a unique name of up to 80 characters.');
      names.add(a.name.toLowerCase());
      requireThat(Number.isSafeInteger(a.cost) && a.cost >= 0 && a.cost <= 1000000,
        'Action costs must be integers from 0 to 1,000,000.');
      requireThat(list(a.if, 0, 12) && list(a.then, 1, 12), 'Use up to 12 preconditions and 1–12 effects.');
      for (const atom of [...a.if, ...a.then]) validateAtom(atom, false);
      const bound = vars(a.if);
      for (const v of vars(a.then)) requireThat(bound.has(v), 'Unbound effect variable ' + v);
    }
  }

  // A cut is a disjunction of explicit signed facts. Every proof of the
  // goal must use one of them. A direct proof uses the goal itself. For
  // each possible rule head we also need a way to hit proofs via that rule.
  // Any one body condition suffices, since the rule needs all of them.
  function proofCuts(base) {
    const rules = new Map();
    for (const r of base) if (r.kind === 'rule') {
      if (!rules.has(r.then.p)) rules.set(r.then.p, []);
      rules.get(r.then.p).push(r);
    }
    const cache = new Map();
    let budget = 20000;
    function cuts(a, depth = 0) {
      // Unknown bindings, built-ins and expansion limits relax the literal
      // to true (no constraints). Never silently omit an alternative proof.
      if (isVar(a.s) || isVar(a.o) || logic.builtinPredicate(a.p) || depth > 10) return [];
      const k = logic.key(a);
      if (cache.has(k)) return cache.get(k);
      if (--budget < 0) return [];
      // Cycles get the same safe relaxation as the depth limit.
      cache.set(k, []);
      let result = [new Map([[k,a]])];
      for (const r of rules.get(a.p) ?? []) {
        if (--budget < 0) return [];
        const env = logic.unify(r.then, a);
        if (!env) continue;
        const choices = [];
        for (const b of r.if) {
          if (--budget < 0) return [];
          choices.push(...cuts(ground(b,env), depth+1));
          if (choices.length >= 16) break;
        }
        const next = [];
        outer: for (const left of result) for (const right of choices) {
          const union = new Map([...left,...right]);
          if (union.size <= 32) next.push(union);
          if (next.length === 16) break outer;
        }
        if (!next.length) return [];
        result = next;
      }
      cache.set(k,result);
      return result;
    }
    return cuts;
  }

  // Allocate part of each action cost to each unmet cut it can hit. Even
  // a multi-effect or reusable action can never be charged more than once.
  function packGoals(problem, base) {
    const cuts = proofCuts(base);
    const given = new Set(base.filter(e => e.atom).map(e => logic.key(e.atom)));
    const costs = problem.actions.map(a => a.cost);
    const candidates = [];
    const literals = new Map();
    function describe(a) {
      const id = logic.key(a);
      if (!literals.has(id)) literals.set(id, {
        k:slot(a), neg:!!a.neg, present:given.has(id),
        actions: problem.actions.flatMap((action,i) =>
          action.then.some(effect => logic.unify(effect,a)) ? [i] : [])
      });
      return literals.get(id);
    }
    for (const goal of problem.goals) for (const cut of cuts(goal)) {
      const facts = [...cut.values()].map(describe);
      const actions = [...new Set(facts.flatMap(f => f.actions))];
      if (!actions.length) continue;
      const cost = Math.min(...actions.map(i => costs[i]));
      if (cost) candidates.push({facts, actions, cost});
    }
    candidates.sort((a,b) => b.cost - a.cost);
    return delta => {
      const residual = costs.slice();
      let lower = 0;
      for (const {facts,actions} of candidates) {
        if (facts.some(f => {
          const current = delta.get(f.k);
          return current ? !!current.neg === f.neg : f.present;
        })) continue;
        const charge = Math.min(...actions.map(i => residual[i]));
        lower += charge;
        for (const i of actions) residual[i] -= charge;
      }
      return lower;
    };
  }

  // A* orders by cost plus a lower bound on remaining cost. On a tie,
  // prefer the larger path cost, then the earlier insertion.
  function frontier() {
    const heap = [];
    const earlier = (a, b) => a.priority < b.priority || (a.priority === b.priority &&
      (a.cost > b.cost || (a.cost === b.cost && a.serial < b.serial)));
    function push(item) {
      let i = heap.length;
      while (i) {
        const parent = (i - 1) >> 1;
        if (!earlier(item, heap[parent])) break;
        heap[i] = heap[parent];
        i = parent;
      }
      heap[i] = item;
    }
    function pop() {
      const item = heap[0], last = heap.pop();
      if (!heap.length) return item;
      let i = 0;
      while (2 * i + 1 < heap.length) {
        let j = 2 * i + 1;
        if (heap[j+1] && earlier(heap[j+1], heap[j])) j++;
        if (!earlier(heap[j], last)) break;
        heap[i] = heap[j];
        i = j;
      }
      heap[i] = last;
      return item;
    }
    return { push, pop };
  }

  function environment(problem, { entries = [], maxWork = 1000000, maxStates = 2048, strategy = 'astar' } = {}) {
    validate(problem);
    requireThat(strategy === 'astar' || strategy === 'uniform', 'Unknown search strategy.');
    requireThat(Number.isSafeInteger(maxWork) && maxWork > 0 && Number.isSafeInteger(maxStates) &&
      maxStates > 0 && maxStates <= 100000, 'Invalid search limits.');
    const stats = { work: 0, expanded: 0, queued: 0, rejected: 0 };
    function spend(n = 1) {
      stats.work += n;
      if (stats.work > maxWork) throw new RangeError('The planning work budget ran out.');
    }
    const base = [...entries, ...problem.entries];
    const estimate = strategy === 'astar' ? packGoals(problem, base) : () => 0;
    const original = new Map(base.filter(e => e.atom).map(e => [slot(e.atom), !!e.atom.neg]));
    const disputed = new Set();

    function close(delta, initial) {
      spend(base.length + delta.size);
      const facts = base.filter(e => !e.atom || !delta.has(slot(e.atom)));
      for (const atom of delta.values()) facts.push({ kind: 'assumption', atom });
      const db = logic.saturate(facts, { maxFacts: 5000, maxWork: maxWork - stats.work });
      spend(db.stats.work + db.facts.size);
      const byPredicate = new Map();
      for (const proof of db.facts.values()) {
        const a = proof.atom;
        if (db.facts.has(logic.key(logic.opposite(a)))) {
          if (initial) disputed.add(slot(a));
          else if (!disputed.has(slot(a))) return null;
        }
        if (!byPredicate.has(a.p)) byPredicate.set(a.p, []);
        byPredicate.get(a.p).push(a);
      }
      const checked = new Map();
      function inspect(a) {
        const k = logic.key(a);
        if (!checked.has(k)) checked.set(k, logic.inspect(db, a));
        return checked.get(k);
      }
      const proves = a => inspect(a).status === 'true';
      return { inspect, proves, byPredicate };
    }

    function apply(state, delta, effects) {
      const writes = new Map();
      for (const atom of effects) {
        const k = slot(atom);
        if (writes.has(k) && !!writes.get(k).neg !== !!atom.neg) return null;
        if (disputed.has(k) || state.inspect(atom).status === 'conflict') return null;
        writes.set(k, atom);
      }
      // Deltas are canonical relative to the original explicit premises.
      spend(delta.size + writes.size);
      const next = new Map(delta);
      for (const [k, atom] of writes) {
        if (original.get(k) === !!atom.neg) next.delete(k);
        else next.set(k, atom);
      }
      return next;
    }
    return { close, apply, spend, maxStates, stats, estimate };
  }

  // Bind each variable from a clean signed precondition, in declaration order.
  function instances(action, state, spend, emit) {
    function join(i, env) {
      spend();
      if (i === action.if.length) return emit(env);
      const a = ground(action.if[i], env);
      if (!isVar(a.s) && !isVar(a.o)) {
        if (state.proves(a)) join(i+1, env);
        return;
      }
      for (const fact of state.byPredicate.get(a.p) ?? []) {
        spend();
        const next = logic.unify(a, fact, env);
        if (next && state.proves(fact)) join(i+1, next);
      }
    }
    join(0, new Map());
  }

  function search(problem, env) {
    const { close, apply, spend, stats, maxStates, estimate } = env;
    const { goals, keep, actions } = problem;
    const queue = frontier(), best = new Map();
    function offer(delta, cost, parent, step) {
      const key = JSON.stringify([...delta].map(([k,a]) => (a.neg ? '-' : '+') + k).sort());
      if (best.has(key) && best.get(key) <= cost) return;
      if (stats.queued >= maxStates) throw new RangeError('The planning state budget ran out.');
      best.set(key, cost);
      queue.push({ delta, cost, parent, step, key, priority: cost + estimate(delta), serial: stats.queued++ });
    }
    offer(new Map(), 0);
    const blockers = [];
    let current;
    while ((current = queue.pop())) {
      if (current.cost !== best.get(current.key)) continue;
      const initial = !current.parent;
      const state = close(current.delta, initial);
      if (initial) {
        for (const goal of [...keep, ...goals]) {
          if (!state.proves(goal)) blockers.push({ atom: goal, ...state.inspect(goal) });
        }
      }
      if (!state || !keep.every(state.proves)) { stats.rejected++; continue; }
      stats.expanded++;
      if (goals.every(state.proves)) {
        const steps = [];
        for (let n = current; n.parent; n = n.parent) steps.push(n.step);
        return { status: 'solved', cost: current.cost, steps: steps.reverse(), stats };
      }
      for (const action of actions) {
        if (initial && blockers.length < 8) {
          const missing = action.if.find(a => !isVar(a.s) && !isVar(a.o) && !state.proves(a));
          if (missing) blockers.push({ atom: missing, action: action.name, ...state.inspect(missing) });
        }
        instances(action, state, spend, bindings => {
          const effects = action.then.map(a => ground(a, bindings));
          const next = apply(state, current.delta, effects);
          if (next) offer(next, current.cost + action.cost, current, { name: action.name, bindings: [...bindings] });
          else stats.rejected++;
        });
      }
    }
    return { status: 'exhausted', stats, blockers };
  }

  function solve(problem, options) {
    const env = environment(problem, options);
    try { return search(problem, env); }
    catch (error) {
      if (!(error instanceof RangeError)) throw error;
      return { status: 'cutoff', reason: error.message, stats: env.stats };
    }
  }

  // Replay from scratch, checking all conditions, costs, assignments, invariants
  // and goals. The proof DAG uses copies so a past fact is never checked for
  // conflict against a later state in which its sign may legitimately change.
  function replay(problem, steps, options) {
    const { close, apply, spend } = environment(problem, options);
    const { goals, keep, actions } = problem;
    const origins = new Map(), trace = [];
    let delta = new Map(), state, previous, cost = 0;
    function prove(atoms) {
      const roots = [];
      for (const a of atoms) {
        const result = state.inspect(a);
        requireThat(result.status === 'true', say(a) + ' is ' + result.status + ' during replay.');
        roots.push(...result.roots);
      }
      const copies = new Map();
      for (const n of logic.walk(roots)) {
        spend();
        const node = { ...n };
        if (n.parents) node.parents = n.parents.map(p => copies.get(p));
        else if (n.atom && origins.has(slot(n.atom))) {
          node.parents = [origins.get(slot(n.atom))];
          node.kind = 'inference';
        }
        copies.set(n,node);
      }
      return roots.map(r => copies.get(r));
    }
    function advance() {
      state = close(delta, trace.length === 0);
      requireThat(state, 'An action introduced a contradiction.');
      const parents = prove(keep);
      if (parents.length) previous = { kind: 'conclusion', text: 'Invariants hold after ' + trace.length + ' steps', parents: previous ? [previous,...parents] : parents };
    }
    advance();
    for (const step of steps) {
      const action = actions.find(a => a.name === step.name);
      requireThat(action && Array.isArray(step.bindings), 'Unknown step or missing bindings.');
      const bindings = new Map(step.bindings);
      const expected = vars(action.if);
      requireThat(expected.size === step.bindings.length && [...expected].every(v => {
        const value = bindings.get(v);
        return typeof value === 'string' && value && !isVar(value);
      }), 'Wrong action bindings.');
      const conditions = action.if.map(a => ground(a, bindings));
      const effects = action.then.map(a => ground(a, bindings));
      const parents = prove(conditions);
      const next = apply(state, delta, effects);
      requireThat(next, 'Inconsistent or disputed effect.');
      delta = next;
      cost += action.cost;
      const name = action.name + [...bindings].map(([k,v]) => ' · ' + k.slice(1).toUpperCase() + ' = ' + v).join('');
      trace.push({ name, conditions, effects, cost: action.cost, total: cost });
      const effect = effects.map(say).join('. ');
      const definition = { kind: 'assumption', text: 'Cost ' + action.cost + ' · ' + effect,
        source: action.name + ' · ' + conditions.map(a => notation({atom:a})).join(' ∧ ') + ' → ' + effects.map(a => notation({atom:a})).join(' ∧ ') };
      const last = previous;
      previous = { kind: 'calculation', text: trace.length + '. ' + name + ' · total ' + cost, parents: [definition,...parents] };
      if (last) previous.parents.unshift(last);
      for (const atom of effects) origins.set(slot(atom), previous);
      advance();
    }
    const parents = prove(goals);
    if (previous) parents.unshift(previous);
    return { cost, trace, roots: [{ kind: 'conclusion', text: 'Goals met · total cost ' + cost, parents }] };
  }

  function render(problem, chat) {
    const result = solve(problem, chat);
    const { stats } = result;
    const summary = 'Explored ' + stats.expanded + (stats.expanded === 1 ? ' state.' : ' states.');
    const base = { roots: [], suggestions: [], temporary: true };
    if (result.status === 'cutoff') return { ...base, status: 'unknown',
      title: 'Search stopped before I could settle the plan.', body: result.reason + ' ' + summary };
    if (result.status === 'exhausted') {
      const disputed = result.blockers.find(b => b.status === 'conflict');
      const blockers = result.blockers.slice(0, 5).map(b =>
        (b.action ? b.action + ' needs “' + say(b.atom) + '”' : say(b.atom)) + ' · ' + b.status);
      const roots = (disputed ? [disputed] : result.blockers.slice(0, 5)).flatMap(b =>
        b.roots.length ? b.roots : [{ kind: 'missing', atom: b.atom }]);
      return { ...base, status: disputed ? 'conflict' : 'unknown',
        title: 'No supported plan using these actions.',
        body: summary + ' Initial obstacles\n' + blockers.join('\n'), roots };
    }
    let checked;
    try { checked = replay(problem, result.steps, chat); }
    catch (error) {
      if (!(error instanceof RangeError)) throw error;
      return { ...base, status: 'unknown', title: 'Replay reached its verification limit.', body: error.message };
    }
    const sequence = checked.trace.map((step, i) =>
      (i + 1) + '. ' + step.name + ' (+' + step.cost + ')\n' + step.effects.map(say).join('. ') + '.');
    return { ...base, status: 'plan', roots: checked.roots,
      title: sequence.length ? 'Minimum modeled cost · ' + checked.cost : 'The goals already hold at cost 0.',
      body: [...sequence, summary + ' Replay verified all goals.'].join('\n') };
  }

  // The optional question branches on one *specified* missing fact. Each
  // answer is a second planning problem. Neither branch changes memory.
  function respond(text, chat = {}) {
    if (chat.pending?.kind === 'plan-check' && /^(yes|no)[.!]?$/i.test(text)) {
      return chat.pending.choices[/^yes/i.test(text) ? 0 : 1];
    }
    if (!/^plan:/i.test(text)) return null;
    const problem = parse(text);
    const answer = render(problem, chat);
    const query = problem.check;
    if (!query) return answer;
    const limits = { entries: chat.entries, maxStates: 512, maxWork: 250000 };
    try {
      const env = environment(problem, limits);
      const status = env.close(new Map(), true).inspect(query).status;
      if (status !== 'unknown') {
        answer.body += '\nInitial check · “' + say(query) + '” is ' + status + '.';
        return answer;
      }
      const choices = [query, logic.opposite(query)].map(atom => {
        const assumption = 'Assuming “' + say(atom) + '” initially';
        // A new contradiction anywhere in the closure disqualifies the branch.
        if (!env.close(new Map([[slot(atom), atom]]), false)) {
          return { status: 'conflict', title: 'This would create a contradiction.',
            body: assumption + ' conflicts with other premises.', roots: [], suggestions: [], temporary: true };
        }
        const entries = [...problem.entries, { kind: 'assumption', atom }];
        const branch = render({ ...problem, entries }, limits);
        branch.body = assumption + '.\n' + branch.body;
        branch.roots = [{ kind: branch.status === 'plan' ? 'conclusion' : branch.status, text: assumption + ' · ' + branch.title,
          parents: [{ kind: 'assumption', atom }, ...branch.roots] }];
        return branch;
      });
      answer.body += '\n\n' + language.askAbout(query) +
        '\nYes → ' + choices[0].title + '\nNo → ' + choices[1].title +
        '\nChoose a reply to inspect a temporary branch.';
      answer.roots.push(...choices.flatMap(c => c.roots));
      answer.suggestions = ['Yes', 'No'];
      answer.pending = { kind: 'plan-check', choices };
    } catch (error) {
      if (!(error instanceof RangeError)) throw error;
      answer.body += '\nThe additional comparison exceeded its budget.';
    }
    return answer;
  }

  return { parse, solve, replay, respond, examples };
})();
if (typeof module !== 'undefined') module.exports = Planner;
