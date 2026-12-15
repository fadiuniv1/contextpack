import { autoPack } from './auto.js';
import { expandContext } from './expand.js';
import { buildContext } from './pack.js';
import { searchContext } from './search.js';
import { VERSION } from './version.js';

const PROTOCOL_VERSION = '2025-06-18';

export const SERVER_INFO = { name: 'contextpack', version: VERSION };

const textResult = (text, isError = false) => ({
  content: [{ type: 'text', text }],
  ...(isError ? { isError: true } : {}),
});

const PACK_PROPERTIES = {
  path: { type: 'string', description: 'Directory to pack. Defaults to the server working directory.' },
  question: { type: 'string', description: 'What the model wants to know or do. Drives file ranking and outline lines.' },
  facts: { type: 'array', items: { type: 'string' }, description: 'Exact strings that must survive packing. Missing ones are recovered as labelled key lines.' },
  maxTokens: { type: 'number', description: 'Token ceiling for the returned pack. Default 4000.' },
  targetFiles: { type: 'number', description: 'Number of top files to keep whole. Default 4.' },
  format: { type: 'string', enum: ['markdown', 'plain', 'json'], description: 'Output format. Default markdown.' },
  changedOnly: { type: 'boolean', description: 'Only pack files changed versus HEAD.' },
  noHistory: { type: 'boolean', description: 'Disable the recent-commit ranking bonus.' },
  noRedact: { type: 'boolean', description: 'Disable secret redaction. Off by default for safety.' },
  budget: { type: 'number', description: 'Override the auto-chosen token budget.' },
  reserve: { type: 'number', description: 'Override tokens reserved for the answer.' },
  maxFileTokens: { type: 'number', description: 'Override the per-file cap.' },
  maxLines: { type: 'number', description: 'Override the line limit per file.' },
  maxFiles: { type: 'number', description: 'Candidate file cap. Default 3000; raise for very large repos (check meta.candidatesCapped).' },
  focus: { type: 'array', items: { type: 'string' }, description: 'Globs that get top priority.' },
  include: { type: 'array', items: { type: 'string' }, description: 'Only consider matching files.' },
  exclude: { type: 'array', items: { type: 'string' }, description: 'Skip matching files.' },
};

export const READ_ONLY_ANNOTATIONS = {
  readOnlyHint: true,
  destructiveHint: false,
  idempotentHint: true,
  openWorldHint: false,
};

export const TOOLS = [
  {
    name: 'pack_context',
    annotations: { ...READ_ONLY_ANNOTATIONS },
    description:
      'Pack a repository into the smallest useful context for a question. Ranks files by relevance, ' +
      'outlines oversized files and redacts secrets by default. Use for multiple or unknown files; ' +
      'if you already know one file, read it directly instead.',
    inputSchema: {
      type: 'object',
      properties: {
        ...PACK_PROPERTIES,
        noOutline: { type: 'boolean', description: 'Skip oversized files instead of outlining them.' },
      },
      additionalProperties: false,
    },
  },
  {
    name: 'pack_overview',
    annotations: { ...READ_ONLY_ANNOTATIONS },
    description:
      'List candidate files and estimated token costs without packing their contents. ' +
      'Use this first when you need to decide which paths to include or exclude.',
    inputSchema: {
      type: 'object',
      properties: {
        path: PACK_PROPERTIES.path,
        question: PACK_PROPERTIES.question,
        include: PACK_PROPERTIES.include,
        exclude: PACK_PROPERTIES.exclude,
        maxFiles: PACK_PROPERTIES.maxFiles,
      },
      additionalProperties: false,
    },
  },
  {
    name: 'check_secrets',
    annotations: { ...READ_ONLY_ANNOTATIONS },
    description:
      'Scan candidate files for high-confidence secrets (provider keys, GitHub/AWS tokens, JWTs, private keys) ' +
      'without returning file contents. Use before packing or sharing a repository to see what redaction would catch.',
    inputSchema: {
      type: 'object',
      properties: {
        path: PACK_PROPERTIES.path,
        include: PACK_PROPERTIES.include,
        exclude: PACK_PROPERTIES.exclude,
        maxFiles: PACK_PROPERTIES.maxFiles,
      },
      additionalProperties: false,
    },
  },
  {
    name: 'search_context',
    description:
      'Rank files and show the most relevant snippets for a question without packing a full context. ' +
      'Use this when scope is unclear: search first, then call pack_context with include/focus/facts.',
    inputSchema: {
      type: 'object',
      properties: {
        path: PACK_PROPERTIES.path,
        query: { type: 'string', description: 'What to look for (question, symbol, error, or keywords).' },
        limit: { type: 'number', description: 'Max results to return. Default 10.' },
        include: PACK_PROPERTIES.include,
        exclude: PACK_PROPERTIES.exclude,
        focus: PACK_PROPERTIES.focus,
        maxFiles: PACK_PROPERTIES.maxFiles,
        noRedact: PACK_PROPERTIES.noRedact,
      },
      additionalProperties: false,
    },
    annotations: { ...READ_ONLY_ANNOTATIONS },
  },
  {
    name: 'context_expand',
    description:
      'Return a specific repo-relative file range, or expand a named symbol to its definition range. ' +
      'Use after search_context/pack_overview when you know the path/symbol/range. Secrets are redacted by default.',
    inputSchema: {
      type: 'object',
      properties: {
        path: PACK_PROPERTIES.path,
        file: { type: 'string', description: 'Repo-relative file to read. Optional when symbol can find the file.' },
        symbol: { type: 'string', description: 'Symbol name to locate (function/class/const/etc.).' },
        startLine: { type: 'number', minimum: 1, description: '1-based first line.' },
        endLine: { type: 'number', minimum: 1, description: '1-based last line (inclusive).' },
        maxLines: { type: 'number', minimum: 1, description: 'Maximum lines to return. Default 120 (80 for symbol).' },
        contextLines: { type: 'number', minimum: 0, description: 'Lines around symbol. Default 12.' },
        include: PACK_PROPERTIES.include,
        exclude: PACK_PROPERTIES.exclude,
        maxFiles: PACK_PROPERTIES.maxFiles,
        noRedact: PACK_PROPERTIES.noRedact,
      },
      additionalProperties: false,
    },
    annotations: { ...READ_ONLY_ANNOTATIONS },
  },
];

function error(id, code, message) {
  return { jsonrpc: '2.0', id: id ?? null, error: { code, message } };
}

function autoOptions(args) {
  const options = {
    question: args.question || '',
    maxTokens: args.maxTokens,
    targetFiles: args.targetFiles,
    facts: args.facts || [],
  };
  if (args.format) options.format = args.format;
  for (const key of [
    'budget', 'reserve', 'maxFileTokens', 'maxLines', 'maxFiles', 'noOutline', 'focus',
    'include', 'exclude',
  ]) {
    if (args[key] !== undefined) options[key] = args[key];
  }
  if (args.changedOnly) options.diff = 'HEAD';
  if (args.noHistory) options.useHistory = false;
  if (args.noRedact) options.redact = false;
  return options;
}

function callTool(params, { root }) {
  const args = params.arguments || {};
  const target = args.path || root;

  if (params.name === 'pack_context') {
    const { text } = autoPack(target, autoOptions(args));
    return textResult(text);
  }

  if (params.name === 'pack_overview') {
    const ctx = buildContext(target, {
      budget: 0,
      task: args.question || '',
      include: args.include || [],
      exclude: args.exclude || [],
      maxFiles: args.maxFiles,
      date: false,
    });
    const raw = ctx.meta.rawCandidateTokens || 0;
    const topTokens = ctx.files
      .map((file) => file.tokens || 0)
      .sort((a, b) => b - a)
      .slice(0, 4)
      .reduce((sum, n) => sum + n, 0);
    const concentration = raw > 0 ? Math.round((topTokens / raw) * 100) : 0;
    const lines = [
      `Root: ${ctx.meta.root}`,
      `Candidates: ${ctx.meta.candidates}`,
      ...(ctx.meta.candidatesCapped
        ? [`Warning: candidate cap reached (${ctx.meta.maxFiles} files); overview covers collected candidates only.`]
        : []),
      `Estimated raw tokens if all candidate files are read directly: ${raw}`,
      `Largest 4 files cover ~${concentration}% of raw tokens`,
      '',
      ...ctx.files.map((file) => `- ${file.rel} — ~${file.tokens} tokens`),
    ];
    return textResult(`${lines.join('\n')}\n`);
  }

  if (params.name === 'check_secrets') {
    const ctx = buildContext(target, {
      budget: 0,
      include: args.include || [],
      exclude: args.exclude || [],
      maxFiles: args.maxFiles,
      useHistory: false,
      date: false,
    });
    const lines = [
      `Root: ${ctx.meta.root}`,
      `Scanned candidate files: ${ctx.meta.candidates}`,
      `High-confidence secrets: ${ctx.secrets.length}`,
    ];
    if (ctx.meta.candidatesCapped) {
      lines.push(`Warning: candidate cap reached (${ctx.meta.maxFiles} files); files beyond the cap were not scanned.`);
    }
    if (ctx.secrets.length === 0) {
      lines.push('None found. Secret redaction still applies when packing; review output before sharing.');
    } else {
      lines.push('', ...ctx.secrets.map((s) => `- ${s.path}:${s.line} (${s.rule})`));
      lines.push('', 'These locations are redacted by default when packing. Remove or rotate the values if they are real.');
    }
    return textResult(`${lines.join('\n')}\n`);
  }

  if (params.name === 'search_context') {
    const result = searchContext(target, {
      query: args.query || args.question || '',
      limit: args.limit,
      include: args.include || [],
      exclude: args.exclude || [],
      focus: args.focus || [],
      maxFiles: args.maxFiles,
      redact: !args.noRedact,
    });
    const lines = [
      `Query: ${result.query}`,
      `Candidates scanned: ${result.totalCandidates}`,
      '',
      ...result.results.map((r) => {
        const head = `- ${r.path} (score ${r.score}, ~${r.tokens} tokens, lines ${r.startLine}-${r.endLine})`;
        const snip = r.snippet ? `\n  ${r.snippet.split('\n').slice(0, 4).join('\n  ')}` : '';
        return head + snip;
      }),
    ];
    return textResult(`${lines.join('\n')}\n`);
  }

  if (params.name === 'context_expand') {
    const result = expandContext(target, {
      file: args.file || args.filePath || '',
      symbol: args.symbol || '',
      startLine: args.startLine,
      endLine: args.endLine,
      maxLines: args.maxLines,
      contextLines: args.contextLines,
      include: args.include || [],
      exclude: args.exclude || [],
      maxFiles: args.maxFiles,
      redact: !args.noRedact,
    });
    const header = [
      `File: ${result.file}`,
      `Range: ${result.startLine}-${result.endLine} / ${result.totalLines}`,
      `Language: ${result.language}`,
      ...(result.symbol ? [`Symbol: ${result.symbol}${result.symbolLine ? ` (defined line ${result.symbolLine})` : ''}`] : []),
      `Truncated: ${result.truncated}`,
      `Redacted: ${result.redacted}`,
      '',
    ];
    const fence = result.text.includes('```') ? '~~~' : '```';
    return textResult(`${header.join('\n')}${fence}${result.language}\n${result.text}\n${fence}\n`);
  }

  return textResult(`Unknown tool: ${params.name}`, true);
}

/** Handle one parsed JSON-RPC message. Notifications return null. */
export function handleMessage(message, context = {}) {
  if (!message || message.jsonrpc !== '2.0' || typeof message.method !== 'string') {
    return error(message?.id, -32600, 'Invalid Request');
  }

  const { id, method } = message;
  const params = message.params || {};
  if (id === undefined) return null;

  try {
    let result;
    switch (method) {
      case 'initialize':
        result = {
          protocolVersion: params.protocolVersion || PROTOCOL_VERSION,
          capabilities: { tools: {} },
          serverInfo: SERVER_INFO,
          instructions:
            'Use pack_context with a question when several files are relevant or the scope is unknown. ' +
            'If you already know a single file, read it directly instead of packing. ' +
            'Use search_context when scope is unclear to find relevant files/snippets, then pack_context with include/focus/facts. ' +
            'Use context_expand to read a specific file range or symbol after search_context/pack_overview. ' +
            'Use pack_overview when you need token costs by path. ' +
            'Use check_secrets before packing or sharing a repository that may contain tokens.',
        };
        break;
      case 'ping':
        result = {};
        break;
      case 'tools/list':
        result = { tools: TOOLS };
        break;
      case 'tools/call':
        result = callTool(params, context);
        break;
      default:
        return error(id, -32601, `Method not found: ${method}`);
    }
    return { jsonrpc: '2.0', id, result };
  } catch (cause) {
    return error(id, -32603, cause?.message || 'Internal error');
  }
}

/** Run the stdio server. Messages are newline-delimited JSON-RPC 2.0. */
export function runMcpServer({ input = process.stdin, output = process.stdout, root = process.cwd() } = {}) {
  let buffer = '';

  const write = (value) => output.write(`${JSON.stringify(value)}\n`);

  const handleLine = (line) => {
    let message;
    try {
      message = JSON.parse(line);
    } catch {
      write(error(null, -32700, 'Parse error'));
      return;
    }
    const response = handleMessage(message, { root });
    if (response) write(response);
  };

  input.setEncoding('utf8');
  input.on('error', (err) => {
    // Stdout is the JSON-RPC channel; diagnostics belong on stderr.
    process.stderr.write(`contextpack-mcp: input error: ${err?.message || err}\n`);
  });
  input.on('data', (chunk) => {
    buffer += chunk;
    let newline;
    while ((newline = buffer.indexOf('\n')) !== -1) {
      const line = buffer.slice(0, newline).trim();
      buffer = buffer.slice(newline + 1);
      if (line) handleLine(line);
    }
  });
}
