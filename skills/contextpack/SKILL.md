---
name: Contextpack
description: Use before reading many files in a repo to get the smallest correct context for a question. Cuts token use while keeping relevant code.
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
tokens) and keeps the top files whole:

```bash
npx -y contextpack-cli@latest . --auto --ask "<the user's question>" -o context.md
```

If `contextpack` is installed globally, prefer `contextpack` over `npx`.

Then read `context.md` and answer. Treat outlined files as structural skeletons;
if you need the full body of one, ask for it explicitly with:

```bash
contextpack . --include '<that file>' --max-file-tokens 0 --no-date
```

## Choose the right mode

- **Unknown scope** — list candidates first, it is cheap:
  ```bash
  contextpack . --list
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
unless the repository is known to be clean.

## MCP alternative

MCP-capable clients can call `contextpack-mcp` instead of shell commands. It
exposes `pack_context` (compact context for a question) and `pack_overview`
(candidates and token costs only). Add the server with:

```bash
opencode mcp add contextpack --global -- npx -y -p contextpack-cli@latest contextpack-mcp
opencode mcp list
```

If the connection is slow during the protocol probe, set `"protocol": "legacy"`
on the `contextpack` entry in `~/.config/opencode/opencode.json`.

## Rules

1. Use `--auto` with `--ask` only when several files are relevant or scope is unknown.
2. Read a known single file directly; do not pack it.
3. Use `--list` or `pack_overview` before guessing include/exclude patterns.
4. Never dump a whole repo into context when a scoped or diff pack answers it.
5. If output is truncated or a file is outlined, say so and fetch that file specifically.
6. If a pack says `+N vs raw`, narrow the pack or use a minimal format instead of claiming savings.
