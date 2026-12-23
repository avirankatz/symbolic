# How many questions can a bulk import settle?

Run `node research/coverage.js` from the project root. This offline experiment
uses the [verified historical CLDR 47 snapshot](../docs/acquisition.md).
We first ran it with strict missing-data handling and an experimental
zero-filling baseline. After seeing how little the strict engine could
resolve, we added general [interval evaluation](../docs/decisions.md)
and reran the same comparisons. This is an exploratory improvement on
the same data, not a blind evaluation of that change.

Suppose a research group wants one site for separate English and French test
panels. The hypothetical policy requires each language to account for at least
1% of the territory's reported population, then prefers the larger of the two
sites' smaller target populations. For each site its score is

```
population × min(English percentage, French percentage) / 100
```

Using the minimum avoids adding overlapping populations. People can qualify
for both panels. This proxy says nothing about an individual's language,
willingness to volunteer or the feasibility of recruiting disjoint groups.
The policy and score are assumptions. Only their inputs come from CLDR.

## Natural gaps

We evaluated every unordered pair among all 257 territory records. Just 29
sites had both language percentages. Of those, 27 passed both floors. Five
sites failed a known floor, including three missing the other percentage.
The remaining 225 had unresolved eligibility.

| Treatment of an unreported percentage | Recommends one | Neither eligible | Abstains |
|---|---:|---:|---:|
| Keep it unknown | 486 | 10 | 32,400 |
| Allow the entire 0–100% range | 3,247 | 10 | 29,639 |
| Substitute zero in the test harness | 6,561 | 26,335 | 0 |

The strict engine settled only 496 of 32,896 comparisons. A known failed
requirement can rule out a site despite another unknown. The counts can be
cross-checked by hand. With 32 sites of settled eligibility there are
32 × 31 / 2 = 496 settled pairs, including 5 × 4 / 2 = 10 infeasible pairs.
There is no answer key for genuinely absent observations.

With bounds, the number settled rose from 496 to 3,257, or from
1.51% to 9.90% of the pairs. Consider Canada and Singapore. Canada's
smaller estimated population is 38,794,800 × 29% = 11,250,492.
The French share for Singapore is missing. Even granting Singapore its
entire population of 6,028,460, it cannot beat Canada on this score.
The same argument fails for Canada versus Japan. Run both with

```sh
node research/coverage.js CA SG | node tools/decide.js - --historical --evidence data/cldr-47.snapshot data/cldr-47.json
node research/coverage.js CA JP | node tools/decide.js - --historical --evidence data/cldr-47.snapshot data/cldr-47.json
```

The interval calculation is conservative. For instance, an unknown branch
of the conditional implementing a minimum encloses both inputs and can
overestimate the upper bound. The range claim assumes an underlying
percentage exists. It does not attribute a percentage to the publisher.

## Hide a reported observation

Among the 406 pairs with all four percentages available, 405 had a unique
winner and one was infeasible. Use each unique full-data result as a
reference. Withhold each percentage in turn, producing 1,620 trials.

| Treatment | Same winner | Different winner | Neither eligible | Abstains |
|---|---:|---:|---:|---:|
| Unknown | 54 | 0 | 0 | 1,566 |
| Full range | 438 | 0 | 0 | 1,182 |
| Substitute zero | 810 | 702 | 108 | 0 |

The exact 50% discrepancy for zero-filling follows from the design.
Half the trials withhold a field belonging to the winner. Assigning zero
disqualifies that site automatically. In the 54 cases that strict reasoning
settled, the other site failed a floor that remained visible. Retaining
uncertainty protected the answer at a substantial cost in coverage.

For a separate implementation check, the [interval oracle](../test/bounds-oracle.test.js)
enumerated 256 integer completions for each of 240 small models under
two priors. All 86 certified decisions survived their grids. The grid
had 101 strict winners. Grid agreement alone cannot prove continuous
soundness. A separate test has a reversal strictly between endpoints.

These comparisons share data and are not independent. Complete sites can
differ systematically from incomplete sites. This intervention measures
agreement with the full-input policy, **not** real recruitment success or
the error rate of filling naturally missing values.

## Effort and timing

[The runner](coverage.js) uses one decision template of 774 bytes as compact
JSON with two territory identifiers, plus two optional bound declarations. It reads and re-verifies the 2,038
claims once, indexes the three relevant columns and supplies only each pair's
records to the unchanged evaluator. This projection is valid here because no
rule or query depends on another subject or column. Only the experimental
comparator adds assumed zeros. It keeps them separate from source claims.

One run on Node 24.22.3 took 26 ms to load, verify and index the data and
4.90 seconds for 103,548 evaluations including both comparators and masked
trials. The runner reports fresh timings. These figures exclude the original
download, adapter engineering and review. One short model can generate many
comparisons cheaply. For this question the limiting factor was how often
the data recorded both inputs.
