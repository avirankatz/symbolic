# Can cheaper coding make symbolic AI general?

**This experiment supports reuse of a decision procedure across domains.**
It also produced two distinct failure modes. A missing input can make a
well-formed question unanswerable, and a plausible false input can make a
wrong answer look fully justified. The evidence here does not establish why
earlier symbolic systems stalled or whether modern coding assistance
removes their primary bottleneck.

We asked three narrower questions.

| Question | What we observed | What we still had to supply |
|---|---|---|
| Can an unfamiliar decision be encoded without extending the solver? | A separately authored recorder rental model worked against the stated interface. The same engine also handled commuting, package metadata and language coverage. | Alternatives, states, vocabulary, consequences, constraints and utility |
| Can it grow beyond hand-entered chat knowledge? | Two [structured adapters](../docs/acquisition.md) extracted 2,048 versioned claims. One [coverage experiment](coverage.md) reused the same model over 32,896 pairs. | Source selection, schema mapping, review and the assumption that an observation applies to the user |
| Can we get more answers without making up facts? | General interval arithmetic increased settled comparisons from 496 to 3,257. It still left 29,639 unresolved. | Defensible bounds and an objective for which those bounds are informative |

The useful distinction is between implementing a reusable operation and
encoding its inputs correctly. In this case a new general operation helped,
but more than 90% of real-data comparisons still needed more information.
The tests below separate implementation correctness from decision quality.

Run `npm test` for regression checks and `npm run research` for both seeded
batches, the corruption test and the full coverage sweep. All use local
fixtures. [Formal specification](../docs/decisions.md) ·
[Logic oracle and scaling](../docs/logic.md) · [Coverage and masking](coverage.md)

## What would count against the approach?

A wrong optimal set, a changed answer after a harmless permutation, or a
recommendation that depends on a disputed premise is a failure. A system can
also pass all three checks and give harmful advice from plausible but incorrect
inputs. The experiments below separate those questions.

Run these commands from the repository root with Node 20 or later.

```sh
node test/transfer.test.js
node research/challenge.js 29173 512
node research/challenge.js 936818109 2000
node research/corruption.js
```

## 1. A new domain with no new engine code

[The field recording model](field-recording.json) was authored against the
model interface before the decision engine was available. The numbers are
fictional. The model takes 17 facts, two relational rules, two requirements,
three utility terms and two priors. Six of those facts are state-dependent
forecasts that someone must obtain or estimate. There is no fitted model or
built-in concept of a recorder.

To reproduce the decision, run

```sh
node -e "const {evaluate} = require('./decision'); const r = evaluate(require('./research/field-recording.json')); console.log(r.status, r.priors)"
```

The owner must have a mic whose output matches a recorder input. The budget
rules out Summit. Each usable minute earns one point, delivering at least 60
minutes earns another 20, and each credit spent costs one point.

| Recorder | Calm | Gusts | Expected, 80% calm | Expected, 40% calm |
|---|---:|---:|---:|---:|
| Breeze | 102 | 17 | 85 | 51 |
| Storm | 74 | 69 | 73 | 71 |

For calm probability *p*, Breeze's advantage is *80p − 52*. It wins above
65%, ties there, and loses below. Choosing a single recorder from both
forecasts would require more assumptions. Perfect foresight is worth 52/5 and
56/5 points respectively. A meter with 75% sensitivity and specificity costs
two points. The transfer tests check that its expected **net** value changes
from +1/5 to −7/5 across the forecasts. They also remove mic ownership from
the model and supply, contradict and withdraw it in conversation.

## 2. Differential and metamorphic checks

[challenge.js](challenge.js) generates worlds with two to six actions, two to
four states, one to three priors and invented vocabulary. The generator and
oracle were written before running the engine. Each world is encoded as
signed permit rules, budget checks and a contingent payoff. A revoked permit
in any state excludes that action everywhere. A successful action earns an
integer yield, failure earns −3/2, and the fee costs half a point per unit.

The independent oracle computes in integer half-points and integer probability
weights. It enumerates all feasible mappings from states to actions, up to
6⁴, and compares the best such policy with the best constant action to value
perfect information. It does not use the engine's parser, inference,
arithmetic, or optimization functions. The check includes exact per-prior
scores, all ties, common winners, exclusions and value of perfect information.

For each world the runner also reverses input ordering with matching
probabilities, adds an unrelated contradiction, and applies the utility
transformation *3u − 7*. Each is a separate run. Where feasible, three further
runs delete a license premise, contradict it, or add a second cost for one
eligible action. Those cases must return incomplete with no winners or
information value. The runner stops on the first discrepancy and gives a
single-case replay command. Provide a new unsigned 32-bit seed and count to
draw another batch.

| First seed | Worlds | Recommend | Tie | Sensitive | Infeasible | Expected abstentions in modified worlds | Total checks | Mismatches |
|---:|---:|---:|---:|---:|---:|---:|---:|---:|
| 29173 | 512 | 391 | 2 | 55 | 64 | 1,344 | 3,392 | 0 |
| 936818109 | 2,000 | 1,497 | 6 | 264 | 233 | 5,301 | 13,301 | 0 |

These are related tests on a single family of formal problems. New names
test independence from vocabulary. They do not establish transfer to a new
problem structure or to raw text.

## 3. A counterexample to reliable advice from consistent inputs

[corruption.js](corruption.js) uses the first batch's 391 worlds with a
unique common winner. It changes one action's fee to a different in-range
number, selected deterministically without looking at the winner. It first
replaces the original fee, then runs a paired trial keeping both claims.
The unmodified world supplies the ground truth in both trials.

| Outcome | Wrong claim alone | Both claims |
|---|---:|---:|
| Original winner | 326 | 125 |
| No unique choice from a complete model | 30 | 0 |
| Feasible but inferior under at least one true prior | 22 | 0 |
| Violates the true budget | 13 | 0 |
| Abstains due to unresolved evidence | 0 | 266 |

**35 of 391 decisions produced a wrong unique recommendation** when only
the incorrect claim survived. Every replacement decision still agreed with
the oracle on the altered inputs. When both claims were retained, the 125
unchanged answers were possible because an independent permit failure
already excluded the affected action. Preserving contradictions bought
safety here at a large cost in coverage.

These are fault-injection results, not estimates of real-world error rates.
They give a reason to preserve independent evidence, inspect source changes
and validate important premises against ground truth. A consistent lie, a
stale forecast, a missing alternative or a mistaken user preference can
still pass formal checks.

## What remains untested

A single hand-authored transfer and synthetic checks cannot distinguish the
historical cost of writing software from the cost of acquiring, maintaining
and validating knowledge. A stronger follow-up would freeze the engine and
give independent authors unseen domains, with the same source access, a
fixed time budget and randomized access to coding assistance. Compare
authoring time, unsupported requirements, independently adjudicated mistakes,
abstention and realized regret on withheld cases. Count every failed domain
and record time spent gathering evidence separately from coding. That would
directly test whether lower coding costs materially improve useful coverage.


## A stronger test of the coding-cost hypothesis

Freeze the interface, parser and scoring protocol before revealing new tasks.
Use independent teams and rotate domains across teams to avoid carryover.
Cross two factors, coding assistance on or off and prevalidated structured
evidence versus the original documents. Give each team equal time per task.
Include decisions involving temporal effects, ambiguous entities, changing
preferences and missing alternatives. Allow abstention and explicit reports
that the formalism cannot express the problem.

1. Have a separate group collect users’ trade-offs and define a withheld
   set of factual corrections, admissible actions and outcome utilities.
   Keep those labels inaccessible to model authors.
2. Log minutes spent writing engine code, mapping sources, building the
   model, eliciting preferences, reviewing claims and fixing errors. Record
   every added predicate, operator and adapter, including work that fails.
3. Compare eligible coverage, constraint violations, regret on answered
   cases and the cost of abstention separately. Report risks by domain
   and by time budget. Count errors against withheld evidence and user
   judgments, even when the formal proof is valid.
4. A coding bottleneck predicts that assisted teams finish more domains at
   comparable regret and violation rates. A large effect of prevalidated
   evidence with little coding effect favors a knowledge acquisition
   explanation. If both help, estimate their interaction. Report uncertainty
   across independent teams and domains, not across thousands of correlated
   permutations of one template.

This controlled authoring study has **not** been run. Current synthetic
agreement cannot substitute for independent users and a comparison group.
