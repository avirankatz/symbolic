// Named measurements over the current, retractable proof database. CLDR
// readings are projected at query time, never copied to a second memory.
const Readings = (() => {
  const node = typeof module !== 'undefined';
  const { numeric } = node ? require('./decision') : Decision;
  const { number, compare, sub } = node ? require('./model') : DecisionModel;
  const lower = s => s.toLowerCase();
  const metric = s => lower(s).replace(/ language share$/, ' share').replace(/^literacy rate$/, 'literacy');
  const worldField = p => /^(population|literacy|.+ share)$/.test(p);
  const estimate = /^CLDR 47 (population|literacy|.+ language share)(?: estimate)? of (\d+)(?: percent)?$/i;
  function index(db) {
    const slots = new Map(), regions = new Set();
    function put(p, atom, raw) {
      const key = lower(atom.s);
      if (!slots.has(p)) slots.set(p, new Map());
      const subjects = slots.get(p);
      if (!subjects.has(key)) subjects.set(key, new Map());
      subjects.get(key).set(atom, raw);
    }
    for (const {atom,world} of db.facts.values()) {
      put(atom.p, atom, atom.o);
      if (world) regions.add(lower(atom.s));
      const field = atom.p === 'has' && atom.o.match(estimate);
      if (field) put(metric(field[1]), atom, field[2]);
    }
    function lookup(name, field) {
      const readings = slots.get(metric(field));
      const key = lower(name);
      const region = key.replace(/^the /, '');
      const found = readings?.get(key) ?? (regions.has(region) ? readings?.get(region) : undefined);
      if (!found) return {status:'unknown',roots:[]};
      return numeric(db, [...found.keys()], a => found.get(a));
    }
    const names = field => [...(slots.get(metric(field))?.values() ?? [])].map(group => group.keys().next().value.s);
    return {lookup, names, regions};
  }
  function parseNames(line) {
    const names = line.split(/\s*,\s*(?:and\s+)?|\s+and\s+/i).map(s => s.trim());
    if (names.some(x => !x || x.length > 80 || /^[?$]/.test(x)) || names.length !== new Set(names.map(lower)).size)
      throw new SyntaxError('Use distinct names separated by commas.');
    return names;
  }
  function research(pairs) {
    const sources = node ? require('./sources') : Sources;
    const readings = pairs.filter(([s,p]) => sources.match(s,p) && !['version','declared license'].includes(p));
    if (readings.length && readings.length <= 250) return {title:'Measurements from chat',readings};
  }
  function respond(text, chat) {
    // A chat event describes a request. Only the separate preview control
    // can start it, so reloading a conversation never contacts a publisher.
    if (/^research\s*:/i.test(text)) {
      const [head,...lines] = text.split(/\r?\n/).map(x => x.trim()).filter(Boolean);
      const subjects = parseNames(head.replace(/^research\s*:/i,''));
      const fields = lines.map(x => x.match(/^read:\s*(.+)$/i)?.[1].toLowerCase());
      if (!fields.length || fields.some(x => !x) || fields.length * subjects.length > 250)
        throw new SyntaxError('List subjects after “Research:” and add one or more “Read:” lines for up to 250 readings.');
      const pairs = subjects.flatMap(s => fields.map(p => [s,p]));
      const model = research(pairs);
      if (model?.readings.length !== pairs.length) throw new SyntaxError('Use a supported measurement for every subject, e.g. “Research: FRA, DEU” with “Read: wb population 2023” on the next line.');
      return {status:'guide',title:'Ready to check ' + pairs.length + (pairs.length === 1 ? ' reading.' : ' readings.'),
        body:'Review the sources and request limit before fetching. No data has been sent.',
        research:model, roots:[], suggestions:[]};
    }
    const line = text.replace(/[?.]$/, '');
    const single = line.match(/^what(?: is|['’]s) the (population|literacy(?: rate)?|[\p{L} -]+ share) of (.+)$/iu);
    const rank = line.match(/^(?:rank|compare) (.+?) by ([\p{L}][\p{L}\d _-]*?)(?: (ascending|descending))?$/iu);
    const follow = chat.pending?.kind === 'reading' && line.match(/^what about (.+)$/i);
    if (!single && !rank && !follow) return null;
    const field = metric(single?.[1] ?? rank?.[2] ?? chat.pending.field);
    const source = index(chat.db);
    const all = lower(rank?.[1] ?? '') === 'all';
    const names = all ? source.names(field) : parseNames(single?.[2] ?? rank?.[1] ?? follow[1]);
    if (!all && names.length > 20) throw new RangeError('Compare up to 20 names or use “Rank all by …”.');
    const rows = names.map(name => ({name, ...source.lookup(name, field)}));
    const missing = rows.filter(r => !r.value);
    const valid = rows.filter(r => r.value).sort((a,b) =>
      Number(compare(a.value,b.value) > 0n ? 1 : compare(a.value,b.value) < 0n ? -1 : 0) *
      (rank?.[3]?.toLowerCase() === 'ascending' ? 1 : -1));
    const world = worldField(field);
    const suffix = world && field !== 'population' ? '%' : '';
    const show = x => (x.d === 1n ? x.n.toLocaleString('en-US') : x.label) + suffix;
    const summary = [];
    const roots = [];
    for (const r of valid.slice(0,10)) {
      const label = r.name + ' · ' + show(r.value);
      summary.push(label);
      roots.push({kind:'calculation', text:field + ' · ' + label, parents:r.roots});
    }
    if (valid.length === 2 && !missing.length) {
      const delta = sub(valid[0].value,valid[1].value);
      const diff = (delta.n < 0n ? sub(number(0),delta) : delta).label;
      summary.push('Difference in ' + field + ' · ' + diff + (suffix ? ' percentage points' : ''));
    }
    if (valid.length > 10) summary.push('Showing 10 of ' + valid.length + ' recorded values.');
    for (const r of missing.slice(0,10)) {
      summary.push(r.name + ' · ' + r.status);
      roots.push(...r.roots);
    }
    if (missing.length > 10) summary.push('Unresolved readings · ' + missing.length);
    if (roots.some(r => (r.parents ?? [r]).some(n => n.reviewed)))
      summary.push('Includes historical observations saved from research.');
    if (world && source.regions.size) {
      summary.push('Historical CLDR 47 estimates in memory. Missing shares are unknown.');
      if (all) summary.push('Imported territories with this field · ' +
        valid.filter(r => source.regions.has(lower(r.name))).length + ' of ' + source.regions.size + '.');
    }
    const importNeeded = world && !source.regions.size && (!rows.length || missing.length);
    if (importNeeded) summary.push('Send “Learn world facts v1” to add the offline CLDR 47 estimates.');
    const status = missing.some(x => x.status === 'conflict') ? 'conflict'
      : !valid.length || missing.length ? 'unknown' : 'found';
    const title = !valid.length ? 'No settled reading for ' + field + '.'
      : missing.length ? 'Partial comparison · ' + field : (all ? 'Recorded ' : '') + field + (names.length > 1 ? ' · ranked' : '');
    const request = research(missing.filter(r => r.status === 'unknown').map(r => [r.name,field]));
    return {status, title, ...(request && {research:request}), body:summary.join('\n'), roots, pending:{kind:'reading',field},
      suggestions: importNeeded ? ['Learn world facts v1'] : all ? [] : ['Rank all by ' + field]};
  }
  return {index, parseNames, research, respond};
})();
if (typeof module !== 'undefined') module.exports = Readings;
