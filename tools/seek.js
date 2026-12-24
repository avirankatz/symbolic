// No requests without --online. An archive holds source bytes only, so
// replay always recomputes the route, facts and proofs using the new inputs.
const { readFileSync, writeFileSync, statSync } = require('node:fs');
const Decision = require('../decision');
const Sources = require('../sources');
const Online = require('../online');

function summary({ answer, audit, possible, candidates }) {
  const lines = [answer.title];
  if (possible) {
    lines.push('Offline preview. Possible destinations including conditional branches');
    for (const { label, url } of possible) lines.push(label + '  ' + url);
    for (const c of candidates) if (c.forecast) lines.push(c.label + ' · forecast probability of settling ' +
      c.forecast.chance + ' · expected requests ' + c.forecast.expectedRequests);
    lines.push(candidates.length ? 'First choice  ' + candidates[0].label : 'No request needed or supported.');
  } else {
    lines.push((audit.replay ? 'Offline replay' : 'Online research') + ' · ' + audit.steps.length +
      ' of ' + audit.budget + ' sources · ' + audit.stop);
    for (const step of audit.steps) {
      lines.push(step.label + ' · ' + step.before + ' → ' + step.after,
        '  ' + step.url, '  Needed for ' + step.gaps.map(g => g.join(' / ')).join(', '));
      if (step.forecast) lines.push('  Forecast probability of settling ' + step.forecast.chance +
        ' · expected requests ' + step.forecast.expectedRequests);
      if (step.error) lines.push('  Failed · ' + step.error);
      else {
        lines.push('  ' + step.retrieved + ' · SHA-256 ' + step.digest);
        for (const { atom, locator } of step.claims) lines.push('  ' + atom.s + ' / ' + atom.p + ' = ' + atom.o + ' · ' + locator);
        for (const field of step.missing) lines.push('  No observation · ' + field.join(' / '));
      }
    }
    if (audit.discardedForecast) lines.push('Forecast discarded after a failed or unanticipated observation.');
    if (audit.next) lines.push('Next choice  ' + audit.next.label);
  }
  if (answer.readings) {
    for (const r of answer.readings) lines.push(r.s + ' / ' + r.p + ' · ' + (r.value ?? r.status));
    return lines.join('\n');
  }
  lines.push([answer.status.toUpperCase(), ...answer.winners].join('  '));
  for (const r of answer.results) {
    lines.push(r.action + ' · ' + (r.expected?.join(' / ') ?? r.status));
    for (const state of r.states) for (const t of [...state.checks, ...state.terms ?? []]) {
      if (t.value === false) lines.push('  Fails ' + t.name);
      if (r.status === 'excluded') continue;
      for (const i of t.inputs) if (i.value === undefined || i.status === 'bounded')
        lines.push('  ' + i.status + ' · ' + JSON.stringify(i.query));
    }
  }
  return lines.join('\n');
}

async function run([file, ...args], request) {
  const usage = 'Usage: node tools/seek.js MODEL [--online [--save ARCHIVE] | --replay ARCHIVE] [--budget 0..8] [--profile FILE] [--json]';
  if (!file || (file !== '-' && file.startsWith('-'))) throw new Error(usage);
  const flags = new Map();
  while (args.length) {
    const flag = args.shift();
    const toggle = ['--online', '--json'].includes(flag);
    if (flags.has(flag) || (!toggle && (!['--profile','--replay','--save','--budget'].includes(flag) ||
        !args[0] || args[0].startsWith('--')))) throw new Error(usage);
    flags.set(flag, toggle ? true : args.shift());
  }
  const online = flags.has('--online'), replay = flags.get('--replay'), save = flags.get('--save');
  const budget = flags.get('--budget') ?? '3';
  if ((online && replay) || (!online && save) || !/^[0-8]$/.test(budget)) throw new Error(usage);
  const read = path => readFileSync(path, 'utf8');
  const model = Decision.parse(read(file === '-' ? 0 : file));
  const entries = flags.has('--profile') ? Decision.profile(read(flags.get('--profile'))) : [];
  let result;
  if (online || replay) {
    if (online && !request) require('node:http').setGlobalProxyFromEnv?.();
    if (replay && statSync(replay).size > 48 * 1024 * 1024) throw new Error('Archive too large.');
    const archive = replay ? Sources.parseJSON(read(replay)) : undefined;
    result = await Online.seek(model, { online, request, archive, entries, budget: Number(budget) });
    if (save) writeFileSync(save, JSON.stringify(result.archive) + '\n', { flag: 'wx' });
    delete result.archive;
  } else result = Online.plan(model, { entries, budget:Number(budget) });
  return flags.has('--json') ? JSON.stringify(result, null, 2) : summary(result);
}

module.exports = { run };
if (require.main === module) run(process.argv.slice(2)).then(console.log).catch(e => {
  console.error(e.message);
  process.exitCode = 1;
});
