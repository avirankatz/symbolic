# Decisions when priorities are unclear

Use **Choose** for concrete alternatives with measured consequences. The
[decision lab](decisions.md) also supports uncertain outcomes, forecasts,
contingent policies and the value of further evidence. The **Draft a trade-off
interview** button in the lab's table editor uses the signs of its weights,
measurements and limits. Review the draft before sending it in chat.

## Look up evidence

A numeric requirement may refer to a recorded measurement or a supported online field even if it has no weight in the score. If a measurement is missing, **Review sources** previews the public data that could fill it. See [online research](online.md) for the supported predicates and a worked example. Save selected readings and rerun the comparison to use them.

## Learn a range of priorities

Paste this as one message. All prices and times are fictional.

```text
Choose: Train, Bus, Taxi
Minimize dollars: 8, 3, 13
Minimize minutes: 30, 55, 20
Profile: commute
```

1. The first question asks whether you value saving 10 dollars or 35 minutes
   more. Answer `First`. The next question compares 5 dollars and 25 minutes.
2. Answer `Second`. Train is at least as good as both rivals for all linear
   valuations consistent with those answers. A dollar is worth between 3.5
   and 5 minutes under this model. The extra 25 minutes saved over Bus cost 5
   dollars. Taxi saves just 10 more minutes for another 5 dollars.
3. Ask `Why?` or expand **Check the trade-offs**. The normalized time and money
   scores, worst losses and extreme weights are available for inspection.
   `Undo choice` takes back the latest trade-off. Change the second answer to
   `First` and Bus becomes a top choice. Try changing it back.
4. Send `Keep tradeoffs` if you want to save these answers. The profile
   name is optional and never triggers a save by itself. Try a different
   route with the same profile, measures and units.

```text
Choose: Express, Local
Minimize minutes: 11, 50
Minimize dollars: 9, 2
Profile: commute
```

The saved preferences support Express. It costs seven dollars more to
save 39 minutes. Look in **Memory** under **Preferences**, remove a comparison
and try again. Preferences are ordinary signed facts with metadata. A
conflicting proof for a relevant saved comparison blocks the linear result.

Only matching profiles, measure names and directions are reused, ignoring case
and column order. Gains are saved in the **original units**. Use separate
profiles for different units or situations. A preferred trade on a routine
commute may be inapplicable when catching a flight. Irrelevant and constant
criteria drop out. The interview never infers a preference from your identity,
interests or silence.

## Challenge the linear assumption

Select **Compare whole options** before or after a linear recommendation.
Alternatively add `Mode: whole` on its own line to start directly in that mode.
If available, **Back to tradeoffs** restores the parallel linear interview.

Assume there is a consistent ranking over these options and that improving a
measure, holding the others fixed, never hurts. Construct an edge A ≥ B when
A is at least as good in every measure or you explicitly rank it at least as
high. Take the transitive closure and retain proof paths. Thus if you prefer
A to B, and B dominates C, the system derives A ≥ C. A top choice must have
a path to **every** eligible alternative. Other options could still tie.

Each question compares two remaining options with no known ordering between
them and no strictly better alternative established for either. A non-skipped
answer eliminates at least one undominated class or merges two classes, so at
most n − 1 direct answers suffice. A skip may prevent a result. Direct answers
apply to the current set only. No linear weights or saved trade-offs enter
this calculation. Comparing the two results can reveal a problem with the
assumptions. A difference alone does not prove inconsistency because weak
answers permit ties.

In either mode, `First` and `Second` mean “at least as good”, `Equal` requires
a tie, and `Skip` adds no constraint. `Undo choice` is local to the active
mode. Use a fresh prompt if the measurements, directions or options change.

## Connect logic and evidence

First teach chat these facts and rules.

```text
Rail can board. If X has a ticket then X is eligible. If X is eligible then X can board.
```

Then send a separate comparison.

```text
Choose: Rail, Ferry
Minimize costs: 6, 4
Require: can board
Require: costs <= my budget
```

- The planner for [missing evidence](inquiry.md) traces Ferry's eligibility
  back to the ticket question. Reply `Yes`. The comparison now needs your
  budget. Reply `5`. Only Ferry qualifies. Ask `Can Ferry board?` in ordinary
  chat and the result is still unknown.
- Try `No` to the ticket question. A sufficient condition has failed. The
  engine still needs evidence about boarding, so it can ask directly.
- `Undo answer` removes the most recent temporary yes/no, keeps any supplied
  numeric readings and resets trade-offs for the changed choice set.
  New contradictions from temporary answers stop that branch.
- Teach `My budget is 7. Rail costs 6. Ferry costs 4.` Then omit all numbers
  after `Minimize costs`. The assistant will look up those values by subject
  and predicate. Use `?` in a list for a single lookup. Explicit measurements
  are scenario inputs and take precedence over lookups for those cells.
  A missing number can be supplied temporarily as `Value: 3/2`.
- Numeric comparisons check exact decimals and fractions, contrary evidence
  and incompatible values. A single definitely failed requirement suffices
  for exclusion. Missing or disputed readings on other viable options block
  a recommendation. A negative requirement needs explicit evidence.
- The first unsettled logical requirement gets its own investigation. Its
  question policy optimizes the bounded game for that requirement alone.
  Unavailable paths or a search limit can lead to a direct question.

Saved chat history can contain temporary experiments and replies. Only
ordinary teaching and explicit preference saves add premises to memory.

## Exact linear model

For each nonconstant criterion j, reverse the sign of costs. Let rⱼ be its
range over the eligible rows and xᵢⱼ its gain above the minimum divided by
rⱼ. Scores lie in [0,1]. The utility of option i is the weighted sum
Uᵢ(w) = Σⱼ wⱼ xᵢⱼ, with nonnegative weights summing to one. Each weight is the
value of the full observed improvement in that criterion.

Preferring a gain of a on i to b on j imposes
`a wᵢ / rᵢ ≥ b wⱼ / rⱼ`. Start with the simplex of possible weights. Each
answer cuts it by a closed half-space or equality. Keep surviving vertices
and intersections with crossing edges. Two vertices define an edge exactly
when the smallest face containing them has no third vertex. The solver
tracks which constraints are tight at each vertex, including ties and
lower-dimensional faces. An empty intersection means the comparisons
cannot all hold under these assumptions.

For option i the worst possible loss is
`max over allowed w and rivals k of Uₖ(w) − Uᵢ(w)`. Each fixed difference
is linear. Its maximum occurs at a vertex, so checking every vertex is
sufficient. [The solver](../tradeoffs.js) uses exact rational arithmetic
and records a witness for every positive worst loss. A **zero** worst loss
certifies a weak optimum for every allowed weighting. A positive minimum
reports minimax regret and leaves the choice open.

Possible questions include opposing gains between observed options and
ratios comparing a full swing with a full, half or quarter swing. Choose
the split minimizing the worse of the two remaining minimax regrets. Break
ties by their sum. Equality is contained in both halves. This one-step
criterion has no guarantee of finding the shortest interview or the most
natural question. Questions that cannot split the remaining vertices are
discarded. The solver can run out of informative questions while preferences
still matter.

## Bounds and reproducibility

Use 2–8 distinct options, 1–5 measures, up to eight requirements, 12 temporary
yes/no replies and 12 linear comparisons including relevant profile entries
and skips. Omit commas and the word “and” from option names. Thresholds
accept `<`, `<=`, `=`, `>=` and `>`. The exact solver caps the retained
polytope at 60 vertices and uses the existing 80-character rational limit.
Overlarge requests can be rejected. Start a new profile or remove old
comparisons if they exhaust the interview budget.

Run `node --test test/advisor.test.js` and `node research/preferences.js`.
The [research report](../research/README.md) gives the results, including
incorrect recommendations for users with diminishing returns. The guarantees
are conditional on the decision model, observations, scope of preferences
and truthfulness of replies.
