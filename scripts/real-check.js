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

const cp = process.cwd();
const ig = path.resolve(cp, '..', 'issuegap');

const tasks = [
  {
    repo: cp,
    name: 'contextpack: no-regression guard',
    question: 'How does auto mode prevent a pack from costing more tokens than reading the selected files directly?',
    oracle: ['src/auto.js', 'src/metrics.js', 'src/format.js'],
    facts: ['OVERHEAD_TOLERANCE', 'formatMinimal', 'formatBare', 'rawSelectedTokens', 'outputTokens', 'renderWithMetrics'],
  },
  {
    repo: cp,
    name: 'contextpack: clipboard and strict redaction',
    question: 'What do --clipboard and --strict-redact do, and what exit code does strict redaction use?',
    oracle: ['src/cli.js', 'src/clipboard.js'],
    facts: ['--clipboard', '--strict-redact', 'return 3', 'copyToClipboard'],
  },
  {
    repo: cp,
    name: 'contextpack: git history ranking',
    question: 'How does git history affect file ranking, and how is it disabled?',
    oracle: ['src/pack.js', 'src/cli.js'],
    facts: ['gitHistoryScores', 'historyScores', 'useHistory', 'no-history'],
  },
  {
    repo: cp,
    name: 'contextpack: known symbol',
    question: 'Explain how autoPack chooses between markdown and minimal output.',
    oracle: ['src/auto.js'],
    facts: ['OVERHEAD_TOLERANCE', 'formatMinimal', 'formatBare', 'renderWithMetrics'],
  },
  {
    repo: cp,
    name: 'contextpack: unknown scope',
    question: 'How does contextpack rank files, outline oversized files, and redact secrets?',
    oracle: ['src/pack.js', 'src/auto.js', 'src/metrics.js'],
    facts: ['scoreFile', 'outline', 'redact', 'estimateTokens'],
  },
  {
    repo: ig,
    name: 'issuegap: stable IDs and diff',
    question: 'How are stable finding IDs generated, and how does diff use them?',
    oracle: ['src/issuegap/models.py', 'src/issuegap/reporter.py', 'src/issuegap/cli.py'],
    facts: ['hashlib.sha256', 'use_ids', 'diff_reports', '--fail-on'],
  },
  {
    repo: ig,
    name: 'issuegap: suppression and uncertain matches',
    question: 'How are suppressed and uncertain issue matches represented and split?',
    oracle: ['src/issuegap/models.py', 'src/issuegap/matcher.py', 'src/issuegap/reporter.py', 'src/issuegap/scanner.py'],
    facts: ['Suppressed', 'UncertainMatch', 'suppressed', 'uncertain'],
  },
  {
    repo: ig,
    name: 'issuegap: fail-on severity',
    question: 'How does --fail-on choose the exit status, and what is the default?',
    oracle: ['src/issuegap/cli.py', 'src/issuegap/scanner.py', 'src/issuegap/models.py'],
    facts: ['--fail-on', 'SEVERITY_ORDER', 'args.fail_on', 'EXIT_FINDINGS'],
  },
];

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
