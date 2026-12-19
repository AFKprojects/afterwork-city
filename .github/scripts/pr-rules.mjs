// The rules for what a pull request may change. check-pr.mjs applies them in CI, and
// check-pr.test.mjs tests them.
import { filesOutsideTests, isMaintainerPath, unportableName } from './cards.mjs';

const TASK_LINE = /^Task:\s*([A-Z]{2,}-\d{2,})$/;
// A line is meant as a Task line when, after Markdown marks such as "- ", "1. ", "- [x] ", "> ",
// "**" or "## ", it starts with "task" or "tasks" in any case, followed by a colon or a card id.
const MARKDOWN_MARKS = /^(?:\s|[>*_`#+-]|\d+[.)]|\[[ xX]?\])+/;
const MEANT_AS_TASK_LINE = /^tasks?[\s*_`]*(?::|[a-z]{2,}-?\d{2,}\b)/i;
const NOT_A_FILE = { 120000: 'a symbolic link', 160000: 'a submodule' };

/** Returns { task } with the card id ('' when the description names no card), or { error }. */
export function taskFromBody(body, cardExists) {
  const taskLines = String(body ?? '')
    .split(/\r?\n/)
    .filter((line) => MEANT_AS_TASK_LINE.test(line.replace(MARKDOWN_MARKS, '')));
  if (taskLines.length === 0) return { task: '' };
  if (taskLines.length > 1) return { error: `the description has ${taskLines.length} Task lines, but a pull request does one card` };
  const line = taskLines[0].trim();
  const match = line.match(TASK_LINE);
  if (!match) return { error: `write the line exactly as "Task: NB-05" with your card's id, not ${JSON.stringify(line.slice(0, 60))}` };
  if (!cardExists(match[1])) return { error: `there is no card tasks/${match[1]}.md` };
  return { task: match[1] };
}

/** Reads the output of `git diff --raw -z --no-renames`: one { path, mode, status } per file. */
export function parseRawDiff(output) {
  const parts = output.split('\0');
  const changes = [];
  for (let index = 0; index + 1 < parts.length; index += 2) {
    const meta = parts[index].match(/^:\d{6} (\d{6}) \S+ \S+ ([A-Z])\d*$/);
    if (!meta) throw new Error(`cannot read the diff entry ${JSON.stringify(parts[index])}`);
    changes.push({ path: parts[index + 1], mode: meta[1], status: meta[2] });
  }
  return changes;
}

/**
 * Returns the problems with what a pull request changes. A pull request for a card changes at least
 * one file and only the card's allowed paths, and one of the card's files outside tests/ exists after
 * it. A pull request without a card changes only the maintainer's files, which need the maintainer's
 * review, and may delete any file, for example to undo a card. No pull request adds a symbolic link, a
 * submodule, a name that Windows cannot check out, or a path that differs from another only in letter
 * case. The arguments:
 * - task: the card that the description names, or '';
 * - cards: each card id with its card, as the base has it;
 * - changes: what the pull request changes, as parseRawDiff reads it;
 * - existing: the files of the named card outside tests/ that exist after the pull request;
 * - tree: every file that exists after the pull request.
 */
export function checkChanges({ task, cards, changes, existing = new Set(), tree = [] }) {
  const problems = [];
  const quote = (path) => JSON.stringify(path);
  const spellings = spellingsByCase(tree);
  for (const { path, mode, status } of changes) {
    if (mode in NOT_A_FILE) problems.push(`${quote(path)} must be a plain file, not ${NOT_A_FILE[mode]}`);
    if (status === 'D') continue;
    const name = unportableName(path);
    if (name) problems.push(`${quote(path)} has the name ${quote(name)}, which Windows cannot check out`);
    const other = otherSpelling(path, spellings);
    if (other) problems.push(`${quote(path)} differs from ${quote(other)} only in letter case or in how accented letters are encoded, so Windows or macOS would treat the two as one`);
  }
  if (task) {
    const card = cards.get(task);
    if (changes.length === 0) problems.push(`the pull request changes no file, so it does nothing for ${task}`);
    for (const { path } of changes) {
      if (!card.allowed_paths.includes(path)) problems.push(`${quote(path)} is not an allowed path of ${task}`);
    }
    const files = filesOutsideTests(card);
    if (!files.some((path) => existing.has(path))) {
      problems.push(`none of the files of ${task} outside tests/ exists after the pull request: ${files.join(', ')}`);
    }
  } else {
    const owners = new Map();
    for (const [id, card] of cards) for (const path of card.allowed_paths) owners.set(path, id);
    for (const { path, status } of changes) {
      if (status === 'D' || isMaintainerPath(path)) continue;
      problems.push(
        owners.has(path)
          ? `${quote(path)} belongs to ${owners.get(path)}, so the description needs the line "Task: ${owners.get(path)}"`
          : `${quote(path)} belongs to no card and is not one of the maintainer's files, so a pull request without a Task line may only delete it`,
      );
    }
  }
  return problems;
}

// Windows and macOS usually ignore letter case, and macOS also ignores how accented letters are
// composed, so two paths that differ only in that are one file there.
const fold = (path) => path.toLowerCase().normalize('NFC');

/** Maps each folded path, and each folder in it, to the ways the tree spells it. */
function spellingsByCase(tree) {
  const spellings = new Map();
  for (const path of tree) {
    const parts = path.split('/');
    for (let end = 1; end <= parts.length; end += 1) {
      const prefix = parts.slice(0, end).join('/');
      const key = fold(prefix);
      if (!spellings.has(key)) spellings.set(key, new Set());
      spellings.get(key).add(prefix);
    }
  }
  return spellings;
}

/** Another spelling of the path, or of a folder in it, that differs only in case, or ''. */
function otherSpelling(path, spellings) {
  const parts = path.split('/');
  for (let end = 1; end <= parts.length; end += 1) {
    const prefix = parts.slice(0, end).join('/');
    for (const spelling of spellings.get(fold(prefix)) ?? []) if (spelling !== prefix) return spelling;
  }
  return '';
}
