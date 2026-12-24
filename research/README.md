# Can cheaper coding make symbolic AI general?

**This experiment supports reuse of a decision procedure across domains.**
It also produced two distinct failure modes. A missing input can make a
well-formed question unanswerable, and a plausible false input can make a
wrong answer look fully justified. The evidence here does not establish why
earlier symbolic systems stalled or whether modern coding assistance
removes their primary bottleneck.

We began with three narrower questions. A [second round](#4-can-the-same-symbolic-memory-support-different-kinds-of-reasoning) tests planning, rule discovery, investigation and preference interviews.

| Question | What we observed | What we still had to supply |
|---|---|---|
| Can an unfamiliar decision be encoded without extending the solver? | A separately authored recorder rental model worked against the stated interface. The same engine also handled commuting, package metadata and language coverage. | Alternatives, states, vocabulary, consequences, constraints and utility |
| Can the system choose evidence online? | The [one-request study](acquisition.md) settled 80 of 207 open comparisons versus 40.5 expected from uniform choice. | Source mappings, artificial bounds, and 127 unresolved cases even with hindsight |
| Can it grow beyond hand-entered chat knowledge? | Two [structured adapters](../docs/acquisition.md) extracted 2,048 versioned claims. One [coverage experiment](coverage.md) reused the same model over 32,896 pairs. | Source selection, schema mapping, review and the assumption that an observation applies to the user |
| Can we get more answers without making up facts? | General interval arithmetic increased settled comparisons from 496 to 3,257. It still left 29,639 unresolved. | Defensible bounds and an objective for which those bounds are informative |

The useful distinction is between implementing a reusable operation and
encoding its inputs correctly. In this case a new general operation helped,
but more than 90% of real-data comparisons still needed more information.
The tests below separate implementation correctness from decision quality.

Run `npm test` for regression checks and `npm run research` for both seeded
batches, the corruption test, the full coverage sweep and the second round. All use local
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

## 4. Can the same symbolic memory support different kinds of reasoning?

The second iteration connects four additional operations to the signed
database. Run `npm run research:reasoning` from the root. The full
`npm run research` also includes the earlier experiments. Each study below
is a programmatic simulation or an exhaustive check of a finite model.
None used human participants.

| Task | Independent check or comparison | Result | Observed limit |
|---|---|---|---|
| [Investigate](../docs/inquiry.md) | Enumerate partial signed assignments in 400 generated acyclic programs | Matched all 485 minimal routes and 283 question games | Relational witnesses require grounding evidence. Absent intermediate facts cannot be freely assumed. |
| [Discover](../docs/induction.md) | Generate unseen labels from each of 14 conjunctions of up to three out of four traits | Recovered all 14 on the full 16-vector cube. Used 3.86 extra labels on average against 7.02 in random order. | With one hidden exception, the first unique classifier was wrong somewhere in every one of 28 variants. |
| [Plan](../docs/planner.md) | Solve 1,000 finite worlds by Bellman relaxation over integer states | Exact agreement on minimum cost or infeasibility with uniform search, A* and A* with rule-derived goals | 32 independent goals took 33 A* expansions. A single shared action schema hit the search limit at 12 goals. |
| [Choose](../docs/advisor.md) | Enumerate the feasible extreme weights independently for 400 comparisons | Matched every extreme point and worst loss where feasible. Both implementations reported 111 conflicts, 129 robust outcomes and 160 open results. | Exact optimization can still give poor advice under the wrong model of preferences. |

Separate experiments measure how the system behaves outside its assumptions.
With a hidden exception, 16 of the classifiers fired on a negative and 12
missed positives. A second phase looks for both kinds of errors among
available unlabelled cases. It detected all 28 failures with 80 extra
labels in total. Only four failed on the first additional question. On the
correctly specified conjunctions, checking every remaining case cost another
10.14 labels per trial on average. The audit was extended after seeing the
missed positives. These are development results, with no claim of
independent validation on a new family.

### Preference interviews and a deliberate model mismatch

[The preference experiment](preferences.js) first checks the optimization
mathematics. The primary algorithm clips a simplex of swing weights. The
reference enumerates intersections of active constraints in marginal-rate
coordinates using integer cofactors and then rescales each feasible ray.
Seed 42071 determines 400 sets of signed comparisons over 2–5 measures.
The agreement check compares the complete vertex sets and each option's
worst loss. This experiment tests the solver against an independent
implementation of the same assumptions.

A second experiment generates 80 four-option decisions at each dimensionality
using seeds 12452, 12453 and 12454. Attributes are integer draws from −4
through 7 with a correction for constant columns. A hidden respondent assigns
each measure a positive integer rate from 1 through 9. The solver sees only
measurements and answers to questions it selects. Each trial uses at most six
questions about isolated improvements. We count a certificate when an option
is optimal under every remaining nonnegative linear weighting. The respondent
scores the actual options independently.

Each table row uses the same worlds and rates twice. In the first run the
utility of a gain t on criterion j is rⱼ t. In the second it is
rⱼ t / (1 + t). Gains are measured above the worst observed reading for
each criterion. The respondent answers each question about improvements
starting from that same worst reading. Total utility sums all measures.
The solver still assumes linear preferences in both runs.

| Measures | Linear certificates before questions | Linear certificates after ≤6 | Wrong | Diminishing returns certificates after ≤6 | Wrong |
|---|---:|---:|---:|---:|---:|
| 2 | 31/80 | 80/80 | 0 | 80/80 | 19 |
| 3 | 6/80 | 59/80 | 0 | 71/80 | 31 |
| 4 | 3/80 | 41/80 | 0 | 49/80 | 16 |

All 180 certificates for the first group agreed with the hidden linear
preferences. Under diminishing returns, **66 of the 200 certificates**
contained only suboptimal choices. The solver became more willing to
issue certificates even as its advice got worse. A mathematically valid
certificate establishes a conditional statement about the formal model.
The figures are specific to the generators and interview design.
[Reproduce the first failure in chat](../examples/try-it.md). The runner
reports the first error in each batch, including its original measurements,
rates, answers and optimal set.

**A check that uses stronger evidence.** After observing this failure, we
implemented a second mode. Ask which of two *actual options* is preferable,
use componentwise dominance and take the transitive closure. A simulated
respondent supplies the comparisons directly from its true utility. All
480 interviews returned a top option, with at most three comparisons for
four alternatives. Per family, the runs used 60, 144 and 172 comparisons
respectively across the three batches of 80. This tests the implementation
of preference ordering under consistent and monotone replies. It relies on
the respondent to solve local choices and offers no learned trade-offs for
new option sets. It provides no evidence about the accuracy of extrapolating
a person's preferences or their ability to make consistent comparisons.

### What these results suggest

Lower coding cost can make it practical to combine more reasoning
procedures and check each against a separate reference. Which questions
are worth asking, which measurements to collect and whether the chosen
language represents the actual situation still determine the quality of
the result. The sharpest failures here arose from an unrepresented
exception, nonlinear preferences and search sensitivity to equivalent
encodings. All three are reproducible without changing the vocabulary.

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
