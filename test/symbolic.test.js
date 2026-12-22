const { test } = require('node:test');
const assert = require('node:assert/strict');
const Symbolic = require('../symbolic');
const { walk, key, unify } = require('../logic');
const { parse, notation } = require('../language');

const ask = input => new Symbolic().respond(input);

test('rules chain over novel terms regardless of insertion order', () => {
  const inputs = ['All zorbs are flims.', 'All flims can levitate.', 'Ona is a zorb.'];
  for (let i = 0; i < 3; i++) {
    const chat = new Symbolic();
    for (const sentence of inputs) assert.equal(chat.respond(sentence).status, 'learned');
    const a = chat.respond('Can Ona levitate?');
    assert.equal(a.title, 'Yes, Ona can levitate.');
    assert.deepEqual(walk(a.roots).map(n => n.kind), ['fact', 'rule', 'inference', 'rule', 'inference']);
    assert.equal(chat.respond('Why?').roots, a.roots);
    inputs.push(inputs.shift());
  }
});

test('unknown is not false, and implication is not reversible', () => {
  const chat = new Symbolic();
  chat.respond('Juno is a scientist. All astronomers are scientists.');
  assert.equal(chat.respond('Is she an astronomer?').status, 'unknown');
  assert.equal(chat.respond('Can Juno drive?').status, 'unknown');
  chat.respond('Juno cannot drive.');
  assert.equal(chat.respond('Can she drive?').title, 'No, Juno cannot drive.');
  assert.equal(chat.respond('Can Juno not drive?').status, 'proven');
});

test('explicit negation and contradictory proofs do not imply arbitrary facts', () => {
  const chat = new Symbolic();
  chat.respond('No terriers are cats. Puck is a terrier.');
  assert.equal(chat.respond('Is Puck a cat?').title, 'No, Puck is not a cat.');
  assert.equal(chat.respond('Puck is a cat.').status, 'conflict');
  assert.equal(chat.respond('Is Puck a cat?').roots[0].parents.length, 2);
  assert.equal(chat.respond('All cats are agile. Is Puck agile?').status, 'conflict');
  assert.equal(chat.respond('Is Puck red?').status, 'unknown');
  assert.equal(chat.respond('Is Puck a terrier?').status, 'proven');
});

test('hypotheses can close a gap without committing facts or shifting focus', () => {
  const chat = new Symbolic();
  const goal = 'Can Jun enter?';
  const a = chat.respond(`Jun is a pilot. If someone is a pilot and has a pass, then they can enter. ${goal}`);
  assert.equal(a.status, 'unknown');
  assert.equal(a.suggestions[0], 'What if Jun has a pass?');
  const b = chat.respond(a.suggestions[0]);
  assert.ok(b.temporary);
  assert.match(b.body, /Jun can enter/);
  assert.ok(walk(b.roots).some(n => n.kind === 'assumption'));
  assert.equal(chat.respond(`Suppose Jun has a pass. ${goal}`).status, 'proven');
  assert.equal(chat.entries.length, 2);
  chat.respond('What if Irma was a pilot?');
  assert.equal(chat.respond('Can she enter?').status, 'unknown');
  assert.equal(chat.focus, 'Jun');
});

test('joins bind the same intermediate value; mismatched paths do not fire', () => {
  const chat = new Symbolic();
  chat.respond('If X is a parent of Y and Y is a parent of Z, then X is a grandparent of Z.');
  chat.respond('Nia is a parent of Teo. Eli is a parent of Uma.');
  assert.equal(chat.respond('Who is a grandparent of Uma?').status, 'unknown');
  const a = chat.respond('Teo is a parent of Uma. Who is a grandparent of Uma?');
  assert.equal(a.title, 'Nia.');
  assert.equal(a.roots[0].parents.length, 3);
  assert.equal(chat.respond("Who is Uma's grandparent?").title, 'Nia.');
  assert.equal(chat.respond('Is Eli a grandparent of Uma?').status, 'unknown');
});

test('recursive rule agrees with graph search for every three-vertex directed graph without self-edges', () => {
  const nodes = ['Ant', 'Bee', 'Cod'];
  const pairs = nodes.flatMap(s => nodes.filter(o => o !== s).map(o => [s, o]));
  for (let mask = 0; mask < 2 ** pairs.length; mask++) {
    const edges = pairs.filter((_, i) => mask & (1 << i));
    const chat = new Symbolic();
    const facts = edges.map(([s, o]) => `${s} links ${o}.`).join(' ');
    chat.respond(`If X links Y and Y links Z then X links Z. ${facts}`);
    for (const source of nodes) {
      const reachable = new Set();
      const queue = [source];
      for (const current of queue) {
        for (const [s, o] of edges) {
          if (current !== s || reachable.has(o)) continue;
          reachable.add(o);
          queue.push(o);
        }
      }
      for (const target of nodes) {
        const q = `Does ${source} link ${target}?`;
        assert.equal(chat.respond(q).status, reachable.has(target) ? 'proven' : 'unknown', `${facts} ${q}`);
      }
    }
  }
});

test('recursive joins reach a fixed point and preserve a finite proof', () => {
  const chat = new Symbolic();
  const a = chat.respond('If X likes Y and Y likes Z then X likes Z. Cleo likes Dawn. Dawn likes Eva. Eva likes Cleo. Does Cleo like Cleo?');
  assert.equal(a.status, 'proven');
  assert.equal(chat.db.facts.size, 9);
  assert.ok(walk(a.roots).length < 10);
  assert.equal(unify({s: '?x', p: 'likes', o: '?x'}, {s: 'Cleo', p: 'likes', o: 'Dawn'}), null);
});

test('answers are supported by instantiated premises, not just matching strings', () => {
  const chat = new Symbolic();
  chat.respond('The bead is in the pouch. The pouch is in the box. The box is in the vault.');
  assert.equal(chat.respond('Is the bead in the vault?').status, 'proven');
  assert.equal(chat.respond('Is the vault in the bead?').status, 'refuted');
  assert.match(chat.respond('Where is the bead?').title, /pouch, the box, and the vault/);
  chat.respond('Lin is taller than Ali. Ali is taller than Jo.');
  assert.equal(chat.respond('Is Jo shorter than Lin?').status, 'proven');
  for (const proof of chat.db.facts.values()) {
    if (!proof.parents) continue;
    const rule = proof.parents.at(-1);
    const env = rule.if.reduce((bindings, a, i) => unify(a, proof.parents[i].atom, bindings), new Map());
    assert.ok(env);
    assert.equal(key(proof.atom), key({ ...rule.then, s: env.get(rule.then.s), o: env.get(rule.then.o) }));
  }
});

test('count and filter require the same subject for every condition', () => {
  const chat = new Symbolic();
  chat.respond('Tess is a fox. Bo is a fox. Tess can climb. Ann can climb.');
  assert.equal(chat.respond('Which foxes can climb?').title, 'Tess.');
  assert.equal(chat.respond('How many foxes are there?').title, 'I can prove 2 matches.');
  assert.equal(chat.respond('What can Tess do?').title, 'Climb.');
  assert.match(chat.respond('Tell me about Bo').body, /Bo is a fox/);
});

test('universal proofs require an arbitrary witness, not a sample of known members', () => {
  const chat = new Symbolic();
  chat.respond('Ari is a falcon. Ari has wings.');
  assert.equal(chat.respond('Do all falcons have wings?').status, 'unknown');
  chat.respond('All falcons are birds. All birds have wings.');
  const yes = chat.respond('Do all falcons have wings?');
  assert.equal(yes.status, 'proven');
  assert.deepEqual(walk(yes.roots).filter(n => n.atom).map(n => n.atom.s), ['X₀', 'X₀', 'X₀']);
  assert.equal(chat.db.facts.size, 3);
  assert.equal(chat.respond('Are all birds falcons?').status, 'unknown');
  assert.equal(chat.respond('Are all falcons birds?').status, 'proven');
  assert.equal(chat.respond('Ari cannot dive. Can all falcons dive?').status, 'refuted');
  assert.equal(chat.respond('Ari can dive. Can all falcons dive?').status, 'conflict');
  assert.equal(ask('All cedars are trees. All trees are plants. Are all cedars plants?').status, 'proven');
});

test('conditional questions are scoped and the source of uncertain answers is labeled', () => {
  const chat = new Symbolic();
  chat.respond('All divers can swim.');
  const result = chat.respond('If Marc were a diver, could he swim?');
  assert.equal(result.status, 'proven');
  assert.ok(result.temporary);
  assert.equal(chat.respond('Can Marc swim?').status, 'unknown');
  assert.match(chat.respond('Why?').body, /Missing: Marc is a diver/);
  assert.equal(chat.respond('Is it true that Marc is a diver?').status, 'unknown');
  assert.equal(chat.respond('nonsense').status, 'invalid');
  assert.equal(chat.respond('why?').status, 'invalid');
});

test('forgetting retracts consequences but retains independent evidence', () => {
  const chat = new Symbolic();
  const input = 'Yuki is a poet. All poets are writers. Every writer is creative.';
  chat.respond(input);
  chat.respond(input);
  assert.equal(chat.entries.length, 3);
  assert.equal(chat.respond('Is Yuki creative?').status, 'proven');
  chat.forget(chat.entries[1]);
  assert.equal(chat.respond('Is Yuki creative?').status, 'unknown');
  assert.equal(chat.respond('Is Yuki a poet?').status, 'proven');
});

test('speaker, class and name references survive changes of perspective', () => {
  const chat = new Symbolic();
  assert.equal(chat.respond('I am a student. All students are eligible. Am I eligible?').title, 'Yes, you are eligible.');
  assert.equal(chat.respond('If X is eligible then X has a pass. Do I have a pass?').title, 'Yes, you have a pass.');
  assert.match(chat.respond('What do you know about me?').body, /You are a student/);
  assert.equal(chat.respond('My name is Kai. What is my name?').body, 'Your name is Kai.');
  assert.equal(chat.respond('A is taller than B. B is taller than C. Is A taller than C?').status, 'proven');
  assert.equal(chat.respond('James can jump. Can James jump?').status, 'proven');
  assert.equal(chat.respond('Sol is a penguin. Penguins cannot fly. Can Sol fly?').status, 'refuted');
  assert.equal(chat.respond('Are students eligible?').status, 'proven');
});

test('a large Cartesian join stops without partially committing the message', () => {
  const chat = new Symbolic();
  chat.respond('May is a pilot.');
  const batch = Array.from({length: 16}, (_, i) => `N${i} is blue.`).join(' ');
  const answer = chat.respond(`${batch} If X is blue and Y is blue and Z is blue and X is blue and Y is blue then Z is red.`);
  assert.equal(answer.status, 'invalid');
  assert.match(answer.body, /too large/);
  assert.equal(chat.db.facts.size, 1);
  assert.equal(chat.respond('Is she a pilot?').status, 'proven');
});

test('invalid batches are atomic and unbound variables are rejected', () => {
  const chat = new Symbolic();
  for (const input of ['Bob is blue. nonsense.', 'If X is kind then Y is kind.', 'Doe is a deer. Is it green? Doe is green.', 'Zed is <b>blue</b>.', 'hello'.repeat(310)]) {
    assert.equal(chat.respond(input).status, 'invalid', input);
    assert.equal(chat.entries.length, 0);
  }
  assert.equal(notation(parse('All foxes have tails.').entries[0]), 'is_a(?x, fox) → has(?x, tails)');
});

test('arithmetic has exact fractions, precedence, associativity, and no evaluation of code', () => {
  for (const [input, expected] of [['What is 0.1 + 0.2?', '3/10'], ['(7 + 2) × 4 / 3', '12'], ['2^3^2', '512'], ['-2^2', '-4'], ['1 / 3 + 1 / 6', '1/2']]) {
    assert.equal(ask(input).title, expected);
  }
  for (const input of ['4 / 0', '0^0', '2^33', '2 + 1)', '1 2', 'alert(1)', '1+'.repeat(50)]) assert.equal(ask(input).status, 'invalid');
});
