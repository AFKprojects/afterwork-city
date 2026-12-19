import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { Server } from 'node:http';
import { fileURLToPath } from 'node:url';
import { cardTests } from './card.js';

const test = cardTests('NB-09', ['src/server.js', 'src/start.js']);
const projectRoot = fileURLToPath(new URL('../../', import.meta.url));

async function load() {
  const [server, store, board] = await Promise.all([
    import('../../src/server.js'),
    import('../../src/store.js'),
    import('../../src/ui/noticeBoard.js'),
  ]);
  return { ...server, ...store, ...board };
}

const TOKEN = 'maintainer-token-1234';
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;
const T1 = '2026-12-19T10:00:00.000Z';
const T2 = '2026-12-19T11:00:00.000Z';
const T3 = '2026-12-19T12:00:00.000Z';
const stored = (id, createdAt, status) => ({ id, author: 'Ada', content: `Notice ${id}`, status, createdAt });
const JSON_TYPE = { 'Content-Type': 'application/json' };
const MAINTAINER = { ...JSON_TYPE, Authorization: `Bearer ${TOKEN}` };
const bytes = (text) => new TextEncoder().encode(text);

/** Starts the server on a free port, runs `fn` with its address and closes the server. */
async function withServer(server, fn) {
  await new Promise((resolve, reject) => {
    server.once('error', reject);
    server.listen(0, '127.0.0.1', resolve);
  });
  try {
    return await fn(`http://127.0.0.1:${server.address().port}`);
  } finally {
    const closed = new Promise((resolve) => server.close(resolve));
    server.closeAllConnections();
    await closed;
  }
}

async function call(url, init) {
  const response = await fetch(url, init);
  return { status: response.status, headers: response.headers, text: await response.text() };
}

function expectJson(response, status) {
  assert.equal(response.status, status, `expected ${status}, got ${response.status}: ${response.text}`);
  assert.equal(response.headers.get('content-type'), 'application/json; charset=utf-8');
  assert.equal(response.headers.get('x-content-type-options'), 'nosniff');
  return JSON.parse(response.text);
}

function expectError(response, status) {
  const body = expectJson(response, status);
  assert.deepEqual(Object.keys(body), ['error']);
  assert.equal(typeof body.error, 'string');
  assert.ok(body.error.length > 0, 'the error message is not empty');
  return body;
}

test('createServer returns an http.Server that is not listening yet', async () => {
  const { createServer } = await load();
  const server = createServer();
  assert.ok(server instanceof Server);
  assert.equal(server.listening, false);
});

test('GET / shows the approved notices as a page, newest first', async () => {
  const { createServer, createNoticeStore, renderNoticeBoard } = await load();
  const hidden = { ...stored('b', T2, 'pending'), content: 'Waiting for the maintainer' };
  const store = createNoticeStore([stored('a', T1, 'approved'), hidden, stored('c', T3, 'approved')]);
  await withServer(createServer({ store }), async (url) => {
    const response = await call(`${url}/`);
    assert.equal(response.status, 200);
    assert.equal(response.headers.get('content-type'), 'text/html; charset=utf-8');
    assert.equal(response.headers.get('content-security-policy'), "default-src 'none'");
    assert.equal(response.headers.get('x-content-type-options'), 'nosniff');
    assert.ok(response.text.startsWith('<!DOCTYPE html>'), 'the page starts with <!DOCTYPE html>');
    assert.ok(response.text.includes(renderNoticeBoard([store.get('c'), store.get('a')])), 'the page shows the board');
    assert.ok(!response.text.includes(hidden.content), 'the page hides pending notices');
    assert.doesNotMatch(response.text, /<script/i);
    assert.equal((await call(`${url}/?page=2`)).text, response.text, 'the query string is ignored');
  });
});

test('GET / shows the empty board', async () => {
  const { createServer, createNoticeStore, renderNoticeBoard } = await load();
  await withServer(createServer({ store: createNoticeStore() }), async (url) => {
    const response = await call(`${url}/`);
    assert.equal(response.status, 200);
    assert.ok(response.text.includes(renderNoticeBoard([])));
  });
});

test('the page never contains a script, even from a notice', async () => {
  const { createServer, createNoticeStore } = await load();
  const store = createNoticeStore([
    { id: 'x', author: '<script>alert(1)</script>', content: '<script>alert(2)</script>', status: 'approved', createdAt: T1 },
  ]);
  await withServer(createServer({ store }), async (url) => {
    const response = await call(`${url}/`);
    assert.equal(response.status, 200);
    assert.doesNotMatch(response.text, /<script/i);
  });
});

test('GET /api/notices lists the approved notices', async () => {
  const { createServer, createNoticeStore } = await load();
  const store = createNoticeStore([stored('a', T1, 'approved'), stored('b', T2, 'pending'), stored('c', T3, 'approved')]);
  await withServer(createServer({ store }), async (url) => {
    const expected = [
      { id: 'c', author: 'Ada', content: 'Notice c', createdAt: T3 },
      { id: 'a', author: 'Ada', content: 'Notice a', createdAt: T1 },
    ];
    assert.deepEqual(expectJson(await call(`${url}/api/notices`), 200), expected);
    assert.deepEqual(expectJson(await call(`${url}/api/notices?limit=1`), 200), expected, 'the query string is ignored');
  });
});

test('POST /api/notices adds a pending notice', async () => {
  const { createServer, createNoticeStore } = await load();
  const store = createNoticeStore();
  await withServer(createServer({ store }), async (url) => {
    const body = JSON.stringify({ author: 'Ada', content: 'Quiz night.' });
    const created = expectJson(await call(`${url}/api/notices`, { method: 'POST', headers: JSON_TYPE, body }), 201);
    assert.match(created.id, UUID);
    assert.equal(created.status, 'pending');
    assert.equal(created.content, 'Quiz night.');
    assert.deepEqual(store.get(created.id), created);
    const headers = { 'Content-Type': 'application/json; charset=utf-8' };
    expectJson(await call(`${url}/api/notices`, { method: 'POST', headers, body }), 201);
    assert.equal(store.list().length, 2);
  });
});

test('POST /api/notices answers 400 with the invalid field', async () => {
  const { createServer, createNoticeStore } = await load();
  const store = createNoticeStore();
  await withServer(createServer({ store }), async (url) => {
    const body = JSON.stringify({ author: '', content: 'Hello' });
    const answer = expectJson(await call(`${url}/api/notices`, { method: 'POST', headers: JSON_TYPE, body }), 400);
    assert.equal(answer.field, 'author');
    assert.equal(typeof answer.error, 'string');
    assert.deepEqual(store.list(), []);
  });
});

test('POST and PUT need a JSON content type', async () => {
  const { createServer, createNoticeStore } = await load();
  const store = createNoticeStore([stored('a', T1, 'pending')]);
  await withServer(createServer({ store, maintainerToken: TOKEN }), async (url) => {
    const notice = bytes(JSON.stringify({ author: 'Ada', content: 'Hello' }));
    const status = bytes(JSON.stringify({ status: 'approved' }));
    const auth = { Authorization: `Bearer ${TOKEN}` };
    for (const type of [{}, { 'Content-Type': 'text/plain' }]) {
      expectError(await call(`${url}/api/notices`, { method: 'POST', headers: type, body: notice }), 415);
      expectError(await call(`${url}/api/notices/a/status`, { method: 'PUT', headers: { ...type, ...auth }, body: status }), 415);
    }
    assert.deepEqual(store.list(), [stored('a', T1, 'pending')]);
  });
});

test('a body over 4096 bytes gets 413', async () => {
  const { createServer, createNoticeStore } = await load();
  const store = createNoticeStore();
  await withServer(createServer({ store }), async (url) => {
    const post = (body) => call(`${url}/api/notices`, { method: 'POST', headers: JSON_TYPE, body });
    const empty = JSON.stringify({ author: 'Ada', content: 'Hi', padding: '' });
    const exact = JSON.stringify({ author: 'Ada', content: 'Hi', padding: 'x'.repeat(4096 - empty.length) });
    const over = JSON.stringify({ author: 'Ada', content: 'Hi', padding: 'x'.repeat(4097 - empty.length) });
    const wide = JSON.stringify({ author: 'Ada', content: 'Hi', padding: 'é'.repeat(2100) });
    assert.equal(Buffer.byteLength(exact), 4096);
    assert.equal(Buffer.byteLength(over), 4097);
    assert.ok(wide.length < 4096 && Buffer.byteLength(wide) > 4096);
    expectError(await post(over), 413);
    expectError(await post(wide), 413);
    assert.deepEqual(store.list(), []);
    expectJson(await post(exact), 201);
  });
});

test('a body that is not valid JSON gets 400', async () => {
  const { createServer, createNoticeStore } = await load();
  const store = createNoticeStore();
  await withServer(createServer({ store }), async (url) => {
    for (const body of ['{"author": "Ada",', '', 'not json']) {
      expectError(await call(`${url}/api/notices`, { method: 'POST', headers: JSON_TYPE, body }), 400);
    }
    assert.deepEqual(store.list(), []);
  });
});

test('GET /api/notices/all needs the maintainer token', async () => {
  const { createServer, createNoticeStore } = await load();
  const store = createNoticeStore([stored('a', T1, 'pending'), stored('b', T2, 'approved')]);
  await withServer(createServer({ store, maintainerToken: TOKEN }), async (url) => {
    for (const headers of [{}, { Authorization: 'Bearer wrong-token' }]) {
      const response = await call(`${url}/api/notices/all`, { headers });
      expectJson(response, 401);
      assert.equal(response.headers.get('www-authenticate'), 'Bearer');
      assert.ok(!response.text.includes(TOKEN) && !response.text.includes('wrong-token'));
    }
    const all = await call(`${url}/api/notices/all`, { headers: { Authorization: `Bearer ${TOKEN}` } });
    assert.deepEqual(expectJson(all, 200), [stored('b', T2, 'approved'), stored('a', T1, 'pending')]);
  });
});

test('PUT /api/notices/:id/status lets only the maintainer moderate', async () => {
  const { createServer, createNoticeStore } = await load();
  const store = createNoticeStore([stored('a', T1, 'pending')]);
  await withServer(createServer({ store, maintainerToken: TOKEN }), async (url) => {
    const put = (path, headers, body) => call(`${url}${path}`, { method: 'PUT', headers, body: JSON.stringify(body) });
    const refused = await put('/api/notices/a/status', JSON_TYPE, { status: 'approved' });
    expectJson(refused, 401);
    assert.equal(refused.headers.get('www-authenticate'), 'Bearer');
    assert.equal(store.get('a').status, 'pending');
    expectJson(await put('/api/notices/a/status', MAINTAINER, { status: 'deleted' }), 400);
    expectJson(await put('/api/notices/missing/status', MAINTAINER, { status: 'approved' }), 404);
    assert.deepEqual(expectJson(await put('/api/notices/a/status', MAINTAINER, { status: 'approved' }), 200), stored('a', T1, 'approved'));
    assert.equal(store.get('a').status, 'approved');
    assert.equal(expectJson(await call(`${url}/api/notices`), 200).length, 1, 'the approved notice is public');
  });
});

test('the id is one path segment, decoded after the path is split', async () => {
  const { createServer, createNoticeStore } = await load();
  const id = 'a b/ć?';
  const store = createNoticeStore([stored(id, T1, 'pending')]);
  await withServer(createServer({ store, maintainerToken: TOKEN }), async (url) => {
    const body = JSON.stringify({ status: 'approved' });
    const path = `/api/notices/${encodeURIComponent(id)}/status`;
    expectJson(await call(`${url}${path}`, { method: 'PUT', headers: MAINTAINER, body }), 200);
    assert.equal(store.get(id).status, 'approved');
    expectError(await call(`${url}/api/notices/%E0%A4%A/status`, { method: 'PUT', headers: MAINTAINER, body }), 400);
    expectError(await call(`${url}/api/notices/a/b/status`, { method: 'PUT', headers: MAINTAINER, body }), 404);
  });
});

test('the id and the body are checked before the maintainer token', async () => {
  const { createServer, createNoticeStore } = await load();
  const store = createNoticeStore([stored('a', T1, 'pending')]);
  await withServer(createServer({ store, maintainerToken: TOKEN }), async (url) => {
    const put = (path, headers, body) => call(`${url}${path}`, { method: 'PUT', headers, body });
    const text = { 'Content-Type': 'text/plain' };
    expectError(await put('/api/notices/a/status', text, bytes(JSON.stringify({ status: 'approved' }))), 415);
    expectError(await put('/api/notices/a/status', JSON_TYPE, '{"status":'), 400);
    expectError(await put('/api/notices/a/status', JSON_TYPE, JSON.stringify({ status: 'approved', padding: 'x'.repeat(5000) })), 413);
    expectError(await put('/api/notices/%E0%A4%A/status', text, bytes('{}')), 400);
    assert.equal(store.get('a').status, 'pending');
  });
});

test('a known path with another method gets 405 and an Allow header', async () => {
  const { createServer, createNoticeStore } = await load();
  await withServer(createServer({ store: createNoticeStore(), maintainerToken: TOKEN }), async (url) => {
    const cases = [
      ['/', 'DELETE', ['GET']],
      ['/', 'POST', ['GET']],
      ['/api/notices', 'PUT', ['GET', 'POST']],
      ['/api/notices', 'DELETE', ['GET', 'POST']],
      ['/api/notices/all', 'POST', ['GET']],
      ['/api/notices/a/status', 'GET', ['PUT']],
      ['/api/notices/a/status', 'POST', ['PUT']],
    ];
    for (const [path, method, allowed] of cases) {
      const response = await call(`${url}${path}`, { method });
      expectError(response, 405);
      const allow = (response.headers.get('allow') ?? '').split(',').map((part) => part.trim());
      assert.deepEqual(allow.sort(), [...allowed].sort(), `Allow for ${method} ${path}`);
    }
    const big = await call(`${url}/api/notices`, { method: 'DELETE', body: bytes('x'.repeat(10_000)) });
    expectError(big, 405);
  });
});

test('an unknown path gets 404', async () => {
  const { createServer, createNoticeStore } = await load();
  await withServer(createServer({ store: createNoticeStore() }), async (url) => {
    for (const path of ['/nope', '/api', '/api/notices/a', '/api/notices/a/b/status', '/index.html']) {
      expectError(await call(`${url}${path}`), 404);
    }
    expectError(await call(`${url}/nope`, { method: 'POST', headers: JSON_TYPE, body: '{}' }), 404);
  });
});

test('an unexpected error gets 500 without details, and the server keeps working', async () => {
  const { createServer } = await load();
  let calls = 0;
  const store = {
    list() {
      calls += 1;
      if (calls === 1) throw new Error('secret detail from the store');
      return [];
    },
    get: () => null,
    add: (notice) => ({ ...notice }),
    setStatus: () => null,
  };
  await withServer(createServer({ store }), async (url) => {
    const failed = await call(`${url}/api/notices`);
    expectError(failed, 500);
    assert.ok(!failed.text.includes('secret detail'), 'the answer hides the details');
    assert.deepEqual(expectJson(await call(`${url}/api/notices`), 200), []);
  });
});

test('without options the server has its own empty store', async () => {
  const { createServer } = await load();
  const one = createServer({ maintainerToken: TOKEN });
  const two = createServer({ maintainerToken: TOKEN });
  const auth = { headers: { Authorization: `Bearer ${TOKEN}` } };
  await withServer(one, async (urlOne) => {
    await withServer(two, async (urlTwo) => {
      const body = JSON.stringify({ author: 'Ada', content: 'Hello' });
      expectJson(await call(`${urlOne}/api/notices`, { method: 'POST', headers: JSON_TYPE, body }), 201);
      assert.equal(expectJson(await call(`${urlOne}/api/notices/all`, auth), 200).length, 1);
      assert.deepEqual(expectJson(await call(`${urlTwo}/api/notices/all`, auth), 200), []);
    });
  });
});

test('the maintainer token is read from NOTICE_BOARD_TOKEN when createServer is called', async () => {
  const { createServer, createNoticeStore } = await load();
  const saved = process.env.NOTICE_BOARD_TOKEN;
  try {
    process.env.NOTICE_BOARD_TOKEN = 'token-from-env';
    const server = createServer({ store: createNoticeStore() });
    process.env.NOTICE_BOARD_TOKEN = 'token-set-later';
    await withServer(server, async (url) => {
      const as = (token) => ({ headers: { Authorization: `Bearer ${token}` } });
      expectJson(await call(`${url}/api/notices/all`, as('token-from-env')), 200);
      expectJson(await call(`${url}/api/notices/all`, as('token-set-later')), 401);
    });
    delete process.env.NOTICE_BOARD_TOKEN;
    await withServer(createServer({ store: createNoticeStore() }), async (url) => {
      for (const authorization of ['Bearer ', 'Bearer undefined']) {
        expectJson(await call(`${url}/api/notices/all`, { headers: { Authorization: authorization } }), 401);
      }
    });
  } finally {
    if (saved === undefined) delete process.env.NOTICE_BOARD_TOKEN;
    else process.env.NOTICE_BOARD_TOKEN = saved;
  }
});

/** Runs src/start.js and waits for the line with its address. */
async function startProcess(env) {
  const child = spawn(process.execPath, ['src/start.js'], { cwd: projectRoot, env, stdio: ['ignore', 'pipe', 'pipe'] });
  let output = '';
  const collect = (chunk) => {
    output += chunk;
  };
  child.stdout.setEncoding('utf8').on('data', collect);
  child.stderr.setEncoding('utf8').on('data', collect);
  try {
    const url = await new Promise((resolve, reject) => {
      const timer = setTimeout(() => reject(new Error(`no address within 10 s, output: ${output}`)), 10_000);
      child.stdout.on('data', () => {
        const match = output.match(/^Notice board listening on (http:\/\/\S+?)\r?$/m);
        if (match) {
          clearTimeout(timer);
          resolve(match[1]);
        }
      });
      child.once('exit', (code) => {
        clearTimeout(timer);
        reject(new Error(`src/start.js exited with code ${code}, output: ${output}`));
      });
    });
    return { child, url };
  } catch (error) {
    child.kill();
    throw error;
  }
}

async function stopProcess(child) {
  if (child.exitCode !== null || child.signalCode !== null) return;
  const exited = once(child, 'exit');
  child.kill();
  await exited;
}

test('start.js listens on PORT and HOST and prints its address', async () => {
  await load();
  const { child, url } = await startProcess({ ...process.env, PORT: '0', HOST: '127.0.0.1', NOTICE_BOARD_TOKEN: TOKEN });
  try {
    assert.match(url, /^http:\/\/127\.0\.0\.1:[1-9]\d*$/);
    assert.deepEqual(expectJson(await call(`${url}/api/notices`), 200), []);
    const all = await call(`${url}/api/notices/all`, { headers: { Authorization: `Bearer ${TOKEN}` } });
    assert.deepEqual(expectJson(all, 200), [], 'the token comes from NOTICE_BOARD_TOKEN');
  } finally {
    await stopProcess(child);
  }
});

test('start.js listens on 127.0.0.1 when HOST is not set', async () => {
  await load();
  const env = { ...process.env, PORT: '0' };
  delete env.HOST;
  const { child, url } = await startProcess(env);
  try {
    assert.match(url, /^http:\/\/127\.0\.0\.1:[1-9]\d*$/);
    assert.equal((await call(`${url}/`)).status, 200);
  } finally {
    await stopProcess(child);
  }
});
