const { test } = require('node:test');
const assert = require('node:assert/strict');
const Symbolic = require('../symbolic');
const { notation } = require('../language');
const { walk } = require('../logic');

const definition = 'A straight line is a line which lies evenly with the points on itself';

test('a relative clause yields two independent, one-way consequences of a multiword class', () => {
  const chat = new Symbolic();
  assert.equal(chat.respond(definition).status, 'learned');
  assert.equal(chat.db.facts.size, 0);
  assert.deepEqual(chat.db.rules.map(notation), [
    'is_a(?x, straight line) → is_a(?x, line)',
    'is_a(?x, straight line) → lies(?x, evenly with the points on itself)'
  ]);
  const description = chat.respond('What is a straight line?');
  assert.equal(description.status, 'found');
  assert.match(description.body, /is a line/);
  assert.match(description.body, /lies evenly with the points on itself/);
  assert.equal(chat.respond('Is every straight line a line?').status, 'proven');
  assert.equal(chat.respond('Is a straight line a line?').status, 'proven');
  assert.equal(chat.respond('Are all straight lines lines?').status, 'proven');
  assert.equal(chat.respond('Does every straight line lie evenly with the points on itself?').status, 'proven');
  assert.equal(chat.respond('Is every line a straight line?').status, 'unknown');
  chat.respond('L is a straight line.');
  assert.equal(chat.respond('Is L a line?').status, 'proven');
  const result = chat.respond('Does it lie evenly with the points on itself?');
  assert.equal(result.title, 'Yes, L lies evenly with the points on itself.');
  assert.deepEqual(walk(result.roots).map(n => n.kind), ['fact', 'rule', 'inference']);
  assert.match(chat.respond('Why?').body, /L is a straight line/);
  assert.equal(chat.respond('Is L a line and does it lie evenly with the points on itself?').status, 'proven');
  chat.forget(chat.entries.find(e => e.atom));
  assert.equal(chat.respond('Does L lie evenly with the points on itself?').status, 'unknown');
  assert.equal(chat.respond('M is a line which lies evenly with the points on itself. Is M a straight line?').status, 'unknown');
});

test('relative clauses and coordinated predicates compose with other rules on novel vocabulary', () => {
  const chat = new Symbolic();
  chat.respond('A silver dax is a river wug that has blue fins and can glide.');
  chat.respond('All river wugs are flims and have gills.');
  chat.respond('If X is a flim and has blue fins then X is a zorble and a niff.');
  const answer = chat.respond('Tavi is a silver dax. Is Tavi a zorble and a niff?');
  assert.equal(answer.status, 'proven');
  assert.equal(answer.roots.length, 2);
  assert.equal(chat.respond('Does Tavi have gills?').status, 'proven');
  assert.equal(chat.respond('Can all silver daxes glide?').status, 'proven');
  assert.equal(chat.respond('Are all silver daxes river wugs and flims?').status, 'proven');
  assert.equal(chat.respond('Is every silver dax a flim and does it have gills?').status, 'proven');
  assert.equal(chat.respond('How many river wugs are there?').title, 'I can prove 1 match.');
  assert.equal(chat.respond('Which river wugs have blue fins and can glide?').title, 'Tavi.');
  assert.equal(chat.respond('Bo is a flim. Is Bo a niff?').status, 'unknown');
  assert.equal(chat.respond('Is Bo a river wug?').status, 'unknown');
});

test('coordinated subjects and complements distribute without mixing subjects across filters', () => {
  const chat = new Symbolic();
  chat.respond('Ada and Bea are pilots and sailors.');
  assert.equal(chat.respond('Are they pilots and sailors?').roots.length, 4);
  assert.equal(chat.respond('Ada is not ready and Bea is ready. Are they ready?').status, 'refuted');
  chat.respond('Ada is a guide who speaks French and likes tea. Bea likes tea and coffee.');
  assert.equal(chat.respond('Is Ada a pilot and a sailor?').title, 'Yes, Ada is a pilot and a sailor.');
  assert.equal(chat.respond('And Bea?').status, 'proven');
  assert.equal(chat.respond('Who is a pilot and speaks French?').title, 'Ada.');
  assert.equal(chat.respond('Which pilots like coffee and speak French?').status, 'unknown');
  assert.equal(chat.respond('Does Bea like tea and coffee?').status, 'proven');
  assert.equal(chat.respond('What about Ada?').status, 'unknown');
  assert.equal(chat.respond('Is it true that Ada is a guide and Bea is a sailor?').status, 'proven');
});

test('compound checks require every proof, surface disputes, and never learn from an ambiguous yes', () => {
  const chat = new Symbolic();
  const ask = () => chat.respond('Is Max red and round?');
  chat.respond('Max is red.');
  const partial = ask();
  assert.equal(partial.status, 'unknown');
  assert.match(partial.body, /Max is red/);
  chat.respond('yes');
  assert.equal(chat.entries.length, 1);
  assert.equal(chat.respond('Suppose Max is round. Is Max red and round?').status, 'proven');
  assert.equal(ask().status, 'unknown');
  chat.respond('Max is not round.');
  assert.equal(ask().status, 'refuted');
  assert.equal(chat.respond('Is Max red and not round?').status, 'proven');
  chat.respond('Max is round.');
  assert.equal(ask().status, 'conflict');
});

test('plural subjects and base-form verbs share the same facts as singular statements', () => {
  const chat = new Symbolic();
  chat.respond('All song birds and tree frogs sing and dance.');
  chat.respond('Pip is a song bird. Flo is a tree frog.');
  assert.equal(chat.respond('Does Pip sing and dance?').status, 'proven');
  assert.equal(chat.respond('Who else?').title, 'Flo.');
  assert.equal(chat.respond('Do all tree frogs sing and dance?').status, 'proven');
  assert.equal(chat.respond('If X sings Y then X knows Y. What does Pip know?').status, 'unknown');
  assert.equal(chat.respond('Does Pip sing a tune?').status, 'unknown');
  assert.equal(chat.respond('Is Pip a tree frog?').status, 'unknown');
  assert.equal(chat.respond('Pip sings a tune. Does Pip know a tune?').status, 'proven');
});

test('consequences can be withdrawn separately without losing the original sentence', () => {
  const chat = new Symbolic();
  const input = 'A glider is an aircraft that has wings and that can glide';
  chat.respond(input);
  chat.respond('G is a glider.');
  const proof = chat.respond('Can G glide?').roots[0];
  const rule = proof.parents.at(-1);
  assert.equal(rule.source, input);
  chat.forget(rule);
  assert.equal(chat.respond('Can G glide?').status, 'unknown');
  assert.equal(chat.respond('Does G have wings?').status, 'proven');
  assert.doesNotMatch(chat.respond('What is a glider?').body, /can glide/);
});

test('restrictive conditions are not unconditional conclusions', () => {
  const chat = new Symbolic();
  chat.respond('Every night guard who has a key and is ready can enter and can leave.');
  chat.respond('Jo is a night guard.');
  assert.equal(chat.respond('Can Jo enter?').status, 'unknown');
  assert.equal(chat.respond('Jo has a key. Can Jo enter and leave?').status, 'unknown');
  assert.equal(chat.respond('Jo is ready. Can Jo enter and leave?').status, 'proven');
  assert.equal(chat.respond('Can all night guards enter?').status, 'unknown');
});

test('explicit verbs disambiguate a second multiword class from a new action', () => {
  const chat = new Symbolic();
  assert.equal(chat.respond('All river wugs are small animals and purple finches.').status, 'invalid');
  chat.respond('All river wugs are small animals and are purple finches and they carry bags.');
  assert.equal(chat.respond('Mo is a river wug. Is Mo a purple finch?').status, 'proven');
  assert.equal(chat.respond('Does Mo carry bags?').status, 'proven');
});

test('incomplete, ambiguous, and unsafe conjunctions fail before any part is saved', () => {
  for (const sentence of [
    'Max is a pilot and', 'All daxes are flims or wugs.', 'If X is tall then X is kind and Y is blue.',
    'No daxes are blue and green.', 'A dax is not a wug that can swim.',
    'Nia has a bird which can fly.', 'A bird is an animal which', 'Max is a pilot and a.',
    'All birds that fly.', 'All birds are.', 'All birds are animals and all frogs are green.'
  ]) {
    const chat = new Symbolic();
    assert.equal(chat.respond(`Lia is red. ${sentence}`).status, 'invalid', sentence);
    assert.equal(chat.entries.length, 0, sentence);
  }
});
