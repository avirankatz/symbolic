const test = require('node:test');
const assert = require('node:assert/strict');
const { saturate, inspect, walk, opposite } = require('../logic');

const atom = (p, s = 'A', o = '', neg = false) => ({ s, p, o, neg });
const fact = atom => ({ kind: 'fact', atom });
const rule = (then, ...conditions) => ({ kind: 'rule', if: conditions, then });
const check = (db, goal) => inspect(db, goal).status;

test('clean support survives a shorter disputed derivation, including downstream, in either order', () => {
  const [p, q, r, s, t] = ['p','q','r','s','t'].map(name => atom(name));
  const dirty = [fact(p), rule(q, p), rule(t, q), rule(q, t), rule(opposite(p), r)];
  const clean = [fact(r), rule(s, r), rule(q, s)];
  for (const program of [dirty.concat(clean), clean.concat(dirty).reverse()]) {
    const db = saturate(program);
    assert.equal(check(db, p), 'conflict');
    assert.equal(check(db, q), 'true');
    assert.equal(check(db, opposite(t)), 'false');
    const proof = walk(inspect(db, t).roots).filter(n => n.atom);
    assert.deepEqual(proof.map(n => n.atom.p), ['r','s','q','t']);
  }
  const db = saturate([...dirty, fact(r)]);
  const result = inspect(db, t);
  assert.equal(result.status, 'conflict');
  assert.deepEqual(result.roots.map(node => node.atom), [t, opposite(p)]);
  assert.equal(check(db, opposite(q)), 'conflict');
  assert.equal(check(db, s), 'unknown');
  assert.equal(check(db, r), 'true');
  assert.equal(check(saturate([...dirty, ...clean, rule(opposite(q), p)]), q), 'conflict');
});

test('predicate signs remain distinct and subject/object matching ignores case', () => {
  const db = saturate([
    fact(atom('!q')), fact(atom('x','a','Boat')), fact(atom('x')),
    rule(atom('out','?s','?o'), atom('x','?s','?o'), atom('x','?s','boat'))
  ]);
  assert.equal(check(db, atom('q')), 'unknown');
  assert.equal(check(db, opposite(atom('!q'))), 'false');
  assert.equal(check(db, atom('out','A','BOAT')), 'true');
  assert.equal(check(db, atom('out')), 'unknown');
});

test('invalid facts, unsafe rules, and nonground questions fail closed', () => {
  for (const entry of [
    fact(atom('p','?x')), fact(atom('p','a','?x')), fact(atom('?p')),
    fact(atom('p','A','','false')), rule(atom('p')), rule(atom('p','?y'), atom('q','?x'))
  ]) assert.throws(() => saturate([entry]), SyntaxError);
  assert.throws(() => inspect(saturate([]), atom('p','?x')), SyntaxError);
});

test('bounds include the clean pass and are inclusive at the reported totals', () => {
  const [p,q,r] = ['p','q','r'].map(name => atom(name));
  const input = [fact(p), fact(opposite(p)), fact(r), rule(q,p), rule(q,r)];
  const { stats } = saturate(input);
  const bounds = { maxDepth: stats.depth, maxFacts: stats.facts, maxWork: stats.work };
  assert.equal(stats.facts, 4);
  assert.equal(stats.depth, 1);
  assert.deepEqual(saturate(input,bounds).stats, stats);
  for (const [name, value] of Object.entries(bounds)) {
    assert.throws(() => saturate(input,{ [name]: value - 1 }), /too large/);
    for (const invalid of [-1, 2.1, NaN, Infinity]) {
      assert.throws(() => saturate(input,{ [name]: invalid }), RangeError);
    }
  }
});

test('explicitly extended depth permits long proofs', () => {
  const input = [fact(atom('0'))];
  for (let i = 1; i <= 100; i++) input.push(rule(atom(String(i)), atom(String(i-1))));
  assert.throws(() => saturate(input), /too large/);
  const db = saturate(input, { maxDepth: 100 });
  assert.equal(db.stats.depth, 100);
  assert.equal(walk(inspect(db, atom('100')).roots).length, 201);
});

test('selective indexed joins scale linearly on disjoint chains, including reverse triggers', () => {
  function chain(n) {
    const input = [rule(atom('out','?a','?e'),
      atom('p','?a','?b'), atom('q','?b','?c'), atom('r','?c','?d'), atom('s','?d','?e'))];
    for (const [rel, left, right] of [['p','a','b'], ['q','b','c'], ['r','c','d'], ['s','d','e']]) {
      for (let i = 0; i < n; i++) input.push(fact(atom(rel, left + i, right + i)));
    }
    const db = saturate(input, { maxFacts: n * 5, maxWork: n * 100 });
    assert.equal(db.facts.size, n * 5);
    assert.equal(check(db, atom('out', 'a0', 'e0')), 'true');
    assert.equal(check(db, atom('out', 'a0', 'e1')), 'unknown');
    const proof = inspect(db, atom('out', 'a0', 'e0')).roots[0];
    assert.deepEqual(proof.parents.slice(0,-1).map(n => n.atom.p), ['p','q','r','s']);
    return db.stats.work;
  }
  assert.equal(chain(2048), 16 * chain(128));
});
