// Browser only. Previewing a model and restoring chat cannot initiate a read.
function evidencePanel({ lab, report, render, details, error }) {
  const metric = byId('indicator'), condition = byId('condition');
  const fields = new Map([
    ['owid electricity gco2e per kwh', 'Electricity intensity · g CO₂e/kWh'],
    ['wb population', 'Population · people'],
    ['wb gdp current usd', 'GDP · current US dollars'],
    ['ratio', 'GDP per person · current US dollars'],
    ['owid renewable electricity percent', 'Renewable generation · %'],
    ['owid low carbon electricity percent', 'Low-carbon generation · %'],
    ['owid solar electricity percent', 'Solar generation · %'],
    ['owid wind electricity percent', 'Wind generation · %'],
    ['owid electricity generation twh', 'Electricity generation · TWh'],
    ['owid electricity demand twh', 'Electricity demand · TWh'],
    ['owid primary energy kwh per person', 'Primary energy · kWh per person']
  ]);
  for (const [key, label] of fields) {
    metric.add(new Option(label, key));
    condition.add(new Option(label, key));
  }
  byId('direction').onchange = condition.onchange = () => {
    const read = byId('direction').value === 'read';
    byId('threshold').hidden = read || !condition.value;
    byId('filter-label').hidden = read;
    metric.querySelector('option[value=ratio]').disabled = read;
    if (read && metric.value === 'ratio') metric.value = 'wb gdp current usd';
  };
  function reset() {
    for (const field of byId('indicators').querySelectorAll('input')) field.value = field.defaultValue;
    metric.selectedIndex = byId('operator').selectedIndex = byId('direction').selectedIndex = 0;
    condition.value = 'wb population';
    condition.onchange();
  }
  function model() {
    const actions = byId('countries').value.split(',').map(s => s.trim().toUpperCase());
    const year = byId('year').value.trim();
    const read = byId('direction').value === 'read';
    if (actions.length < (read ? 1 : 2) || actions.length > 32 || actions.some(s => !/^[A-Z]{3}$/.test(s)))
      throw new Error('Enter ' + (read ? '1' : '2') + '–32 three-letter codes separated by commas.');
    if (!/^(19|20)\d\d$/.test(year)) throw new Error('Choose a year from 1900 through 2099. Coverage varies by source.');
    const value = key => key === 'ratio'
      ? ['/', value('wb gdp current usd'), value('wb population')] : ['value', '$action', key + ' ' + year];
    const key = metric.value, min = byId('direction').value === 'min';
    if (read) return { title: fields.get(key) + ' in ' + year, readings: actions.map(s => [s, key + ' ' + year]) };
    const floor = byId('limit-value').value.trim(), op = byId('operator').value;
    const threshold = /^[0-9]{1,20}$/.test(floor) ? BigInt(floor).toLocaleString('en-US') : floor;
    const require = condition.value ? [{
      name: fields.get(condition.value) + ' ' + (op === '>=' ? '≥' : '≤') + ' ' + threshold,
      test: [op, value(condition.value), floor]
    }] : [];
    return {
      title: (min ? 'Lower is better' : 'Higher is better') + ' · ' + year, actions,
      states: [{ name: 'Reported ' + year + ' values' }], priors: [{ name: 'Points', probabilities: [1] }],
      require, utility: [{ name: (min ? 'Minus ' : '') + fields.get(key),
        value: min ? ['-', 0, value(key)] : value(key) }]
    };
  }

  let active;
  function cancel() {
    active?.abort();
    active = null;
  }
  function why(next) {
    if (!next.actions.length) return 'Look up ' + next.gaps.map(([s,p]) => s + ' / ' + p).join(', ') + '.';
    const targets = next.requirements.length ? next.requirements : next.actions;
    const goal = next.requirements.length ? 'Check eligibility for ' : 'Compare scores for ';
    if (next.forecast) return goal + targets.join(', ') + '. Look ahead across ' +
      next.forecast.cases + (next.forecast.cases === 1 ? ' remaining scenario.' : ' remaining scenarios.');
    return goal + targets.join(', ') + '.' +
      (next.potentialGain === null ? '' : ' Potential gain up to ' + next.potentialGain + ' points.');
  }
  function forecasts(rows) {
    const box = el('div', 'forecast');
    box.append(el('p', '', 'Predictions under the supplied scenarios only. A settled result can also be a tie, no eligible option or disagreement across priors.'));
    const table = el('table');
    const header = table.insertRow();
    for (const label of ['First source', 'Chance of settling', 'Mean requests']) header.append(el('th','',label));
    for (const r of rows) {
      const line = table.insertRow();
      line.append(el('th','',r.spec),el('td','',r.chance),el('td','',r.expectedRequests));
    }
    box.append(table);
    return box;
  }
  function preview(model, entries) {
    cancel();
    const { answer, possible, candidates } = Online.plan(model, { entries });
    render(model, answer);
    if (!candidates.length) return;
    const section = el('section', 'online-plan');
    const recommendation = el('div');
    section.append(el('span', 'eyebrow', 'Source plan · Offline preview'), recommendation);
    function showPriority(order) {
      const first = order[0];
      recommendation.replaceChildren(el('h3', '', first.label),
        el('p', '', why(first) + (answer.readings ? '' : ' Recheck the decision after each source.')));
      if (first.forecast) recommendation.append(forecasts(order.map(c => ({spec:c.spec,...c.forecast}))));
    }
    showPriority(candidates);
    const endpoints = details('Possible requests · ' + possible.length);
    for (const item of possible) {
      endpoints.append(el('h4', '', item.label),
        el('code', '', item.url), el('p', '', 'Limit ' + (item.maxBytes / 1048576) + ' MiB · ' +
          [...new Set(item.fields.map(([,p]) => p))].join(', ')));
    }
    const registry = possible.some(s => s.spec.includes('@'));
    const disclosure = registry
      ? 'The registry sees the exact package names and versions listed above. Check them before fetching.'
      : 'The data host receives requests for whole public tables. Codes and years are selected locally.';
    section.append(endpoints, el('p', '', disclosure + ' Chat text stays on this device.'));
    const controls = el('div', 'fetch-controls');
    const limit = el('select');
    limit.id = 'request-limit';
    const label = el('label', '', 'Request limit');
    for (let i = 1; i <= Math.min(possible.length, Online.maxRequests); i++) limit.add(new Option(String(i), String(i)));
    limit.value = String(Math.min(3, possible.length));
    if (model.forecast) limit.onchange = () => {
      try { showPriority(Online.plan(model, { entries, budget: Number(limit.value) }).candidates); }
      catch (e) { error(e); }
    };
    label.append(limit);
    const fetchButton = button('Fetch evidence', 'run-example', () => run(), 'globe');
    fetchButton.id = 'fetch-evidence';
    controls.append(label, fetchButton);
    const load = details('Replay saved data offline');
    const archiveInput = el('input');
    archiveInput.type = 'file';
    archiveInput.accept = '.json';
    archiveInput.setAttribute('aria-label','Evidence archive');
    archiveInput.onchange = () => {
      const file = archiveInput.files[0];
      if (file) run(file);
    };
    load.append(el('p', '', 'Recheck response bytes and recalculate for this model. Use archives you trust.'), archiveInput);
    section.append(controls, load);
    const previous = details('Current decision without new data');
    previous.append(...report.childNodes);
    report.append(section, previous);

    async function run(file) {
      cancel();
      const controller = active = new AbortController();
      const signal = controller.signal;
      const progress = el('p');
      progress.setAttribute('role', 'status');
      const stop = button('Cancel', 'outlined', () => { cancel(); preview(model, entries); });
      report.replaceChildren(el('h3', '', file ? 'Replaying evidence' : 'Checking sources'), progress, stop);
      stop.focus();
      try {
        if (file && file.size > 48 * 1024 * 1024) throw new Error('Archive too large.');
        const archive = file ? Sources.parseJSON(await file.text()) : undefined;
        signal.throwIfAborted();
        const result = await Online.seek(model, { entries, signal, archive, online: !file, budget: Number(limit.value),
          progress: step => { progress.textContent = step.number + ' · ' + step.label + ' · ' + why(step); }
        });
        if (signal.aborted) return;
        render(model, result.answer, result.audit);
        if (result.archive.snapshots.length) {
          const download = button('Download source archive', 'plain', () => {
            const link = el('a');
            link.href = URL.createObjectURL(new Blob([JSON.stringify(result.archive)], { type: 'application/json' }));
            link.download = 'evidence.json';
            link.click();
            setTimeout(() => URL.revokeObjectURL(link.href), 1000);
          });
          report.append(download);
        }
        report.focus();
      } catch (e) {
        if (!signal.aborted) error(e);
      } finally {
        if (active === controller) active = null;
      }
    }
  }

  function result(audit) {
    const count = audit.steps.length;
    report.append(el('h4', '', (audit.replay ? 'Offline replay' : 'Online research') + ' · ' +
      count + ' of ' + audit.budget + (audit.budget === 1 ? ' source · ' : ' sources · ') + audit.stop));
    if (audit.discardedForecast) report.append(el('p', 'error', 'A source failed or returned an unanticipated observation. The forecast was discarded. Any further requests use the ordinary priority rules.'));
    if (audit.next) report.append(el('p', '', 'Next source · ' + audit.next.label));
    const records = [];
    for (const step of audit.steps) {
      const { spec, digest, retrieved } = step;
      const group = details(step.label + ' · ' + (step.error ? 'failed' : step.claims.length + (step.claims.length === 1 ? ' reading' : ' readings')));
      group.append(el('p', '', why(step)), el('p', '', step.before + ' → ' + step.after), el('code', '', step.url));
      if (step.alternatives) group.append(forecasts(step.alternatives));
      if (step.error) {
        group.open = true;
        group.append(el('p', 'error', step.error));
      } else {
        group.append(el('code', '', 'Retrieved ' + retrieved + '\nSHA-256 ' + digest));
        for (const { atom, locator } of step.claims) {
          records.push({ spec, digest, retrieved, atom, locator });
          group.append(el('p', '', atom.s + ' · ' + atom.p + ' = ' + atom.o),
            el('code', '', locator || 'Whole document'));
        }
        for (const pair of step.missing) group.append(el('p', '', 'Missing · ' + pair.join(' / ')));
      }
      report.append(group);
    }
    if (!records.length) return;
    const review = details('Review and save to chat · ' + records.length);
    review.append(el('p', '', 'Select historical observations to remember. These local notes retain citations. Replaying chat does not recheck the source.'));
    const selectors = records.map(r => {
      const label = el('label', 'record');
      const box = el('input');
      box.type = 'checkbox';
      label.append(box, r.atom.s + ' · ' + r.atom.p + ' = ' + r.atom.o);
      review.append(label);
      return box;
    });
    const message = el('p', 'error');
    const apply = button('Save selected', 'outlined', () => {
      try {
        rememberEvidence(records.filter((_, i) => selectors[i].checked));
        lab.close();
      } catch (e) { message.textContent = e.message; }
    });
    const all = button('Select all', 'plain', () => {
      for (const s of selectors) s.checked = true;
      update();
    });
    function update() {
      const n = selectors.filter(s => s.checked).length;
      apply.disabled = !n || n > 250;
      apply.textContent = 'Save selected · ' + n;
      message.textContent = n > 250 ? 'Select up to 250 observations.' : '';
    }
    review.onchange = update;
    update();
    review.append(apply, all, message);
    report.append(review);
  }
  return { model, reset, preview, result, cancel };
}
