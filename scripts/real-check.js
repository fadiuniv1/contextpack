#!/usr/bin/env node
/**
 * Real-repo checks: token cost against the files a careful agent would open,
 * plus hard fact coverage. Every task names the facts that must survive.
 *
 * Run with `npm run realcheck`. Exits non-zero on any regression.
 */
import fs from 'node:fs';
import path from 'node:path';

import { autoPack } from '../src/auto.js';
import { estimateTokens } from '../src/tokens.js';
import { REAL_TASKS as tasks } from './tasks.js';

const rows = [];
let failed = 0;

for (const task of tasks) {
  if (!fs.existsSync(task.repo)) {
    rows.push({
      task: task.name, output: '-', oracle: '-', saving: '-', facts: 'SKIP',
      format: '-', files: '-', verdict: 'repo missing',
    });
    continue;
  }

  const { ctx, text } = autoPack(task.repo, { question: task.question, facts: task.facts });
  const oracleTokens = task.oracle.reduce(
    (sum, rel) => sum + estimateTokens(fs.readFileSync(path.join(task.repo, rel), 'utf8')),
    0,
  ) + estimateTokens(`## Question\n\n${task.question}`);
  const coverage = ctx.meta.factCoverage || { covered: 0, total: task.facts.length };
  const limit = oracleTokens * 1.05 + 40;
  const noUnknownFacts = (ctx.meta.unresolvedFacts || []).length === 0;
  const factsOk = coverage.covered === coverage.total && noUnknownFacts;
  const costOk = ctx.meta.outputTokens <= limit;
  const ok = factsOk && costOk && estimateTokens(text) === ctx.meta.outputTokens;
  if (!ok) failed += 1;

  rows.push({
    task: task.name,
    output: ctx.meta.outputTokens,
    oracle: oracleTokens,
    saving: `${Math.round((1 - ctx.meta.outputTokens / oracleTokens) * 100)}%`,
    facts: `${coverage.covered}/${coverage.total}`,
    format: ctx.meta.outputFormat,
    files: ctx.files.length,
    verdict: ok ? 'PASS' : `${!factsOk ? 'facts ' : ''}${!costOk ? 'cost ' : ''}`,
  });
}

console.table(rows);
console.log('\nOracle = the files a careful agent would read for the task. Facts must survive.');
console.log('All token counts are local estimates; savings always name the oracle baseline.');

if (failed > 0) {
  console.error(`\n${failed} real-check task(s) regressed.`);
  process.exitCode = 1;
}
