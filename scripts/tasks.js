import path from 'node:path';

/** Shared real-world task corpus for both the local and model-backed checks. */
const cp = process.cwd();
const ig = path.resolve(cp, '..', 'issuegap');
const tr = path.resolve(cp, '..', 'ToolReplay');

export const REAL_TASKS = [
  {
    id: 'cp-no-regression',
    repo: cp,
    name: 'contextpack: no-regression guard',
    question: 'How does auto mode prevent a pack from costing more tokens than reading the selected files directly?',
    oracle: ['src/auto.js', 'src/metrics.js', 'src/format.js'],
    facts: ['OVERHEAD_TOLERANCE', 'formatMinimal', 'formatBare', 'rawSelectedTokens', 'outputTokens', 'renderWithMetrics'],
  },
  {
    id: 'cp-clipboard-strict',
    repo: cp,
    name: 'contextpack: clipboard and strict redaction',
    question: 'What do --clipboard and --strict-redact do, and what exit code does strict redaction use?',
    oracle: ['src/cli.js', 'src/clipboard.js'],
    facts: ['--clipboard', '--strict-redact', 'return 3', 'copyToClipboard'],
  },
  {
    id: 'cp-history',
    repo: cp,
    name: 'contextpack: git history ranking',
    question: 'How does git history affect file ranking, and how is it disabled?',
    oracle: ['src/pack.js', 'src/cli.js'],
    facts: ['gitHistoryScores', 'historyScores', 'useHistory', 'no-history'],
  },
  {
    id: 'cp-known-symbol',
    repo: cp,
    name: 'contextpack: known symbol',
    question: 'Explain how autoPack chooses between markdown and minimal output.',
    oracle: ['src/auto.js'],
    facts: ['OVERHEAD_TOLERANCE', 'formatMinimal', 'formatBare', 'renderWithMetrics'],
  },
  {
    id: 'cp-unknown-scope',
    repo: cp,
    name: 'contextpack: unknown scope',
    question: 'How does contextpack rank files, outline oversized files, and redact secrets?',
    oracle: ['src/pack.js', 'src/auto.js', 'src/metrics.js'],
    facts: ['scoreFile', 'outline', 'redact', 'estimateTokens'],
  },
  {
    id: 'cp-docs-question',
    repo: cp,
    name: 'contextpack: documentation question',
    question: 'What do the docs say about clipboard and strict redaction?',
    oracle: ['README.md', 'skills/contextpack/SKILL.md'],
    facts: ['--clipboard', '--strict-redact', 'clipboard'],
  },
  {
    id: 'cp-redaction',
    repo: cp,
    name: 'contextpack: redaction internals',
    question: 'How does redaction handle private key blocks and high-confidence secrets?',
    oracle: ['src/redact.js'],
    facts: ['PRIVATE KEY', 'redactSecrets', 'findHighConfidenceSecrets'],
  },
  {
    id: 'ig-stable-ids',
    repo: ig,
    name: 'issuegap: stable IDs and diff',
    question: 'How are stable finding IDs generated, and how does diff use them?',
    oracle: ['src/issuegap/models.py', 'src/issuegap/reporter.py', 'src/issuegap/cli.py'],
    facts: ['hashlib.sha256', 'use_ids', 'diff_reports', '--fail-on'],
  },
  {
    id: 'ig-suppression',
    repo: ig,
    name: 'issuegap: suppression and uncertain matches',
    question: 'How are suppressed and uncertain issue matches represented and split?',
    oracle: ['src/issuegap/models.py', 'src/issuegap/matcher.py', 'src/issuegap/reporter.py', 'src/issuegap/scanner.py'],
    facts: ['Suppressed', 'UncertainMatch', 'suppressed', 'uncertain'],
  },
  {
    id: 'ig-fail-on',
    repo: ig,
    name: 'issuegap: fail-on severity',
    question: 'How does --fail-on choose the exit status, and what is the default?',
    oracle: ['src/issuegap/cli.py', 'src/issuegap/scanner.py', 'src/issuegap/models.py'],
    facts: ['--fail-on', 'SEVERITY_ORDER', 'args.fail_on', 'EXIT_FINDINGS'],
  },
  {
    id: 'ig-duplicate-dict-key',
    repo: ig,
    name: 'issuegap: duplicate dict key probe',
    question: 'How does the duplicate-dict-key probe detect repeated literal keys?',
    oracle: ['src/issuegap/probes/duplicate_dict_key.py'],
    facts: ['duplicate-dict-key', 'repeated literal', 'Severity.LOW', 'ast.literal_eval'],
  },
  {
    id: 'ig-shell-injection',
    repo: ig,
    name: 'issuegap: shell command injection probe',
    question: 'How does the shell command injection probe prove caller-controlled shell commands?',
    oracle: ['src/issuegap/probes/shell_command_injection.py'],
    facts: ['shell=True', 'SHELL_CALLS', 'MARKER', 'issuegap_probe; echo injected'],
  },
  {
    id: 'tr-hash-chain',
    repo: tr,
    name: 'ToolReplay: SHA-256 hash chain',
    question: 'How does ToolReplay seal records into a SHA-256 hash chain?',
    oracle: ['src/toolreplay/chain.py'],
    facts: ['hashlib.sha256', 'GENESIS', 'SEALED_FIELDS', 'Anchor'],
  },
];
