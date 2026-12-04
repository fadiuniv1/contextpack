# Showcase: five CLI scenes

A short, text-only walkthrough of the five scenes where the contextpack CLI actually runs. Every command and number below comes from a real run on this repository (v0.7.2) — no screenshots, no local machine details.

All commands assume you are in the repository root:

```bash
cd contextpack
```

## Scene 2 — List candidate files

```bash
node bin/contextpack.js --list
```

The CLI scans the repo, applies `.gitignore` rules, and prints every candidate file with estimated token and line counts plus its selection status (`yes`, `outline`, or `no`). No output file is produced — this is the cheap "look before you pack" step.

Example rows from this repo:

```
FILE                            TOKENS   LINES  INCLUDED
.github/workflows/ci.yml           188      32  no
bin/contextpack.js                  29       5  yes
src/auto.js                        328     412  outline
```

## Scene 3 — Pack with a question

```bash
node bin/contextpack.js . --auto --ask "How does contextpack decide which files to include?" -o context.md
```

Auto mode ranks files by relevance to the question, picks the smallest useful pack (~4,000 tokens), reserves about 12% of the budget for the question and answer, and outlines oversized files instead of dropping them. Secrets are redacted by default.

Result from the real run:

```
Estimated tokens: 3,577 / 4,000
Reserved: ~416 tokens for your question and the answer
Files: 3 of 24 (3 as outlines)
```

The output contains a repository structure tree, a contents list, and a ready-to-paste question section.

## Scene 5 — Exact facts and JSON coverage

```bash
node bin/contextpack.js . --auto --ask "How does redaction work?" \
  --fact "redactSecrets" --fact "factCoverage" --format json -o context-json.md
```

`--fact` pinpoints exact strings that must survive packing — the packer focuses on the files that contain them and reports `meta.factCoverage` in JSON output.

Result from the real run:

```
candidates: 2        included: 2
structure: coverage.js + redact.js
usedTokens: 1,401 / budget 1,715
```

A much tighter, fact-focused pack than Scene 3.

## Scene 6 — Safety with strict redaction

```bash
node bin/contextpack.js . --auto --ask "How does redaction work?" --strict-redact -o strict.md
```

Redaction is on by default. `--strict-redact` makes the CLI **fail with exit code 3** if a likely secret is found — useful in CI. On a clean repository the exit code is `0` and the pack is written.

## Scene 8 — Review only what changed

```bash
node bin/contextpack.js . --auto --diff main --ask "review these changes" -o review.md
```

`--diff main` uses Git to compare the working tree against a branch, so only changed files are packed — a ready-made context for PR review.

---

## What the other scenes do

Scenes 1, 4, 7 and 9 are setup or display steps (list the repo, print the generated `context.md`, show the MCP setup command, compare packed size with raw repo size). The five scenes above are where the CLI itself runs.
