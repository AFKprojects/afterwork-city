// Reads task cards and knows the maintainer's paths. check-cards.mjs and check-pr.mjs both use it,
// so they read a card and judge a path the same way.

/**
 * Parses a card: front matter between two `---` lines, then the body. Returns { data, body }, where
 * data maps each field to a string or a list of strings. Throws an Error with a readable message.
 */
export function parseCard(text) {
  const lines = text.split(/\r?\n/);
  if (lines[0] !== '---') throw new Error('the card does not start with front matter (---)');
  const end = lines.indexOf('---', 1);
  if (end === -1) throw new Error('the front matter has no closing ---');
  const data = {};
  let list = null;
  for (const line of lines.slice(1, end)) {
    if (line.trim() === '') continue;
    const item = line.match(/^ {2}- (\S.*)$/);
    if (item) {
      if (!list) throw new Error(`a list item without a list: "${line}"`);
      data[list].push(item[1].trim());
      continue;
    }
    const pair = line.match(/^([a-z_]+):(?: (.*))?$/);
    if (!pair) throw new Error(`cannot read the line "${line}"`);
    const [, key, raw = ''] = pair;
    if (key in data) throw new Error(`${key} is set twice`);
    const value = raw.trim();
    list = null;
    if (value === '') {
      data[key] = [];
      list = key;
    } else if (value.startsWith('[')) {
      if (!value.endsWith(']')) throw new Error(`${key} has an unclosed list`);
      const inner = value.slice(1, -1).trim();
      data[key] = inner === '' ? [] : inner.split(',').map((part) => part.trim());
    } else {
      data[key] = value;
    }
  }
  return { data, body: lines.slice(end + 1) };
}

/** The name of a card file in tasks/, such as NB-01.md, with the card id as its first group. */
export const CARD_FILE_NAME = /^([A-Z]{2,}-\d{2,})\.md$/;

/** The card's files: its allowed paths outside the tests/ folder of its project. */
export function filesOutsideTests({ project, allowed_paths: allowedPaths }) {
  return allowedPaths.filter((path) => !path.startsWith(`projects/${project}/tests/`));
}

// The city maintainer owns .github/ and tasks/, README.md, LICENSE and .gitignore at the top, and
// these file and folder names at any depth. .github/CODEOWNERS lists the same paths, so a change to
// one needs the maintainer's review, and no card may allow one. npm reads .npmrc and the lock files,
// and git reads .gitattributes, so a change to them could change what runs on an agent's machine.
export const MAINTAINER_TOP_FOLDERS = ['.github', 'tasks'];
export const MAINTAINER_TOP_FILES = ['README.md', 'LICENSE', '.gitignore'];
export const MAINTAINER_FILES = ['AGENTS.md', 'CODEOWNERS', 'package.json', 'package-lock.json', 'npm-shrinkwrap.json', '.npmrc', '.gitattributes'];
export const MAINTAINER_FOLDERS = ['acceptance', 'node_modules'];

/**
 * Whether a file belongs to the city maintainer. The path is relative to the repository and written
 * with /. Names are compared exactly, as CODEOWNERS compares them, unless ignoreCase is true: Windows
 * and macOS usually ignore case, so there AGENTS.MD is the same file as AGENTS.md.
 */
export function isMaintainerPath(path, { ignoreCase = false } = {}) {
  const fold = (name) => (ignoreCase ? name.toLowerCase() : name);
  const listed = (names, name) => names.some((entry) => fold(entry) === fold(name));
  const folders = path.split('/');
  const name = folders.pop();
  return (
    (folders.length > 0 && listed(MAINTAINER_TOP_FOLDERS, folders[0])) ||
    (folders.length === 0 && listed(MAINTAINER_TOP_FILES, name)) ||
    folders.some((folder) => listed(MAINTAINER_FOLDERS, folder)) ||
    listed(MAINTAINER_FILES, name)
  );
}

// Windows cannot check out a file or folder named like a device, with or without an extension and
// spaces before it, or a name that ends in a dot or a space or has one of the characters <>:"\|?*
// or a control character.
const WINDOWS_DEVICE = /^(?:con|prn|aux|nul|com[1-9]|lpt[1-9]|conin\$|conout\$) *(?:\..*)?$/i;
const WINDOWS_UNSAFE = /[<>:"\\|?*\u0000-\u001f]|[. ]$/;

/** The first name in a path that Windows cannot check out, or '' when there is none. */
export function unportableName(path) {
  return path.split('/').find((name) => WINDOWS_DEVICE.test(name) || WINDOWS_UNSAFE.test(name)) ?? '';
}
