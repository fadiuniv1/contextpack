import fs from 'node:fs';
import path from 'node:path';
import { applyFacts, autoPack } from './auto.js';
import { copyToClipboard } from './clipboard.js';
import {
  formatCount, formatJson, formatList, formatMarkdown, formatPlain,
} from './format.js';
import { renderWithMetrics } from './metrics.js';
import { buildContext, DEFAULT_BUDGET, DEFAULT_MAX_FILES, DEFAULT_MAX_LINES } from './pack.js';
import { searchContext } from './search.js';
import { VERSION } from './version.js';

const PROFILES = { '8k': 8000, '32k': 32000, '128k': 128000, '200k': 200000 };

const HELP = `contextpack — pack a repository into a token-budgeted Markdown file for LLMs

Usage:
  contextpack [path] [options]

Options:
  -o, --out <file>       Write to a file instead of stdout
  -c, --copy             Copy the output to the system clipboard (alias: --clipboard)
  -b, --budget <n>       Token budget, 0 = unlimited (default: ${DEFAULT_BUDGET})
      --reserve <n>      Tokens left for your question and the answer (default: 12%, max 4000)
      --no-reserve       Use the whole budget for files (not recommended)
      --max-file-tokens <n>  Cap each file; 0 disables the cap (default: 25% of usable budget)
      --no-outline       Skip oversized files instead of showing a structural outline
      --ask <text>       Append a ready-to-paste question section
      --fact <text>      Exact fact that must survive packing (repeatable)
      --profile <name>   8k | 32k | 128k | 200k preset budget
      --task <text>      Boost files relevant to a task, e.g. "fix auth token refresh"
  -f, --focus <glob>     Prioritize matching files (repeatable)
  -i, --include <glob>   Only consider matching files (repeatable)
  -e, --exclude <glob>   Skip matching files (repeatable)
      --diff [ref]       Only pack changed files; compares to HEAD by default
      --format <fmt>     markdown | plain | json (default: markdown)
      --list             List candidate files with token costs instead of packing
      --search <text>    Rank files/snippets for a query (no packing). Use before packing when scope is unclear
      --search-limit <n> Number of search results (default: 10)
      --semantic         Opt-in semantic re-ranking for --search using an embedding provider
      --max-lines <n>    Truncate files above n lines (default: ${DEFAULT_MAX_LINES})
      --max-files <n>    Cap how many candidate files are packed (default: ${DEFAULT_MAX_FILES})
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
    search: '',
    searchLimit: 10,
    semantic: false,
    maxLines: DEFAULT_MAX_LINES,
    maxFiles: DEFAULT_MAX_FILES,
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
    facts: [],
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
      case '--copy':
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
      case '--fact':
      case '--facts':
        options.facts.push(take());
        mark('facts');
        break;
      case '--profile': {
        const name = take().toLowerCase();
        if (!PROFILES[name]) throw new UsageError(`Unknown profile "${name}". Use 8k, 32k, 128k or 200k.`);
        options.profile = name;
        mark('budget');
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
        mark('format');
        break;
      case '--list':
        options.list = true;
        break;
      case '--search':
        options.search = take();
        break;
      case '--search-limit':
        options.searchLimit = number(take(), 'search-limit', { min: 1 });
        break;
      case '--semantic':
        options.semantic = true;
        break;
      case '--max-lines':
        options.maxLines = number(take(), 'max-lines', { min: 1 });
        mark('maxLines');
        break;
      case '--max-files':
        options.maxFiles = number(take(), 'max-files', { min: 1 });
        mark('maxFiles');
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

export { formatJson, formatList, formatMarkdown, formatPlain } from './format.js';
export { formatCount } from './format.js';

function formatSearch(result) {
  const lines = [];
  lines.push(`# Search: ${result.query}`);
  lines.push('');
  lines.push(`- Root: ${result.root}`);
  lines.push(`- Candidates scanned: ${result.totalCandidates}`);
  lines.push(`- Results: ${result.results.length}`);
  lines.push('');
  if (result.results.length === 0) {
    lines.push('No matching files found. Try broader terms, or run with --max-files 0 / different --include.');
    return lines.join('\n') + '\n';
  }
  for (const r of result.results) {
    lines.push(`## ${r.path}`);
    lines.push(`- score: ${r.score} | ~${r.tokens} tokens | ${r.lines} lines | ${r.kind} | match lines ${r.startLine}-${r.endLine}`);
    if (r.snippet) {
      lines.push('');
      lines.push('```');
      lines.push(r.snippet);
      lines.push('```');
    }
    lines.push('');
  }
  return lines.join('\n');
}

function renderContext(ctx, options) {
  if (options.list) return formatList(ctx);
  if (options.format === 'json') return formatJson(ctx);
  if (options.format === 'plain') return formatPlain(ctx);
  return formatMarkdown(ctx);
}

function packFromOptions(options) {
  const explicit = options.explicit || new Set();

  if (!options.auto) {
    const ctx = buildContext(options.path, {
      budget: options.budget,
      focus: options.focus,
      include: options.include,
      exclude: options.exclude,
      diff: options.diff,
      maxLines: options.maxLines,
      maxFiles: options.maxFiles,
      respectGitignore: options.respectGitignore,
      useHistory: options.history,
      redact: options.redact,
      date: options.date,
      task: options.task,
      reserve: options.reserve,
      maxFileTokens: options.maxFileTokens,
      noOutline: options.noOutline,
      ask: options.ask,
      facts: options.facts,
    });
    const text = renderWithMetrics(ctx, () => renderContext(ctx, options));
    const output = !options.list && options.facts.length > 0
      ? applyFacts(options.path, ctx, options, options.facts, text, options.format)
      : text;
    return { ctx, text: output };
  }

  const autoOptions = { question: options.ask || options.task };
  if (explicit.has('budget')) {
    autoOptions.budget = options.budget;
    autoOptions.maxTokens = options.budget;
  }
  if (explicit.has('reserve')) autoOptions.reserve = options.reserve;
  if (explicit.has('maxFileTokens')) autoOptions.maxFileTokens = options.maxFileTokens;
  if (explicit.has('maxFiles')) autoOptions.maxFiles = options.maxFiles;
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
  if (explicit.has('facts')) autoOptions.facts = options.facts;
  if (explicit.has('format')) autoOptions.format = options.format;

  const packed = autoPack(options.path, autoOptions);
  return {
    ctx: packed.ctx,
    text: options.list ? formatList(packed.ctx) : packed.text,
  };
}

export async function mainAsync(argv) {
  if (!argv.includes('--semantic')) return main(argv);

  let options;
  try {
    options = parseArgs(argv);
  } catch (error) {
    process.stderr.write(`contextpack: ${error.message}\n\n${HELP}`);
    return 2;
  }
  if (options.help) { process.stdout.write(HELP); return 0; }
  if (options.version) { process.stdout.write(`${VERSION}\n`); return 0; }

  try {
    if (!options.search) throw new UsageError('--semantic requires --search <text>.');
    const { searchContextSemantic } = await import('./semantic-search.js');
    const result = await searchContextSemantic(options.path, {
      query: options.search,
      limit: options.searchLimit,
      include: options.include,
      exclude: options.exclude,
      focus: options.focus,
      useGitignore: options.respectGitignore,
      useHistory: options.history,
      maxFiles: options.maxFiles,
      redact: options.redact,
    });
    const out = options.format === 'json' ? JSON.stringify(result, null, 2) : formatSearch(result);
    if (options.out) fs.writeFileSync(options.out, out + (options.format === 'json' ? '\n' : ''), 'utf8');
    else if (options.clipboard) { copyToClipboard(out); process.stdout.write(`Copied to clipboard — ${result.results.length} search results\n`); }
    else process.stdout.write(out + (out.endsWith('\n') ? '' : '\n'));
    return 0;
  } catch (error) {
    process.stderr.write(`contextpack: ${error.message}\n`);
    return 1;
  }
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
    if (options.search && options.semantic) {
      process.stderr.write('contextpack: --semantic requires async CLI entry (mainAsync); the CLI binary supports it.\n');
      return 2;
    }
    if (options.search) {
      const result = searchContext(options.path, {
        query: options.search,
        limit: options.searchLimit,
        include: options.include,
        exclude: options.exclude,
        focus: options.focus,
        useGitignore: options.respectGitignore,
        useHistory: options.history,
        maxFiles: options.maxFiles,
        redact: options.redact,
      });
      const out = options.format === 'json'
        ? JSON.stringify(result, null, 2)
        : formatSearch(result);
      if (options.out) fs.writeFileSync(options.out, out + (options.format === 'json' ? '\n' : ''), 'utf8');
      else if (options.clipboard) { copyToClipboard(out); process.stdout.write(`Copied to clipboard — ${result.results.length} search results\n`); }
      else process.stdout.write(out + (out.endsWith('\n') ? '' : '\n'));
      return 0;
    }

    const { ctx, text } = packFromOptions(options);

    if (options.strictRedact && ctx.secrets.length > 0) {
      const lines = ctx.secrets.slice(0, 20).map((item) => `  ${item.path}:${item.line} (${item.rule})`);
      if (ctx.secrets.length > 20) lines.push(`  … and ${ctx.secrets.length - 20} more`);
      process.stderr.write(
        `contextpack: found ${ctx.secrets.length} likely secret(s) in output files:\n${lines.join('\n')}\n`,
      );
      return 3;
    }

    const output = text;

    const reserveNote = ctx.meta.reserved ? `, ${formatCount(ctx.meta.reserved)} reserved` : '';
    const outlineNote = ctx.meta.outlined ? `, ${ctx.meta.outlined} outlines` : '';
    const savings = ctx.meta.netLargerThanRaw
      ? `, +${formatCount(ctx.meta.outputTokens - ctx.meta.rawSelectedTokens)} vs raw`
      : `, -${formatCount(ctx.meta.rawSelectedTokens - ctx.meta.outputTokens)} vs raw`;
    const summary = `${ctx.meta.included} files, ~${formatCount(ctx.meta.outputTokens)} tokens${savings}${reserveNote}${outlineNote}`;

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
