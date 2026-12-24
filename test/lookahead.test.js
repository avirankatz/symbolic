const test = require('node:test');
const assert = require('node:assert/strict');
const { createHash } = require('node:crypto');
const Online = require('../online');
const Sources = require('../sources');
const Decision = require('../decision');
const sample = Decision.parse(require('../examples/forecast'));
const names = ['aa@1.0.0','bb@1.0.0','cc@1.0.0'];
const files = 'file count';
const archive = (...snapshots) => ({ format:'symbolic-evidence-1', snapshots });
function snapshot(spec, count) {
  const [name,version] = spec.split('@');
  const body = JSON.stringify({name,version,dist:{fileCount: count,unpackedSize: 500}});
  return {source:Sources.endpoint(spec),retrieved:new Date().toISOString(),body,
    digest:createHash('sha256').update(body).digest('hex')};
}

test('one-step selection reverses greedy order, a longer horizon accounts for early stops', async () => {
  const [a,b] = sample.decision.actions;
  assert.equal(Online.plan(sample.decision).candidates[0].spec,a);
  const one = Online.plan(sample,{budget:1});
  assert.deepEqual(one.candidates.map(c=>[c.spec,c.forecast.chance]),[[b,'3/4'],[a,'0']]);
  assert.equal(one.answer.status,'incomplete');
  assert.deepEqual(one.answer,Decision.evaluate(sample.decision));
  const both = Online.plan(sample,{budget:2});
  assert.deepEqual(both.candidates.map(c=>[c.spec,c.forecast.chance,c.forecast.expectedRequests]),
    [[b,'1','5/4'],[a,'1','2']]);
  const result = await Online.seek(sample,{archive:archive(snapshot(b,90)),budget:1});
  assert.deepEqual(result.answer.winners,[a]);
  assert.deepEqual(result.audit.steps.map(x=>x.spec),[b]);
  assert.equal(result.audit.discardedForecast,false);
  assert.deepEqual(result.answer.proofs.filter(p=>p.digest).map(p=>p.atom.s),[b]);
  assert.ok(!result.answer.proofs.some(p=>p.kind==='assumption'));
});

test('a surviving correlated case cannot fill in an unobserved score',async () => {
  const [a,b] = sample.decision.actions;
  const observed = archive(snapshot(b,10),snapshot(a,40));
  const limited = await Online.seek(sample,{archive:observed,budget:1});
  assert.equal(limited.answer.status,'incomplete');
  assert.equal(limited.audit.stop,'budget reached');
  assert.ok(!limited.answer.proofs.some(p=>p.atom?.s===a && p.atom.p===files));
  const full = await Online.seek(sample,{archive:observed,budget:2});
  assert.equal(full.audit.steps[1].forecast.cases,1);
  assert.deepEqual(full.answer.winners,[b]);
  assert.equal(full.audit.discardedForecast,false);
});

test('surprises and failed reads discard the scenario distribution without authorizing a new source',async () => {
  const [a,b] = sample.decision.actions;
  for (const data of [archive(snapshot(b,17),snapshot(a,63)),archive(snapshot(a,63))]) {
    const result = await Online.seek(sample,{archive:data,budget:2});
    assert.equal(result.audit.discardedForecast,true);
    assert.deepEqual(result.audit.steps.map(s=>s.spec),[b,a]);
    assert.equal(result.audit.steps[1].forecast,undefined);
    assert.equal(result.answer.status,data.snapshots.length===2?'recommend':'incomplete');
    assert.ok(!result.answer.proofs.some(p=>p.kind==='assumption'));
  }
});

test('forecasts need exact positive probabilities and exhaustive named slots from the static plan', () => {
  const {fields,cases} = sample.forecast;
  for (const change of [
    {fields:fields.slice(1)}, {fields:[fields[0],fields[0]]}, {fields:[fields[0],['other@1.2.3',files]]},
    {cases:cases.slice(1)}, {cases:[{probability:1,values:[1]}]},
    {cases:[{probability:0,values:[1,1]},{probability:1,values:[2,3]}]},
    {cases:[{probability:1,values:[1,'teach me']}]}, {cases:[{probability:1,values:[1,'3.5']}]},
    {cases:Array(17).fill(cases[0])},
    {allow:'https://unknown.example/'}
  ]) assert.throws(()=>Online.plan({...sample,forecast:{...sample.forecast,...change}}), /forecast/);
  assert.throws(()=>Online.plan({...sample,extra:true}),/envelope/);
});

function problem(cases) {
  return {
    decision:{ title:'Small finite cost table', actions:names, states:[{name:'Given'}],
      priors:[{name:'Score',probabilities:[1]}],
      facts:names.map((s,i)=>[s,'base',String(i)]),
      utility:[{name:'Cost', value:['-',0,['+',['value','$action','base'],['value','$action',files]]]}],
      bounds:[{predicate:files,min:1,max:5}] },
    forecast:{ fields:names.map(s=>[s,files]), cases:cases.map(values=>({probability:'1/'+cases.length,values})) }
  };
}

// Independent oracle. Try every integer completion of the unseen slots,
// including values absent from the forecast. Then enumerate the choices of
// next source separately for each observed outcome. Count equal-weight rows
// rather than using the planner's fractions, intervals or source ranking.
const domain = [1,2,3,4,5];
const all = domain.flatMap(a=>domain.flatMap(b=>domain.map(c=>[a,b,c])));
function certified(seen) {
  if (seen.size===3) return true; // All numeric values known, including ties.
  let winners;
  for (const values of all) {
    if ([...seen].some(([i,x])=>values[i]!==x)) continue;
    const costs = values.map((v,i)=>v+i);
    const cheapest = Math.min(...costs);
    const set = costs.map(cost => Number(cost === cheapest)).join('');
    if (winners !== undefined && set !== winners) return false;
    winners = set;
  }
  return true;
}
function enumerate(rows, left, seen = new Map()) {
  return names.flatMap((name,i)=>{
    if (seen.has(i)) return [];
    let hits = 0, calls = rows.length;
    for (const value of domain) {
      const branch = rows.filter(values=>values[i]===value);
      if (!branch.length) continue;
      const obs = new Map(seen).set(i,value);
      if (certified(obs)) hits += branch.length;
      else if (left>1) {
        const [best] = enumerate(branch,left-1,obs);
        hits += best.hits;
        calls += best.calls;
      }
    }
    return [{name,hits,calls}];
  }).sort((a,b)=>b.hits-a.hits || a.calls-b.calls);
}
function checkFraction(label, n, d) {
  const [x,y=1] = label.split('/').map(Number);
  assert.equal(x*d,n*y);
}

test('all initial source values and costs match exhaustive contingent policies across three horizons', () => {
  // Fixed, reproducible subsets of a 5 × 5 × 5 grid, including ties and
  // multiple joint outcomes indistinguishable after the first request.
  for (let i=0; i<24; i++) {
    const cases = Array.from({length:8},(_,j)=>all[(29*i + 31*j + j*j)%all.length]);
    for (const budget of [1,2,3]) {
      const candidates = Online.plan(problem(cases),{budget}).candidates;
      const expected = enumerate(cases,budget);
      assert.equal(candidates.length,3);
      for (const {spec,forecast} of candidates) {
        const other = expected.find(item=>item.name===spec);
        checkFraction(forecast.chance,other.hits,cases.length);
        checkFraction(forecast.expectedRequests,other.calls,cases.length);
      }
      checkFraction(candidates[0].forecast.chance,expected[0].hits,cases.length);
      checkFraction(candidates[0].forecast.expectedRequests,expected[0].calls,cases.length);
    }
  }
});

test('a fixed tie needs no irrelevant request, but a possible third winner prevents the certificate',async () => {
  const model = problem([[2,1,5]]).decision;
  const records = archive(snapshot(names[0],2),snapshot(names[1],1),snapshot(names[2],5));
  const settled = await Online.seek(model,{archive:records});
  assert.equal(settled.answer.status,'tie');
  assert.equal(settled.answer.bounded,true);
  assert.deepEqual(settled.answer.winners,names.slice(0,2));
  assert.equal(settled.audit.steps.length,2);
  model.facts[2][2] = '1';
  const open = await Online.seek(model,{archive:records,budget:2});
  assert.equal(open.answer.status,'incomplete');
  assert.equal(open.audit.next.spec,names[2]);
  const three = await Online.seek(model,{archive:archive(...records.snapshots.slice(0,2),snapshot(names[2],1))});
  assert.equal(three.answer.status,'tie');
  assert.deepEqual(three.answer.winners,names);
});

test('the optimal first request can reverse as the budget grows', () => {
  const model = problem([[5,2,3],[1,3,5],[2,5,4],[4,2,5],[5,5,3],[2,3,3],[4,1,5],[5,5,4]]);
  const order = budget => Online.plan(model,{budget}).candidates.map(c=>[c.spec,c.forecast.chance]);
  assert.deepEqual(order(1),[[names[0],'1/8'],[names[1],'0'],[names[2],'0']]);
  assert.deepEqual(order(2),[[names[1],'5/8'],[names[0],'1/2'],[names[2],'3/8']]);
});
