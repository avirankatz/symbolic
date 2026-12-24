const Symbolic = (() => {
  const node = typeof module !== 'undefined';
  const { say, predicate, cap, askAbout, preference, singular } = node ? require('./language') : Language;
  const dialogue = node ? require('./dialogue') : Dialogue;
  const { saturate: close, key, id, opposite, walk, gap, unify } = node ? require('./logic') : Logic;
  const saturate = entries => close(entries, entries.length > 100 ? {maxFacts: 5000, maxWork: 500000} : {});
  const language = node ? require('./language') : Language;
  function worldTurn() {
    const rows = node ? require('./world') : WorldFacts;
    return { entries: rows.map(([line, pointer]) => ({
      ...language.parse(line).entries[0], source: 'Unicode CLDR 47 ' + pointer, world: true
    })) };
  }
  const advisor = node ? require('./advisor') : Advisor;
  const solvers = [
    advisor,
    node ? require('./inquiry') : Inquiry,
    node ? require('./induction') : Induction,
    node ? require('./prediction') : Prediction,
    node ? require('./planner') : Planner,
    node ? require('./readings') : Readings
  ];
  const math = node ? require('./arithmetic') : calculate;
  const list = new Intl.ListFormat('en');

  const label = entry => entry.atom ? say(entry.atom) : entry.text;
  const number = (n, unit) => `${n} ${unit}${n === 1 ? '' : unit.endsWith('ch') ? 'es' : 's'}`;
  const fromUser = name => name === 'you' ? 'I' : name.replace(/^your /, 'my ');
  const about = name => name === 'you' ? 'What do you know about me?' : `Tell me about ${fromUser(name)}`;
  const conflict = (facts, proof) => proof.atom && facts.get(key(opposite(proof.atom)));

  function explain(roots) {
    const path = walk(roots);
    const given = path.filter(n => n.atom && !n.parents);
    const steps = path.filter(n => n.kind === 'inference');
    if (!steps.length) return roots.some(r => r.kind === 'assumption') ? 'That follows from the assumptions we’re testing.' : 'You told me that directly.';
    const sentences = given.map(label);
    for (const step of steps) {
      const rule = step.parents.at(-1);
      if (/^if /i.test(rule.text)) sentences.push(`That satisfies the conditions of your rule: ${label(step)}`);
      else sentences.push(`${rule.text}, so ${step.atom.s} ${predicate(step.atom)}`);
    }
    if (sentences.length > 5) return `I applied ${number(steps.length, 'rule')} starting from ${number(given.length, 'fact')}. The proof shows each step.`;
    return sentences.join('. ') + '.';
  }

  function disputed(facts, roots) {
    const source = walk(roots).find(n => conflict(facts, n));
    if (!source) return;
    const other = conflict(facts, source);
    const text = `${label(source)} / ${label(other)}`;
    const direct = roots.includes(source);
    return {
      status: 'conflict', title: direct ? 'I found conflicting evidence.' : 'This depends on a disputed fact.',
      body: `I can derive both “${label(source)}” and “${label(other)}”. I won’t choose between them.`,
      roots: [{ kind: 'conflict', text, parents: [source, other] }], suggestions: []
    };
  }

  function coordinated(roots, who) {
    const phrases = roots.map(n => predicate(n.atom, who));
    const verb = phrases[0].split(' ')[0] + ' ';
    if (roots.length > 1 && roots.every(n => !n.atom.neg) && phrases.every(p => p.startsWith(verb))) {
      return verb + list.format(phrases.map(p => p.slice(verb.length)));
    }
    return list.format(phrases);
  }

  function check(db, query, canAsk) {
    const { goals } = query;
    const roots = goals.map(a => db.facts.get(key(a)) ?? db.facts.get(key(opposite(a))));
    const established = roots.filter(Boolean);
    const issue = disputed(db.facts, established);
    if (issue) return issue;
    const no = roots.find((root, i) => root && !!root.atom.neg !== !!goals[i].neg);
    const goal = goals.find((_, i) => !roots[i]);
    if (!no && goal) {
      const missing = gap(db, goal);
      const atom = { ...(missing?.atom ?? goal), neg: false };
      const pending = canAsk && goals.length === 1 && (missing || !goal.neg) ? { kind: 'confirm', atom, query } : null;
      let body = 'Nothing you’ve told me settles it either way.';
      if (established.length) body = `I can confirm part of that: ${summarize(established)}`;
      if (missing) body = `One rule would apply if ${missing.atom.s} ${predicate(missing.atom)}.`;
      if (pending) body += missing ? ` ${askAbout(atom)}` : ' If you know, you can teach me by replying yes or no.';
      return {
        status: 'unknown', title: `I don’t know whether ${goal.s} ${predicate(goal)}.`, body, pending,
        roots: [{ kind: 'unknown', atom: goal, parents: missing?.parents }, ...established],
        suggestions: missing ? [`What if ${fromUser(missing.atom.s)} ${predicate(missing.atom, fromUser(missing.atom.s))}?`, about(goal.s)] : [about(goal.s)]
      };
    }
    const evidence = no ? [no] : roots;
    const a = evidence[0].atom;
    const same = evidence.every(n => n.atom.s === a.s);
    const statement = same ? `${a.s} ${coordinated(evidence, a.s)}` : list.format(evidence.map(label));
    const suggestions = [about(a.s)];
    if (same) suggestions.push(`Who ${coordinated(evidence, 'who')}?`);
    return { status: no ? 'refuted' : 'proven', title: `${no ? 'No' : 'Yes'}, ${statement}.`,
      body: explain(evidence), roots: evidence, suggestions };
  }

  function universal(entries, db, { member, goals, text }) {
    for (const individual of db.facts.values()) {
      if (!unify(member, individual.atom)) continue;
      const contrary = goals.map(goal => db.facts.get(key({ ...opposite(goal), s: individual.atom.s }))).find(Boolean);
      if (!contrary) continue;
      const roots = [individual, contrary];
      return disputed(db.facts, roots) ?? {
        status: 'refuted', title: `No. ${cap(individual.atom.s)} is a counterexample.`,
        body: `${label(individual)}. ${label(contrary)}.`, roots, suggestions: [about(individual.atom.s)]
      };
    }
    // A fresh constant is outside the input alphabet. No named example can
    // stand in for it, and its existence is never asserted in chat memory.
    const s = 'X₀';
    const trial = saturate([...entries, { kind: 'assumption', atom: { ...member, s } }]);
    const roots = goals.map(goal => trial.facts.get(key({ ...goal, s })));
    const issue = disputed(trial.facts, roots.filter(Boolean));
    if (issue) return issue;
    const missing = goals.find((_, i) => !roots[i]);
    if (missing) return {
      status: 'unknown', title: 'I can’t establish that general rule.',
      body: `I found no counterexample, but I can’t show that an arbitrary ${member.o} ${predicate(missing)}.`,
      roots: [{ kind: 'unknown', atom: { ...missing, s } }], suggestions: []
    };
    return { status: 'proven', title: `Yes. ${text}.`, body: `Take X₀ as an arbitrary ${member.o}. ${explain(roots)}`,
      roots, suggestions: [] };
  }

  function summarize(roots) {
    const groups = new Map();
    for (const node of roots.slice(0, 8)) {
      const a = node.atom;
      const group = a && preference.test(a.p) ? JSON.stringify([a.s, a.p, !!a.neg]) : node;
      if (!groups.has(group)) groups.set(group, []);
      groups.get(group).push(node);
    }
    const sentences = [...groups.values()].map(items => items.length === 1 ? label(items[0])
      : say({ ...items[0].atom, o: list.format(items.map(i => i.atom.o)) }));
    return sentences.join('. ') + (roots.length > 8 ? `. Plus ${roots.length - 8} more in memory.` : '.');
  }

  function lookup({ facts, rules }, query, temporary) {
    const all = [...facts.values()];
    const roots = [];
    const names = new Set();
    if (query.type === 'define') {
      for (const rule of rules) {
        const [a] = rule.if;
        if (rule.if.length === 1 && !a.neg && a.p === 'is a' && a.s.startsWith('?') && a.o === query.name && rule.then.s === a.s) roots.push(rule);
      }
      if (!roots.length) return { status: 'unknown', title: `I don’t have a definition for “${query.name}”.`,
        body: 'An example alone doesn’t establish a general rule.', roots, suggestions: [] };
      return { status: 'found', title: `Here’s what you taught me about “${query.name}”.`, body: summarize(roots), roots, suggestions: [] };
    }
    if (query.patterns) {
      const [first, ...rest] = query.patterns;
      for (const proof of all) {
        const { p, o } = proof.atom;
        if (query.attribute === 'origin' && !/^from /i.test(o)) continue;
        if (query.attribute === 'age' && !/^\d+(?: years? old)?$/i.test(o)) continue;
        const env = unify(p === query.alternative ? { ...first, p } : first, proof.atom);
        if (!env?.get('?item') || env.get('?item').toLowerCase() === query.exclude?.toLowerCase()) continue;
        const matches = rest.map(pattern => all.find(f => unify(pattern, f.atom, env)));
        if (matches.includes(undefined)) continue;
        const item = env.get('?item');
        names.add(query.attribute === 'origin' ? item.replace(/^from /i, '') : item);
        roots.push(proof, ...matches);
      }
    } else {
      for (const proof of all) {
        const name = proof.atom.s.toLowerCase();
        if (!query.topic || name === query.topic.toLowerCase() || (query.topic === 'you' && name.startsWith('your '))) roots.push(proof);
      }
      if (!roots.length && query.type === 'describe' && query.topic !== 'you') {
        const topic = query.topic.toLowerCase();
        const category = singular(topic);
        const member = a => a.p === 'is a' && a.o.toLowerCase() === category;
        roots.push(...all.filter(n => member(n.atom) || n.atom.o.toLowerCase() === topic));
        roots.push(...rules.filter(r => member(r.then) || r.if.some(member)));
      }
    }
    if (!roots.length) {
      if (!temporary && query.type === 'reason' && facts.has(key(query.goal))) return {
        status: 'unknown', title: 'You haven’t told me why yet.', body: 'You can tell me in a sentence beginning with “because”.',
        roots, suggestions: [], pending: { kind: 'reason', topic: query.goal }
      };
      const prompt = !temporary && dialogue.askValue(query);
      if (prompt) return { status: 'unknown', ...prompt, roots, suggestions: [] };
      const title = query.topic ? `I don’t know that about ${query.topic} yet.` : 'I can’t find a match.';
      return { status: 'unknown', title, body: 'I can only go by what you’ve shared here. Try telling me a fact about it first.', roots, suggestions: [] };
    }
    const issue = disputed(facts, roots);
    if (issue) return issue;
    const count = names.size;
    const title = query.count ? `I can prove ${number(count, 'match')}.`
      : count ? cap(list.format([...names].slice(0, 10))) + (count > 10 ? ` and ${count - 10} more.` : '.')
      : query.topic ? `Here’s what I know about ${query.topic}.` : `I know ${number(roots.length, 'fact')}.`;
    const subjects = query.patterns?.[0].s === '?item' ? [...names] : [];
    if (query.type === 'reason') return {
      status: 'found', title: 'Here’s how you explained it.', body: roots.map(r => r.atom.o).join('\n'), roots, suggestions: []
    };
    return { status: 'found', title, body: summarize(roots), roots, subjects, suggestions: subjects.length === 1 ? [about(subjects[0])] : [] };
  }

  function learned(before, after, added, temporary) {
    if (!added.length) return { status: 'known', title: 'That’s already in memory.', body: 'Try asking a question about it.', roots: [], suggestions: [] };
    const fresh = [...after.facts].filter(([k, n]) => n.parents && !before.facts.has(k)).map(([, n]) => n);
    const issue = disputed(after.facts, [...added, ...fresh]);
    if (issue) return issue;
    const root = fresh.at(-1) ?? added.at(-1);
    const title = temporary ? 'Under that assumption…' : fresh.length ? 'That tells me something new.' : 'Got it.';
    const body = fresh.length ? summarize(fresh) : temporary ? 'No further conclusions follow.' : summarize(added);
    return { status: temporary ? 'hypothesis' : 'learned', title, body, roots: fresh.length ? fresh : added, suggestions: root.atom ? [about(root.atom.s)] : [] };
  }

  return class Symbolic {
    entries = [];
    db = saturate([]);
    focus = null;
    last = null;
    pending = null;
    question = null;
    options = [];

    clearContext() {
      this.pending = this.question = this.last = null;
      this.options = [];
    }

    respond(input) {
      try {
        const text = input.trim();
        if (!text || text.length > 1500) throw new SyntaxError('Write a message of 1 to 1,500 characters.');

        // Experiments may use memory, but cannot write to it. Only an explicit
        // save follows the normal de-duplication and atomic commit path below.
        for (const solver of solvers) {
          const result = solver.respond(text, this);
          if (!result) continue;
          this.clearContext();
          this.pending = result.pending;
          if (result.pending?.kind === 'discovery' && !result.counts) {
            result.body += '\nTry “Predict:” with temporary facts and a question to compare the candidates.';
          }
          this.last = result;
          return result;
        }

        const calc = math(text);
        if (calc) {
          this.clearContext();
          const answer = { status: 'calculated', title: `${calc.label}`, body: calc.proof.parents ? calc.proof.text : 'That’s a single number.', roots: [calc.proof], suggestions: [] };
          this.last = answer;
          return answer;
        }
        const importing = /^learn world facts v1[.]?$/i.test(text);
        const saving = advisor.save(text, this);
        const turn = importing ? worldTurn() : saving ?? dialogue.read(text, this);
        if (turn.reply) {
          this.pending = turn.reply.pending;
          return turn.reply;
        }
        const { entries, query, focus, temporary = false } = turn;
        if (query?.type === 'why') {
          if (!this.last?.pending || this.last.pending.kind === 'confirm') this.pending = null;
          if (entries.length || !this.last?.roots.length) throw new SyntaxError('Ask “Why?” right after an answer that has a proof.');
          if (this.last.explanation) return {...this.last,title:'Here’s the reasoning.',body:this.last.explanation};
          const path = walk(this.last.roots);
          const lines = path.slice(0, 12).map((n, i) => `${i + 1}. ${cap(n.kind)}: ${label(n)}`);
          if (path.length > 12) lines.push('See the full proof for the remaining steps.');
          return { ...this.last, title: 'Here’s the reasoning.', body: lines.join('\n') };
        }
        const removed = dialogue.replaced(turn, this.entries);
        const retained = removed ? this.entries.filter(e => e !== removed) : this.entries;
        const known = new Set(retained.map(id));
        const added = entries.filter(e => !known.has(id(e)) && known.add(id(e)));
        const next = [...retained, ...added];
        if (next.length > 2000) throw new RangeError('Memory holds 2,000 facts and rules. Remove an entry or start a new chat.');
        const db = added.length || removed ? saturate(next) : this.db;
        let answer;
        if (!query) answer = learned(this.db, db, added, temporary);
        else if (query.type === 'check') answer = check(db, query, !temporary && !turn.resumed);
        else if (query.type === 'universal') answer = universal(next, db, query);
        else answer = lookup(db, query, temporary);
        if (!entries.length && query?.type === 'check' && query.goals.length === 1 &&
            answer.status === 'unknown' && !temporary && !turn.resumed && text.length < 1480 &&
            /^(is|does|can|do|are|am) /i.test(text) && !/\b(s?he|it|they)\b/i.test(text)) {
          answer.choices = [{label:'Investigate missing facts',text:'Investigate: ' + text}];
        }
        if (saving && answer.status === 'learned') {
          answer.title = 'Saved ' + number(added.length, 'trade-off') + '.';
          answer.body = 'I’ll reuse these comparisons in the same profile with matching measures. Remove any of them in Memory.';
        } else if (importing && answer.status === 'learned') {
          answer.title = 'Added ' + added.length + ' world facts.';
          answer.body = 'Historical estimates from Unicode CLDR 47. Language shares may overlap. Missing values are unknown. Inspect a fact for its source field.';
          answer.suggestions = ['Rank all by population', 'Compare Canada and France by French share', 'Tell me about Japan'];
        } else if (removed) answer.body = `I replaced “${label(removed)}” with “${label(entries[0])}”. ${answer.status === 'learned' ? '' : answer.body}`.trim();
        else if (turn.resumed && answer.status === 'unknown') answer.body = `Thanks. ${summarize(added)} That still doesn’t settle the original question.`;
        else if (turn.resumed && answer.roots[0]?.kind === 'fact') answer.body = 'Thanks for letting me know. I’ll remember that in this chat.';
        else if (answer.status === 'learned' && answer.roots.every(n => !n.parents)) {
          const prompt = dialogue.promptFor(added, next, answer.body);
          if (prompt) answer = { ...prompt, status: 'learned', roots: added };
        }
        // Commit only after parsing, inference and answer construction all succeed.
        this.pending = temporary ? null : answer.pending;
        if (!temporary) {
          this.entries = next;
          this.db = db;
          this.question = query;
          this.options = answer.subjects ?? turn.group ?? [];
          this.focus = this.options.length > 1 ? null : this.options[0] ?? focus;
        }
        this.last = { ...answer, temporary };
        return this.last;
      } catch (error) {
        if (!(error instanceof SyntaxError || error instanceof RangeError)) throw error;
        this.clearContext();
        return { status: 'invalid', title: 'Could you rephrase that?', body: `${error.message} Nothing was saved.`, roots: [], suggestions: ['What can you do?'] };
      }
    }

    // Separate input channel for reviewed data. The record can never
    // submit a prompt, rule, negation or assumption to the language parser.
    remember(records) {
      const source = node ? require('./sources') : Sources;
      const known = new Set(this.entries.map(id));
      const added = source.notes(records).filter(e => !known.has(id(e)) && known.add(id(e)));
      const next = [...this.entries, ...added];
      if (next.length > 2000) throw new RangeError('Memory holds 2,000 facts and rules. Remove an entry first.');
      const db = added.length ? saturate(next) : this.db;
      const answer = learned(this.db, db, added, false);
      if (answer.status === 'learned') {
        const fields = new Set(added.map(e => e.atom.p).filter(p => !['version','declared license'].includes(p)));
        const readings = (node ? require('./readings') : Readings).index(db);
        const conflicts = added.filter(({atom}) => fields.has(atom.p) && readings.lookup(atom.s, atom.p).status === 'conflict');
        answer.title = 'Saved ' + number(added.length, 'observation') + '.';
        answer.body = 'These are historical readings. Inspect a proof for the source and retrieval date.';
        if (conflicts.length) {
          answer.status = 'conflict';
          answer.body += ' Conflicting readings remain in memory. Numeric comparisons will flag them.';
        }
        answer.suggestions = [...fields].slice(0, 3).map(p => 'Rank all by ' + p);
        answer.roots = added;
      }
      this.clearContext();
      this.focus = null;
      this.entries = next;
      this.db = db;
      this.last = answer;
      return answer;
    }

    forget(entry) {
      const next = this.entries.filter(e => e !== entry);
      this.db = saturate(next);
      this.entries = next;
      this.clearContext();
      this.focus = null;
    }
  };
})();

if (typeof module !== 'undefined') module.exports = Symbolic;
