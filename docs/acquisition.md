# Inspectable online evidence

For automatic source selection, browser research and the annual World Bank and Our World in Data tables, see the [online evidence guide](online.md). The lower-level acquisition tool can inspect a whole source at a time. Its only network operation is an explicit `fetch`. A snapshot retains the source response. A pack holds the extracted claims and a pointer back to each field. The decision engine can check that the pack reproduces the snapshot before using those claims.

## Replay the research data offline

From the repository root with Node 20 or later, run

```sh
node tools/acquire.js verify data/cldr-47.snapshot data/cldr-47.json --historical
node tools/acquire.js verify data/ky@1.7.5.snapshot data/ky@1.7.5.json --historical
node tools/acquire.js verify data/node-fetch@3.3.2.snapshot data/node-fetch@3.3.2.json --historical
```

Verification regenerates the pack from the response and checks deep equality, including pointers, ordering, subject, predicate, value, URL, timestamp and digest. Historical verification sets the evaluation clock to the snapshot's recorded retrieval time. Remove `--historical` to enforce the current freshness policy. A historical match says nothing about present conditions.

## Add or refresh evidence

Use a new filename for each retrieval. For example, run

```sh
node tools/acquire.js fetch ky@1.7.5 ky-refresh.snapshot
node tools/acquire.js review ky-refresh.snapshot data/ky@1.7.5.snapshot
```

The optional second snapshot is the comparison baseline for the same URL. Inspect the source, retrieval time, claims, pointers and changes. A null `before` or `after` denotes absence. Review reports changes to the projected claims, so also check the response digest for changes outside the projection.

If the projection is appropriate, replace `APPROVAL` below with the review's 64-character `approval` value.

```sh
node tools/acquire.js export ky-refresh.snapshot APPROVAL ky-refresh.json
node tools/acquire.js verify ky-refresh.snapshot ky-refresh.json
```

The approval value binds the export to the exact reviewed pack, including the response digest. It does not authenticate a reviewer. The tool refuses to overwrite existing files. For a whole annual table use `wb-population`, `wb-gdp` or `owid-energy`. For the CLDR dataset use `cldr-47` in place of `ky@1.7.5` and give the snapshots and pack distinct paths. Neither operation submits chat context or installs a package. A registry request does reveal the selected name and version to the service. On networks requiring an environment proxy, use a Node version supporting `http.setGlobalProxyFromEnv` or configure the runtime's proxy support.

## Exactly what was learned

**Unicode CLDR.** The [release 47.0.0 territory file](https://raw.githubusercontent.com/unicode-org/cldr-json/47.0.0/cldr-json/cldr-core/supplemental/territoryInfo.json) yields 2,038 numeric claims from 257 territory records. The adapter skips the `ZZ` unknown-region sentinel. It pins the SHA-256 of the release response in code as well as recording it on the snapshot. A new release requires checking the field meanings, license and bytes, and changing the versioned mapping. See the [Unicode license](../data/UNICODE-LICENSE.txt) included with the data.

For subject `territory-CA`, pointers below are relative to `/supplemental/territoryInfo/CA`.

| Predicate | Field | Meaning | Example |
|---|---|---|---|
| `cldr 47 population` | `/_population` | Reported people | 38794800 |
| `cldr 47 literacy percent` | `/_literacyPercent` | Reported percentage | 99 |
| `cldr 47 fr population percent` | `/languagePopulation/fr/_populationPercent` | Reported French-language population percentage | 29 |

Language codes are lowercased in predicates, preserving underscores. Each of 1,524 language records contributes one percentage. A missing record remains unknown. Percentages can overlap across languages, and the source includes explicit zeros. Treat them as estimates in that release. Adding language shares as if they were mutually exclusive, deriving individual preferences, or treating a fresh download as a current census would each add unsupported assumptions.

**npm.** The [ky](https://registry.npmjs.org/ky/1.7.5) and [node-fetch](https://registry.npmjs.org/node-fetch/3.3.2) snapshots exercise one generic mapping for an unscoped, exact, stable package version. Each subject is the versioned name. For these two sources the ten claims are

| Predicate | JSON pointer | ky@1.7.5 | node-fetch@3.3.2 |
|---|---|---:|---:|
| `version` | `/version` | 1.7.5 | 3.3.2 |
| `unpacked bytes` | `/dist/unpackedSize` | 157510 | 107319 |
| `file count` | `/dist/fileCount` | 63 | 17 |
| `declared dependencies` | Count keys of `/dependencies` | 0 | 3 |
| `declared license` | `/license` | MIT | MIT |

When `dependencies` is absent, zero keys are declared in that field and the empty JSON pointer references the whole object. This tally excludes other fields and transitive dependencies. Unpacked bytes describe just the package archive's contents. License is an optional single token copied from the declaration. No claim establishes license compliance, compatibility, actual application size, security or software quality. Descriptions, commands and dependencies' contents have no authority to supply additional facts or rules.

## Trust and failure boundaries

- Only fixed HTTPS endpoints are supported. The client checks status, final URL, media type, UTF-8, a 20-second deadline and a 1 MiB decoded response limit for CLDR, World Bank and npm or 12 MiB for OWID. It rejects redirects and duplicate JSON keys. Manifest counts must be positive decimal integers within JavaScript’s safe range. CLDR percentages retain canonical decimal strings between 0 and 100.
- The tool accepts retrieval times up to 30 days old and rejects future or invalid timestamps. This policy is an experiment parameter. It bounds time since retrieval only. It cannot certify source publication time or detect a stale upstream cache.
- The digest covers the exact UTF-8 response body returned by Fetch after HTTP content decoding. Against an independently trusted snapshot, it detects changed bytes. An attacker able to replace a local npm snapshot, its metadata and the pack together could forge a consistent pair. Keep trusted snapshots separately or acquire again from the publisher when provenance matters.
- Adapters validate field types and scope. Accuracy still depends on the original report. The CLDR release was pinned after retrieval from the official repository. The npm registry reports publisher and package metadata. These are different facts from different domains, with no independent corroboration implied.
- The eight offline acquisition tests include altered byte streams, altered claims, archive replay, source substitution, duplicate keys, precision loss, unsupported requests, freshness, changed declarations, export checks and a direct pointer comparison across the full CLDR pack. Run `node --test test/acquire.test.js`.
