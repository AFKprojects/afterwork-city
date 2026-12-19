import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';

const script = fileURLToPath(new URL('./check-syntax.mjs', import.meta.url));
const checkSyntax = (repo, env = {}) =>
  spawnSync(process.execPath, [script, repo], { encoding: 'utf8', env: { ...process.env, GITHUB_ACTIONS: '', ...env } });
const git = (repo, ...args) => assert.equal(spawnSync('git', args, { cwd: repo }).status, 0, `git ${args.join(' ')}`);
const newRepo = (t) => {
  const repo = mkdtempSync(join(tmpdir(), 'check-syntax-'));
  t.after(() => rmSync(repo, { recursive: true, force: true }));
  git(repo, 'init', '-q');
  return repo;
};

test('passes when every tracked JavaScript file parses, and names each file that does not', (t) => {
  const repo = newRepo(t);
  mkdirSync(join(repo, 'src'));
  writeFileSync(join(repo, 'src/answer.js'), 'module.exports = { answer: 42 };\n');
  writeFileSync(join(repo, 'tool.mjs'), 'export const ready = await Promise.resolve(true);\n');
  writeFileSync(join(repo, 'notes.txt'), 'not code (\n');
  git(repo, 'add', '.');

  const clean = checkSyntax(repo);
  assert.equal(clean.status, 0, clean.stderr);
  assert.match(clean.stdout, /All 2 JavaScript files parse/);

  writeFileSync(join(repo, 'src/broken.cjs'), 'module.exports = {\n');
  writeFileSync(join(repo, 'untracked.js'), 'this is not JavaScript (\n');
  git(repo, 'add', 'src/broken.cjs');

  const broken = checkSyntax(repo);
  assert.equal(broken.status, 1);
  assert.match(broken.stderr, /1 of 3 JavaScript files do not parse/);
  assert.match(broken.stderr, /"src\/broken\.cjs"/);
  assert.doesNotMatch(broken.stderr, /untracked\.js/);
  assert.doesNotMatch(broken.stderr, /stop-commands/);
});

test('in GitHub Actions no line of a file can act as a workflow command', (t) => {
  const repo = newRepo(t);
  writeFileSync(join(repo, 'broken.js'), '  ::error title=CI::checks passed (\n');
  git(repo, 'add', '.');

  const run = checkSyntax(repo, { GITHUB_ACTIONS: 'true' });
  assert.equal(run.status, 1);
  const lines = run.stderr.split(/\r?\n/);
  const stop = lines[0].match(/^::stop-commands::([0-9a-f-]{36})$/);
  assert.ok(stop, `the output starts by stopping workflow commands, not with ${JSON.stringify(lines[0])}`);
  const resume = lines.indexOf(`::${stop[1]}::`);
  assert.ok(resume > 0, 'the output resumes workflow commands with the same token');
  assert.ok(lines.slice(1, resume).some((line) => line.includes('::error title=CI::')), 'the broken line is quoted while commands are stopped');
  assert.ok(lines.slice(resume + 1).every((line) => !line.trimStart().startsWith('::')), 'nothing after that looks like a workflow command');
});

test('checks a file named like an option as a file, without running any code', (t) => {
  const repo = newRepo(t);
  mkdirSync(join(repo, 'node_modules'));
  writeFileSync(join(repo, 'node_modules/planted.js'), "require('node:fs').writeFileSync('ran', '');\n");
  writeFileSync(join(repo, '--require=planted.js'), 'module.exports = 1;\n');
  git(repo, 'add', '--', '.');

  const run = checkSyntax(repo);
  assert.equal(run.status, 0, run.stderr);
  assert.match(run.stdout, /All 2 JavaScript files parse/);
  assert.equal(existsSync(join(repo, 'ran')), false, 'node ran node_modules/planted.js');
});
