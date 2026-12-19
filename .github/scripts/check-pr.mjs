// Checks what a pull request changes, before any code from the pull request runs.
// Usage in CI: PR_BODY=<description> node .github/scripts/check-pr.mjs [repository folder]
//
// The repository must have the merge commit of the pull request checked out, as actions/checkout
// does for pull_request events, together with its first parent: the base the pull request goes into.
// The rules are in pr-rules.mjs:
// - A pull request that names a card with the line "Task: NB-05" must change at least one file and
//   only the card's allowed paths, and one of the card's files outside tests/ must exist after it.
// - A pull request without a Task line may change only the maintainer's files, which CODEOWNERS
//   lists, and may delete any file, for example to undo a card.
// - No pull request may add a symbolic link, a submodule, a name that Windows cannot check out, or a
//   path that differs from another only in letter case.
// The cards are read from the base, so a pull request cannot widen its own card. The card id goes to
// the GITHUB_OUTPUT file as task=<id>, and CI passes it to the tests as ACCEPTANCE_TASK. The
// description comes from the environment and never becomes part of a command.
// A pull request that changes .github/ runs its own version of this script, so for such a pull
// request only the maintainer's review counts.
import { spawnSync } from 'node:child_process';
import { appendFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { CARD_FILE_NAME, filesOutsideTests, parseCard } from './cards.mjs';
import { checkChanges, parseRawDiff, taskFromBody } from './pr-rules.mjs';

const repo = process.argv[2] ?? fileURLToPath(new URL('../../', import.meta.url));

function git(...args) {
  // Paths are matched literally, never as patterns.
  const run = spawnSync('git', ['--literal-pathspecs', ...args], { cwd: repo, encoding: 'utf8', maxBuffer: 256 * 1024 * 1024 });
  if (run.status !== 0) throw new Error(`git ${args[0]} failed: ${(run.stderr || run.error?.message || '').trim()}`);
  return run.stdout;
}

function readCards(revision) {
  const cards = new Map();
  for (const path of git('ls-tree', '-z', '--name-only', revision, '--', 'tasks/').split('\0')) {
    if (path === '') continue;
    const id = path.slice('tasks/'.length).match(CARD_FILE_NAME)?.[1];
    if (!id) throw new Error(`the base has ${JSON.stringify(path)} in tasks/, which is not a card file like tasks/NB-01.md`);
    try {
      const { data } = parseCard(git('cat-file', 'blob', `${revision}:${path}`));
      if (typeof data.project !== 'string' || !Array.isArray(data.allowed_paths)) throw new Error('it has no project or no allowed_paths list');
      cards.set(id, data);
    } catch (error) {
      throw new Error(`cannot read the card ${path} of the base: ${error.message}`);
    }
  }
  return cards;
}

try {
  const parents = git('rev-list', '--parents', '-n', '1', 'HEAD').trim().split(' ').slice(1);
  if (parents.length !== 2) {
    throw new Error('HEAD is not a merge commit with both parents, so there is no base to compare with. CI checks out the merge commit of the pull request with fetch-depth: 2.');
  }
  const cards = readCards('HEAD^1');
  const named = taskFromBody(process.env.PR_BODY, (id) => cards.has(id));
  if (named.error) throw new Error(`Task line: ${named.error}.`);
  const changes = parseRawDiff(git('diff', '--raw', '-z', '--no-renames', '--no-ext-diff', '--no-textconv', 'HEAD^1', 'HEAD'));
  const existing = new Set();
  if (named.task) {
    const files = filesOutsideTests(cards.get(named.task));
    for (const path of git('ls-tree', '-r', '-z', '--name-only', 'HEAD', '--', ...files).split('\0')) if (path) existing.add(path);
  }
  const tree = git('ls-tree', '-r', '-z', '--name-only', 'HEAD').split('\0').filter(Boolean);
  const problems = checkChanges({ task: named.task, cards, changes, existing, tree });
  if (problems.length > 0) {
    throw new Error(`The pull request breaks the rules in AGENTS.md:\n${problems.map((line) => `- ${line}`).join('\n')}`);
  }
  if (process.env.GITHUB_OUTPUT) appendFileSync(process.env.GITHUB_OUTPUT, `task=${named.task}\n`);
  console.log(
    named.task
      ? `This pull request does ${named.task} and changes only its allowed paths, so its acceptance tests run as required tests.`
      : 'The description has no Task line, and apart from deleted files the pull request changes only the maintainer\'s files.',
  );
} catch (error) {
  console.error(error.message);
  process.exitCode = 1;
}
