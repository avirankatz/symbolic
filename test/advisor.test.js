const test = require('node:test');
const assert = require('node:assert/strict');
const Symbolic = require('../symbolic');
const Logic = require('../logic');
const restore = require('../session');
const {solve} = require('../tradeoffs');
const {validate,interviews} = require('../research/preferences');
const [commute, apartments, trip] = require('../advisor').examples.map(([,text])=>text);
const replay = (...prompts) => restore(JSON.stringify({events:prompts.map(text=>({text})),draft:''})).chat;

test('a complete interview leaves no durable weights and shows exact witnesses for each loss', () => {
  const s = new Symbolic();
  const start = s.respond(commute);
  assert.equal(start.status,'open');
  assert.deepEqual(start.certificate.loss.map(r=>r.value),['1/2','1','1']);
  assert.deepEqual(start.certificate.vertices,[['1','0'],['0','1']]);
  assert.match(start.body,/Reduce dollars by 10[\s\S]+Reduce minutes by 35/);
  assert.match(s.respond('First').body,/Reduce dollars by 5[\s\S]+Reduce minutes by 25/);
  assert.match(s.respond('Why?').title,/reasoning/);
  const end = s.respond('Second');
  assert.match(end.title,/Train is optimal/);
  assert.equal(end.status,'choice');
  assert.equal(end.certificate.loss[0].value,'0');
  assert.deepEqual(end.certificate.vertices,[['10/17','7/17'],['1/2','1/2']]);
  assert.equal(s.respond('Undo choice').status,'open');
  assert.match(s.respond('First').title,/Bus is optimal/);
  assert.equal(s.entries.length,0);
  assert.equal(s.respond(commute).status,'open');
});

test('profile comparisons survive replay, respect original units and direction, and can be withdrawn', () => {
  const chat = replay(commute,'First','Second','Keep tradeoffs');
  assert.equal(chat.entries.length,2);
  assert.ok(chat.entries.every(e => e.trade?.profile === 'commute'));
  assert.equal(chat.respond('Tell me about my commute profile').status,'found');
  assert.equal(chat.respond(commute.replace('commute','holiday')).status,'open');
  // Different range and reversed measure order. Per dollar, 3.5 to 5 minutes.
  const other = 'Choose: Express, Local\nMinimize minutes: 11, 50\nMinimize dollars: 9, 2\nProfile: Commute';
  assert.match(chat.respond(other).title,/Express is optimal/);
  assert.equal(chat.respond(other.replace('Minimize minutes','Maximize minutes').replace('11, 50','50, 11')).status,'open');
  const same = chat.respond(commute);
  assert.match(same.title,/Train is optimal/);
  assert.equal(Logic.walk(same.roots).filter(n=>n.trade).length,2);
  chat.forget(chat.entries[1]);
  assert.equal(chat.respond(commute).status,'open');
  chat.respond('If X values Y then X does not value Y.');
  const disputed = chat.respond(commute);
  assert.equal(disputed.status,'conflict');
  assert.ok(disputed.roots.some(n=>n.atom.neg));
});

test('weak inequalities, equality and skips represent different evidence', () => {
  const chat = new Symbolic();
  const q = 'Choose: A, B\nMaximize x: 0, 3\nMaximize y: 1/2, 0';
  const initial = chat.respond(q);
  const skipped = chat.respond('Skip');
  assert.equal(skipped.status,'open');
  assert.deepEqual(initial.certificate,skipped.certificate);
  assert.notEqual(skipped.pending.next.key,initial.pending.next.key);
  chat.respond('Undo choice');
  const tied = chat.respond('Equal');
  assert.match(tied.title,/tie/);
  assert.deepEqual(tied.certificate.vertices,[['1/2','1/2']]);
  chat.respond('Undo choice');
  const weak = chat.respond('First');
  assert.match(weak.title,/B is optimal/);
  assert.ok(weak.certificate.vertices.some(row=>row.join() === '1/2,1/2'));
  assert.equal(chat.respond('Keep tradeoffs').status,'invalid');
  assert.deepEqual(chat.entries,[]);
});

test('known requirements can exclude a row even when its measurements are incomplete', () => {
  const s = new Symbolic();
  s.respond('My budget is 6.5. Bus costs 13/2. Train costs 7. Bus takes 12.');
  const result = s.respond('Choose: Train, Bus\nMinimize costs\nMinimize takes\nRequire: costs <= my budget');
  assert.match(result.title,/Only Bus/);
  assert.ok(Logic.walk(result.roots).some(n=>n.atom?.s === 'your budget'));
  assert.match(s.respond(apartments).body,/Lake fails/);
  assert.equal(s.respond('Choose: Train, Bus\nMinimize costs\nRequire: costs < 5').status,'unknown');
  s.respond('My budget is 8.');
  assert.equal(s.respond('Choose: Bus, Train\nMinimize costs\nRequire: costs <= my budget').status,'conflict');
});

test('a decision can investigate a chain of rules, ask for a budget and back up without saving either', () => {
  const facts = 'Rail can board. If X has a ticket then X is eligible. If X is eligible then X can board.';
  const chat = replay(facts,trip);
  assert.match(chat.last.body,/Does Ferry have a ticket/);
  assert.equal(chat.last.status,'unknown');
  assert.match(chat.respond('Yes').body,/value for my budget/);
  const proof = chat.respond('Value: 5');
  assert.match(proof.title,/Only Ferry/);
  assert.equal(Logic.walk(proof.roots).filter(n=>n.kind === 'inference').length,2);
  assert.equal(chat.respond('Undo answer').status,'unknown');
  const stillOpen = chat.respond('No');
  assert.equal(stillOpen.status,'unknown');
  assert.match(stillOpen.body,/Can Ferry board/);
  assert.match(chat.respond('No').title,/No option/);
  assert.equal(chat.respond('Can Ferry board?').status,'unknown');
  assert.equal(chat.entries.length,3);
});

test('a disputed requirement or new collateral contradiction blocks a recommendation', () => {
  const chat = new Symbolic();
  chat.respond('Ferry can board. Ferry cannot board. Rail can board. My budget is 8.');
  assert.equal(chat.respond(trip).status,'conflict');
  const other = replay('Rail can board. If Ferry can board then Ada is ready. Ada is not ready.',trip);
  assert.equal(other.respond('Yes').status,'conflict');
  assert.equal(other.respond('Undo answer').status,'unknown');
  assert.match(other.respond('No').body,/value for my budget/);
  assert.match(other.respond('7').title,/Only Rail/);
  assert.equal(other.entries.length,3);
});

test('numbers supplied mid-comparison are temporary, exact and survive transcript replay', () => {
  const prompt = 'Choose: Bluff, Lake\nMinimize costs';
  const s = replay(prompt,'Value: .25');
  assert.match(s.last.body,/Lake/);
  assert.match(s.respond('1/4').title,/ties/);
  assert.equal(s.entries.length,0);
  s.respond('Lake costs 4. Lake does not cost 4.0. Bluff costs 6.');
  assert.equal(s.respond(prompt).status,'conflict');
  assert.equal(s.respond('Compare Lake and Bluff by costs').status,'conflict');
  s.forget(s.entries[1]);
  assert.match(s.respond(prompt).title,/Lake is optimal/);
  s.respond('Lake costs 3.');
  assert.equal(s.respond(prompt).status,'conflict');
});

test('invalid choices and invalid numeric boundaries cannot alter chat memory', () => {
  const s = new Symbolic();
  for (const q of ['Choose: Alpha, ALPHA\nMaximize x: 1, 2', 'Choose: A, B\nMaximize speed: 4',
    'Choose: A, B\nMinimize price: 1/0, 2', 'Choose: A, B\nMaximize x\nRequire: y > 4',
    'Choose: A, B\nMaximize x\nRequire: can enter and has a pass','Keep tradeoffs']) {
    assert.equal(s.respond(q).status,'invalid',q);
  }
  assert.equal(s.entries.length,0);
  assert.throws(()=>solve([[1],[1]]),/constant/);
  assert.throws(()=>solve([[0],[1]],Array(13).fill({answer:'skip'})),/12/);
  assert.equal(solve([[1,0],[0,1]],[
    {i:0,j:1,a:1,b:1,answer:'equal'},{i:0,j:1,a:2,b:1,answer:'second'}
  ]).status,'conflict');
});

test('exact geometry agrees with independently enumerated raw-rate rays and simulated preferences', () => {
  const r = validate(76023,40);
  assert.ok(r.open && r.robust && r.conflict);
  const {totals} = interviews(3,8,1445);
  assert.ok(totals.at(-1).certified > totals[0].certified);
});

test('whole option comparisons can challenge a linear result without changing a profile', () => {
  const s = replay(commute,'First','Second','Compare whole options','Second');
  assert.match(s.last.body,/First · Bus/);
  const result = s.respond('Second');
  assert.match(result.title,/Taxi is a top choice/);
  assert.match(result.body,/different top choice/);
  const reasons = Logic.walk(result.roots);
  assert.ok(reasons.some(n=>n.text?.includes('Taxi ≥ Bus')));
  assert.ok(reasons.some(n=>n.text?.includes('Bus ≥ Train')));
  s.respond('Undo choice');
  assert.match(s.respond('First').title,/Bus is a top choice/);
  assert.match(s.respond('Back to tradeoffs').title,/Train is optimal/);
  assert.deepEqual(s.entries,[]);
});

test('whole mode respects dominance, equality, skipped questions and context', () => {
  const s = replay(commute,'First','Second','Keep tradeoffs');
  const direct = commute + '\nMode: whole';
  assert.equal(s.respond(direct).status,'open');
  assert.equal(s.respond('Equal').status,'open');
  assert.match(s.respond('First').title,/Train, Bus tie/);
  const prompt = 'Choose: Dog, Cat, Fox\nMode: whole\nMaximize size: 1,2,3\nMinimize price: 5,4,6';
  const step = s.respond(prompt);
  assert.match(step.body,/Still in contention · Cat, Fox/);
  assert.equal(s.respond('Skip').status,'open');
  s.respond('Undo choice');
  assert.match(s.respond('Second').title,/Fox is a top choice/);
  assert.equal(s.entries.length,2);
});

test('ordinal comparisons do not need constant marginal utilities', () => {
  const {whole} = interviews(3,8,40091,true);
  assert.ok(whole.questions > 0 && whole.most <= 3);
});

test('reproduce a real model mismatch found by the paired experiment through ordinary chat', () => {
  const {firstError} = interviews(2,1,12450,true);
  // Shift both columns to start at zero, preserving all gains and differences.
  const rows = firstError.rows.map(r=>r.map((x,i)=>x-Math.min(...firstError.rows.map(row=>row[i]))));
  const prompt = ['Choose: A, B, C, D', ...['speed','quality'].map((m,i)=>
    'Maximize ' + m + ': ' + rows.map(row=>row[i]).join(', '))].join('\n');
  assert.equal(prompt,require('../advisor').examples[3][1]);
  const chat = replay(prompt,...firstError.answers);
  assert.match(chat.last.title,/A is optimal/);
  assert.deepEqual(firstError.optimal,[1]);
  chat.respond('Compare whole options');
  firstError.direct.forEach(x=>chat.respond(x));
  assert.match(chat.last.title,/B is a top choice/);
  assert.equal(chat.entries.length,0);
});
