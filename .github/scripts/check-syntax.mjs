// Checks that every JavaScript file in the repository parses.
// Usage: node .github/scripts/check-syntax.mjs [repository folder]
//
// Runs `node --check` on each .js, .mjs and .cjs file that git tracks, so a syntax error fails CI
// even in a file that no test imports. No code runs: each file name comes after `--`, so a file named
// like an option, such as `--require=x.js`, is checked as a file instead of read as an option.
// Node's messages quote the broken lines. In GitHub Actions they are printed between
// ::stop-commands:: markers with a random token, so a line of a file cannot act as a workflow command.
import { spawnSync } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { fileURLToPath } from 'node:url';

const root = process.argv[2] ?? fileURLToPath(new URL('../../', import.meta.url));
const listed = spawnSync('git', ['ls-files', '-z', '--', '*.js', '*.mjs', '*.cjs'], { cwd: root, encoding: 'utf8' });
if (listed.status !== 0) {
  console.error(`git ls-files failed: ${listed.error?.message ?? listed.stderr}`);
  process.exit(1);
}

const files = listed.stdout.split('\0').filter(Boolean);
const failed = [];
for (const file of files) {
  const check = spawnSync(process.execPath, ['--check', '--', file], { cwd: root, encoding: 'utf8' });
  if (check.status !== 0) failed.push(`${JSON.stringify(file)}\n${(check.stderr || check.error?.message || '').trim()}`);
}
if (failed.length > 0) {
  const token = process.env.GITHUB_ACTIONS === 'true' ? randomUUID() : '';
  if (token) console.error(`::stop-commands::${token}`);
  console.error(`${failed.length} of ${files.length} JavaScript files do not parse:\n\n${failed.join('\n\n')}`);
  if (token) console.error(`::${token}::`);
  process.exitCode = 1;
} else {
  console.log(`All ${files.length} JavaScript files parse.`);
}
