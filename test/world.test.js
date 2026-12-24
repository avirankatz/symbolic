const test = require('node:test');
const assert = require('node:assert/strict');
const Symbolic = require('../symbolic');
const restore = require('../session');
const text = 'Learn world facts v1';
test('world import preserves memory, deduplicates and replays removals', () => {
  const chat = new Symbolic();
  const prior = 'Paris is in France. France is in Europe.';
  chat.respond(prior);
  assert.equal(chat.respond(text).status,'learned');
  assert.equal(chat.entries.length,886);
  assert.equal(chat.respond(text).status,'known');
  assert.equal(chat.respond('Is Paris in Europe?').status,'proven');
  assert.match(chat.respond('What does Canada have?').title,/38794800/);
  const removed = chat.entries.findIndex(e => e.source?.endsWith('/CA/_population'));
  assert.ok(removed > 0);
  const replay = restore(JSON.stringify({events:[{text:prior},{text},{removed}],draft:''}));
  assert.doesNotMatch(replay.chat.respond('What does Canada have?').title,/38794800/);
});

test('world queries, rankings and comparisons read the same retractable evidence as decisions', () => {
  const chat = new Symbolic();
  const query = 'What is the population of Canada?';
  const missing = chat.respond(query);
  assert.equal(missing.status,'unknown');
  assert.deepEqual(missing.suggestions,[text]);
  chat.respond(text);
  const r = chat.respond(query);
  assert.match(r.body,/38,794,800/);
  assert.match(r.roots[0].parents[0].source,/CA\/_population/);
  assert.match(chat.respond('What about the United States?').body,/341,963,000/);
  assert.match(chat.respond('What is the literacy rate of the United States?').body,/99%/);
  assert.match(chat.respond('Compare Canada and France by French share').body,/68 percentage points/);
  assert.match(chat.respond('Rank all by French language share').body,/49 of 231/);
  assert.equal(chat.respond('What about Japan?').status,'unknown');
  const comparison = 'Choose: France, Canada\nMaximize French share';
  assert.match(chat.respond(comparison).title,/France is optimal/);
  chat.forget(chat.entries.find(e=>e.source.includes('/CA/languagePopulation/fr/')));
  assert.equal(chat.respond('What is the French share of Canada?').status,'unknown');
  assert.equal(chat.respond(comparison).status,'unknown');
  assert.match(chat.respond('Rank all by French share').body,/48 of 231/);
  assert.equal(chat.entries.length,883);
});

test('rankings show unresolved readings, compare exact differences and never average conflicts', () => {
  const chat = new Symbolic();
  chat.respond('Rover costs .5. Rail costs 3.5. Taxi costs -1/4.');
  const result = chat.respond('Compare Rail and Rover by costs ascending');
  assert.match(result.body,/Rover · 1\/2\nRail · 7\/2\nDifference in costs · 3/);
  assert.match(chat.respond('Rank all by costs ascending').body,/^Taxi · -1\/4/);
  assert.equal(chat.respond('What about Plane?').status,'unknown');
  chat.respond('Rail costs 4.');
  assert.equal(chat.respond('Rank all by costs').status,'conflict');
  chat.forget(chat.entries.at(-1));
  assert.equal(chat.respond('Rank all by costs').status,'found');
});
