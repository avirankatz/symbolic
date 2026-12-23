// Paired degradation test. One random cost is replaced, then both claims
// are retained instead. The latent world never changes.
const assert = require('node:assert/strict');
const {generate, encode, oracle} = require('./challenge');

function experiment(evaluate, seed = 29173, trials = 512) {
  const replacement = {unchanged: 0, nonunique: 0, inferior: 0, violatesBudget: 0};
  const disagreement = {unchanged: 0, incomplete: 0};
  let considered = 0;
  for (let i = 0; i < trials; i++) {
    const key = (seed + i) >>> 0;
    const world = generate(key);
    const truth = oracle(world);
    if (truth.status !== 'recommend') continue;
    considered++;
    const [winner] = truth.winners;
    const corrupt = structuredClone(world);

    // Select without using the winner or eligibility. Use the same intervention
    // for the replacement condition and the disagreement condition.
    const ticket = Math.imul(key ^ 0x72bdac37, 0x9e3779b1) >>> 0;
    const j = Math.floor(ticket / 2 ** 32 * world.actions.length);
    const wrong = corrupt.actions[j];
    wrong.fee = (wrong.fee + 1 + ticket % 5) % 6;
    const observed = oracle(corrupt);
    const wrongModel = encode(corrupt);
    const actual = evaluate(wrongModel);
    assert.equal(actual.status, observed.status, 'replacement status at ' + key);
    assert.deepEqual([...actual.winners].sort(), observed.winners, 'replacement winners at ' + key);
    if (actual.status !== 'recommend') replacement.nonunique++;
    else if (actual.winners[0] === winner) replacement.unchanged++;
    else if (world.actions.find(a => a.name === actual.winners[0]).fee > world.budget) replacement.violatesBudget++;
    else replacement.inferior++;

    const combined = encode(world);
    combined.facts.push(wrongModel.facts[2 * j]);
    const answer = evaluate(combined);
    // A missing cost can't restore a revoked permit. With every permit in
    // force, the ambiguous cost affects eligibility or the payoffs.
    if (wrong.outcomes.every(o => o.permit)) {
      assert.equal(answer.status, 'incomplete', 'disagreement at ' + key);
      assert.deepEqual(answer.winners, []);
      disagreement.incomplete++;
    } else {
      assert.equal(answer.status, 'recommend', 'irrelevant disagreement at ' + key);
      assert.deepEqual(answer.winners, [winner]);
      disagreement.unchanged++;
    }
  }
  return {seed, trials, considered, replacement, disagreement};
}

if (require.main === module) console.log(JSON.stringify(experiment(require('../decision').evaluate), null, 2));

module.exports = experiment;
