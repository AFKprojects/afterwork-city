import assert from 'node:assert/strict';
import { cardTests } from './card.js';

const test = cardTests('NB-04', ['src/api/notices.js']);

async function load() {
  const [api, store, notice] = await Promise.all([
    import('../../src/api/notices.js'),
    import('../../src/store.js'),
    import('../../src/notice.js'),
  ]);
  return { ...api, ...store, ...notice };
}

const ID = '00000000-0000-4000-8000-000000000000';
const NOW = new Date('2026-12-19T18:30:00.000Z');
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;
const T1 = '2026-12-19T10:00:00.000Z';
const T2 = '2026-12-19T11:00:00.000Z';
const T3 = '2026-12-19T12:00:00.000Z';
const stored = (id, createdAt, status) => ({ id, author: 'Ada', content: `Notice ${id}`, status, createdAt });

test('listNotices returns the approved notices, newest first, without status', async () => {
  const { listNotices, createNoticeStore } = await load();
  const store = createNoticeStore([
    stored('a', T1, 'approved'),
    stored('b', T2, 'pending'),
    stored('c', T3, 'approved'),
    stored('d', T3, 'rejected'),
  ]);
  const response = listNotices(store);
  assert.equal(response.status, 200);
  assert.deepEqual(response.body, [
    { id: 'c', author: 'Ada', content: 'Notice c', createdAt: T3 },
    { id: 'a', author: 'Ada', content: 'Notice a', createdAt: T1 },
  ]);
});

test('listNotices returns an empty list for an empty board', async () => {
  const { listNotices, createNoticeStore } = await load();
  const response = listNotices(createNoticeStore([stored('a', T1, 'pending')]));
  assert.equal(response.status, 200);
  assert.deepEqual(response.body, []);
});

test('postNotice stores a pending notice and returns it', async () => {
  const { postNotice, createNoticeStore } = await load();
  const store = createNoticeStore();
  const response = postNotice(store, { author: ' Ada ', content: 'Quiz night.', status: 'approved' }, { id: ID, now: NOW });
  const expected = { id: ID, author: 'Ada', content: 'Quiz night.', status: 'pending', createdAt: NOW.toISOString() };
  assert.equal(response.status, 201);
  assert.deepEqual(response.body, expected);
  assert.deepEqual(store.get(ID), expected);
});

test('postNotice without options uses a new id and the current time', async () => {
  const { postNotice, createNoticeStore } = await load();
  const store = createNoticeStore();
  const response = postNotice(store, { author: 'Ada', content: 'Hello' });
  assert.equal(response.status, 201);
  assert.match(response.body.id, UUID);
  assert.deepEqual(store.get(response.body.id), response.body);
});

test('a posted notice is listed only after approval', async () => {
  const { postNotice, listNotices, createNoticeStore } = await load();
  const store = createNoticeStore();
  postNotice(store, { author: 'Ada', content: 'Hello' }, { id: ID, now: NOW });
  assert.deepEqual(listNotices(store).body, []);
  store.setStatus(ID, 'approved');
  assert.deepEqual(listNotices(store).body, [{ id: ID, author: 'Ada', content: 'Hello', createdAt: NOW.toISOString() }]);
});

test('postNotice answers 400 with the invalid field and stores nothing', async () => {
  const { postNotice, createNoticeStore, createNotice } = await load();
  const store = createNoticeStore();
  const cases = [
    [{ author: '', content: 'Hello' }, 'author'],
    [{ author: 'a'.repeat(41), content: 'Hello' }, 'author'],
    [{ author: 'Ada', content: 'x'.repeat(141) }, 'content'],
    [{ author: 'Ada' }, 'content'],
    [null, 'author'],
    [undefined, 'author'],
    ['text', 'author'],
  ];
  for (const [body, field] of cases) {
    let message;
    try {
      createNotice(body);
    } catch (error) {
      message = error.message;
    }
    const response = postNotice(store, body);
    assert.equal(response.status, 400, `status for ${JSON.stringify(body)}`);
    assert.deepEqual(response.body, { error: message, field });
  }
  assert.deepEqual(store.list(), []);
});

test('postNotice does not hide other errors', async () => {
  const { postNotice, createNoticeStore } = await load();
  const store = createNoticeStore([stored(ID, T1, 'approved')]);
  assert.throws(() => postNotice(store, { author: 'Ada', content: 'Hello' }, { id: ID, now: NOW }));
  assert.equal(store.list().length, 1);
});
