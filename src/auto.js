import { factCoverage, factLines, questionTerms } from './coverage.js';
import {
  formatBare, formatFactBlock, formatJson, formatMarkdown, formatMinimal, formatPlain,
} from './format.js';
import { addOutputMetrics, renderWithMetrics } from './metrics.js';
import { buildContext } from './pack.js';
import {
  classifyFile, matchKnownPaths, matchSymbolPaths, pathsFromQuestion, symbolsFromQuestion,
} from './scope.js';
import { estimateTokens } from './tokens.js';

// Auto mode deliberately aims smaller than the default CLI budget: the point
// is to hand a model the smallest pack that still contains the files that
// matter for its question.
export const DEFAULT_AUTO_MAX_TOKENS = 4000;
export const DEFAULT_AUTO_TARGET_FILES = 4;

const ANSWER_RESERVE_RATIO = 0.1;
const NARROW_ANSWER_RESERVE_RATIO = 0.06;
const OUTLINE_SLACK_RATIO = 0.18;
// The old 15% cap turned every top-ranked implementation file into an outline,
// even when it was the only file the question was about.
const CODE_FILE_CAP_RATIO = 0.45;
const FULL_MAX_LINES = 2000;

const OVERRIDABLE = [
  'budget', 'reserve', 'task', 'ask', 'maxFileTokens', 'maxLines', 'maxFiles', 'noOutline',
  'redact', 'useHistory', 'date', 'focus', 'include', 'exclude', 'diff',
  'respectGitignore',
];

function questionOf(options) {
  if (options.question !== undefined) return String(options.question || '');
  if (options.task !== undefined) return String(options.task || '');
  return '';
}

function factsOf(options) {
  const raw = options.facts ?? options.requiredFacts ?? [];
  return [...new Set((Array.isArray(raw) ? raw : [raw]).filter(Boolean).map(String))];
}

/**
 * Smallest set of files that covers every requested fact. Pulling in every
 * file that mentions any fact can blow the budget with files the answer never
 * needed. Source files win ties; smaller files win next.
 */
function minimalFactPaths(items, facts, symbolHints = []) {
  if (facts.length === 0) return [];
  // Facts are exact strings. Case-insensitive matching made `marker` satisfy
  // `MARKER`, which pulled unrelated base classes into narrow packs.
  const matches = (item, fact) => item.content.includes(String(fact));
  const definitions = new Map();
  for (const fact of facts) {
    definitions.set(fact, new Set(matchSymbolPaths(items, symbolsFromQuestion(fact))));
  }
  const hintDefinitions = new Set();
  for (const hint of symbolHints) {
    for (const rel of matchSymbolPaths(items, [...symbolsFromQuestion(hint), String(hint)])) {
      hintDefinitions.add(rel);
    }
  }
  const remaining = new Set(facts);
  const chosen = [];

  // A symbol asked for by name should come from the file that defines it, not
  // merely from an importer that mentions it in passing.
  for (const [fact, defined] of definitions) {
    for (const rel of defined) {
      const item = items.find((candidate) => candidate.rel === rel);
      if (!item || !matches(item, fact)) continue;
      if (!chosen.some((picked) => picked.rel === rel)) chosen.push(item);
    }
  }
  // A generic question term can resolve to an unrelated definition file. Only
  // keep those files when they also carry an exact requested fact.
  for (const rel of hintDefinitions) {
    const item = items.find((candidate) => candidate.rel === rel);
    if (!item || chosen.some((picked) => picked.rel === rel)) continue;
    if (facts.some((fact) => matches(item, fact))) chosen.push(item);
  }
  for (const fact of remaining) {
    for (const item of chosen) {
      if (matches(item, fact)) remaining.delete(fact);
    }
  }

  while (remaining.size > 0) {
    let best = null;
    let bestScore = -1;
    for (const item of items) {
      const hits = [...remaining].reduce((sum, fact) => sum + (matches(item, fact) ? 1 : 0), 0);
      if (hits === 0) continue;
      const defined = [...remaining].reduce(
        (sum, fact) => sum + (definitions.get(fact)?.has(item.rel) ? 1 : 0), 0,
      );
      const score = hits * 100 + defined * 50 + (hintDefinitions.has(item.rel) ? 30 : 0)
        + (classifyFile(item.rel) === 'source' ? 10 : 0)
        - Math.min(10, item.tokens / 400);
      if (score > bestScore) {
        best = item;
        bestScore = score;
      }
    }
    if (best === null) break;
    chosen.push(best);
    for (const fact of remaining) {
      if (matches(best, fact)) remaining.delete(fact);
    }
  }

  return chosen
    .map((item) => item.rel)
    .sort((a, b) => a.localeCompare(b, 'en'));
}

/**
 * Work out a compact set of buildContext options for a question.
 *
 * There are two modes:
 * - narrow scope: the caller gave --include, --diff/--changedOnly, named real
 *   file paths in the question, or exact facts that must survive. Those files
 *   are the answer, so keep them whole and use the cheapest format.
 * - unknown scope: rank first, then keep the top source files whole and
 *   outline the rest.
 */
export function planAuto(root, options = {}) {
  const question = questionOf(options);
  const facts = factsOf(options);
  const maxTokens = options.maxTokens === undefined
    ? DEFAULT_AUTO_MAX_TOKENS
    : Number(options.maxTokens) || DEFAULT_AUTO_MAX_TOKENS;
  const targetFiles = Number(options.targetFiles) || DEFAULT_AUTO_TARGET_FILES;
  const ceiling = Math.max(1, maxTokens);
  const askTokens = estimateTokens(question ? `## Question\n\n${question}` : '');
  const diff = options.diff !== undefined ? options.diff : options.changedOnly ? 'HEAD' : undefined;
  const useHistory = options.noHistory ? false : options.useHistory;
  const redact = options.noRedact ? false : options.redact;
  let include = Array.isArray(options.include) ? [...options.include] : [];

  const surveyOptions = {
    budget: 0,
    task: question,
    facts,
    useHistory: useHistory !== false,
    redact: redact !== false,
    date: false,
    focus: options.focus || [],
    include,
    exclude: options.exclude || [],
    diff,
  };

  let survey = buildContext(root, surveyOptions);
  const questionPaths = pathsFromQuestion(question);
  const symbolPaths = matchSymbolPaths(survey.files, symbolsFromQuestion(question));
  const pinnedRels = [...new Set([
    ...matchKnownPaths(survey.files.map((file) => file.rel), questionPaths),
    ...symbolPaths,
  ])].sort((a, b) => a.localeCompare(b, 'en'));

  if (pinnedRels.length > 0 && include.length === 0) {
    include = pinnedRels;
    survey = buildContext(root, { ...surveyOptions, include });
  } else if (facts.length > 0 && include.length === 0) {
    const factPaths = minimalFactPaths(survey.files, facts, questionTerms(question));
    if (factPaths.length > 0) {
      include = factPaths;
      survey = buildContext(root, { ...surveyOptions, include });
    }
  }

  const narrowScope = include.length > 0 || diff !== undefined || facts.length > 0;
  const surveyTokens = survey.files.reduce((sum, item) => sum + item.tokens, 0);
  const narrowReserve = Math.round(ceiling * NARROW_ANSWER_RESERVE_RATIO);
  const fitsWhole = narrowScope
    && surveyTokens > 0
    && surveyTokens + askTokens <= ceiling;

  // Known files beat answer headroom: shrink the reserve rather than outlining
  // a file that would otherwise fit the ceiling exactly.
  const reserve = fitsWhole
    ? Math.max(0, Math.min(narrowReserve, ceiling - surveyTokens - askTokens))
    : Math.min(ceiling, Math.round(ceiling * ANSWER_RESERVE_RATIO));
  const usable = Math.max(0, ceiling - reserve - askTokens);
  const fileCap = fitsWhole
    ? 0
    : Math.max(1, Math.floor(usable * CODE_FILE_CAP_RATIO));

  let budget;
  let maxLines;
  let noOutline;
  if (fitsWhole) {
    // No cap, no outline, no truncation: the narrow set is the answer.
    budget = Math.min(ceiling, surveyTokens + askTokens + reserve + 64);
    maxLines = FULL_MAX_LINES;
    noOutline = true;
  } else {
    let core = 0;
    let kept = 0;
    for (const item of survey.files) {
      if (kept >= targetFiles) break;
      const cost = item.tokens <= fileCap ? item.tokens : fileCap;
      if (core + cost > usable) break;
      core += cost;
      kept += 1;
    }
    if (core === 0 && survey.files.length > 0) core = Math.min(fileCap, Math.max(1, usable));
    const slack = Math.round(core * OUTLINE_SLACK_RATIO);
    budget = Math.min(ceiling, reserve + askTokens + core + slack);
    maxLines = 400;
    noOutline = false;
  }

  const plan = {
    budget,
    reserve,
    task: question,
    ask: question,
    facts,
    maxFileTokens: fileCap,
    maxLines,
    noOutline,
    redact: true,
    useHistory: true,
    respectGitignore: true,
    date: false,
    focus: options.focus || [],
    include,
    exclude: options.exclude || [],
    diff,
    knownScope: fitsWhole,
    preferMinimal: fitsWhole && survey.files.length > 1,
    pinnedRels,
  };

  if (useHistory !== undefined) plan.useHistory = useHistory;
  if (redact !== undefined) plan.redact = redact;

  for (const key of OVERRIDABLE) {
    if (options[key] !== undefined) plan[key] = options[key];
  }
  return plan;
}

const FORMATTERS = {
  markdown: formatMarkdown,
  plain: formatPlain,
  json: formatJson,
  minimal: formatMinimal,
  bare: formatBare,
};

const OVERHEAD_TOLERANCE = 1.02;
const OUTPUT_CEILING_TOLERANCE = 1.1;

/** Path labels are unavoidable when more than one file is shown. */
function labelAllowance(ctx, format) {
  if (format === 'bare' || ctx.files.length <= 1) return 0;
  return ctx.files.reduce(
    (sum, file) => sum + estimateTokens(`===== ${file.rel} =====\n\n`),
    0,
  );
}

function render(ctx, format) {
  return renderWithMetrics(ctx, FORMATTERS[format] || formatMarkdown);
}

function chooseFormat(ctx, plan, options) {
  if (options.format && FORMATTERS[options.format]) return options.format;
  if (plan.knownScope) return ctx.files.length <= 1 ? 'bare' : 'minimal';
  return 'markdown';
}

/**
 * First drop heavy wrapper when the document is larger than the files it
 * represents. The label allowance is applied only after the downgrade so it
 * cannot hide wrapper overhead in the original markdown format.
 */
function guardOverhead(ctx, text, format) {
  const rawBaseline = ctx.meta.rawSelectedTokens + (ctx.meta.askTokens || 0);
  if (ctx.meta.outputTokens <= rawBaseline * OVERHEAD_TOLERANCE) {
    return { text, format, warning: null };
  }

  let downgradedFormat = format;
  let downgradedText = text;
  if (format !== 'bare' && ctx.files.length === 1) {
    downgradedFormat = 'bare';
    downgradedText = formatBare(ctx);
  } else if (format === 'markdown') {
    downgradedFormat = 'minimal';
    downgradedText = formatMinimal(ctx);
  } else {
    return { text, format, warning: 'Output is larger than reading the selected files directly.' };
  }

  ctx.meta.warning = null;
  addOutputMetrics(ctx, downgradedText);
  const allowance = labelAllowance(ctx, downgradedFormat);
  const stillLarge = ctx.meta.outputTokens > rawBaseline * OVERHEAD_TOLERANCE + allowance;
  const note = stillLarge
    ? 'Used a minimal output format, but it is still larger than reading the selected files directly. Narrow the pack.'
    : 'Used a minimal output format to avoid token overhead.';
  return { text: downgradedText, format: downgradedFormat, warning: note };
}

/** Recover exact answer-bearing lines when an outline or skip dropped them. */
function recoverFacts(root, ctx, plan, facts) {
  const coverage = factCoverage(ctx.meta.factText || '', facts);
  const missing = coverage.missing;
  if (missing.length === 0) return { keyFacts: [], unresolved: [] };

  let candidates;
  try {
    candidates = buildContext(root, {
      budget: 0,
      task: '',
      ask: '',
      facts: missing,
      include: plan.include,
      exclude: plan.exclude,
      focus: plan.focus,
      diff: plan.diff,
      useHistory: false,
      redact: plan.redact !== false,
      respectGitignore: plan.respectGitignore !== false,
      maxLines: FULL_MAX_LINES,
      noOutline: true,
    });
  } catch {
    return { keyFacts: [], unresolved: missing };
  }

  const keyFacts = [];
  for (const file of candidates.files) {
    for (const item of factLines(file.content, missing, 4)) {
      keyFacts.push({ path: file.rel, line: item.number, text: item.line });
    }
  }
  const recovered = new Set(keyFacts.map((item) => item.text));
  const unresolved = missing.filter((fact) => ![...recovered].some((line) => line.includes(fact)));
  return { keyFacts, unresolved };
}

/**
 * Recover requested facts that are missing from the rendered pack and append
 * the labelled `Key facts` block. Shared by auto and explicit packs.
 */
export function applyFacts(root, ctx, plan, facts, text, format) {
  ctx.meta.factText = text;
  const recovered = recoverFacts(root, ctx, plan, facts);
  ctx.keyFacts = recovered.keyFacts;
  ctx.meta.unresolvedFacts = recovered.unresolved;
  if (ctx.keyFacts.length > 0) {
    if (format === 'json') {
      text = render(ctx, format);
    } else {
      text = `${text.replace(/\n+$/, '')}\n${formatFactBlock(ctx.keyFacts)}`;
      addOutputMetrics(ctx, text);
    }
  }
  ctx.meta.factCoverage = factCoverage(text, facts);
  if (ctx.meta.unresolvedFacts.length > 0) {
    const note = `Could not find ${ctx.meta.unresolvedFacts.length} requested fact(s) in this repository.`;
    ctx.meta.warning = ctx.meta.warning ? `${ctx.meta.warning} ${note}` : note;
  }
  return text;
}

/**
 * Build a compact, question-aware context.
 * Returns { ctx, plan, text } where text is the measured, guarded output.
 */
export function autoPack(root, options = {}) {
  const plan = planAuto(root, options);
  let ctx = buildContext(root, plan);
  ctx.meta.knownScope = Boolean(plan.knownScope);
  ctx.meta.pinnedFiles = plan.pinnedRels || [];

  let format = chooseFormat(ctx, plan, options);
  let text = render(ctx, format);

  // The plan budgets file bodies, but the final document also pays for the
  // wrapper. If that pushes us past the ceiling, tighten once and rebuild.
  const ceiling = Number(options.maxTokens) || DEFAULT_AUTO_MAX_TOKENS;
  if (!options.budget && !plan.knownScope && ctx.meta.outputTokens > ceiling * OUTPUT_CEILING_TOLERANCE) {
    const scaled = Math.max(1, Math.floor(plan.budget * ceiling / ctx.meta.outputTokens * 0.9));
    ctx = buildContext(root, { ...plan, budget: scaled });
    ctx.meta.knownScope = Boolean(plan.knownScope);
    ctx.meta.pinnedFiles = plan.pinnedRels || [];
    text = render(ctx, format);
  }

  if (!options.format && options.guard !== false) {
    const guarded = guardOverhead(ctx, text, format);
    text = guarded.text;
    format = guarded.format;
    ctx.meta.outputFormat = format;
    if (guarded.warning) ctx.meta.warning = guarded.warning;
  }

  const facts = plan.facts || [];
  if (facts.length > 0) {
    text = applyFacts(root, ctx, plan, facts, text, format);
  }

  ctx.meta.outputFormat = ctx.meta.outputFormat || format;
  return { ctx, plan, text };
}
