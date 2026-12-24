# Symbolic

A deterministic reasoning assistant and decision research lab. **Run `npm start`** (requires Python 3) and open `http://127.0.0.1:8000`. No installation, API keys or trained models are required. The lab works offline by default. Online evidence is opt-in. Opening `index.html` directly also works, but browsers may not retain local storage for file URLs. Run `npm test` with Node 20+ for the engine tests.

The first visit opens with six editable starters and empty memory. Select one and choose **Run example**, or type your own message. Your conversation and draft save automatically in this browser’s local storage. Reopening the same address replays prompts and removals to rebuild memory and proofs. **Forget** leaves earlier messages intact. **New chat** clears the saved conversation, memory and draft.

For a portable single-file browser version, run `node tools/standalone.js > Symbolic.html`. The research runners and evidence verifier use Node and remain separate.

## Research a question online

Open **Research** for a comparison or paste this into chat as a single prompt.

```text
Research: FRA, DEU, JPN
Read: wb population 2023
Read: owid renewable electricity percent 2023
```

Click **Review sources** and check the proposed requests. **Fetch evidence** reads the public data. You can inspect the source fields, save selected historical observations to chat and download the response archive for offline replay. After saving, try `Rank all by owid renewable electricity percent 2023`.

The symbolic planner identifies missing measurements, follows model rules, selects a source and recalculates after each request. See the [online guide](docs/online.md) for supported fields, provenance, trust assumptions and the [one-lookup experiment](research/acquisition.md) for results and a failure case.

```sh
node tools/seek.js examples/electricity.json
node tools/seek.js examples/electricity.json --online --budget 2 --save evidence.json
node tools/seek.js examples/electricity.json --replay evidence.json --json
```

To try planning several requests ahead, select **Research · Which source first?** in the decision lab and click **Preview sources**. Compare the forecasts with limits of one and two. The probabilities and integration costs in this example are illustrative assumptions. See [finite forecasts](docs/online.md#planning-several-requests-ahead) for how the engine isolates simulations from actual evidence.

## Try the reasoning tools

[Six copyable experiments](examples/try-it.md) include a real failure of the linear preference model found in a simulated interview.

The tools share signed facts and proofs. They can investigate missing premises, fit candidate rules, plan a sequence of actions and learn which trade-offs matter to you. All run locally. Use Shift+Enter for a new line in a single prompt.

| Starter | What to try | What to check |
|---|---|---|
| [Choose](docs/advisor.md) | Answer `First`, then `Second`, then ask `Why?` | Train is optimal across the remaining linear weights. Challenge it with **Compare whole options**. |
| [Plan](docs/planner.md) | Run the trip, then answer `Yes` about the pass | The minimum cost drops from 20 to 16. The trip and the pass remain hypothetical. |
| [Discover](docs/induction.md) | Send `Predict: Ren is a pilot. Can Ren enter?` before answering a test | One of three hypotheses proves entry. Two leave it unknown. Try `Test: no` twice. |
| [Investigate](docs/inquiry.md) | Answer `Yes` to the ticket question, then confirm membership | The proof uses two rules. Start again and deny the ticket to see why a failed premise alone cannot prove a negative. |
| Explore | Import the estimates and send `Compare Canada and France by French share` | Inspect the data fields, remove one premise, and compare again. |
| [Prove](docs/logic.md) | Inspect Pip’s proof and remove the rule about birds | Only conclusions with remaining support survive. |

These experiments can appear in saved history. **Choose**, **Plan**, **Discover**, **Predict** and **Investigate** use temporary premises. Only `Keep tradeoffs` in a named comparison saves answered trade-offs. **Explore**, **Prove** and ordinary statements teach chat memory. Use **Examples** to run another scenario in the same chat.

### Let a comparison ask for evidence

Teach chat the following rules and fact.

```text
Rail can board. If X has a ticket then X is eligible. If X is eligible then X can board.
```

Now send this comparison.

```text
Choose: Rail, Ferry
Minimize costs: 6, 4
Require: can board
Require: costs <= my budget
```

The system works backward through the rules to ask whether Ferry has a ticket. Answer `Yes` and then `5` for the budget. Only Ferry qualifies. Ask `Can Ferry board?` outside the comparison. That still needs evidence. See [the interview guide](docs/advisor.md) for profiles, exact worst-case losses and the alternative whole-option model.

## Make a decision under uncertainty

Open **Decide**. The fictional commute starts with a budget of six, a 40% chance of rain and a six-point benefit from an activity you like. Click **Evaluate options** after edits.

- Choose **No** for cycling. Train takes the lead. Choose **Unknown** and the lab withholds a recommendation.
- Clear the budget and leave cycling unknown. Close the lab and teach the chat `My budget is 6. I like cycling.` Reopen it and enable **Include current chat memory**. Bike now wins if you must choose immediately. Checking the simulated radar first is worth four points net. A wet reading changes the choice to Train.
- Inspect **Evidence and calculations** to trace each requirement and contribution. Review the weights under **What would change the choice?** The six-point benefit can drop to 2.8 points before Bike and Train tie.
- Choose **Compare your own options** to enter a table. Each measure earns its weight times its value. Set negative weights for costs and hard limits for nonnegotiable conditions. An empty cell looks up that subject and predicate. For example, `Bus costs 2. Bus takes 25.` supplies two cells for Bus with chat memory enabled. Use the same units for a measure in every row.
- **Edit as JSON** exposes the formal model. Load [a field recording decision](research/field-recording.json) to see disagreement between forecasts. Downloads capture model inputs and omit chat memory. Lab drafts live in the current tab until reload or New chat. **Draft a trade-off interview** copies table inputs, limits and weight directions to an editable chat draft.

## Run the research

Node 20+ runs the following offline. Append `--json` to a decision command for proof IDs, scores, sensitivity, signal policies and source metadata.

```sh
npm test
npm run research
node examples/commute.js | node tools/decide.js - --profile examples/profile.txt
node tools/decide.js research/field-recording.json
node tools/decide.js examples/localization.json --historical --evidence data/cldr-47.snapshot data/cldr-47.json
node tools/decide.js examples/packages.json --historical --evidence data/ky@1.7.5.snapshot data/ky@1.7.5.json --evidence data/node-fetch@3.3.2.snapshot data/node-fetch@3.3.2.json
```

Run `npm run research:reasoning` for just the investigation, induction, planning and preference experiments. The last two commands deliberately replay archived data at retrieval time. Omit `--historical` for the 30-day freshness check. These offline experiments make no requests. The separate Research control and explicitly online commands can contact the supported publishers.

- [Research question, experiments and failures](research/README.md) and [real-data coverage study](research/coverage.md)
- [Decision language and formal semantics](docs/decisions.md) and [signed logic](docs/logic.md)
- [Acquire, review and verify online evidence](docs/acquisition.md)

## Have a conversation

Try these as separate turns in a new chat:

- `Hi, I’m Alia. I like drawing and reading.` → The assistant asks what you like about drawing. Answer `Because it helps me slow down.` Then ask `Why do I like drawing?` or `What do you remember about me?` It quotes your reason rather than inventing one.
- `Sam lives in Lima. Jules lives in Oslo. Where does Sam live?` → `What about Jules?` → `Actually, she lives in Paris.` → `Where does she live?`
- `Sam likes chess. Jules likes chess. Who likes chess?` → `Can she swim?` → `Jules` → `Yes`. The assistant asks which person you mean before accepting an answer.

The assistant treats short replies as input to the question it just asked. A bare yes/no only teaches a fact after an explicit prompt. If a rule is missing one condition, answering that question also retries the original goal. “I don’t know” leaves it unsettled. Hypotheticals don’t invite confirmations.

“Actually” can replace **one explicit fact**: its exact opposite, your name, a favorite, or where someone lives. The reply identifies the replacement. Other statements still accumulate; an ordinary contradiction is not a correction. Use Memory to check the interpretation or remove an entry.

## Teach a definition

Try these messages in order:

1. `A straight line is a line which lies evenly with the points on itself.`
2. `What is a straight line?` — the two rules apply to the same subject. Neither runs backwards.
3. `L is a straight line. Is it a line and does it lie evenly with the points on itself?` — both parts need proof. Use **Result** to switch between them. Inspect a rule to see the original sentence.
4. `M is a line. Is M a straight line?` — unknown. Being a line alone isn't enough.

Use `and` to share a subject or a verb (`Ada and Bea are pilots and sailors`) or to give a rule multiple conclusions. A relative clause after a class adds a property (`A glider is an aircraft that has wings`). Before the main verb it adds a condition (`Every pilot who has a badge can enter`). To clarify a second multiword class, repeat the verb: `All rescue robots are machines and are mobile devices`.

The grammar treats a phrase like `evenly with the points on itself` as one verb complement. It can reason with that property, but doesn't interpret its geometry. Ask `Who is a pilot?` for individuals and `What is a pilot?` for the general rules you supplied.

## Try to falsify it

Start a new chat, then send these messages separately:

1. `If someone is a pilot and has a badge, then they can enter. I am a pilot. Can I enter?` — unknown; inspect the missing premise.
2. `What if I have a badge?` — entry follows in a temporary copy.
3. `Can I enter?` — still unknown. The assumption was not saved.
4. `I have a badge. Can I enter?` — now proven. Select a proof step to see its formula.
5. `I cannot enter. Can I enter?` — conflicting evidence. In **Memory**, remove the badge and ask again. Only the negative evidence remains.

Try invented names and predicates. For example, `All daxes are wugs. All wugs can glide. Can all daxes glide?` doesn't require a single named dax. Conversely, `Ren is a wug. Ren can glide. Can all wugs glide?` in a fresh chat is unknown. A sample is not a universal proof.

## How it works

- `dialogue.js` handles conversational phrasing, short answers, and topic changes. Social replies use explicit language patterns, not fabricated proofs. Follow-ups reuse a structured question with a different subject or object and run it again. The name and preferences used in conversation come from the same removable facts as other answers.
- `language.js` parses controlled English into signed triples and range-restricted rules. `If X likes Y and Y likes Z then X trusts Z` requires the *same* Y in both conditions. Names are case-insensitive. Prefer one-word names, explicit `All`, `Every` or `No`, and one question at the end of a message.
- `logic.js` unifies variables and joins premises on a work queue until no new signed facts remain. A fact and its negation can coexist. The engine retains one derivation per signed fact, preferring an independent proof free of disputed premises. Strict containment, ordering and a few comparison inverses are explicit built-in rules, shown in proofs.
- `symbolic.js` answers from those proofs, checks counterexamples, and tests universal queries with a fresh arbitrary member. It flags conflicting evidence in the selected proof rather than guessing. Ordinary chat suggests one missing condition. **Investigate** searches for multiple minimal sets of premises and verifies each in a fresh closure. Removing an input rebuilds the closure. Earlier replies remain snapshots.
- `arithmetic.js` parses arithmetic independently, with exact rational values, parentheses, `+ - * /` and nonnegative integer exponents up to 32. Input is never executed as code.
- `app.js` supplies prompts, not answers. `proof.js` lays out the actual dependency graph; replay reveals its nodes in dependency order. The page uses local scripts and a restrictive content security policy.

## Boundaries

This is not an LLM, a truth checker, or a general English parser. Chat starts without trained weights or outside facts. The decision CLI accepts verified data from explicitly selected sources. English morphology, names and pronouns are heuristic. It can reject a sentence or parse it differently than you intended; inspect **Memory** and the formulas. A proof is conditional on that interpretation and your premises. There is no automatic contraposition or assumption that a missing fact is false.

To bound work, chat limits each message to 1,500 characters and 32 sentences, memory to 2,000 supplied facts/rules, and inference to 800 signed facts (5,000 above 100 entries), depth 80, and 100,000 join work units (500,000 above 100 entries). A rejected message doesn't partially commit facts. Session memory is not intended for sensitive or high-stakes decisions.

## World facts v1

Send `Learn world facts v1` once to add 884 historical CLDR 47 estimates. Ask `What is the population of Canada?` then `What about Japan?` or try `Rank all by population`. Use `Rank all by French share` to see how incomplete the coverage is. `Choose: Canada, France` followed on a second line by `Maximize French share` uses the same removable facts. These measurements are projections of signed English claims, computed on demand.

For your own measurements try `Bus costs 2.50. Train costs 7/2.` and then `Compare Bus and Train by costs ascending`. Rankings display up to ten recorded values and flag unresolved readings. Comparisons can name up to 20 subjects or use `all`. A missing share remains unknown. Numeric lookups compare rational values while ordinary rules match literal terms.

The estimates describe historical data. Percentages can overlap. This subset omits fractional readings and names that cannot be parsed reliably. See [source details](docs/acquisition.md). The offline projection was generated with `node tools/world.js` on Node 24. Keep the v1 rows and order fixed for replay. Use a new version for changed data or display names.
