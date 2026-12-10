# Proof demo: task-scoped pack with verified facts

This is a reproducible proof scene, not a benchmark screenshot. It uses contextpack’s real repo and the `cp-unknown-scope` scenario in `scripts/tasks.js`.

## What is being proven

Question:

> How does contextpack rank files, outline oversized files, and redact secrets?

Required facts that must survive packing:

- `scoreFile`
- `outline`
- `redact`
- `estimateTokens`

Files a careful agent would otherwise read (oracle):

- `src/pack.js`
- `src/auto.js`
- `src/metrics.js`

The check is not just “fewer tokens”. A scenario passes only when the named facts are present, no fact is unresolved, output is not larger than the oracle + tolerance, and required facts are not sacrificed for token savings. Savings always name their baseline.

## Reproduce

```bash
cd contextpack

# Unit/integration suite
npm test

# Real-work checks: 13 task-shaped scenarios across contextpack, issuegap, ToolReplay
npm run realcheck
```

Scenario `cp-unknown-scope` output from a real run on this repository (Dec 10, 2026, Node v24, current working tree):

```text
task:    contextpack: unknown scope
output:  3764
oracle:  10749
saving:  65%
facts:   4/4
format:  markdown
files:   3
verdict: PASS
```

Full `npm run realcheck`: **all 13 scenarios PASS**. Full `npm test`: see current test output; new `search`, `context_expand`, symbol-index, CLI, and MCP tests are included.

## Same shape as a user command

```bash
npx contextpack-cli@latest . \
  --auto \
  --ask "How does contextpack rank files, outline oversized files, and redact secrets?" \
  --fact scoreFile \
  --fact outline \
  --fact redact \
  --fact estimateTokens \
  --format json \
  -o context.json
```

Then inspect:

- `meta.factCoverage.covered` / `meta.factCoverage.total` → `4` / `4`
- `meta.unresolvedFacts` → empty
- `meta.outputTokens`, `meta.rawSelectedTokens`, `meta.rawCandidateTokens`, `meta.savedVsRawSelected`, `meta.savedVsCandidates` → named accounting
- `meta.netLargerThanRaw` → `false`
- `meta.warning` → empty unless the check can’t meet the no-regression condition

Markdown output uses the `Key facts` block when a fact needs recovery; it never silently claims an unresolved fact was preserved.

## Limits

Token counts are local estimates, not tokenizer-exact claims. Savings are only meaningful against named baselines. Packing can help choose context; if you already know one file, read that file directly.
