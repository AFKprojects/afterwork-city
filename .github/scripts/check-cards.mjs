// Checks the task cards in tasks/ and their acceptance tests. Usage: node .github/scripts/check-cards.mjs
//
// tasks/ may hold only card files like NB-01.md, so no other file there can look like a card.
// Every card must have allowed paths inside its project, a risk level, existing dependencies without
// cycles and at least one acceptance test in an acceptance/ folder. Each card owns its files: no two
// cards share an allowed path, not even one that differs only in letter case. A card's files are its allowed paths outside tests/, and its acceptance
// tests must watch exactly those. The acceptance tests of a card whose files do not exist yet must all
// fail, so a card cannot count as done before someone does it. A card whose files exist must pass
// every one of its tests by name: the checker lists them first without running any code under test,
// so tests that vanish, for example because that code ends the process early, do not count as passing.
import { spawnSync } from 'node:child_process';
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { join, posix } from 'node:path';
import { fileURLToPath } from 'node:url';
import { CARD_FILE_NAME, filesOutsideTests, isMaintainerPath, parseCard, unportableName } from './cards.mjs';

const root = fileURLToPath(new URL('../../', import.meta.url));
const RISKS = ['LOW', 'MEDIUM', 'HIGH'];
const KEYS = ['id', 'title', 'project', 'risk', 'depends_on', 'allowed_paths', 'acceptance_tests'];
const LISTS = ['depends_on', 'allowed_paths', 'acceptance_tests'];
const SECTIONS = ['## Goal', '## Build', '## Done when'];
const problems = [];
const problem = (card, message) => problems.push(`${card}: ${message}`);

function isPlainPath(path) {
  return !path.startsWith('/') && !path.includes('\\') && !/[*?[\]{}]/.test(path) && posix.normalize(path) === path && !path.split('/').includes('..');
}

// 1. Read and check every card on its own.
const cards = new Map();
for (const file of readdirSync(join(root, 'tasks')).sort()) {
  if (!CARD_FILE_NAME.test(file)) {
    problem(`tasks/${file}`, 'tasks/ may hold only card files like NB-01.md');
    continue;
  }
  const name = file.slice(0, -3);
  let parsed;
  try {
    parsed = parseCard(readFileSync(join(root, 'tasks', file), 'utf8'));
  } catch (error) {
    problem(name, error.message);
    continue;
  }
  const { data, body } = parsed;
  for (const key of Object.keys(data)) if (!KEYS.includes(key)) problem(name, `unknown field ${key}`);
  for (const key of KEYS) {
    if (!(key in data)) problem(name, `missing field ${key}`);
    else if (LISTS.includes(key) !== Array.isArray(data[key])) problem(name, `${key} must be ${LISTS.includes(key) ? 'a list' : 'a single value'}`);
  }
  if (!KEYS.every((key) => key in data && LISTS.includes(key) === Array.isArray(data[key]))) continue;

  const { id, title, project, risk } = data;
  if (id !== name) problem(name, `id ${id} does not match the file name`);
  if (!/^[A-Z]{2,}-\d{2,}$/.test(id)) problem(name, `id ${id} is not like NB-01`);
  if (!RISKS.includes(risk)) problem(name, `risk must be one of ${RISKS.join(', ')}`);
  if (!existsSync(join(root, 'projects', project, 'package.json'))) problem(name, `project ${project} has no projects/${project}/package.json`);
  if (!body.includes(`# ${id}: ${title}`)) problem(name, `the card has no heading "# ${id}: ${title}"`);
  for (const section of SECTIONS) if (!body.includes(section)) problem(name, `the card has no "${section}" section`);

  const projectDir = `projects/${project}/`;
  if (data.allowed_paths.length === 0) problem(name, 'allowed_paths is empty');
  for (const path of data.allowed_paths) {
    if (!isPlainPath(path)) problem(name, `allowed path ${path} must be a plain relative path without wildcards`);
    else if (!path.startsWith(projectDir)) problem(name, `allowed path ${path} is outside ${projectDir}`);
    else if (isMaintainerPath(path, { ignoreCase: true })) problem(name, `allowed path ${path} is a maintainer path, at least when letter case is ignored`);
    else if (unportableName(path)) problem(name, `allowed path ${path} has a name that Windows cannot check out`);
  }

  const cardFiles = filesOutsideTests(data);
  if (data.allowed_paths.length > 0 && cardFiles.length === 0) problem(name, 'the card has no allowed path outside tests/, so nothing marks it as started');

  if (data.acceptance_tests.length === 0) problem(name, 'acceptance_tests is empty');
  for (const path of data.acceptance_tests) {
    const segments = path.split('/');
    if (!isPlainPath(path) || !path.startsWith(projectDir) || !segments.includes('acceptance') || !path.endsWith('.test.js')) {
      problem(name, `acceptance test ${path} must be a .test.js file in an acceptance/ folder of ${projectDir}`);
      continue;
    }
    if (!existsSync(join(root, path))) {
      problem(name, `acceptance test ${path} does not exist`);
      continue;
    }
    const source = readFileSync(join(root, path), 'utf8');
    const call = source.match(/cardTests\(\s*'([^']+)',\s*\[([^\]]*)\]\s*\)/);
    if (!call || call[1] !== id) {
      problem(name, `${path} does not call cardTests('${id}', [...])`);
      continue;
    }
    const watched = [...call[2].matchAll(/'([^']+)'/g)].map(([, file]) => projectDir + file);
    for (const file of watched) {
      if (!cardFiles.includes(file)) problem(name, `${path} watches ${file.slice(projectDir.length)}, which is not a file of the card outside tests/`);
    }
    for (const file of cardFiles) {
      if (!watched.includes(file)) problem(name, `${path} does not watch ${file.slice(projectDir.length)}`);
    }
  }
  cards.set(id, { ...data, projectDir, cardFiles });
}

// 2. Check what connects the cards: dependencies and shared paths.
const owners = new Map();
for (const card of cards.values()) {
  for (const dependency of card.depends_on) {
    if (dependency === card.id) problem(card.id, 'depends on itself');
    else if (!cards.has(dependency)) problem(card.id, `depends on ${dependency}, which has no card`);
  }
  // Windows and macOS usually ignore case, so paths that differ only in case are the same file there.
  for (const path of card.allowed_paths) {
    const owner = owners.get(path.toLowerCase());
    if (!owner) owners.set(path.toLowerCase(), { id: card.id, path });
    else problem(card.id, `shares the allowed path ${path} with ${owner.id}${owner.path === path ? '' : `, which lists it as ${owner.path}`}`);
  }
}
const state = new Map();
function visit(id, chain) {
  if (state.get(id) === 'done') return;
  if (state.get(id) === 'visiting') {
    problem(id, `dependency cycle: ${[...chain, id].join(' -> ')}`);
    return;
  }
  state.set(id, 'visiting');
  for (const dependency of cards.get(id).depends_on) if (cards.has(dependency)) visit(dependency, [...chain, id]);
  state.set(id, 'done');
}
for (const id of cards.keys()) visit(id, []);

// 3. Run the acceptance tests of each card twice: first only to list them (ACCEPTANCE_LIST=1 skips
// every test, so no code under test runs), then as required tests. A started card must pass every
// listed test by its name.
const RUN_TIMEOUT_MS = 120_000;
function runAcceptanceTests(projectRoot, files, env) {
  const run = spawnSync(process.execPath, ['--test', '--test-reporter=tap', '--test-timeout=15000', ...files], {
    cwd: projectRoot,
    env: { ...process.env, ...env },
    encoding: 'utf8',
    timeout: RUN_TIMEOUT_MS,
  });
  // Read only the result lines of top-level tests. Subtests are indented, and the runner turns
  // anything the code under test prints into comments that start with #. Names stay escaped as TAP
  // writes them, the same way in both runs.
  const results = [];
  for (const line of (run.stdout ?? '').split(/\r?\n/)) {
    const match = line.match(/^(ok|not ok) \d+ - ((?:[^#\\]|\\.)*?)(?: # (\w+).*)?$/);
    if (match) results.push({ ok: match[1] === 'ok', name: match[2], directive: (match[3] ?? '').toUpperCase() });
  }
  return { status: run.status, stderr: run.stderr ?? '', timedOut: run.error?.code === 'ETIMEDOUT', results };
}

const rows = [];
for (const card of cards.values()) {
  const projectRoot = join(root, card.projectDir);
  const files = card.acceptance_tests.map((path) => path.slice(card.projectDir.length));
  if (!files.every((path) => existsSync(join(projectRoot, path)))) continue;
  const started = card.cardFiles.some((path) => existsSync(join(root, path)));

  const listed = runAcceptanceTests(projectRoot, files, { ACCEPTANCE_TASK: card.id, ACCEPTANCE_LIST: '1' });
  const expected = listed.results.map(({ name }) => name);
  if (listed.timedOut || listed.status !== 0 || listed.results.some(({ ok, directive }) => !ok || directive !== 'SKIP')) {
    problem(card.id, `the acceptance tests could not be listed without running them (exit code ${listed.status})\n${listed.stderr}`);
    continue;
  }
  if (expected.length === 0) {
    problem(card.id, 'the acceptance tests contain no tests');
    continue;
  }
  if (new Set(expected).size !== expected.length) {
    problem(card.id, 'two acceptance tests have the same name');
    continue;
  }

  const before = problems.length;
  const result = runAcceptanceTests(projectRoot, files, { ACCEPTANCE_TASK: card.id, ACCEPTANCE_LIST: '' });
  const outcomes = expected.map((name) => {
    const lines = result.results.filter((line) => line.name === name);
    if (lines.length !== 1) return 'unreported';
    if (lines[0].directive === 'SKIP' || lines[0].directive === 'TODO') return 'skipped';
    return lines[0].ok ? 'passed' : 'failed';
  });
  const count = (outcome) => outcomes.filter((value) => value === outcome).length;
  const passed = count('passed');
  const others = result.results.filter(({ name }) => !expected.includes(name));
  if (result.timedOut) {
    problem(card.id, `the acceptance tests did not finish within ${RUN_TIMEOUT_MS / 1000} s`);
  } else if (count('skipped') > 0) {
    problem(card.id, `${count('skipped')} acceptance tests were skipped or marked todo although ACCEPTANCE_TASK names the card`);
  } else if (!started && passed > 0) {
    problem(card.id, `${passed} acceptance tests pass although none of the card's files exist`);
  } else if (started && passed !== expected.length) {
    const reasons = [];
    if (count('failed') > 0) reasons.push(`${count('failed')} failed`);
    if (count('unreported') > 0) reasons.push(`${count('unreported')} did not report one result, for example because the test process ended early`);
    problem(card.id, `the card's files exist but only ${passed} of its ${expected.length} acceptance tests passed: ${reasons.join(' and ')}`);
  } else if (started && others.length > 0) {
    problem(card.id, `the test run reported results that are not tests of the card, such as ${others[0].name}`);
  } else if (started && result.status !== 0) {
    problem(card.id, `all acceptance tests passed but the test process exited with code ${result.status}`);
  }
  const cardState = problems.length > before ? 'broken' : started ? 'done' : 'open';
  rows.push([card.id, card.risk, card.depends_on.join(', ') || '-', cardState, `${passed}/${expected.length} pass`]);
}

const header = ['card', 'risk', 'depends on', 'state', 'acceptance tests'];
const widths = header.map((_, column) => Math.max(...[header, ...rows].map((row) => row[column].length)));
for (const row of [header, ...rows]) console.log(row.map((cell, column) => cell.padEnd(widths[column])).join('  '));
if (problems.length > 0) {
  console.error(`\n${problems.length} problem(s):\n${problems.map((line) => `- ${line}`).join('\n')}`);
  process.exitCode = 1;
} else {
  console.log(`\n${cards.size} cards checked, no problems.`);
}
