#!/usr/bin/env node
/**
 * Optional real-model benchmark built on the same task corpus as realcheck.
 *
 * For each task it sends two prompts to real models:
 *   - packed:  the generated contextpack document
 *   - baseline: the oracle files a careful agent would read directly
 *
 * It reports actual input token usage from the model API. No API key values
 * are logged. Set one of OPENAI_API_KEY, ANTHROPIC_API_KEY, GOOGLE_API_KEY or
 * GEMINI_API_KEY to enable it.
 *
 * Optional env:
 *   OPENAI_MODELS=...        comma-separated model ids
 *   ANTHROPIC_MODELS=...     comma-separated model ids
 *   GEMINI_MODELS=...        comma-separated model ids
 *   MODEL_CHECK_ANSWER=1     ask for a short answer and check fact presence
 */
import fs from 'node:fs';
import path from 'node:path';

import { autoPack } from '../src/auto.js';
import { estimateTokens } from '../src/tokens.js';
import { REAL_TASKS } from './tasks.js';

const SYSTEM = 'Answer questions about a code repository using only the provided context. Be concise and use exact identifiers.';
const ANSWER_MODE = process.env.MODEL_CHECK_ANSWER === '1';
const MAX_OUTPUT = ANSWER_MODE ? 256 : 1;

const providers = [];

if (process.env.OPENAI_API_KEY) {
  providers.push({
    name: 'openai',
    models: split(process.env.OPENAI_MODELS, ['gpt-4o', 'gpt-4.1']),
    call: openai,
  });
}
if (process.env.ANTHROPIC_API_KEY) {
  providers.push({
    name: 'anthropic',
    models: split(process.env.ANTHROPIC_MODELS, ['claude-3-5-sonnet-latest', 'claude-3-7-sonnet-latest']),
    call: anthropic,
  });
}
const geminiKey = process.env.GEMINI_API_KEY || process.env.GOOGLE_API_KEY;
if (geminiKey) {
  providers.push({
    name: 'gemini',
    models: split(process.env.GEMINI_MODELS, ['gemini-1.5-pro', 'gemini-2.0-pro-exp']),
    call: (model, prompt) => gemini(model, prompt, geminiKey),
  });
}

function split(value, fallback) {
  if (!value) return fallback;
  return value.split(',').map((item) => item.trim()).filter(Boolean);
}

async function request(url, options) {
  const response = await fetch(url, options);
  const body = await response.json().catch(() => ({}));
  if (!response.ok) {
    const message = body?.error?.message || body?.message || `HTTP ${response.status}`;
    throw new Error(message);
  }
  return body;
}

async function openai(model, prompt) {
  const base = process.env.OPENAI_BASE_URL || 'https://api.openai.com/v1';
  const body = await request(`${base}/chat/completions`, {
    method: 'POST',
    headers: {
      'content-type': 'application/json',
      authorization: `Bearer ${process.env.OPENAI_API_KEY}`,
    },
    body: JSON.stringify({
      model,
      messages: [{ role: 'user', content: `${SYSTEM}\n\n${prompt}` }],
      max_tokens: MAX_OUTPUT,
      temperature: 0,
    }),
  });
  return {
    input: body.usage?.prompt_tokens,
    output: body.usage?.completion_tokens,
    text: body.choices?.[0]?.message?.content || '',
  };
}

async function anthropic(model, prompt) {
  const body = await request('https://api.anthropic.com/v1/messages', {
    method: 'POST',
    headers: {
      'content-type': 'application/json',
      'x-api-key': process.env.ANTHROPIC_API_KEY,
      'anthropic-version': '2023-06-01',
    },
    body: JSON.stringify({
      model,
      system: SYSTEM,
      messages: [{ role: 'user', content: prompt }],
      max_tokens: MAX_OUTPUT,
      temperature: 0,
    }),
  });
  return {
    input: body.usage?.input_tokens,
    output: body.usage?.output_tokens,
    text: body.content?.[0]?.text || '',
  };
}

async function gemini(model, prompt, key) {
  const body = await request(
    `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent?key=${encodeURIComponent(key)}`,
    {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({
        contents: [{ parts: [{ text: `${SYSTEM}\n\n${prompt}` }] }],
        generationConfig: { maxOutputTokens: MAX_OUTPUT, temperature: 0 },
      }),
    },
  );
  return {
    input: body.usageMetadata?.promptTokenCount,
    output: body.usageMetadata?.candidatesTokenCount,
    text: body.candidates?.[0]?.content?.parts?.[0]?.text || '',
  };
}

function makePrompts(task, text) {
  const packed = `Question: ${task.question}\n\nContext:\n${text}`;
  const oracle = task.oracle.map((rel) => {
    const content = fs.readFileSync(path.join(task.repo, rel), 'utf8');
    return `===== ${rel} =====\n${content}`;
  }).join('\n\n');
  return {
    packed: `${packed}${ANSWER_MODE ? '\n\nAnswer:' : ''}`,
    baseline: `Question: ${task.question}\n\nFiles:\n${oracle}${ANSWER_MODE ? '\n\nAnswer:' : ''}`,
  };
}

if (providers.length === 0) {
  console.log('No model API keys found. Set OPENAI_API_KEY, ANTHROPIC_API_KEY or GEMINI_API_KEY to run real-model checks.');
  console.log('The deterministic real-world suite is available with: npm run realcheck');
  process.exit(0);
}

const rows = [];
let failed = 0;

for (const provider of providers) {
  for (const model of provider.models) {
    for (const task of REAL_TASKS) {
      if (!fs.existsSync(task.repo)) continue;
      try {
        const { ctx, text } = autoPack(task.repo, {
          question: task.question,
          facts: task.facts,
        });
        const prompts = makePrompts(task, text);
        const packedResult = await provider.call(model, prompts.packed);
        const baselineResult = await provider.call(model, prompts.baseline);

        const packedInput = packedResult.input ?? estimateTokens(prompts.packed);
        const baselineInput = baselineResult.input ?? estimateTokens(prompts.baseline);
        const saving = baselineInput > 0 ? 1 - packedInput / baselineInput : 0;
        const facts = `${ctx.meta.factCoverage.covered}/${ctx.meta.factCoverage.total}`;
        const answerFacts = ANSWER_MODE
          ? `${task.facts.filter((fact) => packedResult.text.includes(fact)).length}/${task.facts.length}`
          : '-';
        const ok = ctx.meta.factCoverage.covered === ctx.meta.factCoverage.total
          && (ctx.meta.unresolvedFacts || []).length === 0
          && packedInput <= baselineInput * 1.05 + 40;
        if (!ok) failed += 1;

        rows.push({
          provider: provider.name,
          model,
          task: task.id,
          packed: packedInput,
          baseline: baselineInput,
          saving: `${Math.round(saving * 100)}%`,
          facts,
          answerFacts,
          verdict: ok ? 'PASS' : 'FAIL',
        });
      } catch (error) {
        failed += 1;
        rows.push({
          provider: provider.name,
          model,
          task: task.id,
          packed: '-',
          baseline: '-',
          saving: '-',
          facts: '-',
          answerFacts: '-',
          verdict: `ERROR: ${error.message.slice(0, 80)}`,
        });
      }
    }
  }
}

console.table(rows);
console.log('\nPacked vs baseline is actual input-token usage reported by each model API.');
console.log('Facts are deterministic contextpack checks; answerFacts is optional and may be conservative.');
console.log('No API key values were logged.');

if (failed > 0) {
  console.error(`\n${failed} real-model check(s) failed.`);
  process.exitCode = 1;
}
