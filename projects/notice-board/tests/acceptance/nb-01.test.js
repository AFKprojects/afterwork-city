import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { cardTests } from './card.js';

const test = cardTests('NB-01', ['README.md', 'ARCHITECTURE.md']);
const read = (name) => readFile(new URL(`../../${name}`, import.meta.url), 'utf8');

/** Returns the text under a level-2 heading, up to the next level-1 or level-2 heading outside code blocks. */
function section(markdown, heading) {
  let inFence = false;
  let body = null;
  for (const line of markdown.split(/\r?\n/)) {
    if (/^\s*(```|~~~)/.test(line)) {
      inFence = !inFence;
    } else if (!inFence && /^#{1,2} /.test(line)) {
      if (body !== null) break;
      if (line.trimEnd() === heading) body = [];
      continue;
    }
    if (body !== null) body.push(line);
  }
  assert.ok(body !== null, `missing heading "${heading}"`);
  return body.join('\n');
}

const escapeRegExp = (text) => text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

test('README.md describes the data model', async () => {
  const text = section(await read('README.md'), '## Data model');
  for (const word of ['id', 'author', 'content', 'status', 'createdAt', '40', '140', 'pending', 'approved', 'rejected']) {
    assert.match(text, new RegExp(`\\b${word}\\b`), `"## Data model" does not mention ${word}`);
  }
});

test('README.md lists the API endpoints', async () => {
  const text = section(await read('README.md'), '## API');
  for (const endpoint of ['GET /api/notices', 'POST /api/notices', 'GET /api/notices/all', 'PUT /api/notices/:id/status']) {
    assert.match(text, new RegExp(`${escapeRegExp(endpoint)}(?![\\w/:])`), `"## API" does not list ${endpoint}`);
  }
});

test('README.md explains moderation', async () => {
  const text = section(await read('README.md'), '## Moderation');
  for (const word of ['pending', 'NOTICE_BOARD_TOKEN']) {
    assert.ok(text.includes(word), `"## Moderation" does not mention ${word}`);
  }
});

test('README.md explains how to run the tests', async () => {
  const text = section(await read('README.md'), '## Running the tests');
  for (const word of ['npm test', 'ACCEPTANCE_TASK']) {
    assert.ok(text.includes(word), `"## Running the tests" does not mention ${word}`);
  }
});

test('ARCHITECTURE.md names each module with the card that builds it', async () => {
  const lines = section(await read('ARCHITECTURE.md'), '## Modules').split('\n');
  const modules = [
    ['src/notice.js', 'NB-02'],
    ['src/store.js', 'NB-03'],
    ['src/api/notices.js', 'NB-04'],
    ['src/api/moderation.js', 'NB-05'],
    ['src/ui/emptyState.js', 'NB-06'],
    ['src/ui/noticeCard.js', 'NB-07'],
    ['src/ui/noticeBoard.js', 'NB-08'],
    ['src/server.js', 'NB-09'],
    ['src/start.js', 'NB-09'],
  ];
  for (const [path, card] of modules) {
    assert.ok(
      lines.some((line) => line.includes(path) && new RegExp(`\\b${card}\\b`).test(line)),
      `"## Modules" has no line with both ${path} and ${card}`,
    );
  }
});

test('ARCHITECTURE.md describes how a request travels', async () => {
  const words = section(await read('ARCHITECTURE.md'), '## Request flow').split(/\s+/).filter(Boolean);
  assert.ok(words.length >= 20, `"## Request flow" has ${words.length} words, expected at least 20`);
});
