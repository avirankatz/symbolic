const test = require('node:test');
const assert = require('node:assert/strict');
const Symbolic = require('../symbolic');
const Induction = require('../induction');
const lang = require('../language');
const restore = require('../session');
const pilot = Induction.examples[0][1];
const fit = text => Induction.discover('X can enter', lang.parse(text).entries);
const simple = 'Ada is a pilot. Ada can enter. Bea is a pilot. Bea can enter. Cal cannot enter.';

test('a real discriminating test precedes a synthesized one, without committing any observation', () => {
  const s = new Symbolic();
  s.respond('Learn world facts v1');
  const before = s.entries.slice();
  const start = s.respond(pilot);
  assert.equal(start.status,'hypothesis');
  assert.equal(start.pending.models.length,3);
  assert.equal(start.pending.probe.name,'Cy');
  assert.equal(start.pending.probe.score,1);
  assert.deepEqual(start.suggestions,['Test: yes','Test: no']);
  const next = s.respond('Test: no');
  assert.equal(next.pending.models.length,2);
  assert.equal(next.pending.probe.synthetic,true);
  assert.equal(next.pending.probe.score,1);
  const winner = s.respond('Test: no');
  assert.equal(winner.status,'hypothesis');
  assert.match(winner.body,/If X has a badge and X is a pilot then X can enter/);
  assert.deepEqual(s.entries,before);
  assert.equal(s.respond('Can Ada enter?').status,'unknown');
});

test('the other branch and chat restoration keep sandbox state separate from proof memory', () => {
  const {chat} = restore(JSON.stringify({events:[{text:pilot},{text:'Test: no'}],draft:''}));
  assert.equal(chat.entries.length,0);
  assert.match(chat.respond('Test: yes').body,/If X has a badge then X can enter/);
  assert.equal(chat.respond('Test: yes').status,'invalid');
  const result = chat.respond(pilot);
  assert.equal(result.pending.probe.yes,1);
  assert.match(chat.respond('Test: yes').body,/If X is a pilot then X can enter/);
  assert.equal(chat.respond('Cy is a pilot. Can Cy enter?').status,'unknown');
  assert.equal(chat.respond('If X is a pilot then X can enter. Can Cy enter?').status,'proven');
});

test('missing is distinct from false, duplicated labels are not independent evidence', () => {
  assert.equal(fit(simple).status,'unknown');
  assert.equal(fit(simple + ' Cal is not a pilot.').status,'hypothesis');
  assert.equal(fit('Ada is a pilot. Ada can enter. ADA can enter. Cal cannot enter. Cal is not a pilot.').status,'unknown');
  assert.equal(fit(simple + ' Cal is not a pilot. Cal can enter.').status,'conflict');
  assert.equal(fit(simple + ' Cal is not a pilot. Ada is not a pilot.').status,'unknown');
  assert.equal(fit(simple + ' Cal is not a pilot. No pilots can enter.').status,'conflict');
});

test('neither derived labels nor features inferred from labels can support discovery', () => {
  const s = new Symbolic();
  s.respond('Ada is a pilot. Bea is a pilot. All pilots can enter. Cal is not a pilot. Cal cannot enter.');
  assert.equal(s.respond('Discover: X can enter').status,'unknown');
  const reverse = 'Ada can enter. Bea can enter. Cal cannot enter. Cal is not a pilot. If X can enter then X is a pilot.';
  assert.equal(fit(reverse).status,'unknown');
  assert.equal(fit('Ada can enter. Bea can enter. Cal cannot enter.').status,'unknown');
});

test('signed features round-trip through ordinary English and disjunction takes two implications', () => {
  const negative = fit('Ada is not busy. Ada can enter. Bea is not busy. Bea can enter. Cal is busy. Cal cannot enter.');
  assert.deepEqual(negative.models[0].rules,['If X is not busy then X can enter.']);
  const chat = new Symbolic();
  const sample = Induction.examples[1][1];
  const result = chat.respond(sample);
  assert.equal(result.status,'hypothesis');
  assert.match(result.body,/If X is amber then X can glow\. If X is striped then X can glow\./);
  assert.equal(chat.entries.length,0);
  chat.respond(result.body.split('\n')[1].slice(3));
  assert.equal(chat.respond('Nia is striped. Can Nia glow?').status,'proven');
  assert.equal(chat.respond('Eli is not striped. Eli is not amber. Can Eli glow?').status,'unknown');
});

test('ask for a distant exception after agreement, and never force a rule after its refutation', () => {
  const s = new Symbolic();
  const result = s.respond('Discover: X can enter\n' + simple + ' Cal is not a pilot. ' +
    'Ada is blue. Bea is calm. Cleo is a pilot. Cleo is blue. Dex is a pilot. Dex is not blue. Dex is not calm.');
  assert.equal(result.pending.probe.name,'Dex');
  assert.equal(result.pending.probe.audit,true);
  const answer = s.respond('Test: no');
  assert.equal(answer.status,'unknown');
  assert.match(answer.title,/eliminated/);
  assert.equal(s.entries.length,0);
});

test('inputs are bounded and discovery rejects unsupported queries or unrelated simulation commands', () => {
  const s = new Symbolic();
  for (const q of ['Discover: X trusts Y','Discover: X cannot enter','Discover: X can enter\nAll pilots can enter.',
    'Discover: X can enter\nCan Ana enter?', 'Test: no']) assert.equal(s.respond(q).status,'invalid',q);
  const facts = Array.from({length:81},(_,i) => ({kind:'fact',atom:{s:'N'+i,p:'can',o:'enter'}}));
  assert.throws(() => Induction.discover('X can enter',facts),/80/);
  assert.equal(Induction.respond('Test a theory',s),null);
});

test('auditing a missed positive questions coverage without treating the inverse as a theorem', () => {
  const chat = new Symbolic();
  const fit = chat.respond('Discover: X can enter\n' + simple + ' Cal is not a pilot. Dex is not a pilot.');
  assert.ok(fit.pending.probe.audit);
  assert.equal(fit.pending.probe.no,1);
  assert.match(fit.body,/missed case/);
  assert.equal(chat.respond('Predict: Can Dex enter?').counts.unknown,1);
  const result = chat.respond('Test: yes');
  assert.match(result.title,/missed/);
  assert.match(result.body,/one-way rule could still hold/);
  assert.deepEqual(chat.entries,[]);
});

test('a simulation that contradicts another conclusion can be rejected and retried', () => {
  const chat = new Symbolic();
  chat.respond('If Cy can enter then Cal is ready. Cal is not ready.');
  chat.respond(pilot);
  assert.equal(chat.respond('Test: yes').status,'conflict');
  assert.match(chat.respond('Test: no').title,/2 patterns/);
  assert.equal(chat.entries.length,2);
});
