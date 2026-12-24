// Controlled masking study. Fix subjects and weights before fetching.
// No dependency installation or package execution. Names are identifiers
// for a numerical test, not assertions that the software is substitutable.
const assert = require('node:assert/strict');
const Sources = require('../sources');
const Online = require('../online');
const Decision = require('../decision');
const subjects = ['chalk@5.3.0', 'commander@12.1.0', 'dotenv@16.4.5', 'is-number@7.0.0',
  'lodash@4.17.21', 'marked@12.0.2', 'minimist@1.2.8', 'ms@2.1.3', 'semver@7.6.3', 'yargs@17.7.2'];
const bytes = 'unpacked bytes', deps = 'declared dependencies';
const bounds = { [bytes]: [1, 5242880], [deps]: [0,100] };
const weights = [256, 2048, 16384];

async function experiment(records) {
  const rows = [];
  for (const hidden of [deps, bytes]) for (const weight of weights) {
    const given = hidden === deps ? bytes : deps;
    const [min,max] = bounds[hidden];
    const counts = { hidden, weight, already: 0, open: 0, chosen: 0, other: 0, either: 0, wrong: 0 };
    for (const [i,a] of records.entries()) for (const b of records.slice(i + 1)) {
      const pair = [a,b];
      const model = {
        title: 'Footprint proxy', actions: pair.map(x => x.spec),
        states: [{name:'Observed'}], priors: [{name:'Given', probabilities:[1]}],
        facts: pair.map(x => [x.spec, given, x[given]]),
        bounds: [{predicate:hidden,min,max}],
        utility: [
          {name:'Size cost',value:['-',0,['value','$action',bytes]]},
          {name:'Direct dependency cost',value:['*',-weight,['value','$action',deps]]}
        ]
      };
      // Independent integer oracle. Out-of-range observations invalidate
      // the experiment's assumptions rather than silently dropping a case.
      for (const x of pair) assert(+x[hidden] >= min && +x[hidden] <= max);
      const cost = x => +x[bytes] + weight * +x[deps];
      const truth = pair.filter(x => cost(x) === Math.min(...pair.map(cost))).map(x => x.spec);
      const plan = Online.plan(model);
      if (plan.answer.status !== 'incomplete') {
        counts.already++;
        assert.deepEqual(plan.answer.winners,truth);
        continue;
      }
      counts.open++;
      const first = plan.candidates[0].spec;
      const other = pair.find(x => x.spec !== first);
      // Only the source selected by the actual planner is projected.
      const archive = { format: 'symbolic-evidence-1', snapshots: pair.map(x => x.snapshot) };
      const { answer, audit } = await Online.seek(model, { archive, budget: 1 });
      assert.equal(audit.steps[0].spec, first);
      const alternate = Decision.evaluate({ ...model, facts: [...model.facts, [other.spec,hidden,other[hidden]]] });
      const settled = result => {
        if (result.status === 'incomplete') return 0;
        if (JSON.stringify(result.winners) !== JSON.stringify(truth)) counts.wrong++;
        return 1;
      };
      const chosen = settled(answer), second = settled(alternate);
      counts.chosen += chosen;
      counts.other += second;
      counts.either += chosen || second;
    }
    rows.push({ ...counts, randomExpected: (counts.chosen + counts.other) / 2 });
  }
  return rows;
}

async function main() {
  if (process.argv[2] !== '--online') throw new Error('Use --online to read ten pinned npm registry manifests.');
  require('node:http').setGlobalProxyFromEnv?.();
  const records = [];
  for (const spec of subjects) {
    const { snapshot,pack } = await Sources.read(spec);
    const read = p => pack.claims.find(c => c.atom.p === p).atom.o;
    records.push({ spec, [bytes]: read(bytes), [deps]: read(deps), digest: pack.digest, retrieved: pack.retrieved, snapshot });
  }
  const rows = await experiment(records);
  console.log(JSON.stringify({ records: records.map(({ snapshot, ...metadata }) => metadata), rows }, null, 2));
  if (rows.some(r => r.wrong)) process.exitCode = 1;
}
if (require.main === module) main().catch(e => { console.error(e); process.exitCode = 1; });
