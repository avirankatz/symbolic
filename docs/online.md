# Research from explicit goals

Open **Research** in the browser or paste these three lines into chat as one message.

```text
Research: FRA, DEU, JPN
Read: wb population 2023
Read: owid renewable electricity percent 2023
```

1. Click **Review sources**. This step runs offline. Expand **Possible requests** to check the URLs and sizes.
2. Set a request limit, then click **Fetch evidence**. One download can answer many questions. A failed request counts against the limit.
3. Expand a source to inspect its values, location, retrieval time and SHA-256 digest. **Download source archive** saves the public responses for independent replay.
4. To reuse a reading, open **Review and save to chat**, check the observations you accept and click **Save selected**. These become historical premises in your local conversation. You can remove them individually in Memory.
5. After saving all six, send `Rank all by owid renewable electricity percent 2023` or try this comparison.

```text
Choose: FRA, DEU, JPN
Maximize owid renewable electricity percent 2023
Require: wb population 2023 >= 70000000
```

A requirement can refer to a recorded measurement without making that measurement part of the score. With the observed data Germany has the highest renewable share of the eligible economies. This is a ranking under the specified criterion. It says nothing about the cost, reliability or total emissions of a particular facility.

If a comparison or ranking in chat needs supported numeric readings, **Review sources** opens a request for the missing fields. Chat can also ask for a temporary answer. Rerun the comparison after saving evidence. The decision lab's **Research** form supports one economy in **Look up facts only** mode, an optional constraint for comparisons and a derived GDP-per-person measure. **Edit as JSON** exposes the exact expressions. The lab also accepts the complete [decision language](decisions.md).

## Run from Node

Node 20+ needs no installed packages or credentials. Preview by omitting `--online`. The network examples read public HTTPS data. Use a new filename when saving.

```sh
node tools/seek.js examples/readings.json
node tools/seek.js examples/electricity.json --online --budget 1
node tools/seek.js examples/electricity.json --online --budget 2 --save sources.json
node tools/seek.js examples/electricity.json --replay sources.json --json
node tools/seek.js examples/localization.json --online
node tools/seek.js examples/packages.json --online
```

`--profile path.txt` optionally supplies local premises. `--json` includes exact results, input queries, proofs, source selection and the stopping reason. The raw response archive excludes chat, the profile, the model and the answers. Replay reads only the required snapshots, rechecks bytes and freshness, and reruns the model. A missing source remains unavailable. Replay cannot contact a publisher. Supply the same model, budget and local premises to reproduce an earlier analysis. The browser accepts the same archive under **Replay saved data offline**.

`Online.plan(model, {entries})` returns the local answer, possible destinations and currently relevant candidates. `await Online.seek(model, {online: true, budget: 2})` returns `{answer, audit, archive}`. Supply `archive` instead of `online` for replay. The default limit is three sources, with a maximum of eight per run. Optional arguments include trusted local `entries`, `signal`, a `progress` callback and a Fetch-compatible `request` for tests. The older [review and verification CLI](acquisition.md) remains available for inspecting entire publications. Large tables can exceed the general decision engine's fact limit when imported whole. The planner projects the fields relevant to a model.

## Source contracts

Each annual predicate below ends with a four-digit year, for example `wb population 2023`. Use three-letter codes. The direct readings format accepts 1–250 [subject, predicate] pairs, with at most 32 possible sources. A missing year or code stays unknown. No substitution of adjacent years, imputation, name matching or conversion between statistical regions occurs.

| Predicate before the year | Field or indicator | Units |
|---|---|---|
| `wb population` | SP.POP.TOTL | People |
| `wb gdp current usd` | NY.GDP.MKTP.CD | Current US dollars |
| `owid electricity gco2e per kwh` | carbon_intensity_elec | Lifecycle grams of CO₂ equivalent per kWh generated |
| `owid electricity generation twh` | electricity_generation | TWh |
| `owid electricity demand twh` | electricity_demand | TWh |
| `owid primary energy kwh per person` | energy_per_capita | kWh per person |
| `owid renewable electricity percent` | renewables_share_elec | Percent of generation |
| `owid low carbon electricity percent` | low_carbon_share_elec | Percent of generation |
| `owid wind electricity percent` | wind_share_elec | Percent of generation |
| `owid solar electricity percent` | solar_share_elec | Percent of generation |

- The World Bank's World Development Indicators are packaged by DataHub. [Population](https://github.com/datasets/population/tree/e4add90c036201a59e6d31b684386e43568c6600) and [GDP](https://github.com/datasets/gdp/tree/f25fd68097e2e0e7503b4395e1a3d459f3835320) use fixed Git commits and independent byte pins. These tables include territorial, regional and economic group codes. Verify that any code you join denotes the same entity in both sources. GDP per person is the ratio of these two series. It is sensitive to revisions and exchange rates.
- [Our World in Data's energy dataset](https://github.com/owid/energy-data) is a live edition. See the [codebook](https://github.com/owid/energy-data/blob/master/owid-energy-codebook.csv) for the original sources and attribution, including Ember and the Energy Institute. Rows without a three-letter code are skipped. Lifecycle generation intensity is an annual average. It cannot identify marginal emissions or a specific consumer's footprint.
- [Unicode CLDR 47 and npm](acquisition.md) use their original versioned subjects and predicates. Try `Research: territory-CA, territory-FR` followed by `Read: cldr 47 fr population percent` or `Research: ky@1.7.5, node-fetch@3.3.2` followed by `Read: unpacked bytes`. Use decision models for nonnumeric attributes such as declared license.

Source contracts are written by hand in [indicators.js](../indicators.js) and [sources.js](../sources.js). They define which fields have which meanings. There is no trained model, embedding service, text generation, package execution or extraction of arbitrary web prose. Adding a new publisher requires inspecting its provenance, licensing, schema, units, location convention and failure cases.

## Choosing a source

The [planner](../online.js) constructs a finite set of possible destinations from the input model before any network operation. It includes conditional branches, placeholders, and paths through rules whose subjects are bound by explicit model facts. This backward search can overestimate which fields are useful. It is incomplete for arbitrary joins, latent variables and bindings available only from chat or a fetched response. An ungrounded path cannot authorize a new destination.

For numeric fact requests, the planner chooses the source covering the most unanswered readings. For decisions it uses this policy.

1. Run the ordinary signed inference and exact utility evaluator. Stop at a recommendation, tie, proven infeasibility or disagreement across priors. A result relying on declared bounds remains conditional on those assumptions.
2. Examine the inputs actually used by unresolved conditions and terms. Exclude failed alternatives and skip committed branches that were never reached. A missing reading or an assumed interval can justify a request. Disputed values require resolution by the user.
3. For each prior, compute the largest lower score among definitely eligible actions. For a bounded contender take the largest difference, across priors, between its upper score and that guaranteed score. Skip contenders strictly behind the floor under every prior. This pruning depends on the declared bounds.
4. Group by destination. Prefer sources that address requirements for more actions, then actions without a finite comparison or with greater possible gain, then broader action and field coverage. Break remaining ties by source identifier. The priority is a heuristic. It does not compute the expected value of an observation.
5. Read one source, project only fields in the static plan for that source, add the attributed facts to a temporary set and recompute all worlds. This can include a field for a now-excluded action from an already requested table. No source is tried twice. Stop at the budget or when no supported requests remain.

The [one-request experiment](../research/acquisition.md) measures how often this strategy settles a comparison and gives a counterexample.

## Planning several requests ahead

Use **Research · Which source first?** in the lab. Preview the sources and change the request limit. This simulation runs entirely offline. The optional fetch then reads the two public npm records. To run the same example in Node, use

```sh
node examples/forecast.js | node tools/seek.js - --budget 1
node examples/forecast.js | node tools/seek.js - --budget 2 --online --json
```

The [example](../examples/forecast.js) wraps an ordinary model in `{"decision": ..., "forecast": ...}`. The forecast supplies a list of numeric measurement slots and a distribution over **joint** responses. It can encode correlations. Give each case a positive probability and a value for each field in the stated order. Probabilities must sum exactly to one. Use an integer, an exact source string such as `"53.260"`, or `null` to model absence. Cover every field in the possible source plan exactly once. This optional search supports up to four sources, 64 fields and 16 cases. Bounds and priors in the decision remain separate from the forecast.

The objective is to maximize the probability of a settled decision within the remaining request budget. Settlement includes a tie, a finding that no action qualifies, or established disagreement between priors. Ties in forecast probability favor fewer expected requests, then ordinary priority order. The policy continues while there is budget and a relevant candidate. It optimizes over the supported candidates at each step. It does not search arbitrary information channels or estimate the monetary value of a decision.

At a node, partition the remaining cases by what each candidate source would actually reveal. For a group g, let q(g) be its probability divided by the probability of the current node. Re-evaluate the decision with that group's hypothetical observations alone added to the path. Continue independently in each group.

```text
Success if settled = 1
Success if still open with no budget or candidate = 0
Success for first source j = Σ_g q(g) × best subsequent success in g
Mean requests for j = 1 + Σ_g q(g) × subsequent mean requests in g
```

A hypothetical row never supplies proof of an actual claim. Even if one joint case survives, the engine still has to observe any missing fields required for its conclusion. A real response filters possible cases by the complete projected tuple. This uses lexical identity because a signed rule can distinguish different spellings. A failed request or an unexpected tuple discards the forecast. Further reads use ordinary priority rules, and the audit records the change.

The example assigns hypothetical counts of 10, 90 and 85 to the second package. Under those assumptions, checking it first settles the decision with probability 3/4 on one request. In a live test it reported 17. The forecast failed. Reading the other record then yielded a comparison based on 17 and 63 files, plus the explicit 20-point integration cost.

An [independent exhaustive check](../test/lookahead.test.js) tests all three first choices under three budgets and 24 sets of eight scenarios. For each branch the oracle enumerates all integer completions of missing counts, including values absent from the forecast, and compares the **entire** set of winners. It then enumerates contingent source choices. Both projected settlement rates and mean request counts agreed on all 216 comparisons. This checks the algorithm on a small finite family. Forecast accuracy in new domains remains an empirical question.

## Trust and privacy

Only **Fetch evidence** or an explicit online CLI call contacts publishers. The browser permits connections to `raw.githubusercontent.com` and `registry.npmjs.org`. URL construction is stricter than that browser policy. There is no user-provided host or free-text search parameter. The host sees normal network metadata and the requested publication. Package names and versions are visible to the registry. The choice, order and timing of requests can reveal interests. Table lookups happen locally. The browser sends no chat text, cookies, profile fields or referrer with these requests.

The reader checks the exact final URL, rejects redirects, checks HTTP status, media type and UTF-8, enforces a 20-second timeout and caps decoded responses at 1 MiB each except for the 12 MiB energy allowance. The CSV adapter rejects duplicate keys, ambiguous headers, malformed rows and invalid requested numeric cells. Only explicitly mapped fields can become positive facts. A failed response contributes no claims. A reported zero remains distinct from a blank. Separate values for a numeric slot block a unique reading.

A digest detects a changed response relative to known bytes. CLDR and the two World Bank publications have independent pins. npm and the live OWID table rely on HTTPS and the publisher. A party replacing an unpinned archive and recomputing its digest can fabricate consistent bytes. Use archives you trust. The 30-day freshness check applies to acquisition and replay. It describes retrieval age only. Neither a digest nor a retrieval date proves the truth, timeliness or independence of a publisher's claim.

Saved chat observations are user-accepted historical notes. They retain their original citations, are not refreshed automatically, and may outlive the 30-day replay window. Local chat storage is editable. For a new source check, leave **Include chat memory and saved historical readings** off and fetch again. The decision answers a question relative to its premises. It does not automatically audit already known inputs against all possible publishers.
