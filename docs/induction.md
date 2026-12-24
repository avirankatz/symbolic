# Learning rules from contrasting cases

A deduction starts from a rule. Discovery starts from examples, finds several patterns consistent with what you showed it and looks for an observation that could separate them. The result is an empirical hypothesis. Even a single surviving pattern can be wrong.

## An experiment you can repeat

Paste this as a single message.

```text
Discover: X can enter
Ada is a pilot. Ada has a badge. Ada can enter.
Bea is a pilot. Bea has a badge. Bea can enter.
Cal is not a pilot. Cal does not have a badge. Cal cannot enter.
Cy is a pilot. Cy does not have a badge.
```

- Three patterns fit. Perhaps a badge suffices, perhaps being a pilot suffices, or perhaps both are required. Inspect the evidence for the first pattern in Reasoning.
- Cy distinguishes the pilot-only explanation. Send `Test: no` to simulate a negative outcome for Cy. Two patterns survive.
- No remaining example separates them. The learner constructs a hypothetical individual who has a badge and is not a pilot. Send `Test: no` again. Only the conjunction survives. Restart the original prompt and try other branches.
- Ask `Can Ada enter?` in an otherwise empty chat. The discovery supplied no enduring premises for this query. To adopt an implication after reviewing it, explicitly send `If X has a badge and X is a pilot then X can enter.` as a normal message. Sending a rule teaches that rule to the conversation.

For a different type of test, start the original experiment again and send `Predict: Can Cy enter?`. One implication proves yes, the other two leave the question open. The provisional classifiers vote one yes and two no. The difference matters. Failure to satisfy a rule's conditions does not imply its conclusion is false. Predict keeps the original simulated test available.

The lines below the Discover header and simulated labels live in the current experiment. Like ordinary prompts they can appear in saved transcripts and replay. They never add facts or rules to chat memory. To work from removable, persistent observations, send your facts in ordinary messages first. Then use just `Discover: X can enter`. Add new evidence in chat and run the command again to rebuild the candidate space.

## Two sufficient routes

```text
Discover: X can glow
Pip is amber. Pip can glow. Fen is amber. Fen can glow.
Zoe is striped. Zoe can glow. Rio is striped. Rio can glow.
Tim is not amber. Tim is not striped. Tim cannot glow.
```

One fitted pattern consists of two ordinary rules. Either property is enough to predict glowing in this classifier. Adopting both implications would only let the prover establish positive outcomes when one fires. Even observing that someone lacks both properties would leave the deductive question open. A negative conclusion in chat requires its own evidence.

## What the search covers

The implementation is in [induction.js](../induction.js). A target is one positive property with the subject X and a fixed complement, such as `X is a pilot`, `X has a pass` or `X can swim`.

1. Group direct facts by subject. Each distinct subject has at most one training label. If a label has a conflicting proof, stop and show the dispute. Exclude the target property in both signs from the feature set. Exclude disputed features. Neither rules nor their consequences serve as training examples. A feature whose recorded value was derived outside the system could still leak the answer.
2. Require at least two positive cases and one explicit negative. Enumerate conjunctions of one to three signed properties observed together on at least two positives. Keep only those that round-trip through the English rule parser. Reject a clause unless every negative case has direct evidence against at least one of its conditions. An absent measurement never counts as opposition.
3. Keep each single clause covering every positive, plus pairs whose combined coverage reaches every positive and where each branch covers a case the other misses. A pattern is thus one or two conjunctions joined by OR. Signed feature agreement uses the same case conventions as the [logic engine](logic.md).
4. Sort by literal count and then clause count. Present up to three of the simplest patterns. Tests consider **all** retained patterns. The ranking is a readability preference, with no statistical confidence attached.

Training and simulated testing evaluate a pattern as a complete classifier. A conjunction is true when every condition is witnessed, false when one is explicitly refuted, and unknown otherwise. A disjunction is true when one clause succeeds and false when all clauses fail. Every training label must be accounted for. Simulation narrows the original candidate list without inventing replacement rules to fit the simulated answers.

### Predicting through rules

After a discovery, start a prompt with `Predict:`. Supply optional facts and rules followed by a single yes/no question. For example, try `Predict: Ren is a pilot. If X can enter then X is welcome. Is Ren welcome?` The engine first closes the temporary context without any proposed rule. It then closes the same context separately with each candidate. A new contradiction anywhere is flagged. The answer counts yes, no, unknown, disputed and inconsistent trials and displays one proof per observed result category. A classifier vote of no need not supply a deductive negative. Disagreement counts are sensitive to the hypothesis language. They have no probability calibration.

The comparison supports at most 64 candidates, with 1.5 million aggregate inference work and fact units. Each closure has a 5,000-fact limit. Prediction inputs disappear after that trial. The active discovery and any pending test remain available.

### Choosing the next question

Among unlabelled subjects where every candidate gives a definite answer and ordinary deduction leaves the target unknown, maximize the smaller of the yes and no counts. This maximizes the number of patterns eliminated by the less helpful answer **on this turn**. It has no guarantee of minimizing the total number of questions. The counts describe disagreement among symbolic expressions, not probabilities.

If no observed case splits the candidates, enumerate signed assignments for up to eight distinct candidate properties on a new subject. Check up to eight best splits against the current logical background. Require undisputed input properties and a still-unknown target. Logical consistency does not make a hypothetical combination physically realizable.

When just one pattern survives, the next question switches to searching for exceptions. Among observed unlabelled cases where the rule would fire, prefer the row with the largest distance from its nearest positive example. Distance counts explicitly opposite readings on comparable properties. Unmeasured features earn no distance. Once no such case remains, audit the cases the classifier predicts negative, using the same distance to a known negative. A positive answer exposes missing coverage. That observation can invalidate the complete classifier while leaving the one-way implication intact. Neither phase can find an exception outside the observable pool. A simulation that creates a new contradiction is reported separately and can be retried.

The search supports at most 80 labelled subjects, 20 repeated candidate properties and 2,048 fitting patterns. Larger requests fail explicitly. Each closure is limited to 5,000 signed facts and 500,000 join work units. Limits on hypothesis size, minimum support, expressibility and probe enumeration can all cause genuine regularities to be missed. With more than eight properties an observation can still separate patterns even though no synthetic probe is attempted.

## A reproducible test of label efficiency

Run `node research/induction.js` from the project root. [The experiment](../research/induction.js) gives the learner two distinct positive subjects with all four binary properties, one negative subject with none and the 14 remaining feature vectors without labels. The hidden mechanism is each nonempty conjunction of up to three of the four properties in turn. The teacher answers selected questions by integer bit tests. Each final rule is run through ordinary English and deduction on new subject names at all 16 feature vectors.

| Additional labels until one candidate remains | Mean over 14 mechanisms |
|---|---:|
| Pick a case splitting the candidates | 3.86 |
| Reveal cases in random order without replacement | 7.02 |

All 14 surviving rules fired on exactly the intended inputs. For the random-order baseline, the first k cases form a uniform k-element subset. The runner enumerates every subset and sums the probability of needing more than k labels. The active mean meets the binary decision tree lower bound for 14 equally likely possibilities, with two paths of length three and twelve of length four. This favorable design assumes noiseless labels, a complete pool, a known representation and a true mechanism in the initial search space.

**A failure test.** Replace each one-property mechanism with the same mechanism except for one unobserved positive vector turned negative. There are 28 such worlds consistent with the seeds. All 28 ended with a unique but imperfect classifier. In 16 worlds its implication actually fired on a negative. Continuing to audit all remaining predicted positives refuted those 16, four on the first audit question. The positive audit used 52 additional labels across the 28 worlds. The other 12 failed through missing positive predictions. Adding a second phase for predicted negatives after seeing this failure caught those 12 as well, for a combined 80 additional labels. On the original 14 correctly specified mechanisms, exhaustive auditing cost a further 10.14 labels on average. The initial efficiency advantage disappears if all remaining cases must be checked. A hidden OR condition likewise left four missed positives out of 16. It took five additional audit labels to catch one. The search can express OR in other training sets but the seed observations here gave no distinct support for two separate branches.

These are related finite tests with complete feature measurements. They establish neither causal relationships nor reliability on real users. The sharp change under a single hidden exception is a reason to preserve a boundary between conjecture and proof.
