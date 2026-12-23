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
