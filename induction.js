// Empirical classifiers from direct observations. Candidate rules never enter
// the deductive database, even during a sequence of simulated tests.
const Induction = (() => {
  const logic = typeof module !== 'undefined' ? require('./logic') : Logic;
  const lang = typeof module !== 'undefined' ? require('./language') : Language;
  const examples = [
    ['Discover a rule and challenge it', [
      'Discover: X can enter',
      'Ada is a pilot. Ada has a badge. Ada can enter.',
      'Bea is a pilot. Bea has a badge. Bea can enter.',
      'Cal is not a pilot. Cal does not have a badge. Cal cannot enter.',
      'Cy is a pilot. Cy does not have a badge.'
    ].join('\n')],
    ['Discover two routes to the same outcome', [
      'Discover: X can glow',
      'Pip is amber. Pip can glow. Fen is amber. Fen can glow.',
      'Zoe is striped. Zoe can glow. Rio is striped. Rio can glow.',
      'Tim is not amber. Tim is not striped. Tim cannot glow.'
    ].join('\n')]
  ];

  const lower = s => s.toLowerCase();
  const property = a => JSON.stringify([a.p, lower(a.o)]);
  const bind = (a, s) => ({...a, s});
  const clauseText = (conditions, target) =>
    'If ' + conditions.map(a => lang.say(bind(a, 'X'))).join(' and ') +
    ' then ' + lang.say(bind(target, 'X')) + '.';
  function targetAtom(text) {
    if (!/^X [^.!?;\n]+[.]?$/i.test(text)) throw new SyntaxError('Use one target, such as “Discover: X can enter”.');
    const turn = lang.parse('If X is ready then ' + text);
    const a = turn.entries[0]?.then;
    if (turn.entries.length !== 1 || !a || a.neg || a.s !== '?x' || a.o.startsWith('?'))
      throw new SyntaxError('Use a single positive property of X, such as “X is a pilot”.');
    return a;
  }
  // The ordinary chat grammar must reconstruct the SAME signed premises.
  function expressible(body, target) {
    try {
      const {entries} = lang.parse(clauseText(body, target));
      return entries.length === 1 && entries[0].if &&
        logic.id(entries[0]) === logic.id({if: body, then: target});
    } catch (e) {
      if (!(e instanceof SyntaxError)) throw e;
      return false;
    }
  }
  const limits = {maxFacts:5000, maxWork:500000};
  function observations(entries, target) {
    const db = logic.saturate(entries, limits);
    const rows = new Map();
    for (const e of entries) {
      if (e.kind !== 'fact' && e.kind !== 'assumption') continue;
      const a = e.atom, id = lower(a.s);
      if (!rows.has(id)) rows.set(id, {name:a.s, cells:new Map()});
      const row = rows.get(id);
      const verdict = logic.inspect(db, a);
      if (property(a) === property(target)) {
        if (verdict.status === 'conflict') return {conflict: verdict.roots, name:a.s};
        row.label = !a.neg;
        row.evidence = e;
      } else if (verdict.status === 'true') {
        row.cells.set(property(a), e);
      }
    }
    const sorted = [...rows.values()].sort((a,b) => lower(a.name).localeCompare(lower(b.name), 'en'));
    return {db, rows:sorted};
  }

  // Three-valued evaluation over the observed feature matrix. Failing to
  // observe a required literal cannot establish that a conjunction fails.
  function matches(row, clause) {
    let missing = false;
    for (const a of clause) {
      const obs = row.cells.get(property(a));
      if (!obs) missing = true;
      else if (!!obs.atom.neg !== !!a.neg) return false;
    }
    return missing ? undefined : true;
  }
  function predict(model, row) {
    let missing = false;
    for (const clause of model.clauses) {
      const hit = matches(row, clause);
      if (hit === true) return true;
      if (hit === undefined) missing = true;
    }
    return missing ? undefined : false;
  }

  function search(target, positives, negatives) {
    // Only features shared by >=2 positives can occur in any admissible clause.
    const literalCounts = new Map();
    for (const row of positives) for (const {atom} of row.cells.values()) {
      const a = bind(atom,'?x'), key = logic.key(a);
      if (!literalCounts.has(key)) literalCounts.set(key, {a, count:0});
      literalCounts.get(key).count++;
    }
    const candidates = [...literalCounts].filter(([,f]) => f.count >= 2 && expressible([f.a],target))
      .sort(([a],[b]) => a.localeCompare(b,'en')).map(([, f]) => f.a);
    if (candidates.length > 20) throw new RangeError('Too many shared properties. Use at most 20 in one discovery.');
    const all = (1n << BigInt(positives.length)) - 1n;
    const parts = [];
    function extend(body, next, support) {
      for (let i = next; i < candidates.length; i++) {
        const child = [...body, candidates[i]];
        const witnesses = support.filter(row => matches(row, [candidates[i]]) === true);
        if (witnesses.length < 2) continue;
        if (negatives.every(row => matches(row, child) === false) && expressible(child, target)) {
          const mask = witnesses.reduce((m,row) => m | 1n << BigInt(positives.indexOf(row)), 0n);
          parts.push({child, mask});
        }
        if (child.length < 3) extend(child, i + 1, witnesses);
      }
    }
    extend([], 0, positives);
    const models = [];
    function add(clauses) {
      if (models.length >= 2048) throw new RangeError('Over 2,048 fitting patterns. Add contrasting observations.');
      const rules = clauses.map(c => clauseText(c, target));
      models.push({clauses, rules, size: clauses.reduce((n,c) => n+c.length, 0)});
    }
    for (const [i, p] of parts.entries()) {
      if (p.mask === all) { add([p.child]); continue; }
      // Each branch must cover some positive the other does not cover.
      for (let j = 0; j < i; j++) {
        const q = parts[j];
        if (q.mask !== all && (q.mask | p.mask) === all) add([q.child,p.child]);
      }
    }
    return models.sort((a,b) => a.size-b.size || a.rules.length-b.rules.length ||
      a.rules.join(' ').localeCompare(b.rules.join(' '),'en'));
  }

  function nextTest(models, target, data, entries) {
    if (!models.length) return;
    const features = new Map();
    for (const model of models) for (const clause of model.clauses) {
      for (const a of clause) features.set(property(a), a);
    }
    const audit = models.length === 1;
    // Try to disprove the implication first. Then ask about cases the
    // classifier would miss. Unknown cells earn no distance.
    function novelty(row,prediction) {
      return Math.min(...data.rows.filter(r => r.label === prediction).map(other => {
        let distance = 0;
        for (const [k, v] of row.cells) {
          const ref = other.cells.get(k);
          if (ref && !!ref.atom.neg !== !!v.atom.neg) distance++;
        }
        return distance;
      }));
    }
    // Maximise the smaller side of a split, with no unearned credit for
    // unavailable measurements. Try real, unlabelled cases before invented ones.
    function split(row) {
      let yes = 0;
      for (const model of models) {
        const outcome = predict(model, row);
        if (outcome === undefined) return;
        if (outcome) yes++;
      }
      const no = models.length - yes;
      if (!audit && (!yes || !no)) return;
      const score = audit ? novelty(row,!!yes) : Math.min(yes, no);
      const facts = [...row.cells].filter(([k]) => audit || features.has(k));
      return {name: row.name, yes, no, score, audit, conditions:facts.map(([,v]) => v.atom)};
    }
    let best;
    for (const row of data.rows) {
      if (row.label !== undefined || logic.inspect(data.db, bind(target,row.name)).status !== 'unknown') continue;
      const probe = split(row);
      if (!probe) continue;
      if (!best || (audit && probe.yes !== best.yes ? probe.yes > best.yes : probe.score > best.score)) best = probe;
    }
    if (best || models.length < 2 || features.size > 8) return best;

    const used = new Set([...data.db.facts.values()].flatMap(({atom}) => [lower(atom.s), lower(atom.o)]));
    let i = 1;
    while (used.has('trial' + i)) i++;
    const name = 'Trial' + i, probes = [];
    for (let mask = 0; mask < 2 ** features.size; mask++) {
      const cells = new Map();
      for (const [key, a] of features) {
        cells.set(key, {atom: {...a, s:name, neg: !!(mask & (1 << cells.size))}});
      }
      const probe = split({name, cells});
      if (probe) probes.push(probe);
    }
    // Avoid recommending a logically impossible test or asking for a label
    // that is already entailed by the user's background rules.
    for (const probe of probes.sort((a,b) => b.score-a.score).slice(0, 8)) {
      const context = logic.saturate([...entries, ...probe.conditions.map(assume)], limits);
      if (!logic.newConflict(data.db,context) && logic.inspect(context, bind(target,name)).status === 'unknown' &&
          probe.conditions.every(a => logic.inspect(context,a).status === 'true'))
        return {...probe, synthetic:true};
    }
  }
  const assume = atom => ({kind:'assumption',atom});

  function discover(text, entries, retained) {
    const target = targetAtom(text);
    const data = observations(entries, target);
    if (data.conflict) return {status:'conflict', title:'Disputed outcome for ' + data.name + '.',
      body:'Resolve the conflicting label before fitting a pattern.', roots:data.conflict};
    const positives = data.rows.filter(r => r.label === true);
    const negatives = data.rows.filter(r => r.label === false);
    const labelled = [...positives, ...negatives];
    if (labelled.length > 80) throw new RangeError('Use at most 80 labelled examples.');
    const counts = positives.length + ' positive and ' + negatives.length + ' negative examples.';
    const unknown = title => ({status:'unknown', title, body:counts +
      ' I need direct observations of the properties and their opposites. Missing or disputed inputs stay unknown.',
      roots:labelled.map(r => r.evidence)});
    if (positives.length < 2 || !negatives.length) return unknown('Give at least two positive cases and one explicit negative.');
    const models = retained ? retained.filter(m => labelled.every(r => predict(m,r) === r.label)) :
      search(target, positives, negatives);
    if (!models.length) return unknown(retained ? 'The test eliminated every remaining candidate.' :
      'No supported pattern in the search space.');
    const probe = nextTest(models, target, data, entries);
    // Evidence for the displayed fit only, never a proof of a rule.
    const roots = labelled.map(row => {
      const witnesses = [row.evidence];
      for (const c of models[0].clauses) {
        if (row.label && matches(row,c) !== true) continue;
        for (const a of c) {
          const cell = row.cells.get(property(a));
          if (cell && (!!cell.atom.neg === !!a.neg) === row.label) witnesses.push(cell);
        }
        if (row.label) break;
      }
      return {kind:'assumption', text:'Candidate 1 fits ' + row.name, parents:[...new Set(witnesses)]};
    });
    const body = [counts + ' Testing each pattern as a complete classifier.'];
    models.slice(0,3).forEach((m,i) => body.push((i+1) + '. ' + m.rules.join(' ')));
    if (models.length > 3) body.push('Showing the three simplest.');
    if (probe) {
      const targetCase = bind(target, probe.name);
      const intro = probe.synthetic ? 'Imagine this test case.' : probe.audit ? 'Look for an exception.' : 'Test this case.';
      const shown = probe.conditions.slice(0,8).map(lang.say).join('. ');
      body.push(intro + ' ' + shown + '. ' + (probe.conditions.length > 8 ? 'More properties omitted. ' : '') +
        lang.askAbout(targetCase));
      const audit = probe.yes ? 'The pattern predicts yes. A no would refute it.'
        : 'The classifier predicts no. A yes would reveal a missed case. The implication alone leaves it open.';
      body.push((probe.audit ? audit : 'Yes votes ' + probe.yes + ' · No votes ' + probe.no + '.') +
        ' Simulate either answer below.');
    }
    body.push('These patterns are unproven. No rule or example was saved in memory.');
    return {status:'hypothesis', title:models.length === 1 ? 'One pattern fits these cases.' :
      models.length + ' patterns fit these cases.', body:body.join('\n'), roots, models, probe};
  }

  function respond(text, chat) {
    const command = text.match(/^discover:\s*([^\n]+)(?:\n([\s\S]*))?$/i);
    const test = text.match(/^test:\s*(yes|no)[.!]?$/i);
    if (!command && !test) return null;
    let target, local = [], retained;
    if (command) {
      target = command[1].trim();
      if (command[2]?.trim()) {
        const turn = lang.parse(command[2].trim());
        if (turn.temporary || turn.query || turn.entries.some(e => e.kind !== 'fact'))
          throw new SyntaxError('Below the target, give direct facts only.');
        local = turn.entries.map(e => assume(e.atom));
      }
    } else {
      const p = chat.pending;
      if (p?.kind !== 'discovery' || !p.probe) throw new SyntaxError('Run a Discover prompt with a proposed test first.');
      const {probe} = p;
      target = p.target;
      retained = p.models;
      const label = {...targetAtom(target), s:probe.name, neg:lower(test[1]) === 'no'};
      local = [...p.local, ...(probe.synthetic ? probe.conditions.map(assume) : []), assume(label)];
    }
    if (test) {
      const before = logic.saturate([...chat.entries,...chat.pending.local],limits);
      const after = logic.saturate([...chat.entries,...local],limits);
      const clash = logic.newConflict(before,after);
      if (clash) return {status:'conflict',title:'The simulated answer creates a contradiction.',
        body:'Review the conflicting proofs or try the other answer.',roots:clash,
        pending:chat.pending,temporary:true,suggestions:['Test: yes','Test: no']};
    }
    const {models, probe, ...reply} = discover(target, [...chat.entries, ...local], retained);
    if (test && !models && chat.pending.probe.audit && !chat.pending.probe.yes && retained.length === 1 &&
        reply.status === 'unknown' && /yes/i.test(test[1])) {
      reply.title = 'The classifier missed a positive case.';
      reply.body = 'The one-way rule could still hold. It does not explain every positive outcome. Try a new discovery with more evidence.';
    }
    const pending = models ? {kind:'discovery', target, local, models, probe} : null;
    return {...reply, pending, suggestions:probe ? ['Test: yes','Test: no'] : []};
  }
  return {examples, respond, discover};
})();
if (typeof module !== 'undefined') module.exports = Induction;
