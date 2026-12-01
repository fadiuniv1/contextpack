import fs from 'node:fs';
import path from 'node:path';
import { autoPack } from './auto.js';
import { copyToClipboard } from './clipboard.js';
import { buildContext, DEFAULT_BUDGET, DEFAULT_MAX_LINES } from './pack.js';
import { languageOf } from './pack.js';

const VERSION = '0.5.0';

const PROFILES = { '8k': 8000, '32k': 32000, '128k': 128000, '200k': 200000 };

const HELP = `contextpack — pack a repository into a token-budgeted Markdown file for LLMs

Usage:
  contextpack [path] [options]

Options:
  -o, --out <file>       Write to a file instead of stdout
  -c, --clipboard        Copy the output to the system clipboard
  -b, --budget <n>       Token budget, 0 = unlimited (default: ${DEFAULT_BUDGET})
      --reserve <n>      Tokens left for your question and the answer (default: 12%, max 4000)
      --no-reserve       Use the whole budget for files (not recommended)
      --max-file-tokens <n>  Cap each file; 0 disables the cap (default: 25% of usable budget)
      --no-outline       Skip oversized files instead of showing a structural outline
      --ask <text>       Append a ready-to-paste question section
      --profile <name>   8k | 32k | 128k | 200k preset budget
      --task <text>      Boost files relevant to a task, e.g. "fix auth token refresh"
  -f, --focus <glob>     Prioritize matching files (repeatable)
  -i, --include <glob>   Only consider matching files (repeatable)
  -e, --exclude <glob>   Skip matching files (repeatable)
      --diff [ref]       Only pack changed files; compares to HEAD by default
      --format <fmt>     markdown | plain | json (default: markdown)
      --list             List candidate files with token costs instead of packing
      --max-lines <n>    Truncate files above n lines (default: ${DEFAULT_MAX_LINES})
      --no-gitignore     Do not apply .gitignore rules
      --no-history       Do not boost files with recent Git activity
      --no-redact        Do not redact secrets
      --strict-redact    Fail with exit code 3 if a likely secret is found
      --no-date          Omit the timestamp for reproducible output
      --auto             Pick the smallest useful pack for --ask/--task (default 4000 tokens)
  -v, --version          Print version
  -h, --help             Show this help

Examples:
  contextpack .
  contextpack ./src --budget 4000 --focus 'src/api/**'
  contextpack . --diff main --format json -o context.json
  contextpack . --list --include '*.py'
`;

class UsageError extends Error {}

function number(value, name, { min = 0 } = {}) {
  const parsed = Number(value);
  if (!Number.isFinite(parsed) || parsed < min) throw new UsageError(`Invalid ${name}: "${value}"`);
  return parsed;
}

export function parseArgs(argv) {
  const options = {
    path: '.',
    out: null,
    budget: DEFAULT_BUDGET,
    focus: [],
    include: [],
    exclude: [],
    diff: undefined,
    format: 'markdown',
    list: false,
    maxLines: DEFAULT_MAX_LINES,
    respectGitignore: true,
    history: true,
    redact: true,
    strictRedact: false,
    clipboard: false,
    date: true,
    profile: null,
    task: '',
    reserve: undefined,
    maxFileTokens: undefined,
    noOutline: false,
    ask: '',
    budgetExplicit: false,
    auto: false,
    explicit: new Set(),
    help: false,
    version: false,
  };

  const positional = [];
  const mark = (name) => options.explicit.add(name);

  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i];
    const eq = arg.indexOf('=');
    const flag = eq === -1 ? arg : arg.slice(0, eq);
    const inline = eq === -1 ? undefined : arg.slice(eq + 1);

    const take = () => {
      if (inline !== undefined) return inline;
      const next = argv[++i];
      if (next === undefined) throw new UsageError(`Missing value for ${flag}`);
      return next;
    };

    switch (flag) {
      case '-h':
      case '--help':
        options.help = true;
        break;
      case '-v':
      case '--version':
        options.version = true;
        break;
      case '-o':
      case '--out':
        options.out = take();
        break;
      case '-c':
      case '--clipboard':
        options.clipboard = true;
        break;
      case '-b':
      case '--budget':
        options.budget = number(take(), 'budget');
        options.budgetExplicit = true;
        mark('budget');
        break;
      case '--reserve':
        options.reserve = number(take(), 'reserve');
        mark('reserve');
        break;
      case '--no-reserve':
        options.reserve = 0;
        mark('reserve');
        break;
      case '--max-file-tokens':
        options.maxFileTokens = number(take(), 'max-file-tokens');
        mark('maxFileTokens');
        break;
      case '--no-outline':
        options.noOutline = true;
        mark('noOutline');
        break;
      case '--ask':
        options.ask = take();
        mark('ask');
        break;
      case '--profile': {
        const name = take().toLowerCase();
        if (!PROFILES[name]) throw new UsageError(`Unknown profile "${name}". Use 8k, 32k, 128k or 200k.`);
        options.profile = name;
        break;
      }
      case '--task':
        options.task = take();
        mark('task');
        break;
      case '--no-date':
        options.date = false;
        mark('date');
        break;
      case '-f':
      case '--focus':
        options.focus.push(take());
        mark('focus');
        break;
      case '-i':
      case '--include':
        options.include.push(take());
        mark('include');
        break;
      case '-e':
      case '--exclude':
        options.exclude.push(take());
        mark('exclude');
        break;
      case '--diff': {
        if (inline !== undefined && inline !== '') {
          options.diff = inline;
        } else {
          const next = argv[i + 1];
          if (next && !next.startsWith('-')) {
            options.diff = next;
            i += 1;
          } else {
            options.diff = 'HEAD';
          }
        }
        mark('diff');
        break;
      }
      case '--format':
        options.format = take().toLowerCase();
        if (!['markdown', 'plain', 'json'].includes(options.format)) {
          throw new UsageError(`Unknown format "${options.format}". Use markdown, plain or json.`);
        }
        break;
      case '--list':
        options.list = true;
        break;
      case '--max-lines':
        options.maxLines = number(take(), 'max-lines', { min: 1 });
        mark('maxLines');
        break;
      case '--no-gitignore':
        options.respectGitignore = false;
        mark('respectGitignore');
        break;
      case '--no-history':
        options.history = false;
        mark('useHistory');
        break;
      case '--no-redact':
        options.redact = false;
        mark('redact');
        break;
      case '--strict-redact':
        options.strictRedact = true;
        break;
      case '--auto':
        options.auto = true;
        break;
      case '--':
        positional.push(...argv.slice(i + 1));
        i = argv.length;
        break;
      default:
        if (arg.startsWith('-')) throw new UsageError(`Unknown option: ${arg}`);
        positional.push(arg);
    }
  }

  if (positional.length > 1) throw new UsageError(`Expected at most one path, got: ${positional.join(', ')}`);
  if (positional.length === 1) options.path = positional[0];
  if (options.profile && !options.budgetExplicit) options.budget = PROFILES[options.profile];
  if (options.clipboard && options.out) {
    throw new UsageError('--clipboard cannot be combined with --out');
  }
  if (options.strictRedact && !options.redact) {
    throw new UsageError('--strict-redact cannot be combined with --no-redact');
  }
  return options;
}

function fenceFor(content) {
  const runs = content.match(/`+/g) || [];
  const longest = runs.reduce((max, run) => Math.max(max, run.length), 0);
  return '`'.repeat(Math.max(3, longest + 1));
}

function formatCount(n) {
  return Number(n).toLocaleString('en-US');
}

export function formatMarkdown(ctx) {
  const { meta, files } = ctx;
  const lines = [
    `# Context: ${meta.root}`,
    '',
    ...(meta.generated ? [`- Generated: ${meta.generated}`] : []),
    `- Mode: ${meta.mode}`,
    `- Estimated tokens: ${formatCount(meta.usedTokens)} / ${meta.budget === 0 ? 'unlimited' : formatCount(meta.budget)}`,
    ...(meta.reserved
      ? [`- Reserved: ~${formatCount(meta.reserved)} tokens for your question and the answer${meta.askTokens ? ` (includes ~${formatCount(meta.askTokens)} for your question)` : ''}`]
      : []),
    `- Files: ${meta.included} of ${meta.candidates}${meta.outlined ? ` (${meta.outlined} as outlines)` : ''}${meta.omitted ? ` (${meta.omitted} omitted: ${Object.entries(meta.omittedByReason || {}).map(([reason, count]) => `${count} ${reason}`).join(', ')})` : ''}`,
    '',
    '> Token counts are local estimates. No code was uploaded. Review the output before sharing it.',
    '',
    ...(meta.structure ? ['## Structure', '', '```', meta.structure, '```', ''] : []),
    '## Contents',
    '',
  ];

  for (const file of files) {
    lines.push(`- \`${file.rel}\` — ~${formatCount(file.tokens)} tokens${file.outlined ? ' (outline)' : ''}`);
  }

  for (const file of files) {
    const fence = fenceFor(file.content);
    const lang = languageOf(file.rel);
    lines.push('', '---', '', `## \`${file.rel}\``, '');
    lines.push(`${fence}${lang}`, file.content.replace(/\s+$/, ''), fence);
  }

  if (meta.ask) {
    lines.push('', '---', '', '## Question', '', String(meta.ask));
  }

  return `${lines.join('\n')}\n`;
}

export function formatPlain(ctx) {
  const parts = ctx.files.map((file) => `===== ${file.rel} (~${file.tokens} tokens)${file.outlined ? ' [outline]' : ''} =====\n${file.content.replace(/\s+$/, '')}`);
  if (ctx.meta.ask) parts.push(`===== Question =====\n${ctx.meta.ask}`);
  return `${parts.join('\n\n')}\n`;
}

export function formatJson(ctx) {
  return `${JSON.stringify({
    meta: ctx.meta,
    files: ctx.files.map((file) => ({
      path: file.rel,
      tokens: file.tokens,
      lines: file.lines,
      content: file.content,
      outlined: Boolean(file.outlined),
      originalTokens: file.originalTokens ?? file.tokens,
    })),
    omitted: ctx.skipped.map((file) => ({ path: file.rel, tokens: file.tokens, reason: file.reason })),
    secrets: ctx.secrets.map((item) => ({ path: item.path, line: item.line, rule: item.rule })),
  }, null, 2)}\n`;
}

export function formatList(ctx) {
  const all = [...ctx.files, ...ctx.skipped].sort((a, b) => a.rel.localeCompare(b.rel, 'en'));
  const width = Math.min(60, Math.max(4, ...all.map((file) => file.rel.length)));
  const lines = [
    `${'FILE'.padEnd(width)}  ${'TOKENS'.padStart(7)}  ${'LINES'.padStart(6)}  INCLUDED`,
    '-'.repeat(width + 30),
  ];
  for (const file of all) {
    const included = file.outlined ? 'outline' : ctx.files.includes(file) ? 'yes' : 'no ';
    lines.push(
      `${file.rel.padEnd(width)}  ${formatCount(file.tokens).padStart(7)}  ${String(file.lines).padStart(6)}  ${included}`,
    );
  }
  lines.push('', `Total: ${formatCount(ctx.meta.usedTokens)} tokens in ${ctx.meta.included} files`);
  return `${lines.join('\n')}\n`;
}

function buildFromOptions(options) {
  if (!options.auto) {
    return buildContext(options.path, {
      budget: options.budget,
      focus: options.focus,
      include: options.include,
      exclude: options.exclude,
      diff: options.diff,
      maxLines: options.maxLines,
      respectGitignore: options.respectGitignore,
      useHistory: options.history,
      redact: options.redact,
      date: options.date,
      task: options.task,
      reserve: options.reserve,
      maxFileTokens: options.maxFileTokens,
      noOutline: options.noOutline,
      ask: options.ask,
    });
  }

  const explicit = options.explicit || new Set();
  const autoOptions = { question: options.ask || options.task };
  if (explicit.has('budget')) {
    autoOptions.budget = options.budget;
    autoOptions.maxTokens = options.budget;
  }
  if (explicit.has('reserve')) autoOptions.reserve = options.reserve;
  if (explicit.has('maxFileTokens')) autoOptions.maxFileTokens = options.maxFileTokens;
  if (explicit.has('maxLines')) autoOptions.maxLines = options.maxLines;
  if (explicit.has('noOutline')) autoOptions.noOutline = options.noOutline;
  if (explicit.has('redact')) autoOptions.redact = options.redact;
  if (explicit.has('useHistory')) autoOptions.useHistory = options.history;
  if (explicit.has('date')) autoOptions.date = options.date;
  if (explicit.has('respectGitignore')) autoOptions.respectGitignore = options.respectGitignore;
  if (explicit.has('focus')) autoOptions.focus = options.focus;
  if (explicit.has('include')) autoOptions.include = options.include;
  if (explicit.has('exclude')) autoOptions.exclude = options.exclude;
  if (explicit.has('diff')) autoOptions.diff = options.diff;
  if (explicit.has('ask')) autoOptions.ask = options.ask;
  if (explicit.has('task')) autoOptions.task = options.task;
  return autoPack(options.path, autoOptions).ctx;
}

export function main(argv) {
  let options;
  try {
    options = parseArgs(argv);
  } catch (error) {
    process.stderr.write(`contextpack: ${error.message}\n\n${HELP}`);
    return 2;
  }

  if (options.help) {
    process.stdout.write(HELP);
    return 0;
  }
  if (options.version) {
    process.stdout.write(`${VERSION}\n`);
    return 0;
  }

  try {
    const ctx = buildFromOptions(options);

    if (options.strictRedact && ctx.secrets.length > 0) {
      const lines = ctx.secrets.slice(0, 20).map((item) => `  ${item.path}:${item.line} (${item.rule})`);
      if (ctx.secrets.length > 20) lines.push(`  … and ${ctx.secrets.length - 20} more`);
      process.stderr.write(
        `contextpack: found ${ctx.secrets.length} likely secret(s) in output files:\n${lines.join('\n')}\n`,
      );
      return 3;
    }

    const output = options.list
      ? formatList(ctx)
      : options.format === 'json'
        ? formatJson(ctx)
        : options.format === 'plain'
          ? formatPlain(ctx)
          : formatMarkdown(ctx);

    const reserveNote = ctx.meta.reserved ? `, ${formatCount(ctx.meta.reserved)} reserved` : '';
    const outlineNote = ctx.meta.outlined ? `, ${ctx.meta.outlined} outlines` : '';
    const summary = `${ctx.meta.included} files, ~${formatCount(ctx.meta.usedTokens)} tokens${reserveNote}${outlineNote}`;

    if (options.out) {
      fs.writeFileSync(path.resolve(options.out), output, 'utf8');
      process.stdout.write(`Wrote ${options.out} — ${summary}\n`);
    } else if (options.clipboard) {
      copyToClipboard(output);
      process.stdout.write(`Copied to clipboard — ${summary}\n`);
    } else {
      process.stdout.write(output);
    }
    return 0;
  } catch (error) {
    process.stderr.write(`contextpack: ${error.message}\n`);
    return 1;
  }
}
