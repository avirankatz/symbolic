const test = require('node:test');
const assert = require('node:assert/strict');
const Inquiry = require('../inquiry');
const Symbolic = require('../symbolic');
const { key, walk } = require('../logic');
const benchmark = require('../research/inquiry');

function conversation(chat = new Symbolic()) {
  return text => {
    const reply = Inquiry.respond(text, chat);
    chat.pending = reply?.pending;
    return reply;
  };
}

test('investigation asks about a shared prerequisite and retries within a temporary branch', () => {
  const chat = new Symbolic();
  const say = conversation(chat);
  const first = say(Inquiry.examples[0][1]);
  assert.equal(first.inquiry.next.method, 'minimax');
  assert.equal(first.pending.atom.o, 'a ticket');
  assert.equal(first.roots.length, 2);
  assert.equal(first.status, 'hypothesis');
  assert.ok(walk(first.roots).some(n => n.kind === 'assumption'));
  assert.equal(say('Yes').pending.atom.o, 'member');
  const answer = say('Yes');
  assert.equal(answer.status, 'proven');
  assert.equal(walk(answer.roots).filter(n => n.kind === 'inference').length, 2);
  assert.equal(chat.entries.length, 0);
  assert.equal(chat.db.facts.size, 0);
  assert.equal(say('Yes'), null);
  say(Inquiry.examples[0][1]);
  const stopped = say('No');
  assert.equal(stopped.status, 'unknown');
  assert.equal(stopped.pending, undefined);
});

test('negative paths invite a positive question and explicit denial supports refutation', () => {
  const say = conversation();
  const first = say('Investigate: If someone is a trainee and does not have a pass then they cannot enter. Ada is a trainee. Can Ada enter?');
  assert.equal(first.inquiry.routes[0].yes, false);
  assert.equal(first.pending.atom.neg, false);
  assert.equal(first.pending.atom.o, 'a pass');
  assert.equal(say('No').status, 'refuted');
});

test('a skipped proposition remains unknown and other routes can still be tested', () => {
  const say = conversation();
  const first = say('Investigate: All members can enter. No visitors can enter. Can Ada enter?');
  assert.deepEqual(first.inquiry.routes.map(r => r.yes),[true,false]);
  const next = say('Skip');
  assert.notEqual(key(next.pending.atom),key(first.pending.atom));
  const stopped = say('I don’t know');
  assert.equal(stopped.pending, undefined);
  assert.equal(stopped.inquiry.routes.length,2);
});

test('joins ground a witness from either existing link and never invent a missing individual', () => {
  const say = conversation();
  const result = say(Inquiry.examples[1][1]);
  assert.deepEqual(result.inquiry.routes.map(r => [r.missing[0].s,r.missing[0].o]).sort(),
    [['Ada','Cleo'],['Ben','Tess']]);
  assert.equal(say('Yes').status,'proven');
  const missing = say('Investigate: If X mentors Y and Y mentors Z then X trusts Z. Does Ada trust Tess?');
  assert.equal(missing.status,'unknown');
  assert.equal(missing.inquiry.stats.unbound,1);
});

test('a circular support graph needs an independent starting point', () => {
  const say = conversation();
  const cycle = 'Investigate: If someone is red then they are blue. If someone is blue then they are red. If someone is blue then they can enter. ';
  assert.equal(say(cycle + 'Can Ada enter?').status,'unknown');
  assert.equal(say(cycle + 'If someone is green then they are red. Can Ada enter?').pending.atom.o,'green');
});

test('refuse a disputed ancestor, reject new contradictions, tolerate unrelated existing disputes', () => {
  const say = conversation();
  const blocked = say('Investigate: All members are eligible. Ada is a member. Ada is not a member. If someone is eligible and has a ticket then they can enter. Can Ada enter?');
  assert.equal(blocked.status,'unknown');
  assert.ok(blocked.inquiry.stats.disputed);
  const direct = say('Investigate: All members can enter. Ada is a member. Ada is not a member. Can Ada enter?');
  assert.equal(direct.status,'conflict');
  const fresh = say('Investigate: All members can enter. All members are blue. Ada is not blue. Can Ada enter?');
  assert.equal(fresh.status,'unknown');
  assert.ok(fresh.inquiry.stats.inconsistent);
  const old = say('Investigate: All members can enter. Bee is blue. Bee is not blue. Can Ada enter?');
  assert.equal(old.status,'hypothesis');
  assert.equal(say('yes').status,'proven');
});

test('forward verification prunes missing facts entailed by order axioms', () => {
  const say = conversation();
  const r = say('Investigate: If X is taller than Bob and X is taller than Cora then X can enter. Bob is taller than Cora. Can Ada enter?');
  assert.deepEqual(r.inquiry.routes.map(path => path.missing.map(x => x.o)), [['Bob']]);
});

test('existing knowledge including a world import coexists with temporary questions', () => {
  const chat = new Symbolic();
  chat.respond('Learn world facts v1');
  chat.respond('All members are eligible. If someone is eligible and has a pass then they can enter. Ana is a member.');
  const before = chat.db;
  const say = conversation(chat);
  assert.equal(say('Investigate: Can Ana enter?').pending.atom.o,'a pass');
  assert.equal(say('Yes').status,'proven');
  assert.equal(chat.db,before);
  assert.equal(chat.respond('Can Ana enter?').status,'unknown');
});

test('malformed inquiries fail closed, unrelated turns pass through', () => {
  const chat = new Symbolic();
  assert.equal(Inquiry.respond('Can Ada enter?',chat),null);
  assert.throws(() => Inquiry.respond('Investigate: Ada is blue.',chat),SyntaxError);
  assert.throws(() => Inquiry.respond('Investigate: Is Ada blue and red?',chat),SyntaxError);
  assert.throws(() => Inquiry.respond('Investigate: Are all cats animals?',chat),SyntaxError);
});

test('bounded width is visible, and larger games explicitly use a heuristic', () => {
  const a = n => ({s:'Ada', p:'is',o:'level'+n});
  const rule = (n, ...xs) => ({kind:'rule',then:a(n),if:xs.map(a)});
  const answer = Inquiry.analyze([rule(0,1,2,3,4),rule(1,5,6,7,8)],a(0));
  assert.equal(answer.stats.truncated,true);
  assert.equal(answer.routes.length,0);
  const large = Inquiry.analyze(Array.from({length:10},(_,i) => rule(0,i+1)),a(0));
  assert.equal(large.next.method,'greedy');
  assert.equal(large.next.worst,null);
});

test('signed paths and minimax cost match independently enumerated worlds', () => {
  const report = benchmark(Inquiry.analyze,381,40);
  assert.ok(report.games > 0 && report.bothSigns > 0);
});

test('the chat adapter and replay keep the pending investigation separate from saved evidence', () => {
  const restore = require('../session');
  const events = [Inquiry.examples[0][1], 'Yes', 'No'].map(text => ({text}));
  const {chat} = restore(JSON.stringify({events,draft:''}));
  assert.equal(chat.pending.kind,'inquiry');
  assert.equal(chat.pending.atom.o,'invited');
  assert.equal(chat.respond('Yes').status,'proven');
  assert.equal(chat.entries.length,0);
  assert.equal(chat.respond('Can Ada enter?').status,'unknown');
  chat.respond('All members can enter.');
  const retry = chat.respond('Can Ada enter?').choices[0].text;
  assert.equal(chat.respond(retry).status,'hypothesis');
  assert.equal(chat.respond('Yes').status,'proven');
  assert.equal(chat.entries.length,1);
});
