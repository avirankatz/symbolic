# How much can one lookup settle?

The question is whether a symbolic planner can choose useful evidence before seeing it. We ran the same rule on ten public package manifests and checked the resulting recommendations against arithmetic on the full records. The [script](acquisition.js) fixes the names, versions, bounds, weights and pair enumeration before fetching. The [observations and counts](acquisition-results.json) include retrieval times and digests.

## Protocol

One live acquisition per exact package version supplies the test records. In each unordered pair we expose one measurement for both options, hide the other for both, and allow the planner to open **one** of the two records through the same verified snapshot path used by the app. Each choice minimizes unpacked bytes plus a fixed penalty per declared direct dependency. This is a numerical comparison, with no assumption that these packages solve the same problem.

We use three penalties, measured in bytes per dependency. For a missing count assume 0–100 dependencies. For a missing size assume 1–5,242,880 bytes. These are imposed modeling assumptions. The runner checks every held-out value against the bounds and aborts if they fail. We exclude cases already decided by the initial intervals from the one-lookup denominator. Every initial and subsequent certificate is checked against a separate full-data cost calculation.

The random baseline is the exact mean over the two possible reveals in every open case. The hindsight column counts cases where at least one reveal suffices. A comparison with no certificate remains open even if one answer looks likely.

| Hidden field | Penalty | Already settled | Open | Planner settled | Random expectation | Hindsight |
|---|---:|---:|---:|---:|---:|---:|
| Dependencies | 256 | 41 | 4 | 4 | 2 | 4 |
| Dependencies | 2,048 | 22 | 23 | 23 | 12 | 23 |
| Dependencies | 16,384 | 0 | 45 | 45 | 22.5 | 45 |
| Bytes | 256 | 0 | 45 | 0 | 0 | 0 |
| Bytes | 2,048 | 0 | 45 | 2 | 1 | 2 |
| Bytes | 16,384 | 0 | 45 | 6 | 3 | 6 |
| **All** | | **63** | **207** | **80** | **40.5** | **80** |

On this sample the planner certified 38.6% of open cases, compared with 19.6% in expectation under random selection. No issued certificate disagreed with the full readings. **127 remained open.** With hidden bytes, the permitted range was wide enough to prevent a single observation from certifying most decisions, even in hindsight.

These 270 comparisons reuse the same ten records. They are correlated, the weights and ranges are artificial, and this is a controlled masking experiment. Both measurements are normally available in one manifest. We measured source choice given partial information. This does not estimate real traffic savings, the reliability of arbitrary web pages, or performance on a representative sample of decisions.

## A counterexample

Suppose option A costs zero plus an unknown count and B costs two plus another unknown count. Both counts range from 1 to 11. The planner looks at A first because its best possible cost is 1 versus 3 for B. If A's count is 6, then B's cost can still be anywhere from 3 to 13. There is no winner yet.

If we instead observe B's count of 11, B costs 13. Even at its worst A costs 11. One request would have proved A wins. The [counterexample test](../test/online.test.js) fixes these values and requires the actual planner to abstain after its first lookup. Knowing which value would narrow the decision most requires additional assumptions or a different objective.

## Reproduce

```sh
node --test test/online.test.js
node research/acquisition.js --online
```

The second command reads ten exact public npm registry versions. It downloads no packages and runs no external code. Revisions to registry metadata can change the results. For cross-source tests, see the [electricity model](../examples/electricity.json), [plain reading goals](../examples/readings.json) and [online guide](../docs/online.md).
