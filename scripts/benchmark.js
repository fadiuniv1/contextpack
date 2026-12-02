#!/usr/bin/env node
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

import { autoPack } from '../src/auto.js';

function fixture() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'contextpack-bench-'));
  return {
    dir,
    cleanup: () => fs.rmSync(dir, { recursive: true, force: true }),
    write(rel, content) {
      const target = path.join(dir, rel);
      fs.mkdirSync(path.dirname(target), { recursive: true });
      fs.writeFileSync(target, content);
    },
  };
}

const body = (name, n = 40) =>
  `export function ${name}() {\n${`  const value = ${name};\n`.repeat(n)}  return value;\n}\n`;

const scenarios = [
  {
    name: 'one known file',
    question: 'verify token',
    make: (repo) => repo.write('auth.js', body('verifyToken')),
  },
  {
    name: 'two targeted files',
    question: 'verify token refresh session',
    make: (repo) => {
      repo.write('src/auth.js', body('verifyToken'));
      repo.write('src/session.js', body('refreshSession'));
      repo.write('notes.md', 'unrelated\n'.repeat(200));
    },
  },
  {
    name: 'unfamiliar repo',
    question: 'which module implements a feature',
    options: { maxTokens: 3000 },
    make: (repo) => {
      for (let i = 0; i < 30; i += 1) repo.write(`src/module${i}.js`, body(`feature${i}`, 60));
    },
  },
];

const rows = [];
for (const scenario of scenarios) {
  const repo = fixture();
  scenario.make(repo);
  const { ctx } = autoPack(repo.dir, { question: scenario.question, ...scenario.options });
  rows.push({
    scenario: scenario.name,
    output: ctx.meta.outputTokens,
    rawSelected: ctx.meta.rawSelectedTokens,
    allCandidates: ctx.meta.rawCandidateTokens,
    'vs selected': `${Math.round(ctx.meta.savedVsRawSelected * 100)}%`,
    'vs repo': `${Math.round(ctx.meta.savedVsCandidates * 100)}%`,
    format: ctx.meta.outputFormat,
  });
  repo.cleanup();
}

console.table(rows);
console.log('\nAll numbers are local estimates. Savings always name their baseline.');
