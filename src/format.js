import { languageOf } from './pack.js';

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
    ...(meta.candidatesCapped ? [`- Candidate cap reached (${meta.maxFiles} files); results cover collected candidates only.`] : []),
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

export function formatFactBlock(items = [], heading = 'Key facts') {
  if (items.length === 0) return '';
  const lines = items.map(
    (item) => `- \`${item.path}:${item.line}\`: ${item.text}`,
  );
  return `\n---\n\n## ${heading}\n\n${lines.join('\n')}\n`;
}

export function formatJson(ctx) {
  return `${JSON.stringify({
    meta: ctx.meta,
    keyFacts: ctx.keyFacts || [],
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

/** Smallest multi-file format: path headers and content, no tree or header. */
export function formatMinimal(ctx) {
  const parts = ctx.files.map((file) => `===== ${file.rel} =====\n${file.content.replace(/\s+$/, '')}`);
  if (ctx.meta.ask) parts.push(`===== Question =====\n${ctx.meta.ask}`);
  return `${parts.join('\n\n')}\n`;
}

/** One known file: the content itself is the whole answer. */
export function formatBare(ctx) {
  const content = ctx.files[0]?.content.replace(/\s+$/, '') || '';
  return ctx.meta.ask ? `${content}\n\n## Question\n\n${ctx.meta.ask}\n` : `${content}\n`;
}

export { formatCount };
