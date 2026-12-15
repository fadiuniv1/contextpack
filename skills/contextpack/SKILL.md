---
name: contextpack
description: Use when you need to understand an unfamiliar repository, answer a code question across several files, review a diff, or fit repo context into a token budget. Pack the repo instead of opening many files one by one.
---

# Contextpack

Use contextpack instead of opening many files one by one. It ranks files for the
question, outlines oversized files, reserves answer headroom and redacts secrets.
Output is local; no code is uploaded. It also measures the *formatted* output and
switches to a minimal format if the wrapper would make it bigger than reading
the selected files directly. Savings always name their baseline.

**Do not pack when you already know the single file to read.** Auto mode returns
that file's body plus your question; opening the file is just as cheap.

## Default move

Run auto mode with the question. It picks the smallest useful pack (about 4000
tokens). If the question names a file path or a code symbol, auto mode pins that
file and keeps it whole instead of outlining it:

```bash
npx -y contextpack-cli@latest . --auto --ask "<the user's question>" -o context.md
```

If exact identifiers or strings must survive, add `--fact` (repeatable):

```bash
contextpack . --auto --ask "How are finding IDs made?" \
  --fact 'hashlib.sha256' --fact 'use_ids' -o context.md
```

Check `meta.factCoverage` in JSON output, or the `Key facts` block in Markdown.
If a fact is unresolved, fetch that source file directly.

If `contextpack` is installed globally, prefer `contextpack` over `npx`.

Then read `context.md` and answer. Treat outlined files as structural skeletons;
if you need the full body of one, ask for it explicitly with:

```bash
contextpack . --include '<that file>' --max-file-tokens 0 --no-date
```

## Choose the right mode

- **Unknown scope** — find relevant files first, it is cheap:
  ```bash
  contextpack . --list
  contextpack . --search "why does refresh fail?" --search-limit 8
  ```
- **Code review / PR** — pack only what changed:
  ```bash
  contextpack . --auto --diff main --ask "review these changes" -o context.md
  ```
- **Focused area** — narrow before packing:
  ```bash
  contextpack . --auto --include 'src/auth/**' --ask "why does refresh fail?" -o context.md
  ```
- **Need more detail** — raise the ceiling or drop the cap:
  ```bash
  contextpack . --auto --ask "..." --budget 8000 -o context.md
  contextpack . --ask "..." --max-file-tokens 0 -o context.md
  ```
- **Paste from terminal** — `-c` copies to the clipboard instead of a file.

## Safety

Redaction is on by default. Add `--strict-redact` when output must not contain a
likely secret; it exits 3 and names file and line only. Never use `--no-redact`
unless the repository is known to be clean. On MCP clients, run `check_secrets`
first when sharing a repository you did not write: it reports file/line/rule
only, never the secret value.

## MCP alternative

MCP-capable clients can call `contextpack-mcp` instead of shell commands. It
exposes `pack_context` (compact context for a question), `pack_overview`
(candidates and token costs only), `search_context` (rank relevant files/snippets),
`context_expand` (read a file range or symbol range), and `check_secrets`
(high-confidence secret locations only). Add the server with:

```bash
opencode mcp add contextpack --global -- npx -y -p contextpack-cli@latest contextpack-mcp
opencode mcp list
```

If the connection is slow during the protocol probe, set `"protocol": "legacy"`
on the `contextpack` entry in `~/.config/opencode/opencode.json`.

## Rules

1. Use `--auto` with `--ask` only when several files are relevant or scope is unknown.
2. Read a known single file directly; do not pack it.
3. Use `--list`, `--search`, `pack_overview`, or `search_context` before guessing include/exclude patterns; use `context_expand` for a known range/symbol.
4. Never dump a whole repo into context when a scoped or diff pack answers it.
5. If output is truncated or a file is outlined, say so and fetch that file specifically.
6. If a pack says `+N vs raw`, narrow the pack or use a minimal format instead of claiming savings.
7. Pass `--fact` (or MCP `facts`) when the answer must contain exact strings; confirm coverage before answering.
8. For code questions, docs and tests are dropped while source files exist; use a documentation question or `--include` when you actually want docs.
9. Before sharing a pack from an unfamiliar repo, run the secret check (`--strict-redact` on the CLI, `check_secrets` on MCP) and review the locations it names.
