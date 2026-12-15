import fs from 'node:fs';
import path from 'node:path';
import { collectFiles, gitHistoryScores } from './pack.js';
import { matchesAny } from './glob.js';
import { classifyFile, isDocQuestion, pathsFromQuestion, symbolsFromQuestion, matchKnownPaths, DOC_EXT, SOURCE_EXT } from './scope.js';
import { questionTerms } from './coverage.js';
import { estimateTokens, countLines } from './tokens.js';
import { redactSecrets } from './redact.js';
import { findSymbolDefinitionsInText } from './symbol-index.js';

const DEFAULT_LIMIT = 10;
const DEFAULT_SNIPPET_LINES = 8;

function snippetFor(text, terms, maxLines) {
  const lines = text.split('\n');
  if (lines.length === 0) return { startLine: 1, endLine: 0, text: '' };
  const lowers = terms.map((t) => t.toLowerCase());
  let best = 0;
  let bestScore = -1;
  for (let i = 0; i < lines.length; i++) {
    const window = lines.slice(i, i + maxLines).join('\n').toLowerCase();
    let score = 0;
    for (const term of lowers) if (window.includes(term)) score += 3;
    // prefer definition-ish lines
    const first = lines[i].trim();
    if (/^(export\s+)?(async\s+)?(function|class|const|let|var|def|type|interface|struct|enum|impl|fn|pub)\b/.test(first)) score += 1;
    if (i === 0) score += 0.2;
    if (score > bestScore) {
      bestScore = score;
      best = i;
    }
  }
  const start = best;
  const end = Math.min(lines.length, start + maxLines);
  return {
    startLine: start + 1,
    endLine: end,
    text: lines.slice(start, end).join('\n').trimEnd(),
  };
}

function score(rel, content, terms, context) {
  let s = 0;
  const hay = `${rel}\n${content}`.toLowerCase();
  const kind = classifyFile(rel);
  const docsWanted = Boolean(context.docsWanted);

  const kp = context.knownPaths;
  if (kp && (typeof kp.has === 'function' ? kp.has(rel) : kp.includes(rel))) s += 1400;
  const sym = context.symbolPaths;
  if (sym && (typeof sym.has === 'function' ? sym.has(rel) : sym.includes(rel))) s += 1600;
  if (matchesAny(rel, context.focus || [])) s += 1000;

  if (kind === 'source') s += docsWanted ? 20 : 120;
  else if (kind === 'docs') s += docsWanted ? 120 : -120;
  else if (kind === 'test') s += docsWanted ? -10 : -80;
  else s += 20;

  let hits = 0;
  for (const term of terms) {
    if (rel.toLowerCase().includes(term)) { s += 120; hits++; }
    if (hay.includes(term)) { s += kind === 'source' ? 55 : 20; hits++; }
  }
  if (terms.length > 0 && hits === 0) s -= 200;

  if (context.history) {
    const recent = context.history.get(rel) || 0;
    s += Math.min(recent, 200);
  }
  const ext = path.extname(rel).toLowerCase();
  if (SOURCE_EXT.has(ext) || (docsWanted && DOC_EXT.has(ext))) s += 10;
  return { score: s, hits };
}

export function searchContext(root, options = {}) {
  const query = options.query || options.question || options.task || '';
  const limit = Math.max(1, Number(options.limit || DEFAULT_LIMIT));
  const requestedSnippetLines = Number(options.snippetLines);
  const snippetLines = Number.isFinite(requestedSnippetLines) && requestedSnippetLines > 0
    ? Math.max(1, Math.floor(requestedSnippetLines))
    : DEFAULT_SNIPPET_LINES;
  const include = options.include || [];
  const exclude = options.exclude || [];
  const focus = options.focus || [];
  const useGitignore = options.useGitignore !== false;
  const useHistory = options.useHistory !== false;
  const maxBytes = options.maxBytes ?? 512 * 1024;
  const maxFiles = options.maxFiles;

  const items = collectFiles(root, { include, exclude, respectGitignore: useGitignore, maxBytes, maxFiles });
  const terms = questionTerms(query);
  const knownPaths = new Set(matchKnownPaths(items.map((i) => i.rel), pathsFromQuestion(query)));
  const wantedSymbols = symbolsFromQuestion(query);
  const symbolPaths = new Set();
  if (wantedSymbols.length > 0) {
    for (const item of items) {
      let text = '';
      try { text = fs.readFileSync(item.abs, 'utf8'); } catch { continue; }
      for (const sym of wantedSymbols) {
        if (findSymbolDefinitionsInText(text, sym, item.rel).length > 0) { symbolPaths.add(item.rel); break; }
      }
    }
  }
  const history = useHistory ? gitHistoryScores(root) : new Map();
  const docsWanted = isDocQuestion(query);
  const redact = options.redact !== false;
  const context = { knownPaths, symbolPaths, focus, history, docsWanted, redact };

  const ranked = items
    .map((item) => {
      let text = '';
      try { text = fs.readFileSync(item.abs, 'utf8'); } catch { return null; }
      const { score: s, hits } = score(item.rel, text, terms, context);
      const snip = snippetFor(text, terms, snippetLines);
      const snippet = redactSecrets(snip.text, context.redact !== false);
      return {
        path: item.rel,
        score: s,
        hits,
        tokens: estimateTokens(text),
        lines: countLines(text),
        kind: classifyFile(item.rel),
        snippet, // already redacted
        startLine: snip.startLine,
        endLine: snip.endLine,
      };
    })
    .filter(Boolean)
    .filter((r) => terms.length === 0 || r.hits > 0)
    .sort((a, b) => b.score - a.score || a.tokens - b.tokens || a.path.localeCompare(b.path))
    .slice(0, limit);

  return {
    query: redactSecrets(query, redact),
    root: path.resolve(root),
    totalCandidates: items.length,
    results: ranked,
  };
}
