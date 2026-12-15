import fs from 'node:fs';
import path from 'node:path';
import { buildSymbolIndex, findSymbolDefinitionsInText } from './symbol-index.js';
import { languageOf } from './pack.js';
import { redactSecrets } from './redact.js';

function int(value, fallback, min = 1) {
  if (value === undefined || value === null || value === '') return fallback;
  const n = Number(value);
  if (!Number.isFinite(n)) return fallback;
  return Math.max(min, Math.floor(n));
}

function clamp(value, min, max) {
  return Math.max(min, Math.min(max, value));
}

function insideRoot(rootReal, targetReal) {
  // path.relative is case-insensitive on Windows and case-sensitive elsewhere,
  // which matches each platform's filesystem semantics.
  const rel = path.relative(rootReal, targetReal);
  if (!rel) return true;
  if (path.isAbsolute(rel)) return false;
  return !rel.split(path.sep).includes('..');
}

function resolveInsideRoot(root, file) {
  const rootReal = fs.realpathSync(path.resolve(root));
  const requested = String(file || '').replace(/^\.\//, '');
  const targetAbs = path.isAbsolute(requested) ? requested : path.resolve(rootReal, requested);
  let targetReal;
  try { targetReal = fs.realpathSync(targetAbs); } catch { throw new Error(`File not found: ${file}`); }
  if (!insideRoot(rootReal, targetReal)) throw new Error(`File is outside repository root: ${file}`);
  if (!fs.statSync(targetReal).isFile()) throw new Error(`Not a file: ${file}`);
  return { rootReal, targetReal };
}

function symbolRange(total, symbolLine, options, maxLines) {
  const contextLines = clamp(int(options.contextLines, 12, 0), 0, total);
  let start = Math.max(1, symbolLine - contextLines);
  let end = Math.min(total, symbolLine + contextLines);
  if (end - start + 1 > maxLines) {
    start = Math.max(1, symbolLine - Math.floor(maxLines / 3));
    end = Math.min(total, start + maxLines - 1);
    start = Math.max(1, end - maxLines + 1);
  }
  return { start, end };
}

export function expandContext(root, options = {}) {
  const queryFile = options.file || options.filePath || '';
  const symbol = (options.symbol || '').trim();
  if (!queryFile && !symbol) throw new Error('Provide file or symbol.');

  let rootReal;
  let targetReal;
  let relPath = '';
  let symbolLine = null;
  let symbolKind = '';

  if (queryFile) {
    const resolved = resolveInsideRoot(root, queryFile);
    rootReal = resolved.rootReal;
    targetReal = resolved.targetReal;
    relPath = path.relative(rootReal, targetReal).replace(/\\/g, '/');
    if (symbol) {
      const text = fs.readFileSync(targetReal, 'utf8');
      const match = findSymbolDefinitionsInText(text, symbol, relPath)[0];
      if (!match) throw new Error(`Symbol not found in ${relPath}: ${symbol}`);
      symbolLine = match.line;
      symbolKind = match.kind;
    }
  } else {
    rootReal = fs.realpathSync(path.resolve(root));
    const index = buildSymbolIndex(rootReal, {
      include: options.include || [],
      exclude: options.exclude || [],
      useGitignore: options.useGitignore !== false,
      maxFiles: options.maxFiles,
    });
    try {
      const match = index.query(symbol)[0];
      if (!match) throw new Error(`Symbol not found in repository: ${symbol}`);
      symbolLine = match.line;
      symbolKind = match.kind || '';
      const resolved = resolveInsideRoot(rootReal, match.file);
      targetReal = resolved.targetReal;
      relPath = path.relative(rootReal, targetReal).replace(/\\/g, '/');
    } finally {
      index.close();
    }
  }

  const raw = fs.readFileSync(targetReal, 'utf8');
  const lines = raw.split(/\r?\n/);
  const totalLines = lines.length;
  const maxLines = clamp(int(options.maxLines, symbol ? 80 : 120, 1), 1, totalLines || 1);

  let startLine;
  let endLine;
  if (options.startLine || options.endLine) {
    startLine = clamp(int(options.startLine, 1, 1), 1, totalLines);
    endLine = clamp(int(options.endLine, startLine + maxLines - 1, 1), 1, totalLines);
    if (endLine < startLine) throw new Error('endLine must be >= startLine');
    if (endLine - startLine + 1 > maxLines) endLine = startLine + maxLines - 1;
  } else if (symbolLine) {
    const range = symbolRange(totalLines, symbolLine, options, maxLines);
    startLine = range.start;
    endLine = range.end;
  } else {
    startLine = 1;
    endLine = Math.min(totalLines, maxLines);
  }
  if (endLine - startLine + 1 > maxLines) endLine = startLine + maxLines - 1;
  endLine = clamp(endLine, startLine, totalLines || startLine);

  const selected = lines.slice(startLine - 1, endLine).join('\n').replace(/\r$/gm, '');
  const output = redactSecrets(selected, options.redact !== false);

  return {
    file: relPath,
    path: relPath,
    root: rootReal,
    language: languageOf(relPath),
    symbol: symbol || null,
    symbolKind: symbolKind || null,
    symbolLine,
    startLine,
    endLine,
    totalLines,
    maxLines,
    truncated: startLine > 1 || endLine < totalLines,
    redacted: output !== selected,
    text: output,
    snippet: output,
  };
}
