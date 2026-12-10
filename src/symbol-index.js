import fs from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';
import { collectFiles } from './pack.js';

const require = createRequire(import.meta.url);

let DatabaseSync = null;
try {
  ({ DatabaseSync } = require('node:sqlite'));
} catch {
  DatabaseSync = null;
}

export function symbolIndexBackend() {
  return DatabaseSync ? 'sqlite' : 'memory';
}

const NAME = '([A-Za-z_$][A-Za-z0-9_$]*)';
const DEFINITIONS = [
  ['class', new RegExp(`\\bclass\\s+${NAME}\\b`, 'i')],
  ['function', new RegExp(`\\b(?:async\\s+)?function\\s*\\*?\\s*${NAME}\\b`, 'i')],
  ['function', new RegExp(`\\b(?:async\\s+)?def\\s+${NAME}\\b`, 'i')],
  ['function', new RegExp(`\\bfunc\\s+${NAME}\\b`, 'i')],
  ['function', new RegExp(`\\b(?:pub(?:\\([^)]*\\))?\\s+)?(?:async\\s+)?fn\\s+${NAME}\\b`, 'i')],
  ['type', new RegExp(`\\b(?:interface|type|struct|enum|trait|module|namespace)\\s+${NAME}\\b`, 'i')],
  ['const', new RegExp(`\\b(?:const|let|var)\\s+${NAME}\\b`, 'i')],
];

export function extractSymbolDefinitions(text, relPath = '') {
  const defs = [];
  const lines = String(text || '').split('\n');
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i].trim();
    if (!line || line.startsWith('//') || line.startsWith('#') || line.startsWith('*')) continue;
    for (const [kind, pattern] of DEFINITIONS) {
      const match = line.match(pattern);
      if (match && match[1]) {
        defs.push({ name: match[1], nameLower: match[1].toLowerCase(), kind, file: relPath, line: i + 1, text: line });
        break;
      }
    }
  }
  return defs;
}

function memoryIndex(entries) {
  return {
    backend: 'memory',
    query(symbol) {
      const needle = String(symbol || '').toLowerCase();
      return entries.filter((entry) => entry.nameLower === needle)
        .sort((a, b) => a.file.localeCompare(b.file, 'en') || a.line - b.line);
    },
    close() {},
  };
}

function sqliteIndex(entries) {
  const db = new DatabaseSync(':memory:');
  db.exec(`
    CREATE TABLE symbol_defs (
      name TEXT NOT NULL,
      name_lower TEXT NOT NULL,
      kind TEXT NOT NULL,
      file TEXT NOT NULL,
      line INTEGER NOT NULL,
      text TEXT NOT NULL
    );
    CREATE INDEX symbol_defs_name ON symbol_defs(name_lower);
  `);
  const insert = db.prepare('INSERT INTO symbol_defs (name, name_lower, kind, file, line, text) VALUES (?, ?, ?, ?, ?, ?)');
  for (const e of entries) insert.run(e.name, e.nameLower, e.kind, e.file, e.line, e.text);
  return {
    backend: 'sqlite',
    query(symbol) {
      const needle = String(symbol || '').toLowerCase();
      return db.prepare('SELECT name, kind, file, line, text FROM symbol_defs WHERE name_lower = ? ORDER BY file, line').all(needle);
    },
    close() { db.close(); },
  };
}

export function buildSymbolIndex(root, options = {}) {
  const rootAbs = path.resolve(root);
  const items = collectFiles(rootAbs, {
    include: options.include || [],
    exclude: options.exclude || [],
    respectGitignore: options.useGitignore !== false,
    maxFiles: options.maxFiles,
  });
  const entries = [];
  for (const item of items) {
    let text = '';
    try { text = fs.readFileSync(item.abs, 'utf8'); } catch { continue; }
    entries.push(...extractSymbolDefinitions(text, item.rel));
  }
  if (DatabaseSync) return sqliteIndex(entries);
  return memoryIndex(entries);
}

export function findSymbolDefinitionsInText(text, symbol, relPath = '') {
  const needle = String(symbol || '').toLowerCase();
  if (!needle) return [];
  return extractSymbolDefinitions(text, relPath).filter((entry) => entry.nameLower === needle);
}
