// Browser adapter for portable decision models and observation queries.
(() => {
  const lab = byId('lab'), mode = byId('mode'), program = byId('program');
  const report = byId('report'), context = byId('context');
  const budget = byId('budget'), cycling = byId('cycling');
  let options, measures, request;
  const evidence = evidencePanel({ lab, report, render, details, error });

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
    evidence.cancel();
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
    if (mode.value === 'forecast') return Decision.parse(forecastExample);
    if (mode.value === 'request') return request;
    if (mode.value === 'indicators') return evidence.model();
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
      if (node.digest) lines.push((node.historical ? 'Saved historical note · ' : '') +
        (node.locator || 'Whole document') + ' · ' + node.retrieved + ' · SHA-256 ' + node.digest);
    }
    for (const input of item.inputs) {
      lines.push(JSON.stringify(input.query) + ' → ' + (input.value ?? input.status));
      input.roots.forEach(visit);
    }
    group.append(el('code', '', lines.join('\n') || 'Constant supplied by the model.'));
    return group;
  }
  // Display annual measurements in their original units. Never feed
  // rounded text back to the exact decision evaluator.
  function reading(label, negate = false) {
    const { n, d } = DecisionModel.number(label);
    const negative = negate ? n > 0n : n < 0n;
    const units = (n < 0n ? -n : n) * 1000n;
    const rounded = (units + d / 2n) / d;
    const decimal = String(rounded % 1000n).padStart(3, '0').replace(/0+$/, '');
    return (units % d ? '≈ ' : '') + (negative ? '−' : '') +
      (rounded / 1000n).toLocaleString('en-US') + (decimal ? '.' + decimal : '');
  }
  function render(model, answer, audit) {
    if (answer.readings) {
      report.replaceChildren(el('h3', '', model.title));
      for (const {s,p,value,status,roots} of answer.readings) {
        const group = details(s + ' · ' + p + ' · ' + (value === undefined ? status : reading(value)));
        group.append(el('code', '', p + '\n' + JSON.stringify(roots, null, 2)));
        report.append(group);
      }
      if (audit) evidence.result(audit);
      return;
    }
    const { states } = model.decision ?? model;
    const { status, winners, results, priors, proofs } = answer;
    const immediate = priors.some(p => p.signals.length);
    const title = {
      recommend: winners[0] + (immediate ? ' ranks first if choosing now' : ' ranks first'), tie: 'Tie · ' + winners.join(', '),
      incomplete: 'More evidence needed', sensitive: 'The choice depends on the prior',
      infeasible: 'Every option fails a requirement'
    };
    report.replaceChildren(el('h3', status, title[status]), el('p', '', answer.title));
    const table = el('table');
    const indicators = mode.value === 'indicators';
    if (indicators) row(table, 'Code', byId('indicator').selectedOptions[0].text);
    else row(table, 'Expected utility', ...priors.map(p => p.name));
    const issues = new Set();
    for (const r of results) {
      const scores = r.ranges?.map(([lo, hi]) => '[' + lo + ', ' + hi + ']');
      if (indicators) row(table, r.action,
        r.expected ? reading(r.expected[0], byId('direction').value === 'min') : r.status);
      else row(table, r.action + (r.status === 'conditional' ? ' (conditional)' : ''),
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
    if (answer.proofs.some(p => p.reviewed)) report.append(el('p', '', 'Includes saved historical readings from chat.'));
    if (audit) evidence.result(audit);
    if (answer.bounded) report.append(el('p', '', 'Ranges enclose all modeled values. Conditional options may fail a requirement. The winner or fixed set of tied leaders must beat every outsider across the full ranges.'));
    if (issues.size) {
      const list = el('ul');
      for (const text of issues) list.append(el('li', '', text));
      report.append(list);
    }
    for (const p of priors) {
      if (!p.winners.length) continue;
      if (priors.length > 1) report.append(el('h4', '', p.name + ' → ' + p.winners.join(', ')));
      if (p.evpi !== null && states.length > 1) report.append(el('p', '', 'Knowing the state before choosing is worth ' + p.evpi + ' points.'));
      for (const s of p.signals) {
        report.append(el('h4', '', s.name + ' · net value ' + s.net),
          el('p', '', 'Gain ' + s.gain + ' less cost ' + s.cost + '. ' + s.policy.map(c =>
            c.outcome + ' → ' + c.winners.join(', ')).join(' · ')));
        const policy = details('Updated probabilities');
        for (const c of s.policy) policy.append(el('p', '', c.outcome + ' (' + c.probability + ') · ' +
          states.map((st, i) => st.name + ' ' + c.posterior[i]).join(', ')));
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
      if (raw.open && raw.childElementCount === 1) raw.append(el('code', '', JSON.stringify({ model, answer, audit }, null, 2)));
    };
    report.append(breakdown, raw);
  }

  function error(e) {
    report.replaceChildren(el('h3', 'error', 'Check the inputs'), el('p', '', e.message));
  }
  function evaluate() {
    try {
      const model = build();
      const entries = context.checked ? chat.entries : [];
      evidence.preview(model, entries);
    } catch (e) { error(e); }
  }
  function select() {
    const research = mode.value === 'indicators';
    byId('indicators').hidden = !research;
    byId('chat-request').hidden = mode.value !== 'request';
    byId('forecast-example').hidden = mode.value !== 'forecast';
    byId('compare').textContent = research || mode.value === 'request' || mode.value === 'forecast' ? 'Preview sources' : 'Evaluate options';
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
  lab.addEventListener('close', evidence.cancel);
  document.addEventListener('symbolic-research', event => {
    request = event.detail;
    byId('chat-mode').hidden = false;
    mode.value = 'request';
    byId('chat-request').replaceChildren(el('p', '', 'Measurements requested in chat'),
      ...request.readings.map(pair => el('code', '', pair.join(' / '))));
    select();
    byId('decide').click();
  });
  byId('research').onclick = () => {
    mode.value = 'indicators';
    select();
    byId('decide').click();
  };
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
      if (model.readings || model.forecast) Online.plan(model);
      else DecisionModel.compile(model);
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
    evidence.reset();
    request = undefined;
    byId('chat-mode').hidden = true;
    byId('chat-request').replaceChildren();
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
  for (const scenario of Decision.parse(forecastExample).forecast.cases)
    row(byId('scenarios'), scenario.probability, ...scenario.values.map(String));
  document.addEventListener('symbolic-reset', reset);
  reset();
})();
