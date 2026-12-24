# Planning with facts that change

A rule explains what follows at a given moment. An action changes what
will be true later. The planner searches possible sequences of actions
and checks the [signed rule closure](logic.md) after every step.

## Try a trip

Paste this as one message, using Shift+Enter for line breaks. Each cost
is in minutes. The times and routes are fictional.

```text
Plan: I am at Campus.
Start: I am at Home.
Check: I have a pass.
Rule: If I have a pass and I am at Station then I can board.
Buy pass (4): I am at Home -> I have a pass.
Walk (6): I am at Home -> I am not at Home and I am at Station.
Train (10): I am at Station and I can board -> I am not at Station and I am at Campus.
Taxi (22): I am at Home -> I am not at Home and I am at Campus.
```

In a new chat, the best supported route takes 20 minutes. Buy a pass,
walk to the station and take the train. Walking first would leave you
unable to buy the pass at home. The proof shows the pass and station
premises supporting permission to board.

The Check line asks a separate question. When the initial fact is
unknown, the planner solves the two temporary cases as well. Reply
`Yes` to inspect a cost-16 route or `No` for the cost-20 route.
A reply here only selects an assumption for the current experiment.

Teach the chat `I have a pass.` and send the same plan again. The cost
drops to 16. Forget the pass through Memory and try again. The planner
uses current chat premises and never writes back the simulated trip.
Asking `Am I at Campus?` afterward still needs evidence.

## Reuse an action

```text
Plan: Rover is at Harbor.
Start: Rover is at Depot. Depot links Park. Park links Harbor.
Ride (2): Rover is at X and X links Y -> Rover is not at X and Rover is at Y.
Taxi (7): Rover is at Depot -> Rover is not at Depot and Rover is at Harbor.
```

The same Ride schema applies twice with different bindings. At the first
step X means Depot and Y means Park. At the next step X means Park and
Y means Harbor. Replacing `Park links Harbor.` with `Park links Hill.`
makes the direct taxi the cheapest supported plan.

## Protect a condition throughout a plan

```text
Plan: File is sent and File is encrypted.
Start: File is encrypted.
Keep: File is encrypted.
Decrypt (1): File is encrypted -> File is not encrypted.
Send (1): File is not encrypted -> File is sent and File is encrypted.
Send securely (6): File is encrypted -> File is sent.
```

Without Keep, the cost-2 route reaches both final goals. With Keep,
the cost-6 route wins because the cheaper route violates the condition
after its first step. Checks apply at state boundaries. Modeling each
action as atomic omits any intermediate events inside that action.

## Input and assumptions

The first line is `Plan:` followed by one or more desired facts. Use
statements with explicit subjects, including `I` for yourself. Every
other line is one of the following.

| Line | Meaning |
|---|---|
| `Start: ...` | Extra initial facts alongside chat memory |
| `Rule: ...` | A persistent local rule in ordinary Symbolic syntax |
| `Check: ...` | One optional positive fact to vary in separate temporary branches |
| `Keep: ...` | Facts required initially and after every action |
| `Name (cost): conditions -> effects` | One reusable action, with all conditions required and all effects assigned together |

Use `always` in place of conditions for an unconditional ground action.
Use `and` between conditions or effects. Costs are nonnegative integers
up to one million in a common unit. Action names must be unique. Use
standalone X, Y or Z as subject or object variables in conditional
actions. Every variable in an effect must appear in the conditions.
The parser shares the chat grammar and its limitations. Avoid pronouns
in action schemas and inspect how the solver read the plan.

Only explicit assignments change. An effect sets the sign of the
corresponding ground fact and removes an explicit opposite. Write
both departure and arrival facts when moving. No location exclusivity,
consumption, transit times, funds, or external events are implicit.
This model retains explicit negatives. A missing positive fact alone
cannot satisfy a negative condition.

A usable precondition, invariant or goal requires a clean proof.
Independent contradictions already present in memory may persist.
The solver rejects contradictory simultaneous assignments, writes
to initially disputed literals or currently conflicted targets,
and successors introducing a new pair of opposing conclusions.
Derived facts are recomputed from explicit assignments and rules.
A rule can therefore prevent an otherwise plausible transition by
continuing to imply the opposite of its effect.

This is deterministic planning under explicit evidence. The least cost
is conditional on the modeled actions and facts. An unknown shortcut
could change it. The planner cannot discover real-world actions, execute
a plan, estimate probabilities, or adapt a policy to future observations.

## Search and verification

A state stores the explicit signs that differ from the initial facts.
A canonical key ignores insertion order, irrelevant spelling case
and assignments that merely restore an initial sign. Repeated states
need only the cheapest known path because future effects and conditions
depend solely on the state. Nonnegative costs make it safe to discard
equal-cost returns, including zero-cost cycles. Grounding only uses
existing constants and no function symbols, so the state graph is finite.

The default A* priority is cost so far plus a lower bound on cost to go.
To compute this bound, work backward from the goals. A **cut** here is a
set of signed facts of which at least one must have explicit support at
the end of any successful plan.

1. Include the goal itself to allow for direct evidence. For each
   rule whose head unifies with the goal, add a cut for one grounded
   premise to that set. A proof via that rule needs every premise, so
   any one of them gives a necessary condition. Include a contribution
   from **every** alternative rule. Repeat across choices of premises
   to obtain several necessary conditions.
2. For example, if readiness follows from both a ticket and a badge
   together or from an invitation alone, two cuts are
   `{ready, ticket, invitation}` and `{ready, badge, invitation}`.
   If an alternative route cannot be covered, discard the affected
   cut. Built-ins, unbound witnesses, cycles and depth beyond ten are
   relaxed this way. The implementation retains up to 16 cuts of at
   most 32 literals per expansion with a 20,000-unit construction
   budget. Dropping a necessary condition only weakens the bound.
3. For each cut with no current explicit member, collect every action
   schema capable of assigning at least one member. A completion
   requires a corresponding action. Start each schema with its full
   cost and process cuts in descending order of minimum original
   achiever cost. Add the cheapest remaining cost in each set to the
   bound and subtract that amount from every schema in the set.
   Empty sets contribute zero. The total charge allocated to any one
   schema cannot exceed its cost, even if a single action satisfies
   several cuts. Repeated use of one schema remains conservatively
   undercounted.

This bound cannot exceed the cost of any completion. Improved paths can
reopen a state, so the first valid goal removed from the priority queue
has minimum supported cost. Ties prefer higher cost so far and then
earlier insertion. One minimum-cost sequence is returned.
Chat replays it from scratch, checking bindings, preconditions, effects,
invariants, final goals and total cost. Replay certifies feasibility and
cost. Optimality depends on search, the bound, and the transition model.

## Node interface and limits

```js
const Planner = require('./planner');
const problem = Planner.parse(Planner.examples[0][1]);
const options = {entries: [], maxStates: 2048, maxWork: 1000000};
const result = Planner.solve(problem, options);
if (result.status === 'solved') {
  console.log(result.cost, Planner.replay(problem, result.steps, options).trace);
} else console.log(result.status, result.stats);
```

Supply chat memory through `options.entries`. A problem has `goals`
and `keep` arrays of ground atoms, local `entries`, and an `actions`
array of objects with `name`, `cost`, `if` and `then`. The latter two
are arrays of signed atoms in [logic format](logic.md).
Set `strategy: 'uniform'` to disable the lower bound.

- `solved` includes cost and steps. Each step names an action and lists
  variable/value pairs. Replay rejects invalid sequences.
- `exhausted` means no supported plan in this finite model. Initial
  blockers help diagnose the premises. These examples need not explain
  every route or identify a minimum repair.
- `cutoff` gives a reason and statistics. It certifies neither a cost
  nor impossibility.

Defaults allow 2,048 queue insertions including improved paths, 5,000
facts per state, and a work budget of one million covering closure,
state preparation, action matches and assignments. Work units approximate
cost and do not cap wall time. Replay has a separate work budget. The
API allows up to 32 goals, 32 invariants, 64 actions and 12 conditions
or effects per action. Chat also has its own message and grammar limits.

The optional Check in chat expands one question into two more models.
`Planner.solve` handles the base model. `Planner.respond` also evaluates
both alternatives if the question lacks evidence for either sign.
An alternative that introduces any new contradiction is rejected.
Branch searches and replays use smaller limits of 512 queue insertions
and 250,000 work units. A branch may reach a limit even when the base
plan succeeds. No prior probabilities are assigned and no expected
value of the answer is implied.

## Push it to failure

Run `node test/planner.test.js` and `node research/planning.js`.
The latter uses seed 20971 for 1,000 generated worlds of 2–5 Boolean
properties, with signed guards, simultaneous writes, costs of 0–8,
optional invariants and cycles. Both A* and uniform-cost search agreed
with an independent Bellman relaxation over all integer bit masks.
The benchmark executed the direct A* sequence in that integer model.
It also repeated A* after encoding each required bit through two
alternative proof paths conditioned on opposite signs of a bit. In
each fully assigned state exactly one sign holds. This preserves the
goal states while testing how the lower bound handles indirect proofs.
The indirect costs and reachability also matched the reference.

| Outcome | Worlds |
|---|---:|
| Already at the goal | 299 |
| Reachable with at least one action | 322 |
| Unreachable | 379 |

The longest solution in this batch had four steps. This oracle exercises
small fully specified transitions. Grounding, incomplete knowledge,
contradictions and rule retraction have separate regression tests.

A second benchmark requires completing n independent unit-cost jobs.
All partial subsets cost less than the goal. This is a favorable case
for the lower bound, identified after seeing uniform-cost search stall.

| Jobs | Uniform expanded | A* expanded |
|---:|---:|---:|
| 6 | 64 | 7 |
| 10 | 1,024 | 11 |
| 11 | 2,048 | 12 |
| 12 | Cutoff | 13 |
| 32 | Unmeasured | 33 |

The first implementation ignored derived predicates. Changing each
job to mark a flag and letting a rule derive readiness caused a cutoff
at 12 jobs. The current proof-based bound solves those 12 jobs in 13
expansions and 32 in 33. This improvement was designed after observing
the failure.

**A different representation still breaks the speedup.** Use a single
reusable action for all 12 jobs, with a variable identifying which job
it completes. The action can achieve any individual goal. Its cost is
available to the bound only once per state. The search hits the 2,048
queue limit after 1,125 expansions. The goal is reachable at cost 12.
A limit gives no evidence of impossibility.
