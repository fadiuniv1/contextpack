import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { buildContext, changedFiles, collectFiles } from '../src/pack.js';
import { formatJson, formatMarkdown, parseArgs } from '../src/cli.js';

function tempDir() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'contextpack-test-'));
  return {
    dir,
    cleanup: () => fs.rmSync(dir, { recursive: true, force: true }),
    write(rel, content) {
      const target = path.join(dir, rel);
      fs.mkdirSync(path.dirname(target), { recursive: true });
      fs.writeFileSync(target, content);
      return target;
    },
  };
}

test('collectFiles respects .gitignore, skips binaries and build output', (t) => {
  const tmp = tempDir();
  t.after(tmp.cleanup);
  tmp.write('.gitignore', 'secret.txt\n*.log\n');
  tmp.write('README.md', '# Hi');
  tmp.write('src/app.js', 'console.log(1)');
  tmp.write('secret.txt', 'nope');
  tmp.write('debug.log', 'nope');
  tmp.write('node_modules/pkg/index.js', 'nope');
  tmp.write('image.bin', Buffer.from([0, 1, 2, 3]));

  const rels = collectFiles(tmp.dir).map((file) => file.rel).sort();
  assert.deepEqual(rels, ['README.md', 'src/app.js']);
});

test('include, exclude and --no-gitignore options work', (t) => {
  const tmp = tempDir();
  t.after(tmp.cleanup);
  tmp.write('.gitignore', 'ignored.js\n');
  tmp.write('a.js', 'a');
  tmp.write('b.py', 'b');
  tmp.write('ignored.js', 'c');

  assert.deepEqual(collectFiles(tmp.dir, { include: ['*.py'] }).map((f) => f.rel), ['b.py']);
  assert.deepEqual(collectFiles(tmp.dir, { exclude: ['*.js'] }).map((f) => f.rel), ['b.py']);
  assert.equal(collectFiles(tmp.dir, { respectGitignore: false }).length, 3);
});

test('buildContext reports when the candidate cap is reached', (t) => {
  const tmp = tempDir();
  t.after(tmp.cleanup);
  tmp.write('a.js', 'const a = 1;\n');
  tmp.write('b.js', 'const b = 2;\n');
  tmp.write('c.js', 'const c = 3;\n');

  const ctx = buildContext(tmp.dir, { budget: 0, maxFiles: 2, date: false });
  assert.equal(ctx.meta.candidatesCapped, true);
  assert.equal(ctx.meta.maxFiles, 2);
  assert.match(formatMarkdown(ctx), /Candidate cap reached \(2 files\)/);

  const full = buildContext(tmp.dir, { budget: 0, date: false });
  assert.equal(full.meta.candidatesCapped, false);
});

test('buildContext prioritizes focused files and redacts secrets', (t) => {
  const tmp = tempDir();
  t.after(tmp.cleanup);
  tmp.write('README.md', '# Demo');
  tmp.write('src/main.js', 'const x = 1;\n');
  tmp.write('src/api/handler.js', 'export const key = process.env.API_KEY;\n');
  tmp.write('src/api/handler.js', 'API_KEY=abcdefghijklmnopqrstuvwxyz\n');

  const ctx = buildContext(tmp.dir, { focus: ['src/api/**'], budget: 10000 });
  assert.equal(ctx.files[0].rel, 'src/api/handler.js');
  assert.match(ctx.files[0].content, /\[REDACTED\]/);
  assert.equal(ctx.meta.omitted, 0);
});

test('budget omits lower-priority files', (t) => {
  const tmp = tempDir();
  t.after(tmp.cleanup);
  tmp.write('README.md', 'x'.repeat(400));
  tmp.write('a.js', 'y'.repeat(400));
  tmp.write('b.js', 'z'.repeat(400));

  const ctx = buildContext(tmp.dir, { budget: 50 });
  assert.equal(ctx.meta.included, 1);
  // README.md is filtered out for a code question; one JS file is omitted by budget.
  assert.equal(ctx.meta.omitted, 1);
});

test('maxLines truncates long files', (t) => {
  const tmp = tempDir();
  t.after(tmp.cleanup);
  tmp.write('a.js', 'line\n'.repeat(50));

  const ctx = buildContext(tmp.dir, { maxLines: 5 });
  assert.match(ctx.files[0].content, /more lines omitted by contextpack/);
  assert.equal(ctx.files[0].lines, 5);
});

test('maxFiles caps the number of candidate files', (t) => {
  const tmp = tempDir();
  t.after(tmp.cleanup);
  tmp.write('a.js', 'a');
  tmp.write('b.js', 'b');
  tmp.write('c.js', 'c');

  const full = buildContext(tmp.dir, { budget: 0 });
  assert.equal(full.files.length, 3);

  const capped = buildContext(tmp.dir, { budget: 0, maxFiles: 2 });
  assert.equal(capped.files.length, 2);
  assert.deepEqual(capped.files.map((file) => file.rel).sort(), ['a.js', 'b.js']);

  assert.throws(() => buildContext(tmp.dir, { maxFiles: 0 }), /maxFiles must be a positive integer/);
});

test('formatters produce usable output', (t) => {
  const tmp = tempDir();
  t.after(tmp.cleanup);
  tmp.write('src/app.js', 'const value = "hello";\n');

  const ctx = buildContext(tmp.dir, { budget: 0 });
  const md = formatMarkdown(ctx);
  assert.match(md, /# Context:/);
  assert.match(md, /```js/);
  assert.match(md, /src\/app\.js/);

  const json = JSON.parse(formatJson(ctx));
  assert.equal(json.files[0].path, 'src/app.js');
  assert.equal(json.meta.budget, 0);
});

test('parseArgs handles flags and validates values', () => {
  const parsed = parseArgs(['.', '-b', '1000', '--focus', 'src/**', '--diff', 'main', '--format', 'json', '--no-redact']);
  assert.equal(parsed.budget, 1000);
  assert.deepEqual(parsed.focus, ['src/**']);
  assert.equal(parsed.diff, 'main');
  assert.equal(parsed.format, 'json');
  assert.equal(parsed.redact, false);
  assert.equal(parsed.path, '.');

  assert.throws(() => parseArgs(['--budget', 'abc']), /Invalid budget/);
  assert.throws(() => parseArgs(['--format', 'xml']), /Unknown format/);
  assert.equal(parseArgs(['--profile', '32k']).budget, 32000);
  assert.equal(parseArgs(['--profile', '8k', '-b', '500']).budget, 500);
  assert.equal(parseArgs(['--no-date']).date, false);
  assert.throws(() => parseArgs(['--profile', 'nope']), /Unknown profile/);
  assert.throws(() => parseArgs(['--unknown']), /Unknown option/);
});

test('.ignore files are respected alongside .gitignore', (t) => {
  const tmp = tempDir();
  t.after(tmp.cleanup);
  tmp.write('.ignore', 'generated.js\n');
  tmp.write('keep.js', 'a');
  tmp.write('generated.js', 'b');
  assert.deepEqual(collectFiles(tmp.dir).map((f) => f.rel), ['keep.js']);
});

test('context includes a directory tree and optional deterministic timestamp', (t) => {
  const tmp = tempDir();
  t.after(tmp.cleanup);
  tmp.write('src/a.js', 'a');
  tmp.write('src/deep/b.js', 'b');

  const ctx = buildContext(tmp.dir, { date: false, budget: 0 });
  assert.equal(ctx.meta.generated, null);
  assert.match(ctx.meta.structure, /└── src/);
  assert.match(ctx.meta.structure, /└── deep/);
});

test('--task boosts files that match the task keywords', (t) => {
  const tmp = tempDir();
  t.after(tmp.cleanup);
  tmp.write('README.md', '# Demo');
  tmp.write('src/auth.js', 'export function refreshToken() { return token; }');
  tmp.write('src/ui.js', 'export function renderButton() {}');

  const ctx = buildContext(tmp.dir, { task: 'fix auth token refresh', budget: 0 });
  assert.equal(ctx.files[0].rel, 'src/auth.js');
  assert.equal(ctx.meta.task, 'fix auth token refresh');
});

test('changedFiles finds modified and untracked files', (t) => {
  const tmp = tempDir();
  t.after(tmp.cleanup);
  tmp.write('a.js', 'a');
  tmp.write('b.js', 'b');
  const git = (args) => execFileSync('git', args, { cwd: tmp.dir, encoding: 'utf8' });
  try {
    git(['init', '-q']);
    git(['add', '.']);
    git(['-c', 'user.email=test@example.com', '-c', 'user.name=Test', 'commit', '-q', '-m', 'init']);
  } catch (error) {
    t.skip(`git unavailable or commit failed: ${error.message}`);
    return;
  }
  tmp.write('a.js', 'changed');
  tmp.write('c.js', 'new');

  const files = changedFiles(tmp.dir);
  assert.deepEqual([...files].sort(), ['a.js', 'c.js']);

  const ctx = buildContext(tmp.dir, { diff: 'HEAD', budget: 0 });
  assert.deepEqual(ctx.files.map((f) => f.rel).sort(), ['a.js', 'c.js']);
});

test('changedFiles resolves an aliased path to the repository root', (t) => {
  const tmp = tempDir();
  t.after(tmp.cleanup);
  tmp.write('a.js', 'a');
  const git = (args) => execFileSync('git', args, { cwd: tmp.dir, encoding: 'utf8' });
  try {
    git(['init', '-q']);
    git(['add', '.']);
    git(['-c', 'user.email=test@example.com', '-c', 'user.name=Test', 'commit', '-q', '-m', 'init']);
  } catch (error) {
    t.skip(`git unavailable or commit failed: ${error.message}`);
    return;
  }

  const alias = path.join(os.tmpdir(), `contextpack-alias-${process.pid}-${Date.now()}`);
  try {
    fs.symlinkSync(tmp.dir, alias, process.platform === 'win32' ? 'junction' : 'dir');
  } catch (error) {
    t.skip(`cannot create directory alias: ${error.message}`);
    return;
  }
  t.after(() => {
    try {
      fs.unlinkSync(alias);
    } catch {
      // The alias may already have been removed by the OS.
    }
  });

  tmp.write('a.js', 'changed');
  tmp.write('c.js', 'new');

  const files = changedFiles(alias);
  assert.deepEqual([...files].sort(), ['a.js', 'c.js']);
});

test('changedFiles works when the root is a subdirectory', (t) => {
  const tmp = tempDir();
  t.after(tmp.cleanup);
  tmp.write('root.js', 'root');
  tmp.write('sub/a.js', 'a');
  const git = (args) => execFileSync('git', args, { cwd: tmp.dir, encoding: 'utf8' });
  try {
    git(['init', '-q']);
    git(['add', '.']);
    git(['-c', 'user.email=test@example.com', '-c', 'user.name=Test', 'commit', '-q', '-m', 'init']);
  } catch (error) {
    t.skip(`git unavailable or commit failed: ${error.message}`);
    return;
  }

  tmp.write('root.js', 'changed');
  tmp.write('sub/a.js', 'changed');
  tmp.write('sub/new.js', 'new');

  const files = changedFiles(path.join(tmp.dir, 'sub'));
  assert.deepEqual([...files].sort(), ['a.js', 'new.js']);
});
