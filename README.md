<div align="center">

# contextpack

**Zero-dependency, local-first context compiler for coding agents. Pack the smallest useful repo context for a task — with token headroom, secret redaction, and proof that critical facts survived.**

[![npm](https://img.shields.io/npm/v/contextpack-cli?style=for-the-badge)](https://www.npmjs.com/package/contextpack-cli)
[![npm downloads](https://img.shields.io/npm/dm/contextpack-cli?style=for-the-badge)](https://www.npmjs.com/package/contextpack-cli)
[![CI](https://github.com/fadiuniv1/contextpack/actions/workflows/ci.yml/badge.svg?style=for-the-badge)](https://github.com/fadiuniv1/contextpack/actions/workflows/ci.yml)
[![Node](https://img.shields.io/badge/node-%3E%3D18-339933?style=for-the-badge&logo=node.js&logoColor=white)](https://nodejs.org/)
[![License: MIT](https://img.shields.io/badge/license-MIT-green?style=for-the-badge)](LICENSE)

</div>

No API keys. No uploads. No runtime dependencies. One command.

Filling a context window to the last token produces a prompt the model cannot answer. contextpack reserves headroom, caps oversized files, shows their structure instead of silently dropping them, and can guarantee exact facts are still present.

---

## Contents

- [Why contextpack](#why-contextpack)
- [Quick start](#quick-start)
- [Tutorial: from zero to a ready-to-paste context file](#tutorial-from-zero-to-a-ready-to-paste-context-file)
- [Headroom, file caps and outlines](#headroom-file-caps-and-outlines)
- [Automatic mode, skill and MCP](#automatic-mode-skill-and-mcp)
- [Token accounting](#token-accounting)
- [Command reference](#command-reference)
- [How files are selected](#how-files-are-selected)
- [Recipes](#recipes)
- [Showcase: five CLI scenes](docs/showcase.md)
- [Proof demo](docs/proof-demo.md)
- [Use it as a library](#use-it-as-a-library)
- [Privacy and secrets](#privacy-and-secrets)
- [Troubleshooting](#troubleshooting)
- [How it compares](#how-it-compares)
- [Roadmap](#roadmap)

---

## Why contextpack

Pasting a repository into an LLM by hand means:

- copying files one by one and losing the directory structure,
- burning the context window on lockfiles, build output and dependencies,
- accidentally including an .env file with real secrets,
- redoing all of it every time the code changes.

contextpack does that work locally. It walks the tree, respects .gitignore, ranks files by usefulness, redacts common secrets, reserves space for your question and the answer, and emits one Markdown document sized to your token budget.

### When to use contextpack (and when not to)

**Use it when** you need a paste-ready or MCP-ready context pack for a specific question, diff, or review — fast, offline, and auditable. It is built for “smallest useful context”, not “dump the whole repo”.

**Don’t use it when** you already know the one file to read (just read it), when you need whole-repo semantic indexing across many sessions (use an index/search MCP engine), or when you need tokenizer-perfect whole-repo dumps in many formats (use a full packer like repomix).

---

## Quick start

Requirements: **Node.js 18+**. Nothing else. Git is only needed for the --diff option.

~~~bash
# Run it without installing anything
npx contextpack-cli .

# Write a ready-to-paste file, with your question included
npx contextpack-cli . --budget 8000 --ask "Where is the bug?" -o context.md
~~~

The npm package is named **contextpack-cli** because the plain name was taken. The command you run is still **contextpack** if you install it globally:

~~~bash
npm install -g contextpack-cli
contextpack --version
contextpack .
~~~

### A verified run

Example terminal output (Node 18+):

~~~text
$ npx contextpack-cli . --budget 8000 -o context.md
Wrote context.md — 47 files, ~7,998 tokens
~~~

That was version 0.1.5: the file used the entire budget. Version 0.2.0 reports the same project like this:

~~~text
Wrote context.md — 18 files, ~7,033 tokens, 960 reserved, 5 outlines
~~~

The generated file now starts with:

~~~text
- Estimated tokens: 7,033 / 8,000
- Reserved: ~960 tokens for your question and the answer
- Files: 18 of 21 (5 as outlines) (3 omitted: 1 over per-file cap, 2 budget)
~~~

---

## Tutorial: from zero to a ready-to-paste context file

### Step 1: Check your Node version

~~~bash
node --version
~~~

You need v18 or newer. If the command is not found, install Node from nodejs.org.

### Step 2: Run it on a repository

~~~bash
cd /path/to/your/project
npx contextpack-cli .
~~~

The first run downloads the package once, then prints a document with a header, a directory tree of selected files, a contents list, and each file inside a fenced code block.

Read the header first. It tells you how many candidate files were found, how many made it in, how many are outlines, and roughly how many tokens you will spend.

### Step 3: Save it and add your question

~~~bash
npx contextpack-cli . -o context.md
npx contextpack-cli . --ask "Explain the auth flow and suggest a fix" -o context.md
~~~

With --ask, the generated file ends with a Question section. You can paste the whole file into ChatGPT, Claude, Gemini or a coding agent without typing your question again. The question's estimated tokens are counted in the reserve, which leaves room for the answer.

### Step 4: Inspect the candidate list before packing

~~~bash
npx contextpack-cli . --list
~~~

This prints every candidate file with its token cost, line count and status: yes, outline or no. It is the fastest way to answer "why was my file left out?".

### Step 5: Set a budget that matches your model

~~~bash
# A small, focused prompt
npx contextpack-cli . --budget 4000 -o context.md

# Model-sized presets
npx contextpack-cli . --profile 32k -o context.md

# No limit (careful: this can be very large)
npx contextpack-cli . --budget 0 -o context.md
~~~

Presets are 8k, 32k, 128k and 200k. The default is 8000. Files are added until the usable budget is full; low-priority files are dropped or outlined rather than truncating your important ones mid-function. One file is always included even if it alone exceeds the budget, so you never get an empty result.

Token counts are **local estimates** from a character and punctuation heuristic, roughly plus or minus 15 percent versus a real tokenizer. They never call an API. Library users can call `setTokenizer` (`contextpack-cli/tokens`) to inject an optional synchronous exact-tokenizer adapter; no runtime dependency is added.

### Step 6: Tell it what matters

~~~bash
# Prioritize a directory
npx contextpack-cli . --focus 'src/**' -o context.md

# Several focus patterns
npx contextpack-cli . --focus 'src/api/**' --focus 'lib/auth/**' -o context.md

# Only Python files, nothing else
npx contextpack-cli . --include '*.py' -o context.md

# Skip generated files
npx contextpack-cli . --exclude 'generated/**' -o context.md

# Boost files about a specific task
npx contextpack-cli . --task "fix auth token refresh" -o context.md
~~~

Glob rules: patterns without a slash match at any depth, so *.py behaves like a gitignore pattern. Patterns with a slash are anchored to the repository root. Asterisks, double asterisks, question marks and character classes are supported. --task keywords also influence which lines survive in an outline.

### Step 7: Pack only your changes

This is the most useful mode for code-review prompts.

~~~bash
# Changed files compared with HEAD (the default)
npx contextpack-cli . --diff -o changed.md

# Changed files compared with a branch
npx contextpack-cli . --diff main --focus 'src/**' -o pr-context.md

# Inline ref form
npx contextpack-cli . --diff=main -o pr-context.md
~~~

"Changed" includes modified, staged and untracked text files. The output header switches to Mode: diff. This option requires a git repository; it will fail clearly if you run it outside one.

### Step 8: Choose an output format

~~~bash
npx contextpack-cli . --format markdown -o context.md
npx contextpack-cli . --format plain -o context.txt
npx contextpack-cli . --format json -o context.json
~~~

Markdown is the default and includes headings, fenced code blocks and the question section. Plain text uses one section per file. JSON includes meta, files (path, tokens, lines, content, outlined, originalTokens) and omitted files with a reason.

### Step 9: Check secret redaction

Redaction is on by default. It masks key-value secrets such as API_KEY values, provider tokens, GitHub tokens, AWS keys, bearer tokens, JWTs and private key blocks.

~~~bash
# Only for repositories you know are clean
npx contextpack-cli . --no-redact -o context.md

# Refuse to produce output when a likely secret is present
npx contextpack-cli . --strict-redact -o context.md
~~~

With `--strict-redact`, high-confidence matches such as provider tokens, JWTs and private key blocks stop the run with exit code 3. The error names the file and line without printing the secret. Generic key names like `API_KEY=dev` are only masked, so they do not fail ordinary repositories.

This is a safety net, not a guarantee. Always review the output before sharing it with any external service.

### Step 10: Make output reproducible

~~~bash
npx contextpack-cli . --no-date -o context.md
~~~

This removes the timestamp so two runs on unchanged code produce identical files, which is useful for diffs and tests.

### Step 11: Use it from JavaScript

~~~bash
npm install contextpack-cli
~~~

~~~js
import { buildContext } from 'contextpack';
import { formatMarkdown } from 'contextpack/cli';

const ctx = buildContext('.', {
  budget: 8000,
  focus: ['src/**'],
  reserve: 960,
  maxFileTokens: 1760,
  ask: 'Where is the bug?',
});
console.log(formatMarkdown(ctx));
~~~

buildContext returns plain data, so you can pass it to your own formatter or agent.

---

## Headroom, file caps and outlines

### Headroom

By default, 12% of the budget (up to 4000 tokens) is left unused for your question and the model's answer. For an 8k budget that is 960 tokens. This is deliberate: a prompt that consumes the entire window gives the model nowhere to think. When `--ask` is used, its estimated tokens are added to the reserved amount, so the pasted question does not eat into the space left for the answer.

~~~bash
npx contextpack-cli . --reserve 2000 -o context.md
npx contextpack-cli . --no-reserve -o context.md
~~~

### Per-file cap

A single huge file can otherwise swallow the entire budget. By default, no file may use more than 25% of the usable budget. Files above the cap are not dropped outright — they are replaced by a structural outline containing imports, definitions, headings, task-relevant lines and a clear marker.

~~~bash
npx contextpack-cli . --max-file-tokens 500 -o context.md
npx contextpack-cli . --max-file-tokens 0 -o context.md
npx contextpack-cli . --no-outline -o context.md
~~~

Setting the cap to 0 disables it. --no-outline skips oversized files instead of outlining them. Outlines are an approximation, not a lossless compression: when an outline is shown, the output says so and tells you how to get the full file.

### Why this combination works

This follows the same idea as aider's repository map: give the model a compact structural view first, then let it ask for the files it needs. Headroom, caps and outlines together mean the generated document is a usable prompt rather than a full window of raw text.

---

## Automatic mode, skill and MCP

`--auto` picks the smallest useful pack for a question. For an unknown scope it
ranks candidates with a free unlimited-budget pass, keeps the most relevant
source files whole, outlines the next most relevant ones and caps the result at
4000 tokens by default. The question becomes both the ranking task and a
ready-to-paste Question section.

For a **narrow scope** — `--include`, `--diff`/`--changedOnly`, a real file path
or a named code symbol in the question, or one or more `--fact` values — auto
mode treats those files as the answer. It keeps them whole, skips outlines and
uses the cheapest format (`bare` for one file, `minimal` for several). That is
what stops a known-file question from costing more than simply reading the file.

~~~bash
npx contextpack-cli . --auto --ask "Why does the auth refresh fail?" -o context.md

# Review only what changed, still auto-sized
npx contextpack-cli . --auto --diff main --ask "Review these changes" -o context.md

# Guarantee that exact strings survive packing (repeatable)
npx contextpack-cli . --auto --ask "How are finding IDs made?" \
  --fact 'hashlib.sha256' --fact 'use_ids' -o context.md

# Need more detail? Raise the ceiling or override any auto choice
npx contextpack-cli . --auto --ask "..." --budget 8000 -o context.md
npx contextpack-cli . --auto --ask "..." --max-file-tokens 0 -o context.md
~~~

`--fact` is also available in `pack_context` as the `facts` array. If a fact is
missing after packing, contextpack recovers the exact source lines into a
`Key facts` block and reports `meta.factCoverage` plus `meta.unresolvedFacts`.
It never silently claims the fact was preserved.

Explicit flags always win over the auto choices. As a library:

~~~js
import { autoPack } from 'contextpack/auto';
const { ctx, plan } = autoPack('.', { question: 'Why does refresh fail?' });
console.log(plan.budget, ctx.meta.usedTokens);
~~~

### Optional semantic re-ranking (opt-in)

`--search ... --semantic` re-ranks the best keyword candidates with embeddings. **The default remains deterministic, local, zero-dep keyword ranking; no network calls happen unless you opt in.** Semantic mode re-ranks existing candidates; it does not replace keyword candidate generation.

Configuration for an OpenAI-compatible embeddings endpoint (never logged):

~~~bash
CONTEXTPACK_EMBEDDING_API_KEY=... \
CONTEXTPACK_EMBEDDING_BASE_URL=https://api.openai.com/v1 \
CONTEXTPACK_EMBEDDING_MODEL=text-embedding-3-small \
npx contextpack-cli . --search "auth token refresh" --semantic
~~~

Local-first example with an Ollama-compatible endpoint (no API key):

~~~bash
CONTEXTPACK_EMBEDDING_BASE_URL=http://localhost:11434/v1 \
CONTEXTPACK_EMBEDDING_MODEL=nomic-embed-text \
npx contextpack-cli . --search "auth token refresh" --semantic
~~~

`OPENAI_API_KEY`, `OPENAI_BASE_URL`, `OPENAI_EMBEDDING_MODEL`, `CONTEXTPACK_EMBEDDING_API_KEY`, `CONTEXTPACK_EMBEDDING_BASE_URL`, and `CONTEXTPACK_EMBEDDING_MODEL` are supported. What is sent to your configured provider: the search query and secret-redacted snippets. Contextpack itself uploads nothing unless you choose this mode with an external endpoint.

Library users can inject any provider without adding a dependency:

~~~js
import { searchContextSemantic } from 'contextpack-cli/semantic-search';

const result = await searchContextSemantic('.', {
  query: 'auth token refresh',
  embed: async (texts) => myEmbeddingProvider(texts), // returns number[][]
});
~~~

### Skill

A ready-made skill is shipped at `skills/contextpack/SKILL.md`. Install it by
copying that directory into `.opencode/skills/` (project) or
`~/.config/opencode/skills/` (global). It tells an agent to call contextpack
before reading many files and shows which mode to use for each situation.

### MCP server

`contextpack-mcp` exposes `pack_context`, `pack_overview`, `check_secrets`,
`search_context` and `context_expand` over stdio. It has no runtime dependencies
and runs locally. Add it to OpenCode with:

~~~bash
opencode mcp add contextpack --global -- npx -y -p contextpack-cli@latest contextpack-mcp
opencode mcp list
~~~

For clients that use an `mcpServers` JSON block (Cursor, Claude Desktop and
similar), the equivalent server entry is:

~~~json
{
  "mcpServers": {
    "contextpack": {
      "command": "npx",
      "args": ["-y", "-p", "contextpack-cli@latest", "contextpack-mcp"]
    }
  }
}
~~~

`search_context` ranks files and shows the most relevant snippets for a query (no full pack) — use it when scope is unclear, then pass `include`/`focus`/`facts` to `pack_context`.
`context_expand` returns a specific repo-relative file range, or expands a named symbol (function/class/const/etc.) to its definition range. Use after `search_context`/`pack_overview` when you know the path, symbol, or line range. It rejects files outside the repo root and redacts secrets by default.
`pack_overview` lists candidate paths and token costs without file contents, so
an agent can choose an `include` or `exclude` pattern before packing.
`pack_context` returns the compact pack for a question. `check_secrets` reports
high-confidence secret locations (file, line, rule — never the secret value)
before you pack or share a repository. All tools are read-only, redact secrets
by default where content is returned, and accept the same tuning options as
`--auto`. Pass `facts` to `pack_context` when the answer must contain exact
identifiers or strings.

---

## Token accounting

A pack is only smaller if the **whole pasted document** is smaller than the
alternative. Headers, fences, the directory tree and the question all cost
tokens. A tool that counts only file bodies can claim savings that disappear in
real use — or turn into an increase.

contextpack reports both numbers every run:

- `outputTokens` — estimate for the formatted document actually produced.
- `contentTokens` — selected file bodies before formatting.
- `overheadTokens` — the wrapper cost (`outputTokens - contentTokens`).
- `rawSelectedTokens` — reading the selected files directly, with no wrapper.
- `rawCandidateTokens` — reading every candidate file directly.
- `savedVsRawSelected`, `savedVsCandidates` — savings with a **named baseline**.
- `netLargerThanRaw` plus a warning when the pack grew.

There is no percentage without a baseline. In JSON output these fields live in
`meta`; in Markdown the CLI summary prints `+N vs raw` or `-N vs raw`.

### No-regression guard

In `--auto` mode (and in `pack_context`), the formatted document is measured
before it is returned. If it exceeds the selected files plus the question by
more than 2%, auto mode drops the markdown chrome and emits a minimal format —
or, for a single known file, the file body plus question only. Explicitly
chosen formats are respected; they still get honest numbers and a warning.

The skill and MCP tool description also say when *not* to pack: if you already
know one file, read it directly.

### Real-work check

`npm run realcheck` runs 13 task-shaped checks against the actual `contextpack`,
`issuegap` and `ToolReplay` repositories in this workspace. For each task it
names:

- the files a careful agent would open (**oracle**),
- exact strings that must survive (**facts**),
- the token ceiling and expected fact coverage.

A task fails unless every fact is present, no fact is unresolved, and the
formatted output is not larger than the oracle plus a small tolerance. This is
the check that catches what a headline percentage misses: saving tokens by
dropping the answer.

| Task | Output | Oracle | Saving | Facts | Format |
| --- | ---: | ---: | ---: | ---: | --- |
| No-regression guard | 3566 | 5585 | 36% | 6/6 | markdown |
| Clipboard + strict redaction | 1552 | 3724 | 58% | 4/4 | minimal |
| Git-history ranking | 3483 | 9544 | 64% | 4/4 | markdown |
| Known symbol (`autoPack`) | 3814 | 3814 | 0% | 4/4 | bare |
| Unknown scope | 3762 | 10539 | 64% | 4/4 | markdown |
| Documentation question | 1204 | 7245 | 83% | 3/3 | bare |
| Redaction internals | 579 | 577 | 0% | 3/3 | bare |
| issuegap stable IDs + diff | 3341 | 3312 | -1% | 4/4 | minimal |
| issuegap suppression | 777 | 5211 | 85% | 4/4 | bare |
| issuegap `--fail-on` | 1573 | 4544 | 65% | 4/4 | bare |
| issuegap duplicate-dict-key probe | 706 | 705 | 0% | 4/4 | bare |
| issuegap shell-injection probe | 1458 | 1457 | 0% | 4/4 | bare |
| ToolReplay SHA-256 chain | 2363 | 2362 | 0% | 4/4 | bare |

The known-file cases intentionally land at 0%: returning the full file is
worth exactly the same as reading it, and the wrapper is dropped. The small
`-1%` on the issuegap ID case is path-label overhead; every required fact is
still present. All counts are local estimates, not tokenizer-exact.

`npm run bench` remains a smaller synthetic smoke test. The deterministic
versions of these real checks also run under `npm test`.

### Real-model check

`npm run realcheck:models` uses the same task corpus but sends both the packed
document and the direct oracle files to real model APIs, then compares the
actual input-token usage reported by each API.

Set one of these before running:

~~~bash
OPENAI_API_KEY=... npm run realcheck:models
ANTHROPIC_API_KEY=... npm run realcheck:models
GEMINI_API_KEY=... npm run realcheck:models
~~~

Optional:

- `OPENAI_MODELS`, `ANTHROPIC_MODELS`, `GEMINI_MODELS` — comma-separated model IDs.
- `MODEL_CHECK_ANSWER=1` — ask for a short answer and report `answerFacts`.

No key values are logged. With no keys configured, the command prints a clear
skip message instead of pretending it ran.

---

## Command reference

| Option | Meaning |
| --- | --- |
| path (positional) | Directory to pack. Defaults to the current directory. |
| -o, --out FILE | Write to a file instead of stdout. |
| -c, --copy | Copy output to the system clipboard (alias: `--clipboard`). |
| -b, --budget N | Token budget. 0 means unlimited. Default 8000. |
| --reserve N | Tokens left for the question and answer. Default 12%, max 4000. |
| --no-reserve | Use the whole budget for files (not recommended). |
| --max-file-tokens N | Cap each file. 0 disables the cap. Default 25% of usable budget. |
| --no-outline | Skip oversized files instead of showing an outline. |
| --ask TEXT | Append a ready-to-paste Question section. Its estimated tokens are included in the reserved budget. |
| --fact TEXT | Exact string that must survive packing. Repeatable. Recovers missing lines into a Key facts block. |
| --profile NAME | Preset budget: 8k, 32k, 128k or 200k. |
| --task TEXT | Boost files and outline lines relevant to a task. |
| -f, --focus GLOB | Prioritize matching files. Repeatable. |
| -i, --include GLOB | Only consider matching files. Repeatable. |
| -e, --exclude GLOB | Skip matching files. Repeatable. |
| --diff [REF] | Pack only changed files. Defaults to HEAD. Accepts --diff=REF. |
| --format FMT | markdown, plain or json. Default markdown. |
| --list | List candidates with token costs and status instead of packing. |
| --search TEXT | Rank files/snippets for a query (no packing). Useful when scope is unclear before packing. |
| --search-limit N | Number of search results. Default 10. |
| --semantic | Opt-in semantic re-ranking for `--search` using an embedding provider. Default remains deterministic local keyword ranking. |
| --max-lines N | Truncate files longer than N lines. Default 2000. |
| --max-files N | Cap how many candidate files are considered. Default 3000. |
| --no-gitignore | Ignore .gitignore and .ignore rules. |
| --no-history | Do not boost files with recent Git activity. |
| --no-redact | Disable secret redaction. |
| --strict-redact | Fail (exit code 3) if a likely high-confidence secret would be emitted. |
| --no-date | Omit the timestamp for reproducible output. |
| --auto | Choose the smallest useful pack for --ask/--task (default ceiling 4000 tokens). |
| -v, --version | Print the version. |
| -h, --help | Print help. |

---

## How files are selected

Files are scored, sorted by score and then by size, and processed in that order.

1. Changed files from --diff, --focus matches, files named in the question and files defining a named symbol get the highest priority. Narrow scopes are kept whole.
2. Source code ranks above documentation, then configuration, then everything else. For a code question, docs and tests are dropped entirely when source files exist.
3. Documentation questions flip the preference toward README, CHANGELOG and skill files.
4. --fact values choose the smallest set of files that covers every fact, preferring the file that actually defines a named symbol.
5. Root-level AGENTS.md, CLAUDE.md, package.json, Dockerfile, Makefile and similar files get a bonus only when relevant.
6. Shallower files rank above deeply nested ones; smaller files win ties.
7. --task keyword matches influence ranking and outline line selection.
8. Files touched in recent commits get a smaller bonus, capped at 1200 points. Use --no-history to turn this off.

Each file then follows this path:

- If it fits the remaining usable budget and the per-file cap, include it in full.
- If it is too large but an outline fits, include the outline and mark it as such.
- Otherwise omit it and record the reason: "over per-file cap" or "budget".

Automatically skipped: .git, node_modules, dist, build, coverage, .next, virtualenvs, lockfiles, binary files, images, archives and anything matched by .gitignore or .ignore, including nested ignore files. Hidden files are skipped except .env.example and .env.sample. Files larger than 512 KB and more than 3000 candidate files are also excluded.

---

## Recipes

~~~bash
# Whole repo, ready to paste, with headroom
npx contextpack-cli . -o context.md

# Ready-to-paste prompt with a question
npx contextpack-cli . --ask "Where is the bug?" -o context.md

# Only what changed in this branch, for a review prompt
npx contextpack-cli . --diff main --focus 'src/**' -o pr-context.md

# Only Python source, hard budget, no outlines
npx contextpack-cli ./src --include '*.py' --budget 4000 --no-outline -o context.md

# Full files, no cap, no reserve
npx contextpack-cli . --max-file-tokens 0 --no-reserve -o context.md

# See what would be included before committing
npx contextpack-cli . --list

# Find the most relevant files for a question before packing
npx contextpack-cli . --search "why does token refresh fail?" --search-limit 8

# Machine-readable output with omission reasons
npx contextpack-cli . --format json -o context.json

# Reproducible, no timestamp
npx contextpack-cli . --no-date -o context.md

# Copy straight to the clipboard instead of a file
npx contextpack-cli . -c

# Smallest useful context for a question
npx contextpack-cli . --auto --ask "Where is the bug?" -o context.md

# Huge repos: rank down instead of stopping at the candidate limit
npx contextpack-cli . --max-files 200 -o context.md
~~~

---

## Troubleshooting

**contextpack: Not a directory** — the path argument must point to an existing directory, not a file.

**--diff needs a git repository** — run the command inside a git repository, or drop --diff.

**git diff failed for ref X** — the ref does not exist. Check the branch or commit name, for example with git branch -a.

**No changed text files found** — --diff only includes text files that are modified, staged or untracked. Commit or stage something first, or use a full pack.

**My file became an outline** — it exceeded the per-file cap. Use --max-file-tokens 0 to include full files, or --focus that file so it ranks higher.

**Almost everything is omitted** — lower the reserve with --reserve, raise the budget, or use --include to narrow the candidate set.

**No clipboard tool found** — install `wl-copy`, `xclip` or `xsel` on Linux. macOS uses `pbcopy`; Windows uses PowerShell or `clip.exe`.

**strict redaction stopped the run** — a high-confidence secret was found in an output file. Fix the source and run again, or omit `--strict-redact` if the value is only a test fixture.

**A secret was still included** — redaction is pattern-based. Review the output and remove anything sensitive manually before sharing.

**My token count differs from the model** — estimates are local and approximate. The default reserve absorbs most of that error, but leave headroom for long answers.

---

## How it compares

The space has split into three approaches. Pick the one that matches the job:

| Approach | Good when | Tradeoff | Examples |
| --- | --- | --- | --- |
| **Full-repo packer** | you want the whole repo in one file, many formats, exact tokenizers | easy to overfill context; whole-repo dumps can hide the answer | repomix, gitingest, code2prompt |
| **Index/search MCP engine** | an agent needs to search a large codebase across many sessions | needs indexing/runtime/service; more moving parts | code-context-engine, aoci-code, TokToken |
| **Task-scoped context compiler (contextpack)** | you need the smallest useful pack for a question/diff, with guarantees | local heuristic ranking (no semantic index by default); estimates, not tokenizer-exact | contextpack |

### contextpack vs repomix (closest “packer” alternative)

repomix is the mature general-purpose packer (29k★): exact tokenizer counts, compression, remote repos, many output styles, MCP. Use it when you want the whole repository.

contextpack is deliberately narrower and optimized for task prompts:

| | contextpack | repomix |
| --- | --- | --- |
| Runtime dependencies | **none** (Node 18+) | several |
| Primary goal | smallest useful task context | whole-repo AI-friendly pack |
| Reserves output headroom | yes, configurable | no |
| Fits output to a token budget | yes, omits/outlines low-priority files | guard only, fails if over budget |
| Task/question ranking | yes (`--task`, `--ask`, `--auto`) | git change frequency / config |
| Fact/coverage guarantee | yes (`--fact`, fact coverage, unresolved facts) | no |
| Secret redaction / strict mode | yes (`--strict-redact`) | security checks |
| Only changed files | yes, `--diff` | adds diffs to the full tree |
| Structural outlines | yes, dependency-free | compression available |
| Exact tokenizer counts | not by default; optional `setTokenizer` adapter; named baselines | yes, tiktoken |
| No-regression guard | yes (auto mode won’t grow past oracle+question) | no |
| Setup | `npx contextpack-cli .` | `npx repomix` |

---

## Roadmap

- [x] Profile presets for common models
- [x] Deterministic generation mode
- [x] .ignore file support
- [x] Task-aware ranking and outlines
- [x] Git-aware relevance scoring from commit history
- [x] Clipboard output
- [x] `--auto` compact packs, an agent skill and an MCP server
- [x] Candidate file cap (`--max-files`)
- [x] Fact coverage / no-regression guard / real-work checks
- [x] Local `search` + `context_expand` drill-down + MCP `search_context` / `context_expand` (zero runtime deps)
- [x] Local symbol index (Node `node:sqlite` when available; memory fallback)
- [x] Optional semantic rerank provider (deterministic default remains; pluggable embeddings + OpenAI-compatible env)
- [x] Exact local tokenizer adapters (optional `setTokenizer`, no default runtime deps)

Ideas and pull requests are welcome. Open an issue first for anything large.

---

## Contributing and license

See CONTRIBUTING.md for setup and ground rules. MIT licensed - see LICENSE.
