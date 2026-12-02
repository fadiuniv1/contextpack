/** Helpers for deciding what the caller already knows about the repository. */

export const SOURCE_EXT = new Set([
  '.js', '.mjs', '.cjs', '.jsx', '.ts', '.tsx', '.py', '.go', '.rs', '.java',
  '.kt', '.rb', '.php', '.c', '.h', '.cpp', '.hpp', '.cs', '.swift', '.sh',
  '.bash', '.ps1', '.sql', '.vue', '.svelte', '.proto', '.graphql', '.tf',
  '.hcl',
]);

export const DOC_EXT = new Set(['.md', '.mdx', '.txt', '.rst']);
export const CONFIG_EXT = new Set([
  '.json', '.toml', '.yaml', '.yml', '.ini', '.env', '.xml', '.properties',
]);
export const KNOWN_EXT = new Set([...SOURCE_EXT, ...DOC_EXT, ...CONFIG_EXT]);

const DOC_QUESTION_RE = /\b(docs?|documentation|readme|changelog|release notes|skill|guide|examples?|tutorial|usage|contributing)\b/i;
const PATH_RE = /(?:[A-Za-z0-9_.-]+\/)*[A-Za-z0-9_.-]+\.[A-Za-z][A-Za-z0-9]{0,7}/g;
const PATH_IGNORE = new Set(['e.g', 'i.e']);

const basename = (rel) => rel.split('/').pop() || rel;

/** source | docs | test | config | other */
export function classifyFile(rel) {
  const clean = String(rel).replace(/\\/g, '/').toLowerCase();
  const base = basename(clean);
  const ext = clean.slice(clean.lastIndexOf('.'));

  if (
    /(^|[-_.])(test|spec|fixture|snapshot)([-_.]|$)/.test(base)
    || /(^|\/)(tests?|__tests__|spec|fixtures?)(\/|$)/.test(clean)
  ) return 'test';

  if (DOC_EXT.has(ext) || ['readme.md', 'changelog.md', 'contributing.md'].includes(base)) return 'docs';
  if (CONFIG_EXT.has(ext) || ['makefile', 'dockerfile'].includes(base)) return 'config';
  if (SOURCE_EXT.has(ext)) return 'source';
  return 'other';
}

export function isDocQuestion(question) {
  return DOC_QUESTION_RE.test(String(question || ''));
}

/**
 * Extract path-like tokens that look like real files. Version numbers and
 * ordinary English are ignored; an extension must be one contextpack knows.
 */
export function pathsFromQuestion(question) {
  const found = new Set();
  for (const match of String(question || '').match(PATH_RE) || []) {
    const candidate = match.replace(/\\/g, '/');
    const lower = candidate.toLowerCase();
    if (PATH_IGNORE.has(lower)) continue;
    const ext = lower.slice(lower.lastIndexOf('.'));
    if (!KNOWN_EXT.has(ext)) continue;
    found.add(candidate);
  }
  return [...found];
}

const IDENTIFIER_RE = /\b[A-Za-z_][A-Za-z0-9_]*\b/g;
const IDENTIFIER_IGNORE = new Set([
  'the', 'and', 'for', 'with', 'that', 'this', 'from', 'into', 'how', 'why',
  'what', 'does', 'are', 'can', 'was', 'were', 'has', 'have', 'did', 'tell',
  'show', 'explain', 'where', 'which', 'when', 'its', 'our', 'use', 'using',
]);

/**
 * Names that look like code symbols, not ordinary prose. Mixed case, leading
 * underscores and long identifiers are strong signals; a definition check in
 * `matchSymbolPaths` filters out the rest.
 */
export function symbolsFromQuestion(question) {
  const found = new Set();
  for (const match of String(question || '').match(IDENTIFIER_RE) || []) {
    if (IDENTIFIER_IGNORE.has(match.toLowerCase())) continue;
    if (match.length < 4) continue;
    // Only code-shaped names: camelCase, PascalCase or leading underscore.
    // Plain words like "selected" or "directly" must not pin a random file
    // that happens to declare a local variable with that name.
    if (/[A-Z]/.test(match) || match.startsWith('_')) found.add(match);
  }
  return [...found];
}

/** Resolve symbol names to files that actually define them. */
export function matchSymbolPaths(items, symbols) {
  const matched = new Set();
  for (const symbol of symbols) {
    const escaped = symbol.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    const definition = new RegExp(
      `(?:function|class|const|let|var|def|interface|type|struct|enum)\\s+${escaped}\\b`,
      'i',
    );
    for (const item of items) {
      if (definition.test(item.content)) matched.add(item.rel);
    }
  }
  return [...matched].sort((a, b) => a.localeCompare(b, 'en'));
}

/** Resolve path-like question tokens to actual repository-relative paths. */
export function matchKnownPaths(rels, candidates) {
  const known = new Set(rels.map((rel) => String(rel).replace(/\\/g, '/')));
  const matched = new Set();

  for (const candidate of candidates) {
    const clean = String(candidate).replace(/\\/g, '/').toLowerCase();
    for (const rel of known) {
      const lower = rel.toLowerCase();
      if (
        lower === clean
        || lower.endsWith(`/${clean}`)
        || (!clean.includes('/') && basename(lower) === clean)
      ) matched.add(rel);
    }
  }
  return [...matched].sort((a, b) => a.localeCompare(b, 'en'));
}
