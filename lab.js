// Browser adapter. All three input modes produce the same portable model.
(() => {
  const lab = byId('lab'), mode = byId('mode'), program = byId('program');
  const report = byId('report'), context = byId('context');
  const budget = byId('budget'), cycling = byId('cycling');
  let options, measures;

  function row(table, ...values) {
    const tr = table.insertRow();
    for (const [i, v] of values.entries()) {
      const cell = el(i && tr.rowIndex ? 'td' : 'th');
      cell.append(v);
      tr.append(cell);
    }
  }
  function field(value, name, set) {
    const input = el('input');
    input.value = value;
    input.setAttribute('aria-label', name);
    input.oninput = () => set(input.value);
    return input;
  }
  function changed() {
    report.replaceChildren(el('p', '', 'Evaluate again to see the effect of your edits.'));
  }
  function grid() {
    changed();
    const table = el('table');
    const column = (label, key) => row(table, label, ...measures.map((m, j) =>
      field(m[key], label + ' ' + (j + 1), x => m[key] = x)));
    column('Measure', 'name');
    column('Weight', 'weight');
    column('Minimum', 'min');
    column('Maximum', 'max');
    options.forEach((a, i) => {
      const remove = button('Remove option ' + (i + 1), 'icon', () => {
        options.splice(i, 1);
        grid();
      }, 'close');
      remove.disabled = options.length <= 2;
      row(table, field(a.name, 'Option ' + (i + 1), x => a.name = x),
        ...measures.map((_, j) => field(a.values[j], 'Option ' + (i + 1) + ', measure ' + (j + 1),
          x => a.values[j] = x)), remove);
    });
    row(table, '', ...measures.map((_, j) => {
      const remove = button('Remove measure ' + (j + 1), 'icon', () => {
        measures.splice(j, 1);
        options.forEach(a => a.values.splice(j, 1));
        grid();
      }, 'close');
      remove.disabled = measures.length === 1;
      return remove;
    }));
    byId('grid').replaceChildren(table);
    byId('add-option').disabled = options.length === 32;
    byId('add-measure').disabled = measures.length === 16;
  }
  byId('add-option').onclick = () => {
    options.push({ name: '', values: measures.map(() => '') });
    grid();
  };
  byId('add-measure').onclick = () => {
    measures.push({ name: '', weight: '1', min: '', max: '' });
    options.forEach(a => a.values.push(''));
    grid();
    byId('grid').scrollLeft = byId('grid').scrollWidth;
  };

  function build() {
    if (mode.value === 'custom') return Decision.parse(program.value);
    if (mode.value === 'sample') {
      const model = Decision.parse(commuteExample);
      if (budget.value.trim()) model.facts.push(['your budget', 'is', budget.value.trim()]);
      if (cycling.value !== 'Unknown') model.facts.push(['you', 'likes', 'cycling', cycling.value === 'No']);
      return model;
    }
    const model = {
      title: 'Comparison', actions: options.map(a => a.name.trim()), facts: [], require: [], utility: [],
      states: [{ name: 'Given values' }], priors: [{ name: 'Points', probabilities: [1] }]
    };
    for (const [j, m] of measures.entries()) {
      const name = m.name.trim();
      const value = ['value', '$action', name];
      for (const a of options) {
        const raw = a.values[j].trim();
        if (raw) model.facts.push([a.name.trim(), name, raw]);
      }
      if (m.min.trim()) model.require.push({ name: 'Minimum ' + name, test: ['>=', value, m.min.trim()] });
      if (m.max.trim()) model.require.push({ name: 'Maximum ' + name, test: ['<=', value, m.max.trim()] });
      model.utility.push({ name, value: ['*', m.weight.trim(), value] });
    }
    return model;
  }

  function details(title) {
    const group = el('details');
    group.append(el('summary', '', title));
    return group;
  }
  function trace(item, proofs) {
    const group = details(item.name + ' · ' + (item.value ?? 'unresolved'));
    const seen = new Set();
    const lines = [];
    function visit(id) {
      if (seen.has(id)) return;
      seen.add(id);
      const node = proofs[id];
      node.parents?.forEach(visit);
      const source = node.parents ? ' ← ' + node.parents.join(', ') : ' · ' + (node.source ?? node.text ?? 'Chat');
      lines.push(id + '  ' + Language.notation(node) + source);
    }
    for (const input of item.inputs) {
      lines.push(JSON.stringify(input.query) + ' → ' + (input.value ?? input.status));
      input.roots.forEach(visit);
    }
    group.append(el('code', '', lines.join('\n') || 'Constant supplied by the model.'));
    return group;
  }
  function render(model, answer) {
    const { status, winners, results, priors, proofs } = answer;
    const immediate = priors.some(p => p.signals.length);
    const title = {
      recommend: winners[0] + (immediate ? ' ranks first if choosing now' : ' ranks first'), tie: 'Tie · ' + winners.join(', '),
      incomplete: 'More evidence needed', sensitive: 'The choice depends on the prior',
      infeasible: 'Every option fails a requirement'
    };
    report.replaceChildren(el('h3', status, title[status]), el('p', '', model.title));
    const table = el('table');
    row(table, 'Expected utility', ...priors.map(p => p.name));
    const issues = new Set();
    for (const r of results) {
      const scores = r.ranges?.map(([lo, hi]) => '[' + lo + ', ' + hi + ']');
      row(table, r.action + (r.status === 'conditional' ? ' (conditional)' : ''),
        ...(r.expected ?? scores ?? priors.map(() => r.status)));
      for (const state of r.states) {
        for (const term of [...state.checks, ...state.terms ?? []]) {
          if (term.value === false) issues.add(r.action + ' fails “' + term.name + '” in ' + state.name + '.');
          if (r.status !== 'unresolved' || term.value !== null) continue;
          for (const x of term.inputs.filter(x => x.value === undefined)) {
            issues.add(x.status + ' · ' + x.query.slice(1).join(' / ') + ' (' + state.name + ')');
          }
        }
      }
    }
    const wrap = el('div', 'scroll');
    wrap.append(table);
    report.append(wrap);
    if (answer.bounded) report.append(el('p', '', 'Ranges enclose all modeled values. Conditional options may fail a requirement. A winner must beat every possible competitor across the full ranges.'));
    if (issues.size) {
      const list = el('ul');
      for (const text of issues) list.append(el('li', '', text));
      report.append(list);
    }
    for (const p of priors) {
      if (!p.winners.length) continue;
      if (priors.length > 1) report.append(el('h4', '', p.name + ' → ' + p.winners.join(', ')));
      if (p.evpi !== null && model.states.length > 1) report.append(el('p', '', 'Knowing the state before choosing is worth ' + p.evpi + ' points.'));
      for (const s of p.signals) {
        report.append(el('h4', '', s.name + ' · net value ' + s.net),
          el('p', '', 'Gain ' + s.gain + ' less cost ' + s.cost + '. ' + s.policy.map(c =>
            c.outcome + ' → ' + c.winners.join(', ')).join(' · ')));
        const policy = details('Updated probabilities');
        for (const c of s.policy) policy.append(el('p', '', c.outcome + ' (' + c.probability + ') · ' +
          model.states.map((st, i) => st.name + ' ' + c.posterior[i]).join(', ')));
        report.append(policy);
      }
    }
    if (answer.sensitivity.length) {
      const panel = details('What would change the choice?');
      panel.append(el('p', '', 'Multiply one utility term at a time. ' + winners[0] + ' stays optimal, including ties, within these ranges.'));
      for (const s of answer.sensitivity) panel.append(el('p', '', s.name + ' × ' + s.lower + ' to ' + (s.upper ?? '∞')));
      report.append(panel);
    }
    const breakdown = details('Evidence and calculations');
    // Build potentially long proof lists only when inspected.
    breakdown.ontoggle = () => {
      if (!breakdown.open || breakdown.childElementCount > 1) return;
      for (const r of results) for (const state of r.states) {
        breakdown.append(el('h4', '', r.action + ' · ' + state.name + ' · ' + (state.total ?? r.status)));
        for (const t of [...state.checks, ...state.terms ?? []]) breakdown.append(trace(t, proofs));
      }
    };
    const raw = details('Full model and audit record');
    raw.ontoggle = () => {
      if (raw.open && raw.childElementCount === 1) raw.append(el('code', '', JSON.stringify({ model, answer }, null, 2)));
    };
    report.append(breakdown, raw);
  }

  function error(e) {
    report.replaceChildren(el('h3', 'error', 'Check the inputs'), el('p', '', e.message));
  }
  function evaluate() {
    try {
      const model = build();
      render(model, Decision.evaluate(model, { entries: context.checked ? chat.entries : [] }));
    } catch (e) { error(e); }
  }
  function select() {
    byId('commute').hidden = mode.value !== 'sample';
    byId('builder').hidden = mode.value !== 'simple';
    byId('custom').hidden = mode.value !== 'custom';
    byId('edit-model').hidden = mode.value === 'custom';
    changed();
  }
  byId('setup').oninput = changed;
  mode.onchange = select;
  byId('compare').onclick = () => { evaluate(); report.focus(); };
  byId('close-lab').onclick = () => lab.close();
  byId('decide').onclick = () => {
    viewer.stop();
    evaluate();
    lab.showModal();
    lab.scrollTop = 0;
  };
  byId('ask-weights').onclick = () => {
    try {
      const model = build();
      DecisionModel.compile(model);
      if (input.value.trim()) throw new Error('Finish your current chat draft first.');
      if (model.actions.some(a => /,|\band\b/i.test(a))) throw new Error('Use option names without commas or “and”.');
      const lines = ['Choose: ' + model.actions.join(', ')];
      measures.forEach((m,j) => {
        const sign = DecisionModel.number(m.weight.trim()).n;
        if (!sign) throw new Error('Give each measure a positive or negative direction first.');
        const name = m.name.trim();
        const values = options.map(a => a.values[j].trim() || '?');
        lines.push((sign < 0n ? 'Minimize ' : 'Maximize ') + name + ': ' + values.join(', '));
        if (m.min.trim()) lines.push('Require: ' + name + ' >= ' + m.min.trim());
        if (m.max.trim()) lines.push('Require: ' + name + ' <= ' + m.max.trim());
      });
      const prompt = lines.join('\n');
      if (prompt.length > 1500) throw new Error('Use a shorter comparison for chat.');
      Advisor.respond(prompt, chat);
      lab.close();
      insert(prompt);
    } catch (e) { error(e); }
  };
  byId('edit-model').onclick = () => {
    try {
      const model = build();
      if (program.value && program.value !== commuteExample && !confirm('Replace the current JSON draft?')) return;
      program.value = JSON.stringify(model, null, 2);
      mode.value = 'custom';
      select();
      program.focus();
    } catch (e) { error(e); }
  };
  byId('save-model').onclick = () => {
    try {
      const model = build();
      DecisionModel.compile(model);
      const link = el('a');
      link.href = URL.createObjectURL(new Blob([JSON.stringify(model, null, 2)], { type: 'application/json' }));
      link.download = 'decision.json';
      link.click();
      setTimeout(() => URL.revokeObjectURL(link.href), 1000);
    } catch (e) { error(e); }
  };
  let loadId = 0;
  byId('load-model').onchange = async event => {
    const file = event.target.files[0];
    if (!file) return;
    const id = ++loadId;
    event.target.value = '';
    try {
      if (file.size > 1000000) throw new RangeError('Model file too large.');
      const text = await file.text();
      if (id !== loadId) return;
      Decision.parse(text);
      program.value = text;
      changed();
    } catch (e) { error(e); }
  };
  function reset() {
    loadId++;
    mode.value = 'sample';
    budget.value = '6';
    cycling.value = 'Yes';
    context.checked = false;
    program.value = commuteExample;
    options = [{ name: 'A', values: ['', ''] }, { name: 'B', values: ['', ''] }];
    measures = [{ name: 'costs', weight: '-1', min: '', max: '' }, { name: 'takes', weight: '-1', min: '', max: '' }];
    grid();
    select();
  }
  document.addEventListener('symbolic-reset', reset);
  reset();
})();
