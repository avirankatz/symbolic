const test = require('node:test');
const assert = require('node:assert/strict');
const restore = require('../session');

test('restores earlier proofs without bringing forgotten facts back into memory', () => {
  const events = [{ text: 'Pip is a robin. All robins are birds. Is Pip a bird?', example: true }, { removed: 0 }];
  const { chat, turns, draft } = restore(JSON.stringify({ events, draft: 'Next question' }));
  assert.equal(draft, 'Next question');
  assert.equal(turns[0].answer.status, 'proven');
  assert.equal(turns[0].example, true);
  assert.equal(chat.respond('Is Pip a bird?').status, 'unknown');
});

test('restores pending follow-up questions', () => {
  const { chat } = restore(JSON.stringify({ events: [{ text: 'Hello' }], draft: '' }));
  chat.respond('Sasha');
  assert.equal(chat.entries[0].atom.o, 'Sasha');
});

test('rejects invalid history rather than silently skipping removals', () => {
  assert.throws(() => restore('{"events":[{"removed":0}],"draft":""}'), /Invalid removal/);
});
