const { test } = require('node:test');
const assert = require('node:assert/strict');
const { join } = require('node:path');
const { evaluate, profile, parse } = require('../decision');
const { run } = require('../tools/decide');
const commute = require('../examples/commute');
const restore = require('../session');

function comparison() {
  return {
    title: 'Comparison', actions: ['One', 'Two'],
    states: [{name: 'Only'}], priors: [{name: 'Given', probabilities: [1]}],
    facts: [['One', 'benefit', '1/3'], ['Two', 'benefit', '0.33333333333333333']],
    utility: [{name: 'Score', value: ['value', '$action', 'benefit']}]
  };
}

test('the same model reads a profile or replayed chat without retaining assumptions', () => {
  const m = parse(commute);
  const entries = profile('My budget is 6. I like cycling.');
  const run = () => evaluate(m, {entries});
  const before = JSON.stringify({m, entries});
  const result = run();
  assert.equal(JSON.stringify({m, entries}), before);
  assert.deepEqual(result.winners, ['Bike']);
  assert.deepEqual(result.results.map(r => r.expected), [['-134/5'], ['-30'], null]);
  assert.equal(result.priors[0].evpi, '38/5');
  const [signal] = result.priors[0].signals;
  assert.equal(signal.gain, '5');
  assert.equal(signal.net, '4');
  assert.deepEqual(signal.policy.map(c => c.winners), [['Bike'], ['Train']]);
  assert.deepEqual(signal.policy.map(c => c.posterior), [['27/31','4/31'], ['3/19','16/19']]);
  assert.equal(result.sensitivity[2].lower, '7/15');
  assert.equal(result.sensitivity[0].upper, '5/3');
  assert.deepEqual(result.sensitivity[0].bounds.upper, {action:'Train', prior:'Forecast'});
  assert.equal(evaluate(m).status, 'incomplete');
  const events = [{text:'My budget is 6. I do not like cycling.'}];
  const {chat} = restore(JSON.stringify({events,draft:''}));
  assert.deepEqual(evaluate(m,chat).winners, ['Train']);
  chat.respond('I like cycling.');
  assert.equal(evaluate(m,chat).status, 'incomplete');
  chat.forget(chat.entries[1]);
  assert.deepEqual(evaluate(m,chat).winners, ['Bike']);
  assert.throws(() => profile('Suppose I like cycling.'));
  assert.throws(() => profile('I like cycling. Do I like cycling?'));
});

test('exact comparison, ties and the sensitivity boundary', () => {
  const m = comparison();
  assert.deepEqual(evaluate(m).winners, ['One']);
  m.facts[1][2] = '2/6';
  assert.equal(evaluate(m).status, 'tie');
  const c = parse(commute), context = {entries: profile('My budget is 6. I like cycling.')};
  const bonus = c.utility[2].value;
  c.utility[2].value = ['*', '7/15', bonus];
  assert.equal(evaluate(c,context).status, 'tie');
  c.utility[2].value[1] = '0.46666666666666666';
  assert.deepEqual(evaluate(c,context).winners, ['Train']);
});

test('signals with impossible outcomes and zero-probability states under one prior', () => {
  const m = parse(commute);
  m.priors = [{name:'Dry only',probabilities:[1,0]}, {name:'Wet only',probabilities:[0,1]}];
  m.signals = [{name:'Perfect', outcomes:['Sun','Rain','Never'], likelihoods:[[1,0,0],[0,1,0]]}];
  const r = evaluate(m,{entries:profile('My budget is 6. I like cycling.')});
  assert.equal(r.status,'sensitive');
  assert.deepEqual(r.priors.map(p=>p.signals[0].policy.map(c=>c.outcome)), [['Sun'],['Rain']]);
  assert.deepEqual(r.priors.map(p=>p.signals[0].gain),['0','0']);
});

test('numeric lookup treats malformed, contradicted or competing observations as unresolved', () => {
  const m = comparison();
  for (const extra of [['1'], ['1/0'], ['NaN'], ['2/6',true], ['1/3',true]]) {
    const r = evaluate({...m, facts:[...m.facts, ['One','benefit',...extra]]});
    assert.equal(r.status, 'incomplete');
    assert.deepEqual(r.winners, []);
    assert.equal(r.priors[0].evpi, null);
    assert.ok(r.results[0].states[0].terms[0].inputs[0].roots.length >= 2);
  }
  m.facts.push(['One','benefit','2/6']);
  assert.deepEqual(evaluate(m).winners, ['One']);
});

test('a categorical attribute requires unique positive evidence, a relation can be many-valued', () => {
  const m = comparison();
  m.facts.push(['One','class','red'], ['Two','class','red'], ['One','class','blue']);
  m.require = [{name:'Red',test:['attribute','$action','class','red']}];
  assert.equal(evaluate(m).status, 'incomplete');
  m.require[0].test[0] = 'holds';
  assert.equal(evaluate(m).status, 'recommend');
  m.facts.push(['One','class','red',true]);
  assert.equal(evaluate(m).status, 'incomplete');
});

test('bounded readings cannot override a dispute or affect a rule, and a conditional option cannot win', () => {
  const m = comparison();
  m.bounds = [{predicate:'change', min:-1, max:1}];
  m.require = [{name:'Positive',test:['>', ['value','$action','change'], 0]}];
  m.facts.push(['Two','change','1']);
  assert.equal(evaluate(m).results[0].status, 'conditional');
  assert.equal(evaluate(m).status, 'incomplete');
  m.facts[1][2] = '1';
  assert.deepEqual(evaluate(m).winners,['Two']);
  for (const claims of [[['One','change','2']], [['One','change','1'],['One','change','0']]]) {
    assert.equal(evaluate({...m,facts:[...m.facts,...claims]}).status,'incomplete');
  }
  const rules = [{if:[['?x','change','0']],then:['?x','moves','',true]}];
  assert.throws(() => evaluate({...m,rules}),/rules/);
  m.utility[0].value = ['/', 1, ['value','$action','change']];
  assert.throws(() => evaluate(m), /zero/);
});

test('no precision loss, silent schema typos, unsafe variables or unchecked expression branches', () => {
  assert.throws(() => parse('{"a":1,"\\u0061":2}'), /Duplicate/);
  assert.throws(() => parse('{"x":1.00000000000000001}'), /Quote/);
  assert.throws(() => parse('{"x":9007199254740992}'), /Quote/);
  const m = comparison();
  for (const patch of [
    {priors:[{name:'P',probabilities:['0.9999999999999999999']}]},
    {prior:[]}, {actions:['Foo','FOO']}, {signals:[{name:'S', outcomes:['A'], likelihoods:[[-1]]}]},
    {facts:[['?x','p','A']]}, {rules:[{if:[['?x','p','a']],then:['?y','p','a']}]},
    {require:[{name:'a',test:['=',1]}]},
    {utility:[{name:'v',value:['if',['=',1,1],2,['inject','text']]}]},
    {bounds:[{predicate:'x',min:2,max:1}]}
  ]) assert.throws(() => evaluate({...m,...patch}), SyntaxError);
});

test('verified evidence is traceable through joins and its removal reopens a decision', () => {
  const path = file => join(__dirname, '..', file);
  const data = name => ['--evidence', path('data/'+name+'.snapshot'), path('data/'+name+'.json')];
  const model = path('examples/localization.json');
  assert.match(run([model]), /INCOMPLETE/);
  const report = JSON.parse(run([model, '--json', '--historical', ...data('cldr-47')]));
  assert.equal(report.status, 'sensitive');
  assert.deepEqual(report.results.map(r => r.expected), [['75','51'],['46','80']]);
  const [id] = report.results[0].states[0].terms[0].inputs[1].roots;
  const leaf = report.proofs[report.proofs[id].parents[1]];
  assert.equal(leaf.locator, '/supplemental/territoryInfo/CA/languagePopulation/en/_populationPercent');
  assert.equal(leaf.digest,report.evidence.sources[0].digest);
  assert.equal(leaf.historical,true);
  assert.throws(() => run([model,'--historical',...data('ky@1.7.5'),...data('ky@1.7.5')]), /one reviewed/);
  const pkg = path('examples/packages.json');
  const args = [pkg,'--historical',...data('ky@1.7.5')];
  assert.match(run(args), /INCOMPLETE/);
  assert.match(run([...args,...data('node-fetch@3.3.2')]),/RECOMMEND +ky@1.7.5/);
});
