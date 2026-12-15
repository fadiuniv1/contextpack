# Changelog

All notable changes to this project are documented here. This project follows
[Keep a Changelog](https://keepachangelog.com/en/1.1.0/) and
[Semantic Versioning](https://semver.org/spec/v2.0.0.html).

## [Unreleased]

### Added

- `--search <query>` CLI mode to rank relevant files/snippets before packing (no full context), with `--search-limit`.
- MCP `search_context` tool for query-driven file/snippet discovery before `pack_context`.
- MCP `context_expand` tool to read a repo-relative file range or expand a named symbol, with secret redaction and root-safety.
- Local symbol index: extracts function/class/const/type definitions; uses Node built-in SQLite (`node:sqlite`) when available, otherwise an in-memory zero-dependency fallback.
- `docs/proof-demo.md`: reproducible real-repo proof scene backed by `npm test` + `npm run realcheck`.
- Optional semantic re-ranking: `--semantic` / `searchContextSemantic`, pluggable async `embed`, OpenAI-compatible env provider, local-first deterministic default.
- Optional exact-tokenizer injection: `setTokenizer`, preserving the built-in zero-dep local estimate unless a caller supplies a synchronous adapter.
- `mainAsync` CLI entry; `bin/contextpack.js` uses it. Package exports for `search`, `expand`, `semantic-search`, `symbol-index`, `tokens`.

### Changed

- Search output shows match line ranges; search snippets/query output are secret-redacted by default; `--no-redact` can disable it.
- `--no-gitignore` is honored for `--search`.
- Sharpened positioning as a zero-dependency, local-first context compiler (README comparison, when-to-use guidance).
- CLI accepts `--copy` as a clipboard alias; command reference now documents `-c/--copy` and `--strict-redact`.
- Realcheck now runs 12 active contextpack/issuegap scenarios; removed optional ToolReplay scenario.

### Fixed

- Search no longer lists files with no query term hits.
- `context_expand` root containment follows platform case semantics.
- Redaction lookbehinds are fixed-length for older V8 compatibility.
- Secret redaction no longer scrubs GitHub OIDC `id-token` permissions.
- `search_context` / `expandContext` avoid relying on un-indexed file contents for symbol matching.

## [0.7.3] - 2026-12-04

### Added

- `docs/showcase.md`: a text-only showcase of five real CLI scenes — candidate listing, question-driven auto packing, exact facts with JSON coverage, strict redaction, and diff-based review. Shipped in the npm package and linked from the README.

### Changed

- Version bumped to 0.7.3.

## [0.7.2] - 2026-12-03

### Added

- `--max-files <n>` caps the number of candidate files considered when packing,
  so large repositories can rank candidates down instead of silently stopping at
  the built-in candidate limit. The default stays at 3000 files.

### Changed

- Version bumped to 0.7.2.

## [0.7.1] - 2026-12-02

### Added

- `npm run realcheck:models` compares packed prompts against direct oracle-file
  prompts using real model APIs and reports actual input-token usage.
- Real-work corpus expanded to 13 tasks across contextpack, issuegap and
  ToolReplay, including documentation questions, redaction and probe-specific
  tasks.

### Changed

- Fact matching is now case-sensitive, so generic substrings such as `marker`
  no longer satisfy an exact `MARKER` fact.
- Narrow-scope answer reserve shrinks so a known file that fits the ceiling is
  kept whole instead of being outlined.
- Generic question-term hints are only used when they carry an exact requested
  fact, avoiding unrelated definition files in narrow packs.

## [0.7.0] - 2026-12-02

### Added

- `--fact` / MCP `facts`: exact strings that must survive packing. Missing
  facts are recovered as labelled source lines in a `Key facts` block, with
  `meta.factCoverage` and `meta.unresolvedFacts` on every result.
- `npm run realcheck`: eight real-repo tasks compare token cost against the
  files a careful agent would open and fail if any required fact is lost.
- `contextpack/scope` and `contextpack/coverage` exports.

### Changed

- Auto mode now detects narrow scope from `--include`, `--diff`, named file
  paths, named code symbols and `--fact`. Narrow scopes are kept whole and use
  the bare/minimal format instead of being outlined.
- Code questions drop docs and tests entirely when implementation files exist;
  documentation questions reverse the preference.
- Fact selection chooses the smallest set of files covering all facts and
  prefers files that define named symbols over files that merely mention them.
- `meta.termCoverage` reports how many question terms survive the formatted
  output.

## [0.6.0] - 2026-12-02

### Added

- Honest token accounting: `outputTokens`, `contentTokens`, `overheadTokens`,
  `rawSelectedTokens`, `rawCandidateTokens` and savings with named baselines.
- `npm run bench` prints real scenarios; the same scenarios are a test gate.

### Changed

- `--auto` and `pack_context` now measure the formatted document and fall back
  to a minimal (or bare, for one file) format when the wrapper would make the
  pack larger than reading the selected files directly.
- CLI summary and JSON warnings now report growth or savings versus raw files.
- Skill and MCP guidance says not to pack when a single file is already known.

## [0.5.0] - 2026-12-01

### Added

- `--auto` picks the smallest useful pack for a question: a free ranking pass,
  the top four files kept whole, compact outlines for the next files and a
  4000-token ceiling by default. Explicit flags override every auto choice.
- `autoPack()` and `planAuto()` exported as `contextpack/auto`.
- A dependency-free MCP server (`contextpack-mcp`) exposing `pack_context` and
  `pack_overview`, exported as `contextpack/mcp`.
- A ready-to-use agent skill at `skills/contextpack/SKILL.md`.

## [0.4.0] - 2026-11-30

### Added

- `-c` / `--clipboard` copies the generated context to the system clipboard.
- `--strict-redact` exits with code 3 when a high-confidence secret is found,
  naming the file and line without printing the secret itself.

## [0.3.0] - 2026-11-30

### Added

- Git history now gives a small ranking bonus to files touched in recent
  commits, capped at the last 200 commits. Use `--no-history` to opt out.

## [0.2.1] - 2026-11-30

### Fixed

- `--ask` text now counts toward the reserved budget, so a long question cannot push the generated prompt past its token budget.
- `--diff` now resolves aliases and symlinks in the repository path and supports subdirectory roots when computing which files changed.

## [0.2.0] - 2026-11-27

### Added

- Headroom by default: 12% of the budget (max 4000 tokens) is reserved for the question and the answer. Configure with \`--reserve\` or disable with \`--no-reserve\`.
- Per-file token cap (25% of the usable budget) with dependency-free structural outlines for oversized files. Configure with \`--max-file-tokens\`, disable outlines with \`--no-outline\`.
- \`--ask TEXT\` appends a ready-to-paste Question section to the output.
- JSON output now records \`outlined\`, \`originalTokens\` and the reason each file was omitted.
- Markdown header reports reserved tokens, outlines and omission reasons.

### Changed

- The CLI summary now reports used, reserved and outlined tokens instead of a bare token count.

## [0.1.5] - 2026-11-27

### Added

- `--task` keyword-aware ranking to prioritize files relevant to a specific task.

### Changed

- README rewritten as a step-by-step tutorial with a full option reference, recipes and troubleshooting.
- CONTRIBUTING updated to require documentation changes alongside behavior changes.

## [0.1.4] - 2026-11-26

### Added

- `--profile` presets for 8k / 32k / 128k / 200k budgets.
- `--no-date` for reproducible output.
- ASCII directory tree of selected files in Markdown and JSON output.
- Support for `.ignore` files alongside `.gitignore`.

### Changed

- npm package is published as `contextpack-cli`; the command remains `contextpack`.

### Fixed

- `--diff=<ref>` now uses the inline ref instead of falling back to `HEAD`.

## [0.1.0] - 2026-11-26

### Added

- First release.
- Repository walking with nested `.gitignore` support.
- Token-budgeted file selection with relevance ranking and `--focus`.
- `--diff` mode for changed and untracked files.
- `--include`, `--exclude`, `--list`, `--max-lines` and `--no-gitignore`.
- Markdown, plain text and JSON output formats.
- Secret redaction for common key formats and private key blocks.
- Zero runtime dependencies and a Node.js test suite.
- Secret redaction no longer scrubs GitHub OIDC `id-token` permissions.

