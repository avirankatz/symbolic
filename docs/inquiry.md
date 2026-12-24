# Investigate a question

The ordinary chat can identify a single missing condition. An investigation follows several layers of rules, keeps different possible explanations, and chooses a follow-up question. Try this single message.

```text
Investigate: All members are eligible. If someone is eligible and has a ticket then they can enter. If someone is invited and has a ticket then they can enter. Can Ada enter?
```

Both routes require a ticket. Reply **Yes**, then **Yes** for membership. Inspect the proof from membership through eligibility to entry. Answering **No** to the ticket question leaves entry unknown. The two entry rules never state that entry is forbidden without a ticket.

An investigation also reads your chat memory. For an existing set of rules and facts you can start with just `Investigate: Can Ada enter?`. Finish the prompt with one yes/no question about a specific subject. The prefix applies to all premises in that message.

- Inline premises and every short reply are temporary. Session history can still retain those messages. A follow-up **Yes** or **No** answers the exact positive question asked.
- **Skip** or **I don't know** leaves the proposition unsettled. The next question targets routes that can still be tested without skipped propositions.
- A new unrelated message ends the investigation. To save evidence in chat, state it separately and start a fresh investigation.
- The proof viewer shows up to six alternative proofs under **assumptions**. Treat the leaves as questions to check. A conditional route gives no evidence about how likely the premises are.

## Relational evidence

```text
Investigate: If X mentors Y and Y mentors Z then X trusts Z. Ada mentors Ben. Cleo mentors Tess. Does Ada trust Tess?
```

Two different people can fill the middle role given one more piece of evidence. Ada could mentor Cleo, or Ben could mentor Tess. The second known link can ground a witness even when the first link is missing. Remove both given links and the engine declines to invent a witness.

Negative outcomes are also useful. Try this and reply **No** when asked if Ada has a pass.

```text
Investigate: If someone is a trainee and does not have a pass then they cannot enter. Ada is a trainee. Can Ada enter?
```

## Procedure

1. Run the normal [signed inference engine](logic.md). A settled or disputed question already has an answer. Disputed premises cannot support a new route.
2. Starting from the goal and its opposite, match each reachable ground literal against supplied rule heads. Any variable still free after this match must bind through an undisputed existing premise. Try the possible binding orders. Grounded rule instances form a dependency graph.
3. An established literal needs the empty set of assumptions. An unknown literal with no matching rule head needs just itself, except for the question and its opposite, which cannot be assumed. An intermediate literal requires a supporting rule. Each rule combines one set per premise by union. Keep inclusion-minimal sets only, even when several sets have different sizes. Iterate to a fixed point. A cycle by itself supplies no evidence.
4. Rebuild the full closure separately with each candidate's premises as assumptions. Reject any candidate that fails to prove the desired sign cleanly or introduces a new contradiction anywhere. Old contradictions can coexist elsewhere in memory. Recursively test single deletions to remove redundancies revealed by forward inference, including built-in axioms. A deletion from a consistent extension cannot introduce a new conflicting pair because signed closure is monotone. Consequently a successful proper subset would also allow a successful single deletion.
5. Build a Boolean game on the surviving routes. Each question costs one reply. For a yes or no branch, delete contradicted routes and remove satisfied premises. Stop when a route completes or none survives. For at most nine available questions and 24 active routes, choose a question minimizing
   `1 + max(cost(yes), cost(no))` by memoized recursion. Break ties by total remaining occurrences across the two branches, then lexical order. Larger games use the smallest worst remaining occurrence count as a one-step heuristic. After each real answer, recompute the closure and routes.

The minimax guarantee applies to this Boolean game. New replies can unlock relational bindings, create conflicts, or affect multiple propositions through rules. The actual conversation can therefore take a different number of steps. There is no assumed probability distribution, diagnosis of hidden causes or estimate of user effort.

### Scope and limits

The graph expands explicit chat rules. Built-in relations participate in verification and existing closure, but do not themselves generate candidate paths. Even if a new fact could prove a goal, no route is generated through an unsupported existential witness or a directly assumed intermediate. These intentional restrictions make the search incomplete in general. Hypotheses with more than six missing leaves can be omitted, with a visible warning. Broad searches fail with an error after 100,000 graph work units, 256 trial closures, 120,000 cumulative input and closure entries or 1.5 million aggregate inference work units, whichever comes first. Each closure also has a 5,000-fact and 500,000-work-unit limit and the normal depth cap.

`require('./inquiry').analyze(entries, goal)` returns the current signed verdict, proof roots, verified routes, search statistics and next question. Entries and goal use the same shape as `Logic`. Each route gives a Boolean `yes` relative to the goal's sign, a `missing` array and a proof. Routes do not change the returned verdict from unknown.

## Reproducible checks

```sh
node --test test/inquiry.test.js
node research/inquiry.js
node research/inquiry.js 852193 1000
```

[The reference experiment](../research/inquiry.js) builds acyclic programs with three to six primitive properties, three intermediates and a signed target. It exhaustively varies every unknown primitive over positive, negative and absent, computes the answers by an independent topological scan, and checks every deletion. A separate decision tree over the reference routes checks the worst-case question count and whether the actual first question achieves that optimum.

| First seed | Programs | Minimal routes | Question games | Games with both signs | Mismatches |
|---:|---:|---:|---:|---:|---:|
| 381 | 400 | 485 | 283 | 70 | 0 |
| 852193 | 1,000 | 1,253 | 734 | 176 | 0 |

These programs test a restricted propositional fragment. The regression suite covers relational joins, cycles, memory containing world facts, explicit negative replies, the width limit and contradictions separately. Neither experiment measures how an unfamiliar real situation is converted into rules or whether users can answer the chosen questions accurately.
