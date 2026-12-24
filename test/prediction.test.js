const test = require('node:test');
const assert = require('node:assert/strict');
const Symbolic = require('../symbolic');
const Logic = require('../logic');
const restore = require('../session');
const discover = require('../induction').examples[0][1];

test('candidates make separate downstream predictions with open-world negatives', () => {
  const chat = new Symbolic();
  chat.respond('If X can enter then X is welcome.');
  const before = structuredClone(chat.entries);
  chat.respond(discover);
  const result = chat.respond('Predict: Ren is a pilot. Is Ren welcome?');
  assert.equal(result.status,'hypothesis');
  assert.deepEqual(result.counts,{true:1,false:0,unknown:2,conflict:0,inconsistent:0});
  assert.match(result.body,/Without a candidate rule · unknown/);
  assert.ok(Logic.walk(result.roots).some(n=>n.hypothetical));
  assert.equal(chat.respond('Predict: Ren has a badge. Ren is a pilot. Is Ren welcome?').counts.true,3);
  assert.equal(chat.respond('Predict: Is Ren welcome?').counts.unknown,3);
  assert.match(chat.respond('Test: no').title,/2 patterns/);
  assert.match(chat.respond('Test: no').title,/One pattern/);
  assert.equal(chat.respond('Predict: Ren is a pilot. Can Ren enter?').counts.unknown,1);
  assert.deepEqual(chat.entries,before);
  assert.equal(chat.respond('Is Ren welcome?').status,'unknown');
});

test('failed rule applications, denied conclusions and contradictions stay distinct', () => {
  const chat = new Symbolic();
  chat.respond(discover);
  const scenario = 'Predict: Ren is a pilot. Ren cannot enter. ';
  assert.deepEqual(chat.respond(scenario + 'Can Ren enter?').counts,
    {true:0,false:2,unknown:0,conflict:1,inconsistent:0});
  assert.deepEqual(chat.respond(scenario + 'Is Ada a pilot?').counts,
    {true:2,false:0,unknown:0,conflict:0,inconsistent:1});
  const result = chat.respond('Predict: Ren is a pilot. If X can enter then X can dance. Can Ren dance?');
  assert.equal(result.counts.true,1);
  assert.equal(chat.respond('Predict: Ren can enter. Can Ren dance?').counts.unknown,3);
  assert.equal(chat.entries.length,0);
});

test('prediction replay retains a test and never adopts rules automatically', () => {
  const prompts = [discover,'Predict: Can Cy enter?','Why?'];
  const session = restore(JSON.stringify({events:prompts.map(text=>({text})),draft:''}));
  assert.equal(session.chat.respond('Test: no').pending.models.length,2);
  assert.equal(session.chat.respond('Can Cy enter?').status,'unknown');
  assert.equal(session.chat.respond('Predict: Can Cy enter?').status,'invalid');
  session.chat.respond(discover);
  assert.equal(session.chat.respond('Predict: Ren is a pilot.').status,'invalid');
  assert.deepEqual(session.chat.entries,[]);
});
