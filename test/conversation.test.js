const { test } = require('node:test');
const assert = require('node:assert/strict');
const Symbolic = require('../symbolic');
const { walk } = require('../logic');

test('a social exchange can lead to grounded personal recall without storing pleasantries', () => {
  const chat = new Symbolic();
  assert.match(chat.respond('Hello there!').body, /call you/);
  assert.equal(chat.entries.length, 0);
  assert.match(chat.respond('Rina').title, /Rina/);
  assert.match(chat.respond('reading and making music').body, /reading/);
  chat.respond('Because it lets me explore different worlds.');
  const why = chat.respond('Why do I like reading?');
  assert.match(why.body, /different worlds/);
  assert.equal(why.roots.length, 1);
  assert.equal(why.roots[0].kind, 'fact');
  const summary = chat.respond('What do you remember about me?');
  assert.match(summary.body, /Your name is Rina/);
  assert.match(summary.body, /You like reading and making music/);
  assert.equal(summary.roots.length, 4);
  assert.match(chat.respond('Thanks!').title, /Rina/);
  assert.equal(chat.entries.length, 4);
  chat.forget(chat.entries[0]);
  assert.doesNotMatch(chat.respond('Hello!').title, /Rina/);
  assert.equal(chat.respond('What’s my name?').status, 'unknown');
});

test('introductions, polite questions, contractions and profile attributes compose', () => {
  const chat = new Symbolic();
  chat.respond('Hey, I’m Dani. I’m from Porto. I live in Paris and love hiking.');
  assert.match(chat.respond('Could you please tell me what my name is?').body, /Dani/);
  assert.equal(chat.respond('Where do I live?').title, 'Paris.');
  assert.equal(chat.respond('Can you tell me where I live?').title, 'Paris.');
  assert.equal(chat.respond('Do you know what I love?').title, 'Hiking.');
  assert.match(chat.respond('Where am I from?').body, /from Porto/);
  assert.equal(chat.respond('Do you remember if I love hiking?').status, 'proven');
  chat.respond('I’m 28 years old. My favourite colour is purple.');
  assert.match(chat.respond('How old am I?').body, /28 years old/);
  assert.match(chat.respond('What’s my favorite color?').body, /purple/);
  assert.match(chat.respond('Tell me about me.').body, /hiking/);
});

test('a topic summary pulls class members and rules from the live proof graph', () => {
  const chat = new Symbolic();
  chat.respond('Fay is a goblin. All goblins are sprites. All sprites can dance.');
  const answer = chat.respond('Can we talk about sprites?');
  assert.match(answer.body, /Fay is a sprite/);
  assert.match(answer.body, /All sprites can dance/);
  assert.ok(answer.roots.some(root => root.kind === 'inference'));
  assert.equal(chat.respond('What about gnomes?').status, 'unknown');
});

test('question frames can switch subjects, change objects and follow a unique match', () => {
  const chat = new Symbolic();
  chat.respond('Noor lives in Lima. Saul lives in Rome. Noor likes tea. Saul likes coffee.');
  assert.equal(chat.respond('Where does Noor live?').title, 'Lima.');
  assert.equal(chat.respond('And Saul?').title, 'Rome.');
  assert.equal(chat.respond('Who likes coffee?').title, 'Saul.');
  assert.equal(chat.respond('What about tea?').title, 'Noor.');
  assert.equal(chat.respond('Where does she live?').title, 'Lima.');
  assert.equal(chat.respond('Does Noor like tea?').status, 'proven');
  assert.equal(chat.respond('How about Saul?').status, 'unknown');
  assert.equal(chat.respond('And coffee?').title, 'Yes, Saul likes coffee.');
  assert.equal(chat.entries.length, 4);
});

test('ambiguous pronouns prompt for the subject, then rerun the question', () => {
  const chat = new Symbolic();
  chat.respond('Lin likes jazz. Eve likes jazz. Lin can sing. Eve cannot sing.');
  chat.respond('Who likes jazz?');
  const pick = chat.respond('Can she sing?');
  assert.deepEqual(pick.suggestions, ['Lin', 'Eve']);
  assert.equal(pick.roots.length, 0);
  assert.equal(chat.respond('eve').title, 'No, Eve cannot sing.');
  assert.equal(chat.respond('What about Lin?').title, 'Yes, Lin can sing.');
  assert.equal(chat.entries.length, 4);
});

test('answers to missing premises re-run the goal under the same proof rules', () => {
  const input = 'Every diver has a tank. If someone has a tank and has a permit then they can enter. Jo is a diver. Can Jo enter?';
  const chat = new Symbolic();
  assert.match(chat.respond(input).body, /Does Jo have a permit\?/);
  const yes = chat.respond('Yes, she does.');
  assert.equal(yes.title, 'Yes, Jo can enter.');
  const source = walk(yes.roots).find(n => n.atom?.o === 'a permit');
  assert.equal(source.kind, 'fact');
  assert.equal(yes.roots[0].kind, 'inference');
  chat.respond('Thank you!');
  assert.equal(chat.respond('How do you know that?').roots, yes.roots);
  chat.forget(chat.entries.at(-1));
  chat.respond('Can Jo enter?');
  assert.equal(chat.respond('No.').status, 'unknown');
  assert.equal(chat.respond('Does Jo have a permit?').status, 'refuted');
  assert.equal(chat.respond('Can Jo enter?').status, 'unknown');
});

test('a bare confirmation has a short lifetime and cannot commit a hypothetical', () => {
  const chat = new Symbolic();
  for (const interruption of ['Thanks', 'What do you know?', 'What if Kai can swim?', '2+2', 'nonsense', 'I don’t know']) {
    chat.respond('Can Kai sing?');
    chat.respond(interruption);
    chat.respond('yes');
    assert.deepEqual(chat.entries, [], interruption);
  }
  chat.respond('Can Kai sing?');
  chat.respond('Yes, I do.');
  assert.deepEqual(chat.entries, []);
  chat.respond('Can Kai sing?');
  assert.equal(chat.respond('No, he can’t.').status, 'refuted');
  assert.equal(chat.respond('Can he sing?').status, 'refuted');
});

test('a short value fills only a prompted slot and new sentences still parse normally', () => {
  const chat = new Symbolic();
  chat.respond('Hello there!');
  chat.respond('i’m mo');
  assert.match(chat.respond('cats and dogs').body, /cats/);
  assert.match(chat.respond('The purring.').body, /dogs/);
  assert.match(chat.respond('What did I tell you my name was?').body, /Mo/);
  assert.equal(chat.respond('Where does Nora live?').status, 'unknown');
  chat.respond('New York');
  assert.equal(chat.respond('Where does she live?').title, 'New York.');
  chat.respond('What does Nora like?');
  chat.respond('chess and music');
  assert.equal(chat.respond('What does she like?').title, 'Chess and music.');
  chat.respond('Where does Len live?');
  chat.respond('Nora is a teacher.');
  assert.equal(chat.respond('Where does Len live?').status, 'unknown');
});

test('corrections retract dependent inferences but do not erase unrelated preferences', () => {
  const chat = new Symbolic();
  chat.respond('If X lives in Tokyo then X is in Japan. Mia lives in Tokyo.');
  assert.equal(chat.respond('Is Mia in Japan?').status, 'proven');
  assert.match(chat.respond('Actually, she lives in Quito.').body, /Tokyo.*Quito/);
  assert.equal(chat.respond('Is Mia in Japan?').status, 'unknown');
  chat.respond('I like pears, apples, and plums.');
  chat.respond('Actually, I don’t like apples.');
  assert.equal(chat.respond('Do I like apples?').status, 'refuted');
  assert.equal(chat.respond('What do I like?').title, 'Pears and plums.');
  assert.equal(chat.respond('I like apples.').status, 'conflict');
});

test('small talk and unresolved questions do not become fabricated knowledge', () => {
  const chat = new Symbolic();
  assert.equal(chat.respond('Hi! How are you?').status, 'chat');
  assert.equal(chat.respond('Fine, thanks.').status, 'chat');
  assert.equal(chat.respond('What do you like?').status, 'chat');
  assert.equal(chat.respond('What’s your favorite color?').status, 'chat');
  assert.equal(chat.entries.length, 0);
  chat.respond('Blue.');
  assert.match(chat.respond('What is my favorite color?').body, /blue/i);
  const before = chat.entries;
  assert.equal(chat.respond('Actually, my favorite color is red. Unparseable.').status, 'invalid');
  assert.equal(chat.entries, before);
  assert.equal(new Symbolic().respond('What is my favorite color?').status, 'unknown');
});
