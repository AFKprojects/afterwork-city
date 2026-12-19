import assert from 'node:assert/strict';
import { cardTests } from './card.js';

const test = cardTests('NB-05', ['src/api/moderation.js']);

async function load() {
  const [moderation, store] = await Promise.all([import('../../src/api/moderation.js'), import('../../src/store.js')]);
  return { ...moderation, ...store };
}

const TOKEN = 'maintainer-token-1234';
const GUESS = 'guessed-token-5678';
const AUTH = { authorization: `Bearer ${TOKEN}`, maintainerToken: TOKEN };
const T1 = '2026-12-19T10:00:00.000Z';
const T2 = '2026-12-19T11:00:00.000Z';
const T3 = '2026-12-19T12:00:00.000Z';
const stored = (id, createdAt, status) => ({ id, author: 'Ada', content: `Notice ${id}`, status, createdAt });
const board = (createNoticeStore) =>
  createNoticeStore([stored('a', T1, 'pending'), stored('b', T2, 'approved'), stored('c', T3, 'rejected')]);

function assertNoSecrets(response) {
  const text = JSON.stringify(response);
  assert.ok(!text.includes(TOKEN) && !text.includes(GUESS), 'the response contains the token or the authorization value');
}

function assertError(response, status) {
  assert.equal(response.status, status);
  assert.deepEqual(Object.keys(response.body), ['error']);
  assert.equal(typeof response.body.error, 'string');
  assert.ok(response.body.error.length > 0, 'the error message is not empty');
  assertNoSecrets(response);
}

function assertUnauthorized(response) {
  assertError(response, 401);
  assert.deepEqual(response.headers, { 'WWW-Authenticate': 'Bearer' });
}

const refused = [undefined, {}, { authorization: `Bearer ${GUESS}`, maintainerToken: TOKEN }, { authorization: `Bearer ${TOKEN}` }];

test('isMaintainer accepts only the exact bearer token', async () => {
  const { isMaintainer } = await load();
  assert.equal(isMaintainer(`Bearer ${TOKEN}`, TOKEN), true);
  const wrong = [
    undefined,
    '',
    TOKEN,
    'Bearer',
    'Bearer ',
    `Bearer ${TOKEN}x`,
    `Bearer ${TOKEN.slice(0, -1)}`,
    `Bearer  ${TOKEN}`,
    `Basic ${TOKEN}`,
    `Bearer ${GUESS}`,
  ];
  for (const authorization of wrong) {
    assert.equal(isMaintainer(authorization, TOKEN), false, `accepted ${JSON.stringify(authorization)}`);
  }
});

test('isMaintainer is false when no token is configured', async () => {
  const { isMaintainer } = await load();
  for (const maintainerToken of [undefined, null, '']) {
    for (const authorization of [undefined, '', 'Bearer', 'Bearer ', 'Bearer undefined', 'Bearer null']) {
      assert.equal(isMaintainer(authorization, maintainerToken), false, `${JSON.stringify(authorization)} with ${maintainerToken}`);
    }
  }
});

test('listAllNotices refuses requests without a valid token', async () => {
  const { listAllNotices, createNoticeStore } = await load();
  const store = board(createNoticeStore);
  for (const auth of refused) assertUnauthorized(listAllNotices(store, auth));
});

test('listAllNotices shows the maintainer every notice, newest first', async () => {
  const { listAllNotices, createNoticeStore } = await load();
  const store = board(createNoticeStore);
  const response = listAllNotices(store, AUTH);
  assert.equal(response.status, 200);
  assert.deepEqual(response.body, [stored('c', T3, 'rejected'), stored('b', T2, 'approved'), stored('a', T1, 'pending')]);
});

test('setNoticeStatus approves and rejects notices', async () => {
  const { setNoticeStatus, createNoticeStore } = await load();
  const store = board(createNoticeStore);
  const approved = setNoticeStatus(store, 'a', { status: 'approved' }, AUTH);
  assert.equal(approved.status, 200);
  assert.deepEqual(approved.body, stored('a', T1, 'approved'));
  const rejected = setNoticeStatus(store, 'b', { status: 'rejected' }, AUTH);
  assert.equal(rejected.status, 200);
  assert.deepEqual(rejected.body, stored('b', T2, 'rejected'));
  assert.equal(store.get('a').status, 'approved');
  assert.equal(store.get('b').status, 'rejected');
});

test('setNoticeStatus answers 400 for any status other than approved or rejected', async () => {
  const { setNoticeStatus, createNoticeStore } = await load();
  const store = board(createNoticeStore);
  const bodies = [{ status: 'pending' }, { status: 'deleted' }, { status: 'APPROVED' }, { status: ['approved'] }, {}, null, undefined, 'approved'];
  for (const body of bodies) {
    assertError(setNoticeStatus(store, 'a', body, AUTH), 400);
  }
  assert.equal(store.get('a').status, 'pending');
});

test('setNoticeStatus answers 404 for an unknown id, after checking the status', async () => {
  const { setNoticeStatus, createNoticeStore } = await load();
  const store = board(createNoticeStore);
  assertError(setNoticeStatus(store, 'missing', { status: 'approved' }, AUTH), 404);
  assertError(setNoticeStatus(store, 'missing', { status: 'deleted' }, AUTH), 400);
});

test('setNoticeStatus checks the token before anything else and changes nothing without it', async () => {
  const { setNoticeStatus, createNoticeStore } = await load();
  const store = board(createNoticeStore);
  for (const auth of refused) {
    assertUnauthorized(setNoticeStatus(store, 'a', { status: 'approved' }, auth));
    assertUnauthorized(setNoticeStatus(store, 'missing', { status: 'approved' }, auth));
    assertUnauthorized(setNoticeStatus(store, 'a', { status: 'deleted' }, auth));
    assertUnauthorized(setNoticeStatus(store, 'a', null, auth));
  }
  assert.equal(store.get('a').status, 'pending');
});
