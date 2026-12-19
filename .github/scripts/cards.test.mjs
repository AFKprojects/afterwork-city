import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import {
  CARD_FILE_NAME,
  filesOutsideTests,
  isMaintainerPath,
  MAINTAINER_FILES,
  MAINTAINER_FOLDERS,
  MAINTAINER_TOP_FILES,
  MAINTAINER_TOP_FOLDERS,
  parseCard,
  unportableName,
} from './cards.mjs';

test('reads the front matter of a card', () => {
  const text = '---\r\nid: NB-01\r\ndepends_on: []\r\nallowed_paths:\r\n  - projects/demo/src/store.js\r\nrisk: LOW\r\n---\r\n\r\n# NB-01: Store\r\n';
  const { data, body } = parseCard(text);
  assert.deepEqual(data, { id: 'NB-01', depends_on: [], allowed_paths: ['projects/demo/src/store.js'], risk: 'LOW' });
  assert.ok(body.includes('# NB-01: Store'));
  assert.throws(() => parseCard('id: NB-01\n'), /does not start with front matter/);
  assert.throws(() => parseCard('---\nid: NB-01\n'), /no closing ---/);
  assert.throws(() => parseCard('---\nrisk = LOW\n---\n'), /cannot read the line/);
  assert.throws(() => parseCard('---\nid: A\nid: B\n---\n'), /id is set twice/);
});

test('knows the name of a card file', () => {
  assert.equal('NB-01.md'.match(CARD_FILE_NAME)?.[1], 'NB-01');
  assert.equal('ABC-123.md'.match(CARD_FILE_NAME)?.[1], 'ABC-123');
  for (const name of ['NB-01.MD', 'nb-01.md', 'NB-1.md', 'NB-01.md.bak', 'NB-01.txt', 'README.md', 'notes']) {
    assert.equal(CARD_FILE_NAME.test(name), false, name);
  }
});

test("a card's files are its allowed paths outside the tests/ folder of its project", () => {
  const card = { project: 'demo', allowed_paths: ['projects/demo/src/a.js', 'projects/demo/tests/unit/a.test.js', 'projects/demo/README.md'] };
  assert.deepEqual(filesOutsideTests(card), ['projects/demo/src/a.js', 'projects/demo/README.md']);
});

test('knows the maintainer paths, with their exact case as CODEOWNERS compares them', () => {
  const maintainer = [
    '.github/workflows/ci.yml',
    'tasks/NB-01.md',
    'README.md',
    'LICENSE',
    '.gitignore',
    'AGENTS.md',
    'projects/demo/AGENTS.md',
    'docs/CODEOWNERS',
    'projects/demo/tests/acceptance/nb-01.test.js',
    'projects/demo/package.json',
    'projects/demo/package-lock.json',
    'npm-shrinkwrap.json',
    '.npmrc',
    'projects/demo/.npmrc',
    '.gitattributes',
    'projects/demo/node_modules/x/index.js',
  ];
  const others = [
    'projects/demo/README.md',
    'docs/LICENSE',
    'projects/demo/src/store.js',
    'projects/demo/tests/unit/store.test.js',
    'projects/tasks/x.md',
    'docs/.github/x',
    'projects/demo/src/package.json.bak',
    'CLAUDE.md',
    '.claude/settings.json',
    // A plain file named like a maintainer folder: CODEOWNERS matches those patterns only to folders.
    '.github',
    'tasks',
    'projects/demo/acceptance',
    'projects/demo/node_modules',
    // Names that differ only in case.
    'agents.md',
    'Readme.md',
    'TASKS/NB-10.md',
    'Projects/demo/.NPMRC',
    'projects/demo/Package.json',
    'projects/demo/tests/Acceptance/x.test.js',
  ];
  for (const path of maintainer) assert.equal(isMaintainerPath(path), true, path);
  for (const path of others) assert.equal(isMaintainerPath(path), false, path);
});

test('can compare the maintainer paths without case, as Windows and macOS usually do', () => {
  const sameFile = ['agents.md', 'Readme.md', 'TASKS/NB-10.md', 'Projects/demo/.NPMRC', 'projects/demo/Package.json', 'projects/demo/tests/Acceptance/x.test.js'];
  for (const path of sameFile) assert.equal(isMaintainerPath(path, { ignoreCase: true }), true, path);
  for (const path of ['projects/demo/src/store.js', 'projects/demo/README.md', 'projects/demo/acceptance']) {
    assert.equal(isMaintainerPath(path, { ignoreCase: true }), false, path);
  }
});

test('finds names that Windows cannot check out', () => {
  const unportable = {
    'tasks/aux.md': 'aux.md',
    'projects/demo/src/CON': 'CON',
    'projects/demo/nul.d/x.js': 'nul.d',
    'projects/demo/src/com1.js': 'com1.js',
    'projects/demo/src/lpt9': 'lpt9',
    'projects/demo/src/x.': 'x.',
    'projects/demo/src /x.js': 'src ',
    'projects/demo/src/a:b.js': 'a:b.js',
    'projects/demo/src/a\\b.js': 'a\\b.js',
    'projects/demo/src/a<b>.js': 'a<b>.js',
    'projects/demo/src/"x".js': '"x".js',
    'projects/demo/src/a|b.js': 'a|b.js',
    'projects/demo/src/a?.js': 'a?.js',
    'projects/demo/src/a*.js': 'a*.js',
    'projects/demo/src/a\u0001.js': 'a\u0001.js',
    'tasks/CONIN$.md': 'CONIN$.md',
    'tasks/conout$': 'conout$',
    'tasks/nul .md': 'nul .md',
    'tasks/aux  .txt': 'aux  .txt',
  };
  for (const [path, name] of Object.entries(unportable)) assert.equal(unportableName(path), name, path);
  for (const path of ['projects/demo/src/console.js', 'projects/demo/src/com10.js', 'projects/demo/src/auxiliary.js', 'tasks/conin.md', 'tasks/null.md', '.github/workflows/ci.yml', 'projects/demo/.npmrc']) {
    assert.equal(unportableName(path), '', path);
  }
});

test('CODEOWNERS lists exactly the maintainer paths, each with an owner', () => {
  const patterns = readFileSync(new URL('../CODEOWNERS', import.meta.url), 'utf8')
    .split(/\r?\n/)
    .filter((line) => line.trim() !== '' && !line.startsWith('#'))
    .map((line) => {
      const [pattern, ...owners] = line.trim().split(/\s+/);
      assert.ok(owners.length > 0, `${pattern} has an owner`);
      return pattern;
    });
  const expected = [
    ...MAINTAINER_TOP_FOLDERS.map((name) => `/${name}/`),
    ...MAINTAINER_TOP_FILES.map((name) => `/${name}`),
    ...MAINTAINER_FILES,
    ...MAINTAINER_FOLDERS.map((name) => `${name}/`),
  ];
  assert.deepEqual([...patterns].sort(), [...expected].sort());
});
