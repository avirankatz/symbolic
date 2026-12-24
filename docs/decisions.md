# A finite symbolic decision system

A model describes a set of alternatives, possible states of the world, beliefs about those states, hard constraints and a utility function. A separately supplied profile or evidence pack can change the answers without changing the decision program. The model author is responsible for the alternatives, causal assumptions, units, costs, probabilities and meaning of the points.

## Minimal working model

Save this as `choice.json` and run `node tools/decide.js choice.json --json`, or paste it into the lab's JSON editor.

```json
{
  "title": "A short trip",
  "actions": ["Bus", "Walk"],
  "states": [{"name": "Today"}],
  "priors": [{"name": "Given", "probabilities": [1]}],
  "facts": [
    ["Bus","fare","2"], ["Walk","fare","0"],
    ["Bus","minutes","20"], ["Walk","minutes","35"]
  ],
  "require": [{"name": "Within budget", "test": ["<=", ["value","$action","fare"], 3]}],
  "utility": [
    {"name": "Time", "value": ["-",0,["value","$action","minutes"]]},
    {"name": "Money", "value": ["*",-5,["value","$action","fare"]]}
  ]
}
```

Bus scores −30 and Walk scores −35. Multiplying the money term by 3/2 ties them. Replace 3 in the requirement with `["value","your budget","is"]` and add `--profile examples/profile.txt` to use a separate user context. Remove that context and the decision becomes incomplete. No state, profile or imported fact is written back to chat.

In Node, `const Decision = require('./decision')` exposes three functions.

- `Decision.parse(text)` reads JSON, rejecting duplicate fields, unquoted decimals and unsafe integers. Prefer this for files. Pass plain JSON data to the API. The JavaScript object API cannot recover precision already lost in parsing.
- `Decision.profile(text)` translates a batch of controlled English statements and rules into entries. Verify the interpretation. It does not run dialogue, corrections, queries or hypotheticals. Chat memory is available directly from `new Symbolic().entries` after teaching the instance.
- `Decision.evaluate(model, {entries})` validates the model, then returns a JSON-serializable report. Entries are optional trusted premises in the [logic format](logic.md). The [CLI](../tools/decide.js) verifies evidence pairs before passing entries. Arbitrary objects given to the JS API have no authentication.

## Language

Use exact integers or strings like `"-0.25"` and `"3/7"`. Arithmetic uses reduced BigInt fractions. Intermediate values are limited to 80 characters in reduced form. Fact objects, even numeric ones, are always strings. Use distinct names within each list. Subjects and objects match case-insensitively. Predicate names are case-sensitive. Use unit-bearing predicates such as `price EUR`. There is no automatic unit conversion or dimensional analysis.

| Field | Semantics |
|---|---|
| `title`, `actions` | A label and 2–32 names of acts to evaluate |
| `facts` | Optional array of `[subject,predicate,object]` tuples. Add a fourth element `true` for explicit negation. An empty object string denotes a unary predicate. |
| `rules` | Optional array of `{"if":[...tuples],"then":tuple}`. Terms starting with `?` are variables. Each head variable must occur in a premise. |
| `states` | One or more objects with `name` and optional `facts`. State facts add to shared premises. They never overwrite them. |
| `priors` | One or more objects with `name` and `probabilities` in state order. Each row sums to exactly one with nonnegative entries. Every state must have positive mass under at least one prior. |
| `require` | Optional array of `{name,test}` hard Boolean conditions, enforced in every state |
| `utility` | One or more `{name,value}` numeric terms, added in each state |
| `signals` | Optional experiments with `name`, `outcomes`, a matrix of `likelihoods` and optional nonnegative `cost` in points. One probability row per state, one column per outcome. |
| `bounds` | Optional declarations such as `{"predicate":"share percent","min":0,"max":100}` in an array. A range is a modeling assumption for an absent numeric reading. |

Expressions are prefix arrays. The only placeholders are `$action` and `$state` in subject or object positions. They refer to the current names. Variables in rules are separate. Names starting with `?` or `$` are reserved.

| Expression | Meaning |
|---|---|
| `["holds",s,p,o]` | Ask whether the literal has an undisputed proof. Append `true` to ask about its negative. A refutation requires support for the opposite sign. Other objects may coexist. |
| `["attribute",s,p,o]` | Require exactly one undisputed positive object for this subject and predicate, then compare it to o. A different unique value returns false. |
| `["value",s,p]` | Read one numeric value. Equal numeric spellings agree. Multiple different values, disputed support, a malformed reading or denial of a numeric alias block that lookup. |
| `["+",x,y]`, `["-",x,y]`, `["*",x,y]`, `["/",x,y]` | Binary arithmetic. Division by zero fails. |
| `["<",x,y]`, `["<=",x,y]`, `["=",x,y]`, `[">=",x,y]`, `[">",x,y]` | Numeric comparisons |
| `["and",...]`, `["or",...]`, `["not",test]` | Boolean operators. An established false settles a conjunction, an established true settles a disjunction. Negating a missing result leaves it missing. |
| `["if",test,x,y]` | Numeric conditional. Unchosen branches are type checked but do not demand evidence. An unknown or disputed test cannot silently select the fallback. |

Uniqueness is local to a lookup. Signed rules operate on lexical terms, so `1` and `1.0` are distinct in rules. If a predicate can have multiple reported values, consult it through a functional lookup before relying on uniqueness. Keep independent predicates distinct. Two identical reports of a claim do not increase confidence.

## Decision rule

Let A be a finite action set, S a finite partition of exogenous states and P a nonempty set of prior distributions on S. For every s, compute the [signed closure](logic.md) of the shared premises plus the facts of s. Alternatives do not mutate these worlds. Encode action-specific consequences as functions of the action and state. A model can represent correlated outcomes by using joint states.

1. An established failure of any requirement in any state excludes that action. Otherwise an unresolved requirement or a missing required utility term blocks a global recommendation. Conflicting evidence is preserved in the trace. Unknown is never assigned a zero utility or probability.
2. Let F be the actions satisfying all constraints. For a complete model compute

```text
u(a,s)   = Σ_k term_k(a,s)
V_p(a)   = Σ_s p(s) u(a,s)
W_p      = argmax over a in F of V_p(a)
W        = intersection over p in P of W_p
```

3. With no feasible act the result is `infeasible`. One common maximizer gives `recommend`, multiple give `tie`, and disjoint optima with a nonempty F give `sensitive`. A common winner may tie with competitors under some priors. It stays optimal under every mixture of the listed priors by linearity. No probability distribution over priors is assumed. `incomplete` means there is no certificate with the supplied evidence or ranges.

Expected utility requires a cardinal utility scale suitable for lotteries. Put nonlinear risk preferences or interactions inside the terms. Adding separate terms makes the modeled trade-offs explicit. Neither a chat preference nor a source's prestige determines the number of points. A risk constraint such as a tolerable probability of a loss requires a different formulation from the all-state requirements here.

### What information is worth

For each prior separately, the value of perfect information is

```text
EVPI = Σ_s p(s) max_a u(a,s) − max_a V_p(a)
```

For a signal with likelihood L(y|s), compute q(y) = Σ_s p(s)L(y|s). Omit zero-mass outcomes. For each other outcome report the posterior p(s)L(y|s)/q(y), all optimal actions and the optimal conditional value. The expected gain is the q-weighted sum of these values less the original optimum. Net value subtracts signal cost. A free signal has gain between zero and EVPI because the decision maker can ignore it and perfect information is at least as useful. The action set F stays fixed even after observing a signal. Signals are evaluated individually, with one observation before one choice. The system does not automatically buy information, combine tests, or synthesize a joint policy across disagreeing priors.

### Preference sensitivity

For one common winner, vary each utility term by a multiplier t ≥ 0. For each rival and prior let m be the original expected margin and d the difference between their expected contributions from that term. Intersect the half-lines m + (t − 1)d ≥ 0. Endpoints include ties. A null upper endpoint means unbounded. The report names a competitor and prior at each binding limit. Other weights, beliefs and feasible actions remain fixed.

### Missing numeric inputs

A declared bound is used only for a completely absent numeric slot. It cannot replace contradictory observations. An observed reading outside its declared bounds is unresolved. Bounded predicates cannot occur in built-in or supplied rules, `holds` or `attribute`. This restriction ensures filling a reading cannot change an independent logical conclusion. The guarantee is conditional on the declared ranges and other inputs remaining valid.

Each numeric expression returns an enclosing interval. Constants are points. On a rectangle, the extrema of binary sum, difference, product or quotient occur among the four corners when a divisor interval excludes zero. A divisor interval touching zero stops evaluation. A comparison is definite only if all enclosed values agree, otherwise it is `maybe`. An uncertain conditional encloses both branches. These steps preserve containment by induction on the expression tree. Reusing a variable can widen the enclosure because correlations are ignored.

Nonnegative probability weights preserve lower and upper bounds in expectation. If scores remain intervals or eligibility is conditional, recommend only a definitely feasible act whose **lower** expected score exceeds every other possibly feasible act's **upper** score for each prior. This suffices for strict dominance under every completion. There is also a tie certificate for fully scored leaders at exactly the same value when every outsider has a strictly lower upper bound. A third option that could even join the tie prevents that certificate. Overlap can force abstention even when a more precise solver could prove a winner. Information prices and sensitivity are withheld in this case.

## Audit and limits

The report includes per-state checks and terms with exact values and the queries actually consulted. Each input has zero-based root IDs into `proofs`. Parent IDs precede the child. Source leaves from verified packs carry URL, retrieval time, digest, pointer and historical status. The graph keeps one witness per signed fact. Re-evaluate with different entries to test removal. Incomplete decisions can still display scores of fully evaluated actions. Those scores do not establish a winner.

Models use up to 32 states, priors, utility terms, requirements, signals and outcomes each. Additional bounds include 10,000 facts per fact list, 256 model rules, 12 premises per model rule, 24 levels of expression nesting, 25,000 facts per state, 100,000 across states, proof depth 80, 2 million join units, 500,000 expression evaluations, 100,000 input and proof references and 25,000 exported proof nodes. An analytical size guard also limits the product of actions, states, priors and combined term/outcome counts. Exceeding limits or malformed inputs throw an error. The evaluator supplies no partial recommendation on failure.

These limits do not make the implementation a sandbox for hostile code or huge files. Use locally trusted models and inspect their assumptions. A model can omit an alternative, choose poor proxies or supply false facts. Explicit provenance and exact calculations make such problems easier to investigate. Neither proves a decision is appropriate in the world.
