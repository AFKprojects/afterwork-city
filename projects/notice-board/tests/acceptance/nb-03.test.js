import assert from 'node:assert/strict';
import { cardTests } from './card.js';

const test = cardTests('NB-03', ['src/store.js']);
const load = () => import('../../src/store.js');

const T1 = '2026-12-19T10:00:00.000Z';
const T2 = '2026-12-19T11:00:00.000Z';
const T3 = '2026-12-19T12:00:00.000Z';
const notice = (id, createdAt, status = 'pending') => ({ id, author: 'Ada', content: `Notice ${id}`, status, createdAt });
const ids = (notices) => notices.map((n) => n.id);

test('starts empty, or with the given notices', async () => {
  const { createNoticeStore } = await load();
  assert.deepEqual(createNoticeStore().list(), []);
  const store = createNoticeStore([notice('a', T1), notice('b', T2)]);
  assert.deepEqual(ids(store.list()), ['b', 'a']);
  assert.deepEqual(store.get('a'), notice('a', T1));
});

test('keeps its own copy of the initial notices', async () => {
  const { createNoticeStore } = await load();
  const initial = [notice('a', T1)];
  const store = createNoticeStore(initial);
  initial[0].content = 'changed by the caller';
  initial.push(notice('b', T2));
  assert.equal(store.get('a').content, 'Notice a');
  assert.equal(store.list().length, 1);
});

test('add stores a copy and returns another copy', async () => {
  const { createNoticeStore } = await load();
  const store = createNoticeStore();
  const input = notice('a', T1);
  const returned = store.add(input);
  assert.deepEqual(returned, notice('a', T1));
  assert.notEqual(returned, input);
  input.content = 'changed by the caller';
  returned.content = 'changed by the caller';
  assert.equal(store.get('a').content, 'Notice a');
});

test('add refuses a duplicate id', async () => {
  const { createNoticeStore } = await load();
  const store = createNoticeStore([notice('a', T1)]);
  assert.throws(() => store.add(notice('a', T2)), Error);
  assert.equal(store.list().length, 1);
  assert.equal(store.get('a').createdAt, T1);
  assert.throws(() => createNoticeStore([notice('a', T1), notice('a', T2)]), Error);
});

test('get returns a copy, or null for an unknown id', async () => {
  const { createNoticeStore } = await load();
  const store = createNoticeStore([notice('a', T1)]);
  store.get('a').status = 'approved';
  assert.equal(store.get('a').status, 'pending');
  assert.equal(store.get('missing'), null);
});

test('list returns the newest first, and the last added first on a tie', async () => {
  const { createNoticeStore } = await load();
  const store = createNoticeStore();
  for (const n of [notice('first', T2), notice('old', T1), notice('second', T2), notice('new', T3), notice('third', T2)]) {
    store.add(n);
  }
  assert.deepEqual(ids(store.list()), ['new', 'third', 'second', 'first', 'old']);
});

test('list filters by status', async () => {
  const { createNoticeStore } = await load();
  const store = createNoticeStore([
    notice('a', T1, 'approved'),
    notice('b', T2, 'pending'),
    notice('c', T3, 'approved'),
    notice('d', T3, 'rejected'),
  ]);
  assert.deepEqual(ids(store.list({ status: 'approved' })), ['c', 'a']);
  assert.deepEqual(ids(store.list({ status: 'rejected' })), ['d']);
  assert.deepEqual(ids(store.list({ status: 'pending' })), ['b']);
  assert.deepEqual(ids(store.list({})), ['d', 'c', 'b', 'a']);
});

test('list refuses an unknown status', async () => {
  const { createNoticeStore } = await load();
  const store = createNoticeStore([notice('a', T1)]);
  for (const status of ['deleted', 'APPROVED', '']) {
    assert.throws(() => store.list({ status }), RangeError, `status ${JSON.stringify(status)}`);
  }
});

test('list returns copies', async () => {
  const { createNoticeStore } = await load();
  const store = createNoticeStore([notice('a', T1)]);
  const listed = store.list();
  listed[0].status = 'approved';
  listed.pop();
  assert.equal(store.list().length, 1);
  assert.equal(store.get('a').status, 'pending');
});

test('setStatus changes the stored notice and returns a copy', async () => {
  const { createNoticeStore } = await load();
  const store = createNoticeStore([notice('a', T1), notice('b', T2)]);
  const updated = store.setStatus('a', 'approved');
  assert.deepEqual(updated, notice('a', T1, 'approved'));
  updated.status = 'rejected';
  assert.equal(store.get('a').status, 'approved');
  assert.deepEqual(ids(store.list({ status: 'approved' })), ['a']);
  assert.deepEqual(ids(store.list()), ['b', 'a'], 'the order does not change');
});

test('setStatus returns null for an unknown id', async () => {
  const { createNoticeStore } = await load();
  const store = createNoticeStore([notice('a', T1)]);
  assert.equal(store.setStatus('missing', 'approved'), null);
  assert.equal(store.get('a').status, 'pending');
});

test('setStatus refuses an unknown status, even for an unknown id', async () => {
  const { createNoticeStore } = await load();
  const store = createNoticeStore([notice('a', T1)]);
  assert.throws(() => store.setStatus('a', 'deleted'), RangeError);
  assert.throws(() => store.setStatus('missing', 'deleted'), RangeError);
  assert.equal(store.get('a').status, 'pending');
});

test('stores do not share notices', async () => {
  const { createNoticeStore } = await load();
  const one = createNoticeStore();
  const two = createNoticeStore();
  one.add(notice('a', T1));
  assert.deepEqual(two.list(), []);
  assert.equal(two.get('a'), null);
});
