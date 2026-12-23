# Signed inference

`Logic.saturate(entries, limits)` accepts grounded facts and range-restricted Horn rules. Each rule has a nonempty list of premises. Each variable in its conclusion must occur in some premise. Negation is an explicit sign, including in a premise. The absence of a fact cannot discharge a negated premise.

```js
const Logic = require('./logic');
const entries = [
  { kind: 'fact', atom: { s: 'Jo', p: 'has', o: 'a pass' } },
  {
    kind: 'rule', text: 'Pass holders can enter',
    if: [{ s: '?person', p: 'has', o: 'a pass' }],
    then: { s: '?person', p: 'can', o: 'enter' }
  }
];
const db = Logic.saturate(entries);
const verdict = Logic.inspect(db, { s: 'Jo', p: 'can', o: 'enter' });
console.log(verdict.status, Logic.walk(verdict.roots));
```

Subjects and objects are strings. Constants compare case-insensitively using JavaScript lowercase conversion. Variables begin with `?` and are case-sensitive. An empty object string denotes a unary predicate and never binds an object variable. Predicate names are case-sensitive and fixed. Set `neg: true` for explicit negation. Treat entries and returned proof objects as immutable. Rebuild the database after edits.

## Consequence and conflict

For ground signed atom `a`, let `~a` mean the same atom with the opposite sign. Write `F` for supplied facts and `R` for all rules, including the built-in relation rules in [logic.js](../logic.js). For a fixed set of exclusions `D`, define

```text
S₀     = F ∖ D
Sᵢ₊₁  = (Sᵢ ∪ { hθ | (B → h) ∈ R and Bθ ⊆ Sᵢ }) ∖ D
C(D)   = ⋃ᵢ Sᵢ
```

Here θ grounds all variables in a rule over the constants in the inputs and axioms. The language has no function symbols, so there are finitely many possible signed atoms. Each iteration only adds facts. With sufficient resources this process therefore reaches the least fixed point.

Compute the full closure `A = C(∅)`, find `D = {a ∈ A | ~a ∈ A}`, then compute `U = C(D)`. A fact belongs to U exactly when there exists a proof whose entire ancestry, including its conclusion, avoids D. This follows by induction on derivation depth in both directions. Recomputing U allows a longer independent proof to replace a shorter proof through a disputed premise.

| Condition for a ground query q | `Logic.inspect(db, q).status` |
| --- | --- |
| q ∈ U | `true` |
| ~q ∈ U | `false` |
| q ∉ A and ~q ∉ A | `unknown` |
| Every other case | `conflict` |

If both signs are derivable in A, the verdict is conflict even if only one side depends on another dispute. A contradiction in one predicate has no consequences for an unrelated predicate unless rules connect them. Adding evidence may change a previously accepted answer to conflict.

`db.facts` indexes all of A by `Logic.key(atom)`. It retains one proof per signed atom, preferring a proof in U wherever possible. Inspect a ground query before using it in a decision. Membership alone includes disputed conclusions. A verdict gives proof roots for the supported sign, both signs in a direct conflict, or the conclusion and counterevidence for a disputed ancestor. Unknown has no roots. `Logic.walk(roots)` returns proof nodes in dependency order, deduplicated by object identity. The selected witness may vary with input order. The four-way status is order independent when evaluation completes.

## Evaluation and bounds

Each fact enters an agenda at most once per pass. A rule is triggered at each compatible premise position. The remaining premises join against facts already dequeued, including the trigger itself. Every matching substitution is considered when its last required fact leaves the agenda. Predicate, subject, object and exact-atom indexes allow lookups using existing bindings. The join tries the smallest available bucket first, while recording parents in the rule's original order.

Limits are inclusive nonnegative safe integers. Exceeding a limit throws a `RangeError` and returns no partial database. The defaults apply to chat. Other callers can pass an object as the second argument.

| Limit | Default | Reported statistic |
| --- | ---: | --- |
| `maxFacts` | 800 | `stats.facts` counts distinct signed atoms in A |
| `maxDepth` | 80 | `stats.depth` is the largest retained derivation depth across passes, with direct facts at zero |
| `maxWork` | 100,000 | `stats.work` sums join work over both passes |

A candidate match costs three units plus the current binding count for visiting the candidate, checking both terms and copying bindings. A join state costs one unit, plus one per premise position scanned to choose a bucket or assemble a completed proof. This counter excludes parsing, indexing and proof display. Evaluation order, fan-out, recursion and disjoint variables affect cost. A goal with a Cartesian product can still exhaust the budget.

## Reproducible checks

Run `node --test test/logic*.test.js` from the project root.

- [Finite oracle](../test/logic-model.test.js) enumerates every ground substitution before inference, independent of index, unifier, keys and agenda. For 150 reproducible generated programs over three constants and three predicates it compares the complete signed closure, every retained rule application and 10,800 query statuses. It implements the same policy for disputes, so agreement checks implementation, not whether that policy suits a particular user.
- [Regression tests](../test/logic.test.js) cover circular support, late contradictions, clean alternative derivations, explicit bounds and four-hop joins on disjoint chains. In the latter case 128 chains use 7,936 join units and 2,048 chains use 126,976. The larger case derives 2,048 conclusions from 8,192 supplied facts. This favorable shape says little about the cost of arbitrary rules.
