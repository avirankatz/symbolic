const { test } = require('node:test');
const assert = require('node:assert/strict');
const { evaluate } = require('../decision');
const Symbolic = require('../symbolic');
const recording = require('../research/field-recording.json');
const { challenge } = require('../research/challenge');
const experiment = require('../research/corruption');

test('the field recording model transfers with no special operators or built-ins', () => {
  const report = evaluate(recording);
  assert.equal(report.status, 'sensitive');
  assert.deepEqual(report.winners, []);
  assert.deepEqual(report.results.map(a => a.expected), [['85', '51'], ['73', '71'], null]);
  assert.equal(report.results[2].status, 'excluded');
  assert.deepEqual(report.priors.map(p => p.winners), [['Breeze'], ['Storm']]);
  assert.deepEqual(report.priors.map(p => p.evpi), ['52/5', '56/5']);
});

test('a noisy weather report pays for itself under only one forecast', () => {
  const signals = [{
    name: 'Wind meter', outcomes: ['Quiet', 'Loud'], cost: 2,
    likelihoods: [['3/4', '1/4'], ['1/4', '3/4']]
  }];
  const [first, second] = evaluate({...recording, signals}).priors.map(p => p.signals[0]);
  // In twenty equally likely tickets per prior the counts for (quiet + calm,
  // quiet + gusts, loud + calm, loud + gusts) are (12,1,4,3) and (6,3,2,9).
  assert.deepEqual(first.policy.map(p => p.posterior), [['12/13', '1/13'], ['4/7', '3/7']]);
  assert.deepEqual(second.policy.map(p => p.posterior), [['2/3', '1/3'], ['2/11', '9/11']]);
  for (const signal of [first, second]) {
    assert.deepEqual(signal.policy.map(p => p.winners), [['Breeze'], ['Storm']]);
  }
  assert.deepEqual([first.gain, first.net, second.gain, second.net], ['11/5', '1/5', '3/5', '-7/5']);
});

test('the same decision can be settled and reopened by revising chat context', () => {
  const model = structuredClone(recording);
  model.facts = model.facts.filter(row => row[1] !== 'owns');
  model.priors = model.priors.slice(0, 1);
  const chat = new Symbolic();
  const run = () => evaluate(model, {entries: chat.entries});
  assert.equal(run().status, 'incomplete');
  chat.respond('I own Finch.');
  assert.deepEqual(run().winners, ['Breeze']);
  chat.respond('I do not own Finch.');
  assert.equal(run().status, 'incomplete');
  chat.forget(chat.entries[1]);
  assert.deepEqual(run().winners, ['Breeze']);
  chat.forget(chat.entries[0]);
  assert.equal(run().status, 'incomplete');
});

test('fresh symbolic vocabularies agree with enumerated contingent policies', () => {
  // The full, independently runnable campaign is in research/README.md.
  challenge(evaluate, 743225, 24);
});

test('conflicting and silently replaced costs have different failure modes', () => {
  const result = experiment(evaluate, 29173, 32);
  assert.ok(result.disagreement.incomplete > 0);
  assert.ok(result.replacement.inferior + result.replacement.violatesBudget > 0);
});
