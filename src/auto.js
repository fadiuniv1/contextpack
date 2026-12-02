import {
  formatBare, formatJson, formatMarkdown, formatMinimal, formatPlain,
} from './format.js';
import { addOutputMetrics, renderWithMetrics } from './metrics.js';
import { buildContext } from './pack.js';
import { estimateTokens } from './tokens.js';

// Auto mode deliberately aims smaller than the default CLI budget: the point
// is to hand a model the smallest pack that still contains the files that
// matter for its question.
export const DEFAULT_AUTO_MAX_TOKENS = 4000;
export const DEFAULT_AUTO_TARGET_FILES = 4;
const ANSWER_RESERVE_RATIO = 0.12;
const OUTLINE_SLACK_RATIO = 0.25;

const OVERRIDABLE = [
  'budget', 'reserve', 'task', 'ask', 'maxFileTokens', 'maxLines', 'noOutline',
  'redact', 'useHistory', 'date', 'focus', 'include', 'exclude', 'diff',
  'respectGitignore',
];

/**
 * Work out a compact set of buildContext options for a question.
 *
 * A first pass with an unlimited budget gives us the ranked candidates and
 * their real token costs. From that we choose the smallest budget that keeps
 * the top `targetFiles` files whole, plus a little slack for outlines of the
 * next most relevant files. Callers can override any computed value by passing
 * the matching buildContext option, so explicit flags always win.
 */
export function planAuto(root, options = {}) {
  const {
    question = '',
    maxTokens = DEFAULT_AUTO_MAX_TOKENS,
    targetFiles = DEFAULT_AUTO_TARGET_FILES,
  } = options;

  const ceiling = Math.max(1, Number(maxTokens) || DEFAULT_AUTO_MAX_TOKENS);
  const questionTokens = estimateTokens(question ? `## Question\n\n${question}` : '');
  const reserve = Math.min(ceiling, Math.round(ceiling * ANSWER_RESERVE_RATIO));
  const usable = Math.max(0, ceiling - reserve - questionTokens);
  const diff = options.diff !== undefined ? options.diff : options.changedOnly ? 'HEAD' : undefined;
  const useHistory = options.noHistory ? false : options.useHistory;
  const redact = options.noRedact ? false : options.redact;

  const survey = buildContext(root, {
    budget: 0,
    task: question,
    useHistory: useHistory !== false,
    redact: redact !== false,
    date: false,
    focus: options.focus || [],
    include: options.include || [],
    exclude: options.exclude || [],
    diff,
  });

  const fileCap = Math.max(1, Math.floor(usable * 0.15));

  let core = 0;
  let kept = 0;
  for (const item of survey.files) {
    if (kept >= targetFiles) break;
    // Anything over the cap is outlined, so its real cost in the pack is the
    // cap, not its full size. Without this, one huge top-ranked file would
    // collapse the auto budget to almost nothing.
    const cost = Math.min(item.tokens, fileCap);
    if (core + cost > usable) break;
    core += cost;
    kept += 1;
  }
  if (core === 0 && survey.files.length > 0) core = Math.min(fileCap, Math.max(1, usable));
  const slack = Math.round(core * OUTLINE_SLACK_RATIO);
  const budget = Math.min(ceiling, reserve + questionTokens + core + slack);

  const plan = {
    budget,
    reserve,
    task: question,
    ask: question,
    maxFileTokens: fileCap,
    maxLines: 400,
    noOutline: false,
    redact: true,
    useHistory: true,
    respectGitignore: true,
    date: false,
    focus: [],
    include: [],
    exclude: [],
    diff,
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
};

// Auto mode must not cost more than reading the files it selected. A tiny
// allowance covers rounding; anything above it drops the markdown chrome.
const OVERHEAD_TOLERANCE = 1.02;
const OUTPUT_CEILING_TOLERANCE = 1.1;

function render(ctx, format) {
  return renderWithMetrics(ctx, FORMATTERS[format] || formatMarkdown);
}

/**
 * Build a compact, question-aware context.
 * Returns { ctx, plan, text } where text is the measured, guarded output.
 */
export function autoPack(root, options = {}) {
  const plan = planAuto(root, options);
  const format = FORMATTERS[options.format] ? options.format : 'markdown';
  let ctx = buildContext(root, plan);
  let text = render(ctx, format);

  // The plan budgets file bodies, but the final document also pays for the
  // wrapper. If that pushes us past the ceiling, tighten once and rebuild.
  const ceiling = Number(options.maxTokens) || DEFAULT_AUTO_MAX_TOKENS;
  if (!options.budget && ctx.meta.outputTokens > ceiling * OUTPUT_CEILING_TOLERANCE) {
    const scaled = Math.max(1, Math.floor(plan.budget * ceiling / ctx.meta.outputTokens * 0.9));
    ctx = buildContext(root, { ...plan, budget: scaled });
    text = render(ctx, format);
  }

  // No-regression guard. Only applies when the caller has not chosen a format.
  if (!options.format && options.guard !== false) {
    const baseline = ctx.meta.rawSelectedTokens + (ctx.meta.askTokens || 0);
    if (ctx.meta.outputTokens > baseline * OVERHEAD_TOLERANCE) {
      if (ctx.files.length === 1) {
        text = formatBare(ctx);
        ctx.meta.outputFormat = 'bare';
      } else {
        text = formatMinimal(ctx);
        ctx.meta.outputFormat = 'minimal';
      }
      addOutputMetrics(ctx, text);
      const note = 'Used a minimal output format to avoid token overhead.';
      ctx.meta.warning = ctx.meta.warning ? `${ctx.meta.warning} ${note}` : note;
    } else {
      ctx.meta.outputFormat = 'markdown';
    }
  } else {
    ctx.meta.outputFormat = format;
  }

  return { ctx, plan, text };
}
