import assert from 'node:assert/strict';
import { cardTests } from './card.js';

const test = cardTests('NB-02', ['src/notice.js']);
const load = () => import('../../src/notice.js');

const ID = '00000000-0000-4000-8000-000000000000';
const NOW = new Date('2026-12-19T18:30:00.000Z');
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;

function assertInvalid(NoticeValidationError, fn, field) {
  assert.throws(fn, (error) => {
    assert.ok(error instanceof NoticeValidationError, `expected NoticeValidationError, got ${error}`);
    assert.ok(error instanceof Error);
    assert.equal(error.name, 'NoticeValidationError');
    assert.equal(error.field, field);
    return true;
  });
}

test('exports the limits and the statuses', async () => {
  const { AUTHOR_MAX, CONTENT_MAX, NOTICE_STATUSES } = await load();
  assert.equal(AUTHOR_MAX, 40);
  assert.equal(CONTENT_MAX, 140);
  assert.deepEqual(NOTICE_STATUSES, ['pending', 'approved', 'rejected']);
  assert.ok(Object.isFrozen(NOTICE_STATUSES), 'NOTICE_STATUSES is frozen');
});

test('creates a pending notice from valid input', async () => {
  const { createNotice } = await load();
  const notice = createNotice({ author: 'Ada', content: 'Quiz night on Friday.' }, { id: ID, now: NOW });
  assert.deepEqual(notice, {
    id: ID,
    author: 'Ada',
    content: 'Quiz night on Friday.',
    status: 'pending',
    createdAt: '2026-12-19T18:30:00.000Z',
  });
});

test('trims the text and ignores other input fields', async () => {
  const { createNotice } = await load();
  const input = { author: '  Ada \n', content: '\t Hello ', status: 'approved', id: 'chosen-by-author', createdAt: 'yesterday' };
  const notice = createNotice(input, { id: ID, now: NOW });
  assert.deepEqual(notice, { id: ID, author: 'Ada', content: 'Hello', status: 'pending', createdAt: NOW.toISOString() });
  assert.equal(input.author, '  Ada \n', 'the input is not changed');
});

test('keeps HTML in the text as written', async () => {
  const { createNotice } = await load();
  const notice = createNotice({ author: '<b>Ada</b>', content: '<script>alert("hi")</script> & more' }, { id: ID, now: NOW });
  assert.equal(notice.author, '<b>Ada</b>');
  assert.equal(notice.content, '<script>alert("hi")</script> & more');
});

test('uses a random UUID and the current time by default', async () => {
  const { createNotice } = await load();
  const before = Date.now();
  const first = createNotice({ author: 'Ada', content: 'Hi' });
  const second = createNotice({ author: 'Ada', content: 'Hi' });
  const after = Date.now();
  assert.match(first.id, UUID);
  assert.notEqual(first.id, second.id);
  const created = Date.parse(first.createdAt);
  assert.equal(new Date(created).toISOString(), first.createdAt, 'createdAt is an ISO date');
  assert.ok(created >= before && created <= after, 'createdAt is the current time');
});

test('accepts text at the length limits, counted in code points', async () => {
  const { createNotice } = await load();
  for (const [author, content] of [
    ['a'.repeat(40), 'b'.repeat(140)],
    ['🍺'.repeat(40), '🍺'.repeat(140)],
    [`  ${'a'.repeat(40)}  `, `\n${'b'.repeat(140)}\n`],
  ]) {
    const notice = createNotice({ author, content }, { id: ID, now: NOW });
    assert.equal(notice.author, author.trim());
    assert.equal(notice.content, content.trim());
  }
});

test('rejects text over the length limits', async () => {
  const { createNotice, NoticeValidationError } = await load();
  assertInvalid(NoticeValidationError, () => createNotice({ author: 'a'.repeat(41), content: 'ok' }), 'author');
  assertInvalid(NoticeValidationError, () => createNotice({ author: '🍺'.repeat(41), content: 'ok' }), 'author');
  assertInvalid(NoticeValidationError, () => createNotice({ author: 'Ada', content: 'b'.repeat(141) }), 'content');
  assertInvalid(NoticeValidationError, () => createNotice({ author: 'Ada', content: '🍺'.repeat(141) }), 'content');
});

test('rejects empty, blank and non-string text', async () => {
  const { createNotice, NoticeValidationError } = await load();
  for (const author of ['', '   ', '\n\t', undefined, null, 42, ['Ada'], { name: 'Ada' }]) {
    assertInvalid(NoticeValidationError, () => createNotice({ author, content: 'ok' }), 'author');
  }
  for (const content of ['', ' \n ', undefined, null, 42, true]) {
    assertInvalid(NoticeValidationError, () => createNotice({ author: 'Ada', content }), 'content');
  }
});

test('reports the author first when both fields are invalid', async () => {
  const { createNotice, NoticeValidationError } = await load();
  assertInvalid(NoticeValidationError, () => createNotice({ author: '', content: '' }), 'author');
});

test('rejects input that is not an object', async () => {
  const { createNotice, NoticeValidationError } = await load();
  for (const input of [null, undefined, 'Ada', 42]) {
    assertInvalid(NoticeValidationError, () => createNotice(input), 'author');
  }
});
