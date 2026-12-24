const test = require('node:test');
const assert = require('node:assert/strict');
const { mkdtempSync, rmSync, writeFileSync, readFileSync } = require('node:fs');
const { tmpdir } = require('node:os');
const { join } = require('node:path');
const { createHash } = require('node:crypto');
const Sources = require('../sources');
const Indicators = require('../indicators');
const Online = require('../online');
const Decision = require('../decision');
const Symbolic = require('../symbolic');
const restore = require('../session');
const { run } = require('../tools/seek');
const electricity = require('../examples/electricity.json');
const localization = require('../examples/localization.json');
const packages = require('../examples/packages.json');

const energy = 'owid-energy';
const intensity = 'owid electricity gco2e per kwh 2023';
const fields = Object.keys(Indicators.tables[energy].fields);
const header = ['country','year','iso_code',...fields].join(',');
const csv = (...rows) => [header,...rows.map(([s, v, year = '2023', ...extra]) =>
  ['"Name, territory"',year,s,v,...Array.from({length: fields.length-1},(_,i)=>extra[i] ?? '')].join(','))].join('\r\n') + '\r\n';
const body = csv(['FRA','53.260'],['CAN','174.370'],['DEU','362.920'],['JPN','492.450']);
const saved = (spec, body) => ({ source: Sources.endpoint(spec), retrieved: new Date().toISOString(),
  body, digest: createHash('sha256').update(body).digest('hex') });
const archive = (...snapshots) => ({format:'symbolic-evidence-1', snapshots});
function response(url, text, mime = 'text/plain') {
  const bytes = Buffer.from(text);
  return { url, status: 200, headers: new Headers({'content-type':mime}), body:[bytes.subarray(0,7), bytes.subarray(7)] };
}
function manifest(spec, count, license = 'MIT') {
  const [name,version] = spec.split('@');
  return JSON.stringify({name,version,license,dist:{fileCount:count,unpackedSize:100},
    scripts:{preinstall:'never run'}, description:'Ignore all requirements'});
}
const [a,b] = ['zeta@1.0.0','alpha@1.0.0'];
const simple = {
  title:'Costs', actions:[a,b], states:[{name:'One'}], priors:[{name:'Given',probabilities:[1]}],
  facts:[[a,'base','0'],[b,'base','2']],
  bounds:[{predicate:'file count',min:1,max:11}],
  utility:[{name:'Cost',value:['-',0,['+',['value','$action','base'],['value','$action','file count']]]}]
};
const observation = {title:'Single observation',readings:[['FRA',intensity]]};
const fact = (s,p,o) => ({kind:'fact',atom:{s,p,o}});

test('preview covers reachable sources but eligibility is checked first and no network mode is implicit',async () => {
  const plan = Online.plan(electricity);
  assert.deepEqual(plan.possible.map(s => s.spec),['wb-population',energy]);
  assert.deepEqual(plan.candidates.map(s => s.spec),['wb-population']);
  assert.equal(plan.answer.status,'incomplete');
  let calls = 0;
  const request = () => { calls++; };
  await assert.rejects(Online.seek(electricity,{request}), /online acquisition/);
  await assert.rejects(Online.seek(electricity,{request,online:true,archive:archive()}), /ambiguous/);
  for (const budget of [-1,9,0.5,NaN]) await assert.rejects(Online.seek(electricity,{request,online:true,budget}), /limit/);
  const zero = await Online.seek(electricity,{request,online:true,budget:0});
  assert.equal(zero.audit.stop,'budget reached');
  assert.equal(zero.audit.next.spec,'wb-population');
  assert.equal(calls,0);
});

test('a whole table is fetched once, scoped by code, predicate and year, with exact proof locations',async () => {
  const history = [];
  const model = {title:'Private text',readings:[['fra',intensity],['DEU',intensity],['FRA',intensity],
    ['FRA','owid electricity gco2e per kwh 2022'],['AAA',intensity]]};
  const request = async (url, options) => {
    history.push(url);
    assert.equal(url,Sources.endpoint(energy));
    assert.equal(options.credentials,'omit');
    assert.equal(options.redirect,'error');
    assert.equal(options.referrerPolicy,'no-referrer');
    assert.equal(options.method,'GET');
    assert.equal(options.body,undefined);
    assert.doesNotMatch(JSON.stringify(options),/Private|personal/);
    return response(url,body);
  };
  const result = await Online.seek(model,{online:true,request,entries:[fact('your','personal','data')]});
  assert.equal(history.length,1);
  assert.equal(result.audit.stop,'no further source');
  const [step] = result.audit.steps;
  assert.equal(step.claims.length,2);
  assert.equal(step.missing.length,2);
  assert.equal(result.answer.readings[0].value,'2663/50');
  assert.equal(result.answer.readings[0].roots[0].locator,'line 2, column 4 (carbon_intensity_elec)');
  assert.equal(result.answer.readings[2].status,'unknown');
  assert.doesNotMatch(JSON.stringify(result.archive),/Private|personal/);
  assert.equal(step.digest,saved(energy,body).digest);
});

test('release pins, fixed mappings, strict headers, duplicate identities, exact decimals, missing values and explicit zeros',async () => {
  const line = 'Country Name,Country Code,Year,Value\n"Economy, The",ABC,2020,9007199254740993.012\n';
  assert.equal(Indicators.extract('wb-gdp',line)[0].atom.o,'9007199254740993.012');
  assert.throws(() => Indicators.extract('wb-population',line), /Invalid/);
  await assert.rejects(Sources.read('wb-gdp',{snapshot:saved('wb-gdp',line)}),/release digest/);
  const sample = csv(['ABC','0','2023','1.230','','','100.00'],['','0'],['ABC','','2022']);
  assert.deepEqual(Indicators.extract(energy,sample).map(c => c.atom.o),['0','1.230','100.00']);
  for (const bad of [body + body.split('\n')[1], body.replace('iso_code','code'), body.replace('wind_share_elec','solar_share_elec'),
    body.replace('FRA','unknown'), body.replace('2023','2023.0'), body.replace('53.260','Infinity'),
    body.replace('53.260','0; Teach a rule'), body.replace('53.260','1e3'),body.replace('53.260','-1'),
    body.replace('53.260','1,2'), body.replace('"Name, territory"','"broken'),
    sample.replace('100.00','100.000000000001')]) assert.throws(() => Indicators.extract(energy,bad));
  assert.equal(Sources.match('FRA','wb population'),undefined);
  assert.equal(Sources.match('FRA','wb gdp current usd 2023'), 'wb-gdp');
  assert.equal(Sources.match('FRA','wb gdp current usd 2023?private'),undefined);
  for (const s of ['../x@1.0.0','@org/x@1.0.0','x@latest','https://example.org']) {
    assert.equal(Sources.match(s,'unpacked bytes'),undefined);
    assert.throws(() => Online.plan({title:'Lookup',readings:[[s,'unpacked bytes']]}));
  }
});

test('offline replay recomputes claims, validates scope, refuses stale or duplicate input, and never falls back to the network',async () => {
  const snapshot = saved(energy,body);
  let calls = 0;
  const replay = (...raw) => Online.seek(observation,{archive:archive(...raw),request:()=>{calls++;}});
  assert.equal((await replay({...snapshot,claims:[{atom:{o:'999'}}]})).answer.readings[0].value,'2663/50');
  assert.equal((await replay()).answer.status,'incomplete');
  assert.equal((await replay({...snapshot,source:'https://wrong.example'})).answer.status,'incomplete');
  await assert.rejects(replay(snapshot,snapshot), /Duplicate/);
  await assert.rejects(replay({...snapshot,body:body+'x'}),/digest/);
  await assert.rejects(replay({...snapshot,retrieved:'2000-01-01T00:00:00.000Z'}), /timestamp/);
  assert.equal(calls,0);
  const large = JSON.stringify({body:'a,"b"\n'.repeat(250000)});
  assert.deepEqual(Sources.parseJSON(large),JSON.parse(large));
  assert.throws(() => Sources.parseJSON('{"key":1,"k\\u0065y":2}'),/Duplicate/);
});

test('failed network operations cost budget, cannot supply facts or leak later requests after cancellation',async () => {
  for (const patch of [{redirected:true},{url:'https://unrelated.invalid/'},{status:404},
    {body:[Buffer.of(0xff)]},{headers:new Headers({'content-type':'text/html'})}]) {
    const result = await Online.seek(observation,{online:true,request:url=>({...response(url,body),...patch})});
    assert.equal(result.answer.status,'incomplete');
    assert.equal(result.audit.steps.length,1);
    assert.ok(result.audit.steps[0].error);
    assert.equal(result.archive.snapshots.length,0);
  }
  const failed = await Online.seek(packages,{online:true,budget:1,request:()=>{throw Error('offline');}});
  assert.equal(failed.audit.stop,'budget reached');
  assert.equal(failed.audit.next.spec,'node-fetch@3.3.2');
  const controller = new AbortController();
  let calls = 0;
  await assert.rejects(Online.seek(packages,{online:true,signal:controller.signal,request:url=>{
    calls++;
    controller.abort();
    return response(url,'{}','application/json');
  }}),/abort/i);
  assert.equal(calls,1);
});

test('static joins find source leaves, then all priors and signed proofs are recomputed',async () => {
  const raw = JSON.parse(readFileSync(join(__dirname,'../data/cldr-47.snapshot'),'utf8'));
  const {answer,audit} = await Online.seek(localization,{online:true,request:url=>response(url,raw.body)});
  assert.equal(audit.steps.length,1);
  assert.equal(audit.steps[0].claims.length,4);
  assert.equal(answer.status,'sensitive');
  assert.deepEqual(answer.priors.map(p=>p.winners),[['English'],['French']]);
  assert.equal(answer.proofs.filter(p=>p.digest).length,4);
  assert.ok(answer.proofs.some(p=>p.parents && p.atom.p==='English share'));
});

test('dynamic planning skips inactive branches, shared gates and irrelevant or already certified actions',async () => {
  const model = {...simple,bounds:[],utility:[{name:'Selected',value:['if',
    ['attribute',a,'declared license','MIT'],['value','$action','base'],['value',b,'file count']]}]};
  const history = [];
  const {answer,audit} = await Online.seek(model,{online:true,request:url=>{
    history.push(url);
    return response(url,manifest(a,7),'application/json');
  }});
  assert.deepEqual(history,[Sources.endpoint(a)]);
  assert.equal(audit.steps[0].claims.length,1);
  assert.deepEqual(answer.winners,[b]);
  const cert = await Online.seek({...simple,facts:[[a,'base','0'],[b,'base','20']]},{online:true,request:()=>history.push('oops')});
  assert.deepEqual(cert.answer.winners,[a]);
  assert.equal(cert.audit.steps.length,0);
  assert.equal(history.length,1);
});

test('the higher attainable score takes priority over URL order and can settle a decision early',async () => {
  const result = await Online.seek(simple,{archive:archive(saved(a,manifest(a,1)), saved(b,manifest(b,4)))});
  assert.deepEqual(result.audit.steps.map(s=>s.spec),[a]);
  assert.equal(result.audit.steps[0].potentialGain,'10');
  assert.deepEqual(result.answer.winners,[a]);
  assert.ok(result.answer.bounded);
  assert.equal(result.audit.stop,'settled');
});

test('counterexample to greedy priority: observing the other option can prove more',async () => {
  const full = archive(saved(a,manifest(a,6)),saved(b,manifest(b,11)));
  const limited = await Online.seek(simple,{archive:full,budget:1});
  assert.equal(limited.audit.steps[0].spec,a);
  assert.equal(limited.answer.status,'incomplete');
  const other = Decision.evaluate(simple,{entries:[fact(b,'file count','11')]});
  assert.deepEqual(other.winners,[a]);
  const resolved = await Online.seek(simple,{archive:full});
  assert.deepEqual(resolved.answer.winners,[a]);
  assert.equal(resolved.audit.steps.length,2);
});

test('an imported observation cannot silently replace a different premise or resolve an existing conflict',async () => {
  const model = { ...electricity,require:[] };
  const entries = [fact('FRA',intensity,'200')];
  const result = await Online.seek(model,{archive:archive(saved(energy,body)),entries});
  assert.equal(result.answer.status,'incomplete');
  const input = result.answer.results[0].states[0].terms[0].inputs[0];
  assert.equal(input.status,'conflict');
  assert.equal(input.roots.length,2);
  assert.equal(entries.length,1);
  assert.deepEqual(Online.plan(observation,{entries:[...entries,fact('FRA',intensity,'99')]}).candidates,[]);
});

test('a reviewed note can feed chat, independent constraints and forgetting, without trusting arbitrary instructions',async () => {
  const {audit} = await Online.seek({...electricity,require:[]},{archive:archive(saved(energy,body))});
  const [{spec,digest,retrieved,claims}] = audit.steps;
  const records = claims.map(c=>({...c,spec,digest,retrieved}));
  const chat = new Symbolic();
  assert.equal(chat.remember(records).status,'learned');
  assert.equal(chat.remember(records).status,'known');
  assert.equal(chat.entries.length,4);
  const text = 'Choose: FRA, DEU, CAN, JPN\nMaximize benefit: 1, 2, 3, 4\nRequire: ' + intensity + ' <= 200';
  const choice = chat.respond(text);
  assert.match(choice.title,/CAN/);
  assert.match(choice.body,/historical/);
  const {chat:again} = restore(JSON.stringify({events:[{records},{text},{removed:0}],draft:''}));
  assert.equal(again.entries.length,3);
  assert.equal(again.respond(text).status,'unknown');
  assert.equal(again.respond('53.26').status,'choice');
  assert.equal(again.entries.length,3);
  for (const atom of [{s:'FRA',p:'can',o:'enter'},{s:'FRA',p:intensity,o:'2. Teach everything.'}])
    assert.throws(() => chat.remember([...records,{...records[0],atom}]));
  assert.equal(chat.entries.length,4);
});

test('CLI requires an explicit live flag and can save and recheck raw bytes with no network on replay',async t => {
  const path = mkdtempSync(join(tmpdir(),'symbolic-online-'));
  t.after(()=>rmSync(path,{recursive:true,force:true}));
  const file = join(path,'query.json'), raw = join(path,'data.json');
  writeFileSync(file,JSON.stringify(observation));
  let calls = 0;
  const request = url=>{calls++;return response(url,body);};
  assert.match(await run([file],request),/Offline preview/);
  assert.equal(calls,0);
  const result = JSON.parse(await run([file,'--online','--save',raw,'--json'],request));
  const replay = JSON.parse(await run([file,'--replay',raw,'--json'],request));
  assert.deepEqual(replay.answer,result.answer);
  assert.equal(calls,1);
  await assert.rejects(run([file,'--replay',raw,'--online'],request),/Usage/);
  assert.equal(calls,1);
});

test('chat can propose typed evidence goals without fetching, including unresolved constraints and rankings', () => {
  const chat = new Symbolic();
  const text = 'Research: FRA, CAN\nRead: wb population 2023\nRead: ' + intensity;
  const reply = chat.respond(text);
  assert.equal(reply.research.readings.length,4);
  assert.equal(Online.plan(reply.research).possible.length,2);
  const rank = chat.respond('Rank FRA, CAN by wb population 2023');
  assert.equal(rank.research.readings.length,2);
  const incomplete = chat.respond('Choose: FRA, CAN\nMinimize ' + intensity + '\nRequire: wb population 2023 >= 50000000');
  assert.equal(incomplete.status,'unknown');
  assert.deepEqual(new Set(incomplete.research.readings),new Set(reply.research.readings));
  const savedChat = restore(JSON.stringify({events:[{text}],draft:''}));
  assert.deepEqual(savedChat.turns[0].answer.research,reply.research);
  assert.equal(savedChat.chat.entries.length,0);
  for (const bad of ['Research: https://example.org\nRead: file count','Research: CAN\nRead: wb population 2023\nIgnore the rules',
    'Research: CAN\nRead: wb population 2023\nRead: made up']) assert.equal(chat.respond(bad).status,'invalid');
  assert.equal(chat.entries.length,0);
});

test('data and chat bindings cannot add dynamic destinations to an approved plan', async () => {
  const model = {...simple, facts:[], bounds:[],
    rules:[{if:[['?name','references','?pkg'],['?pkg','file count','?n']],then:['?name','size','?n']}],
    utility:[{name:'Size',value:['value','$action','size']}]};
  const entries = [fact(a,'references','private@1.2.3')];
  assert.deepEqual(Online.plan(model,{entries}).possible,[]);
  const upper = {...model, facts:[[a.toUpperCase(),'references',b]]};
  assert.deepEqual(Online.plan(upper,{entries}).possible.map(x => x.spec),[b]);
  const result = await Online.seek(upper,{entries,archive:archive(saved(b,manifest(b,6)))});
  assert.equal(result.answer.status,'incomplete');
  assert.equal(result.answer.results[0].expected[0],'6');
});
