const test = require('node:test');
const assert = require('node:assert/strict');
const Planner = require('../planner');
const Logic = require('../logic');
const Symbolic = require('../symbolic');
const {check, stress} = require('../research/planning');
const [commute, route] = Planner.examples.map(([, prompt]) => prompt);
const plan = (text, options) => Planner.solve(Planner.parse(text), options);

test('chat knowledge changes the optimal plan, while simulated effects stay temporary', () => {
  const chat = new Symbolic();
  chat.respond('Learn world facts v1');
  const before = structuredClone(chat.entries);
  const result = chat.respond(commute);
  assert.equal(result.status, 'plan');
  assert.match(result.title, /20/);
  assert.deepEqual(chat.entries, before);
  assert.ok(Logic.walk(result.roots).some(n => n.kind === 'inference' && n.atom?.p === 'can'));
  assert.equal(chat.respond('Can I board?').status, 'unknown');
  chat.respond('I have a pass.');
  assert.equal(plan(commute, chat).cost, 16);
  assert.equal(chat.respond('Am I at Campus?').status, 'unknown');
  chat.forget(chat.entries.at(-1));
  assert.equal(plan(commute, chat).cost, 20);
});

test('a reusable operator joins over a route, with a cheaper two-step plan than the direct action', () => {
  const problem = Planner.parse(route);
  const {steps, cost} = Planner.solve(problem);
  assert.equal(cost, 4);
  const checked = Planner.replay(problem, steps);
  assert.equal(checked.cost, cost);
  assert.deepEqual(checked.trace.map(step => step.effects[1].o), ['Park','Harbor']);
  assert.equal(checked.trace[0].effects[0].neg, true);
  const path = Logic.walk(checked.roots);
  assert.equal(path.filter(n => n.kind === 'calculation').length, 2);
  for (const [i, node] of path.entries()) {
    for (const parent of node.parents ?? []) assert.ok(path.indexOf(parent) < i);
  }
  assert.throws(() => Planner.replay(problem, steps.slice(1)), /during replay/);
  assert.throws(() => Planner.replay(problem, steps.slice(0,1)), /during replay/);
  const forged = structuredClone(steps);
  forged[0].bindings[1][1] = 'Harbor';
  assert.throws(() => Planner.replay(problem, forged), /during replay/);
  assert.equal(plan(route.replace('Park links Harbor.', 'Park links Hill.')).cost, 7);
});

test('explicit negatives are required, and removing support retracts derived facts', () => {
  const task = `Plan: Door is open and Lamp is lit.
Rule: If Robot has a cell then Robot can move.
Unlock (1): Robot can move -> Door is open and Robot does not have a cell.
Light (1): Robot can move -> Lamp is lit and Robot does not have a cell.
Recharge (3): Robot does not have a cell -> Robot has a cell.`;
  assert.equal(plan(task).status, 'exhausted');
  assert.equal(plan(task + '\nStart: Robot has a cell.').cost, 5);
  assert.equal(plan(task + '\nStart: Robot does not have a cell.').cost, 8);
});

test('invariants require proof in every intermediate state, including the initial state', () => {
  const task = `Plan: File is sent.
Start: File is encrypted.
Decrypt (1): File is encrypted -> File is not encrypted.
Send (1): File is not encrypted -> File is sent and File is encrypted.
Send securely (6): File is encrypted -> File is sent.`;
  assert.equal(plan(task).cost, 2);
  const safe = Planner.parse(task + '\nKeep: File is encrypted.');
  assert.equal(Planner.solve(safe).cost, 6);
  assert.throws(() => Planner.replay(safe, plan(task).steps), /during replay/);
  assert.equal(plan(task + '\nKeep: File is archived.').status, 'exhausted');
});

test('conflicted support, conflicting effects and new derived contradictions fail closed', () => {
  const task = `Plan: Item is ready.
Start: Item is marked. Item is not marked.
Rule: If Item is marked then Item is checked.
Check (1): Item is checked -> Item is ready.`;
  assert.equal(plan(task).status, 'exhausted');
  assert.equal(Planner.respond(task).status, 'conflict');
  assert.equal(plan(task + '\nOverwrite (2): always -> Item is marked.').status, 'exhausted');
  assert.equal(plan(task + '\nPrepare (3): always -> Item is ready.').cost, 3);
  assert.equal(plan(task + '\nBad (2): always -> Item is ready and Item is not ready.').status, 'exhausted');
  const derived = task + '\nPrepare (3): always -> Item is ready.\nRule: If Item is ready then Item is red.\nStart: Item is not red.';
  assert.equal(plan(derived).status, 'exhausted');
  assert.throws(() => Planner.replay(Planner.parse(derived), [{name:'Prepare', bindings:[]}]), /contradiction/);
});

test('a zero-cost cycle terminates, and a budget stop never certifies a cost or impossibility', () => {
  const task = `Plan: Gate is unlocked.
Start: Gate is open.
Close (0): Gate is open -> Gate is not open.
Open (0): Gate is not open -> Gate is open.`;
  assert.equal(plan(task).status, 'exhausted');
  const direct = task + '\nUnlock (1): always -> Gate is unlocked.';
  assert.equal(plan(direct).cost, 1);
  assert.equal(plan(direct + '\nStart: Gate is unlocked.').cost, 0);
  for (const limits of [{maxStates:1},{maxWork:1}]) {
    const r = plan(direct, limits);
    assert.equal(r.status, 'cutoff');
    assert.equal(r.cost, undefined);
    assert.equal(r.steps, undefined);
    assert.match(Planner.respond(direct, limits).title, /stopped/);
  }
});

test('schema validation rejects unbound effects and accidental rules or questions', () => {
  assert.equal(Planner.respond('Where is Sky?'), null);
  for (const line of [
    'Bad (-1): always -> Item is ready.',
    'Bad (1): Robot owns X -> Y is ready.',
    'Bad (1): always -> Y is ready.',
    'Bad (1): always -> Is Item ready?',
    'Start: All robots are ready.',
    'Keep: Is Item green?',
    'Rule: Item is ready.',
    'Do (1): always -> Item is ready.\nDo (2): always -> Item is red.'
  ]) assert.throws(() => plan('Plan: Item is ready.\n' + line), SyntaxError);
});

test('packing only charges actions once, even if an effect achieves two goals', () => {
  const task = `Plan: Ada is ready and Bob is ready.
Single (8): always -> Ada is ready and Bob is ready.
Fetch (1): always -> Kit is available.
Use (4): Kit is available -> Ada is ready and Bob is ready.`;
  assert.equal(plan(task).cost, 5);
  assert.equal(plan(task, {strategy:'uniform'}).cost, 5);
  assert.equal(stress(10).expanded, 11);
  assert.equal(stress(6, 'uniform').expanded, 64);
  assert.equal(stress(32, 'astar', true).expanded, 33);
  assert.equal(stress(12, 'astar', 'schema').status, 'cutoff');
});

test('symbolic search agrees with an exhaustive finite-state oracle', () => {
  const results = check(442901, 100);
  assert.ok(results.reachable > 0 && results.unreachable > 0);
});

test('a check compares both temporary branches and survives session replay', () => {
  const restore = require('../session');
  const chat = new Symbolic();
  const result = chat.respond(commute);
  assert.deepEqual(result.suggestions, ['Yes','No']);
  assert.match(result.body,/Yes → .*16\nNo → .*20/);
  assert.match(chat.respond('Yes').title, /16/);
  assert.deepEqual(chat.entries, []);
  const session = restore(JSON.stringify({events:[{text:commute}], draft:''}));
  assert.match(session.chat.respond('No').title, /20/);
  assert.deepEqual(session.chat.entries, []);
  chat.respond('I have a pass.');
  assert.deepEqual(chat.respond(commute).suggestions, []);
  assert.equal(chat.entries.length, 1);
  assert.throws(() => Planner.parse(commute + '\nCheck: I am at Home.'), SyntaxError);
});

test('a counterfactual that causes collateral contradictions cannot support a plan', () => {
  const chat = new Symbolic();
  const q = `Plan: Sam is ready.
Start: Cam is not ready.
Check: Sam is awake.
Rule: If Sam is awake then Cam is ready.
Work (1): Sam is awake -> Sam is ready.`;
  const answer = chat.respond(q);
  assert.equal(answer.status,'unknown');
  assert.match(answer.body,/Yes → This would create a contradiction/);
  assert.equal(chat.respond('Yes').status,'conflict');
  assert.deepEqual(chat.entries, []);
});

test('a cheaper indirect proof, a cycle and an unbound witness must all preserve optimality', () => {
  const task = `Plan: Ada is ready and Bob is ready.
Rule: If X is awake then X is ready.
Rule: If X is ready then X is awake.
Rule: If X trusts Y and Y has a pass then X is ready.
Start: Ada trusts Cam. Bob trusts Cam.
Direct (9): always -> Ada is ready and Bob is ready.
Wake (4): always -> Ada is awake and Bob is awake.
Issue (1): always -> Cam has a pass.`;
  assert.equal(plan(task).cost,1);
  assert.equal(plan(task, {strategy:'uniform'}).cost,1);
  assert.equal(plan(task.split('\nIssue')[0]).cost,4);
});

test('proof cuts respect direct evidence and shared cheaper actions through multiple rule paths', () => {
  const task = `Plan: Ada is ready and Bob is ready.
Rule: If X is awake and X has a badge then X is ready.
Rule: If X is invited then X is ready.
Start: Ada is awake. Bob is awake.
Direct (6): always -> Ada is ready and Bob is ready.
Invite (5): always -> Bob is invited and Ada is invited.
Get kit (1): always -> Kit is here.
Issue (3): Kit is here -> Ada has a badge and Bob has a badge.`;
  assert.equal(plan(task).cost,4);
  assert.equal(plan(task + '\nStart: Ada is ready. Bob is ready.').cost,0);
  assert.equal(plan(task + '\nStart: Bob has a badge. Ada is invited.').cost,0);
});
