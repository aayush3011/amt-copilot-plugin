import assert from 'node:assert/strict';
import { createHash, randomUUID } from 'node:crypto';
import { constants, readFileSync } from 'node:fs';
import { createRequire, syncBuiltinESMExports } from 'node:module';
import { lstat, mkdir, readFile, readdir, rm, symlink, utimes, writeFile } from 'node:fs/promises';
import { join, resolve } from 'node:path';
import test from 'node:test';
import {
  QUEUE_LIMITS, clearCaptureQueue, clearSkippedReply, conversationKey, enqueueClose, enqueueTurn, enqueueTurns, flushCaptures, markSkippedReply,
  queueDirectory, startCaptureFlush, takeSkippedReply,
} from '../src/capture-queue.mjs';

const gatewayBase = 'https://memory.example.test';
// The sign-in generation paces retries; the account binding owns the queued turns.
const generation = '11111111-2222-4333-8444-555555555555';
const otherGeneration = '99999999-2222-4333-8444-555555555555';
const account = createHash('sha256').update('fixture-account').digest('hex');
const otherAccount = createHash('sha256').update('other-account').digest('hex');
const sealing = {
  async protect(text) { return { version: 1, scheme: 'fixture', data: Buffer.from(text).toString('base64') }; },
  async unprotect(value) { return Buffer.from(value.data, 'base64').toString('utf8'); },
};

async function setup(t) {
  const dir = resolve('test', `.queue-fixture-${randomUUID()}`);
  await mkdir(dir, { recursive: true });
  t.after(() => rm(dir, { recursive: true, force: true }));
  const stateDir = join(dir, 'state');
  const requests = [];
  // Every request in the order it was made, turns as `capture:<thread>`, ends as `close:<thread>` and reads of a
  // close's result as `status:<thread>`.
  const events = [];
  const closes = [];
  const statuses = [];
  let identity = { binding: account, generation, tenantId: 'fixture-tenant', accountBound: true };
  let respond = async () => ({ status: 'succeeded' });
  let respondToClose = async () => ({ request_id: 'fixture-close', kind: 'close_thread', status: 'queued' });
  let respondToStatus = async (_thread, requestId) => ({ request_id: requestId, kind: 'close_thread', status: 'succeeded' });
  const client = {
    config: { stateDir, gatewayBase },
    async captureIdentity() { return identity; },
    async capture(turn, options) {
      requests.push({ thread: turn.thread_id, items: turn.items.map(item => `${item.role}:${item.content}`), ...options });
      events.push(`capture:${turn.thread_id}`);
      return respond(turn, options);
    },
    async closeThread(threadId, options) {
      closes.push({ thread: threadId, ...options });
      events.push(`close:${threadId}`);
      return respondToClose(threadId, options);
    },
    async closeThreadStatus(threadId, requestId, options) {
      statuses.push({ thread: threadId, requestId, ...options });
      events.push(`status:${threadId}`);
      return respondToStatus(threadId, requestId, options);
    },
  };
  const add = (threadId, role, content, extra = {}) => enqueueTurn({
    stateDir, gatewayBase, protection: sealing, account, threadId, role, content, ...extra,
  });
  const close = (threadId, extra = {}) => enqueueClose({ stateDir, gatewayBase, protection: sealing, account, threadId, ...extra });
  const flush = (extra = {}) => flushCaptures({ client, protectionFor: () => sealing, ...extra });
  const files = async () => {
    try { return (await readdir(queueDirectory(stateDir))).filter(name => /^\d{16}-[a-f\d]{8}\.json$/.test(name)).sort(); }
    catch (error) { if (error.code === 'ENOENT') return []; throw error; }
  };
  return {
    dir, stateDir, client, requests, events, closes, statuses, add, close, flush, files,
    respondWith(handler) { respond = handler; },
    respondToClose(handler) { respondToClose = handler; },
    respondToStatus(handler) { respondToStatus = handler; },
    signIn(value) { identity = value; },
  };
}

test('queued turns are sealed, permission-restricted and named without session IDs', async t => {
  const q = await setup(t);
  await q.add('mh:claude:SECRET_SESSION_ID', 'user', 'PLAINTEXT_PROMPT_MARKER');
  const [name] = await q.files();
  assert.match(name, /^\d{16}-[a-f\d]{8}\.json$/);
  const path = join(queueDirectory(q.stateDir), name);
  const raw = await readFile(path, 'utf8');
  assert.ok(!/PLAINTEXT_PROMPT_MARKER|SECRET_SESSION_ID/.test(raw));
  assert.deepEqual(Object.keys(JSON.parse(raw)).sort(), ['account', 'gateway', 'sealed', 'thread', 'version']);
  if (process.platform !== 'win32') {
    assert.equal((await lstat(path)).mode & 0o777, 0o600);
    assert.equal((await lstat(queueDirectory(q.stateDir))).mode & 0o777, 0o700);
  }
});

test('each thread is sent in queue order as one batch, with a stable idempotency key', async t => {
  const q = await setup(t);
  await q.add('thread-a', 'user', 'A1');
  await q.add('thread-b', 'user', 'B1');
  await q.add('thread-a', 'agent', 'A2');
  await q.add('thread-b', 'agent', 'B2');
  await q.add('thread-a', 'user', 'A3');
  const summary = await q.flush();
  assert.equal(summary.sent, 5);
  assert.deepEqual(q.requests.map(({ thread, items }) => [thread, items]), [
    ['thread-a', ['user:A1', 'agent:A2', 'user:A3']],
    ['thread-b', ['user:B1', 'agent:B2']],
  ]);
  assert.ok(q.requests.every(request => /^mh-capture-[a-f\d]{64}$/.test(request.idempotencyKey) && request.binding === account));
  assert.notEqual(q.requests[0].idempotencyKey, q.requests[1].idempotencyKey);
  assert.deepEqual(await q.files(), []);
  assert.deepEqual(await q.flush(), { sent: 0, dropped: 0, closed: 0, error: null, busy: false, generation });
});

test('a failed send keeps the thread blocked in order and later resends the same batch first', async t => {
  const q = await setup(t);
  await q.add('thread-a', 'user', 'A1');
  await q.add('thread-a', 'agent', 'A2');
  await q.add('thread-b', 'user', 'B1');
  q.respondWith(async () => { throw Object.assign(new Error('timed out'), { code: 'REQUEST_TIMEOUT' }); });
  const failed = await q.flush();
  assert.equal(failed.error, 'timeout');
  assert.equal(q.requests.length, 1);
  assert.equal((await q.files()).length, 3);
  await q.add('thread-a', 'user', 'A3');
  q.respondWith(async () => ({}));
  await q.flush();
  assert.deepEqual(q.requests.slice(1).map(({ items }) => items), [['user:A1', 'agent:A2'], ['user:A3'], ['user:B1']]);
  // The retry reuses the failed request's key, so a gateway that did accept it replays instead of duplicating.
  assert.equal(q.requests[1].idempotencyKey, q.requests[0].idempotencyKey);
  assert.deepEqual(await q.files(), []);
});

test('a refused batch is resent one turn at a time so only the refused turn is dropped', async t => {
  const q = await setup(t);
  for (const content of ['one', 'BAD', 'three']) await q.add('thread-a', 'user', content);
  q.respondWith(async turn => {
    if (turn.items.some(item => item.content === 'BAD')) throw Object.assign(new Error('rejected'), { status: 422 });
    return {};
  });
  const summary = await q.flush();
  assert.deepEqual({ sent: summary.sent, dropped: summary.dropped, error: summary.error }, { sent: 2, dropped: 1, error: null });
  assert.deepEqual(q.requests.map(({ items }) => items), [['user:one', 'user:BAD', 'user:three'], ['user:one'], ['user:BAD'], ['user:three']]);
  assert.deepEqual(await q.files(), []);
});

test('the queue is bounded: the oldest turns make room, never the batch being sent, and expired turns are dropped', async t => {
  const q = await setup(t);
  for (let index = 0; index < QUEUE_LIMITS.maxEntries; index++) await q.add('thread-a', 'user', `turn ${index}`);
  const names = await q.files();
  assert.equal(names.length, QUEUE_LIMITS.maxEntries);
  // An interrupted run was sending the two oldest turns; making room must not split that batch.
  const { thread } = JSON.parse(await readFile(join(queueDirectory(q.stateDir), names[0]), 'utf8'));
  const key = `mh-capture-${'a'.repeat(64)}`;
  await writeFile(join(queueDirectory(q.stateDir), `sending-${thread}.json`), JSON.stringify({ version: 1, thread, key, files: names.slice(0, 2) }));
  for (let index = QUEUE_LIMITS.maxEntries; index < QUEUE_LIMITS.maxEntries + 5; index++) await q.add('thread-a', 'user', `turn ${index}`);
  const after = await q.files();
  assert.equal(after.length, QUEUE_LIMITS.maxEntries);
  assert.deepEqual(after.slice(0, 2), names.slice(0, 2));
  await q.flush();
  assert.deepEqual(q.requests[0].items, ['user:turn 0', 'user:turn 1']);
  assert.equal(q.requests[0].idempotencyKey, key);
  assert.equal(q.requests[1].items[0], 'user:turn 7');
  assert.equal(q.requests.flatMap(request => request.items).length, QUEUE_LIMITS.maxEntries);
  assert.ok(q.requests.every(request => request.items.length <= QUEUE_LIMITS.batchItems));
  const large = 'x'.repeat(60 * 1024);
  for (let index = 0; index < 60; index++) await q.add('thread-b', 'agent', large);
  const sizes = await Promise.all((await q.files()).map(async name => (await lstat(join(queueDirectory(q.stateDir), name))).size));
  assert.ok(sizes.reduce((sum, size) => sum + size, 0) <= QUEUE_LIMITS.maxBytes);
  let now = Date.now();
  await q.add('thread-c', 'user', 'old turn', { clock: () => now });
  now += QUEUE_LIMITS.maxAgeMs + 60_000;
  q.requests.length = 0;
  await q.add('thread-c', 'user', 'new turn', { clock: () => now });
  await q.flush({ clock: () => now });
  assert.ok(!q.requests.some(request => request.items.includes('user:old turn')));
  assert.ok(q.requests.some(request => request.items.includes('user:new turn')));
});

test('turns stay with their account: a new sign-in to it sends them, another account or a sign-out discards them', async t => {
  const q = await setup(t);
  await q.add('thread-a', 'user', 'Queued before signing in again.');
  q.signIn({ binding: account, generation: otherGeneration, tenantId: 'fixture-tenant', accountBound: true });
  assert.equal((await q.flush()).sent, 1);
  assert.deepEqual(q.requests.map(({ items, binding }) => [items, binding]), [[['user:Queued before signing in again.'], account]]);
  await q.add('thread-a', 'user', 'Queued before switching accounts.');
  q.signIn({ binding: otherAccount, generation, tenantId: 'fixture-tenant', accountBound: true });
  assert.equal((await q.flush()).dropped, 1);
  assert.equal(q.requests.length, 1);
  await q.add('thread-a', 'user', 'Queued before signing out.', { account: otherAccount });
  q.signIn(null);
  assert.equal((await q.flush()).dropped, 1);
  assert.deepEqual(await q.files(), []);
  assert.equal(q.requests.length, 1);
  q.signIn({ binding: account, generation, tenantId: 'fixture-tenant', accountBound: true });
  await q.add('thread-a', 'user', 'Cleared by logout.');
  await clearCaptureQueue(q.stateDir);
  assert.deepEqual(await q.files(), []);
});

test('turns for another deployment are left for it, and unreadable turns are dropped', async t => {
  const q = await setup(t);
  await enqueueTurn({ stateDir: q.stateDir, gatewayBase: 'https://other.example.test', protection: sealing, account, threadId: 'thread-x', role: 'user', content: 'Other gateway.' });
  await q.add('thread-a', 'user', 'Unreadable.');
  await q.add('thread-a', 'agent', 'Readable.');
  const unreadable = { ...sealing, async unprotect(value) {
    const text = await sealing.unprotect(value);
    if (text.includes('Unreadable.')) throw new Error('tampered');
    return text;
  } };
  const summary = await q.flush({ protectionFor: () => unreadable });
  assert.deepEqual({ sent: summary.sent, dropped: summary.dropped }, { sent: 1, dropped: 1 });
  assert.deepEqual(q.requests.map(({ items }) => items), [['agent:Readable.']]);
  assert.equal((await q.files()).length, 1);
});

test('after a conversation fails only it waits: others, session boundaries and new sign-ins still start a sender', async t => {
  const q = await setup(t);
  let now = Date.now();
  const clock = () => now;
  let launches = 0;
  const launch = async () => { launches++; };
  const a = conversationKey(gatewayBase, 'thread-a');
  const b = conversationKey(gatewayBase, 'thread-b');
  const start = options => startCaptureFlush({ stateDir: q.stateDir, generation, clock, launch, ...options });
  assert.equal(await start({ conversation: a, queued: true }), false);
  await q.add('thread-a', 'user', 'Pending.');
  q.respondWith(async () => { throw Object.assign(new Error('unavailable'), { status: 503 }); });
  assert.equal((await q.flush({ clock })).error, 'server');
  // The failed conversation's hooks, and hooks that queued nothing, wait; a turn queued elsewhere goes now.
  assert.equal(await start({ conversation: a, queued: true }), false);
  assert.equal(await start({ conversation: b }), false);
  assert.equal(await start({ conversation: b, queued: true }), true);
  assert.equal(await start({ conversation: a, queued: true, force: true }), true);
  assert.equal(await start({ conversation: a, queued: true, generation: otherGeneration }), true);
  now += QUEUE_LIMITS.retryBaseMs + 1;
  assert.equal(await start({ conversation: a, queued: true }), true);
  assert.equal(await start({ conversation: b }), true);
  assert.equal(launches, 5);
  // A failure that would meet every conversation makes every hook wait.
  q.respondWith(async () => { throw Object.assign(new Error('offline'), { code: 'NETWORK_ERROR' }); });
  assert.equal((await q.flush({ clock })).error, 'transport');
  const status = JSON.parse(await readFile(join(queueDirectory(q.stateDir), 'status.json'), 'utf8'));
  assert.equal(status.run.error, 'transport');
  assert.equal(await start({ conversation: b, queued: true }), false);
  now += QUEUE_LIMITS.retryBaseMs + 1;
  assert.equal(await start({ conversation: b, queued: true }), true);
  q.respondWith(async () => ({}));
  await q.flush({ clock });
  await assert.rejects(readFile(join(queueDirectory(q.stateDir), 'status.json')), { code: 'ENOENT' });
});

test('one sender runs at a time, and a crashed sender\'s lease expires', async t => {
  const q = await setup(t);
  await q.add('thread-a', 'user', 'Pending.');
  const lease = join(queueDirectory(q.stateDir), 'flush.lock');
  await writeFile(lease, '');
  let launches = 0;
  assert.equal(await startCaptureFlush({ stateDir: q.stateDir, generation, launch: async () => { launches++; } }), false);
  assert.equal((await q.flush()).busy, true);
  assert.equal(q.requests.length, 0);
  const stale = new Date(Date.now() - QUEUE_LIMITS.leaseMs - 1000);
  await utimes(lease, stale, stale);
  assert.equal(await startCaptureFlush({ stateDir: q.stateDir, generation, launch: async () => { launches++; } }), true);
  assert.equal((await q.flush()).sent, 1);
  assert.equal(launches, 1);
  await assert.rejects(lstat(lease), { code: 'ENOENT' });
});

test('linked queue entries and directories are never followed', { skip: process.platform === 'win32' }, async t => {
  const q = await setup(t);
  await q.add('thread-a', 'user', 'Real turn.');
  const outside = join(q.dir, 'outside.json');
  await writeFile(outside, 'UNRELATED');
  await symlink(outside, join(queueDirectory(q.stateDir), '0000000000000001-deadbeef.json'));
  await q.flush();
  assert.equal(await readFile(outside, 'utf8'), 'UNRELATED');
  assert.deepEqual(q.requests.map(({ items }) => items), [['user:Real turn.']]);
  const linked = await setup(t);
  const target = join(linked.dir, 'elsewhere');
  await mkdir(target);
  await mkdir(linked.stateDir);
  await symlink(target, queueDirectory(linked.stateDir));
  await assert.rejects(linked.add('thread-a', 'user', 'Never written.'), { code: 'UNSAFE_STATE' });
  assert.deepEqual(await readdir(target), []);
  await assert.rejects(clearCaptureQueue(linked.stateDir), /unsafe-directory/);
  assert.equal((await linked.flush()).error, 'unsafe-directory');
  assert.deepEqual(await readdir(target), []);
});

test('a sender with nothing queued creates no state', async t => {
  const q = await setup(t);
  assert.deepEqual(await q.flush(), { sent: 0, dropped: 0, closed: 0, error: null, busy: false, generation: null });
  await assert.rejects(lstat(q.stateDir), { code: 'ENOENT' });
});

test('invalid turns are refused before anything is written', async t => {
  const q = await setup(t);
  for (const [role, content, extra] of [['system', 'x'], ['user', ''], ['user', '   '], ['user', 'x'.repeat(QUEUE_LIMITS.contentBytes + 1)],
    ['user', 'x', { account: 'not-an-account' }], ['user', 'x', { threadId: '' }]]) {
    await assert.rejects(q.add('thread-a', role, content, extra), /invalid-turn/);
  }
  assert.deepEqual(await q.files(), []);
});

test('a batch the gateway accepted is not resent when the sender stopped while removing it', async t => {
  const q = await setup(t);
  await q.add('thread-a', 'user', 'A1');
  await q.add('thread-a', 'agent', 'A2');
  const names = await q.files();
  const { thread } = JSON.parse(await readFile(join(queueDirectory(q.stateDir), names[0]), 'utf8'));
  await writeFile(join(queueDirectory(q.stateDir), `sending-${thread}.json`),
    JSON.stringify({ version: 1, thread, key: `mh-capture-${'b'.repeat(64)}`, files: names }));
  await rm(join(queueDirectory(q.stateDir), names[0]));
  await q.flush();
  assert.equal(q.requests.length, 0);
  assert.deepEqual(await q.files(), []);
  await assert.rejects(lstat(join(queueDirectory(q.stateDir), `sending-${thread}.json`)), { code: 'ENOENT' });
});

test('after a refusal each turn is retried on its own with its own key', async t => {
  const q = await setup(t);
  for (const content of ['one', 'BAD', 'three']) await q.add('thread-a', 'user', content);
  let offline = false;
  q.respondWith(async turn => {
    if (turn.items.some(item => item.content === 'BAD')) throw Object.assign(new Error('rejected'), { status: 422 });
    if (offline) throw Object.assign(new Error('timed out'), { code: 'REQUEST_TIMEOUT' });
    return {};
  });
  offline = true;
  assert.equal((await q.flush()).error, 'timeout');
  assert.deepEqual(q.requests.map(({ items }) => items), [['user:one', 'user:BAD', 'user:three'], ['user:one']]);
  offline = false;
  await q.flush();
  assert.deepEqual(q.requests.slice(2).map(({ items }) => items), [['user:one'], ['user:BAD', 'user:three'], ['user:BAD'], ['user:three']]);
  // The single that timed out is resent with the same key, so an accepted copy is replayed.
  assert.equal(q.requests[2].idempotencyKey, q.requests[1].idempotencyKey);
  assert.deepEqual(await q.files(), []);
});

test('an unavailable credential store or unreadable sign-in keeps queued turns for later', async t => {
  const q = await setup(t);
  await q.add('thread-a', 'user', 'Keep me.');
  const locked = {
    async protect() { throw Object.assign(new Error('locked'), { code: 'SECURE_CACHE_UNAVAILABLE' }); },
    async unprotect() { throw Object.assign(new Error('locked'), { code: 'SECURE_CACHE_UNAVAILABLE' }); },
  };
  assert.equal((await q.flush({ protectionFor: () => locked })).error, 'protection');
  assert.equal((await q.files()).length, 1);
  q.client.captureIdentity = async () => { throw Object.assign(new Error('unreadable'), { code: 'STATE_IO_ERROR' }); };
  assert.equal((await q.flush()).error, 'sign-in');
  assert.equal((await q.files()).length, 1);
  q.client.captureIdentity = async () => ({ binding: account, generation, tenantId: 'fixture-tenant', accountBound: true });
  assert.equal((await q.flush()).sent, 1);
});

test('nothing is queued once the sign-in has changed, even if it changed while sealing', async t => {
  const q = await setup(t);
  await assert.rejects(q.add('thread-a', 'user', 'After logout.', { confirm: async () => false }), /signed-out/);
  await assert.rejects(q.add('thread-a', 'user', 'Unknown state.', { confirm: async () => { throw new Error('io'); } }), /signed-out/);
  assert.deepEqual(await q.files(), []);
  await q.add('thread-a', 'user', 'Still signed in.', { confirm: async () => true });
  assert.equal((await q.files()).length, 1);
});

test('a turn queued while the sender finds nothing to send is not stranded', async t => {
  const q = await setup(t);
  await enqueueTurn({ stateDir: q.stateDir, gatewayBase: 'https://other.example.test', protection: sealing, account, threadId: 'thread-x', role: 'user', content: 'Other gateway.' });
  let calls = 0;
  q.client.captureIdentity = async () => {
    // After the sender listed the queue, a hook queues a turn and sees the lease held, so it starts no sender.
    if (++calls === 1) {
      await q.add('thread-a', 'user', 'Arrived meanwhile.');
      assert.equal(await startCaptureFlush({ stateDir: q.stateDir, generation, launch: async () => assert.fail('lease is held') }), false);
    }
    return { binding: account, generation, tenantId: 'fixture-tenant', accountBound: true };
  };
  const summary = await q.flush();
  assert.equal(calls, 2);
  assert.equal(summary.sent, 1);
  assert.deepEqual(q.requests.map(({ items }) => items), [['user:Arrived meanwhile.']]);
});

test('a turn that fails to open once is retried before it is treated as damaged', async t => {
  const q = await setup(t);
  await q.add('thread-a', 'user', 'Flaky store.');
  let failures = 1;
  const flaky = { ...sealing, async unprotect(value) {
    if (failures-- > 0) throw Object.assign(new Error('transient'), { code: 'SECURE_CACHE_UNAVAILABLE' });
    return sealing.unprotect(value);
  } };
  const summary = await q.flush({ protectionFor: () => flaky });
  assert.deepEqual({ sent: summary.sent, dropped: summary.dropped }, { sent: 1, dropped: 0 });
});

test('logout waits for an enqueue holding the queue lock, then purges', async t => {
  const q = await setup(t);
  await q.add('thread-a', 'user', 'Queued.');
  const lock = join(queueDirectory(q.stateDir), 'queue.lock');
  await writeFile(lock, '');
  let cleared = false;
  const clearing = clearCaptureQueue(q.stateDir).then(() => { cleared = true; });
  await new Promise(resolve => setTimeout(resolve, 150));
  assert.equal(cleared, false);
  assert.equal((await q.files()).length, 1);
  await rm(lock);
  await clearing;
  assert.deepEqual(await q.files(), []);
});

test('a sender that runs out of passes while turns keep arriving hands them to a successor', async t => {
  const q = await setup(t);
  await q.add('thread-a', 'user', 'First.');
  let arrivals = 0;
  q.client.captureIdentity = async () => {
    await q.add('thread-a', 'user', `Arrival ${++arrivals}.`);
    return { binding: account, generation, tenantId: 'fixture-tenant', accountBound: true };
  };
  let relaunched = 0;
  const summary = await q.flush({ relaunch: async () => { relaunched++; } });
  assert.equal(arrivals, QUEUE_LIMITS.passes);
  assert.equal(summary.sent, QUEUE_LIMITS.passes);
  assert.equal(relaunched, 1);
  assert.equal((await q.files()).length, 1);
});

const problem = (status, code, extra = {}) => Object.assign(new Error('HTTP error'), { code: 'HTTP_ERROR', status, ...(code ? { problem: code } : {}), ...extra });

test('a conflict such as a memory reset keeps the batch whole and resends it later with the same key', async t => {
  const q = await setup(t);
  for (const content of ['A1', 'A2', 'A3']) await q.add('thread-a', 'user', content);
  let reply = async () => { throw problem(409, 'reset_in_progress', { retryAfterSeconds: 5 }); };
  q.respondWith((...args) => reply(...args));
  const first = await q.flush();
  assert.deepEqual({ sent: first.sent, dropped: first.dropped, error: first.error }, { sent: 0, dropped: 0, error: 'conflict' });
  // Not split into single turns, and nothing dropped.
  assert.equal(q.requests.length, 1);
  assert.equal((await q.files()).length, 3);
  for (const code of ['stale_generation', 'write_conflict', undefined]) {
    reply = async () => { throw problem(409, code); };
    assert.equal((await q.flush({ force: true })).error, 'conflict');
  }
  reply = async () => ({});
  assert.equal((await q.flush({ force: true })).sent, 3);
  assert.equal(new Set(q.requests.map(request => request.idempotencyKey)).size, 1);
  assert.ok(q.requests.every(request => request.items.join() === 'user:A1,user:A2,user:A3'));
  assert.deepEqual(await q.files(), []);
});

test('an idempotency conflict means the batch was delivered before: it is removed, not split or resent', async t => {
  const q = await setup(t);
  for (const content of ['A1', 'A2']) await q.add('thread-a', 'user', content);
  await q.add('thread-a', 'agent', 'A3');
  let calls = 0;
  q.respondWith(async () => {
    if (++calls === 1) throw problem(409, 'idempotency_conflict');
    return {};
  });
  const logs = [];
  const summary = await q.flush({ log: message => logs.push(message) });
  assert.deepEqual({ sent: summary.sent, dropped: summary.dropped, error: summary.error }, { sent: 3, dropped: 0, error: null });
  assert.equal(q.requests.length, 1);
  assert.deepEqual(await q.files(), []);
  assert.ok(logs.includes('capture:queue:already-delivered'));
});

test('400, 413 and 422 still refuse a turn; a rate limit stops the run and its longer Retry-After is honored', async t => {
  for (const status of [400, 413, 422]) {
    const q = await setup(t);
    await q.add('thread-a', 'user', 'Refused.');
    q.respondWith(async () => { throw problem(status, 'invalid_request'); });
    assert.deepEqual(await q.flush().then(({ sent, dropped }) => ({ sent, dropped })), { sent: 0, dropped: 1 });
    assert.deepEqual(await q.files(), []);
  }
  const q = await setup(t);
  await q.add('thread-a', 'user', 'Rate limited.');
  const now = Date.now();
  q.respondWith(async () => { throw problem(429, undefined, { retryAfterSeconds: 120 }); });
  assert.equal((await q.flush({ clock: () => now })).error, 'throttled');
  const status = JSON.parse(await readFile(join(queueDirectory(q.stateDir), 'status.json'), 'utf8'));
  assert.equal(status.run.retryAt, now + 120_000);
});

test('the parts of one message are queued together, in order, and sent before later turns', async t => {
  const q = await setup(t);
  await enqueueTurns({
    stateDir: q.stateDir, gatewayBase, protection: sealing, account, threadId: 'thread-a',
    turns: ['Part 1', 'Part 2', 'Part 3'].map(content => ({ role: 'user', content })),
  });
  await q.add('thread-a', 'agent', 'Reply.');
  const names = await q.files();
  assert.equal(names.length, 4);
  assert.deepEqual(names.map(name => Number(name.slice(0, 16))).slice(1, 3),
    [Number(names[0].slice(0, 16)) + 1, Number(names[0].slice(0, 16)) + 2]);
  await q.flush();
  assert.deepEqual(q.requests.map(({ items }) => items), [['user:Part 1', 'user:Part 2', 'user:Part 3', 'agent:Reply.']]);
  await assert.rejects(enqueueTurns({ stateDir: q.stateDir, gatewayBase, protection: sealing, account, threadId: 'thread-a',
    turns: [{ role: 'user', content: 'Fine.' }, { role: 'user', content: ' ' }] }), /invalid-turn/);
  await assert.rejects(enqueueTurns({ stateDir: q.stateDir, gatewayBase, protection: sealing, account, threadId: 'thread-a', turns: [] }), /invalid-turn/);
  assert.deepEqual(await q.files(), []);
});

test('a message is removed whole when a write fails after its file became visible', { skip: process.platform === 'win32' }, async t => {
  const q = await setup(t);
  // Fail the second part's directory sync, which runs after its file was renamed into place.
  const promises = createRequire(import.meta.url)('node:fs/promises');
  const original = promises.open;
  let directorySyncs = 0;
  t.mock.method(promises, 'open', function (path, flags, ...rest) {
    if (typeof flags === 'number' && (flags & constants.O_DIRECTORY) && String(path).endsWith('capture-queue') && ++directorySyncs === 2) {
      return Promise.reject(Object.assign(new Error('directory sync failed'), { code: 'EIO' }));
    }
    return original.call(this, path, flags, ...rest);
  });
  syncBuiltinESMExports();
  try {
    await assert.rejects(enqueueTurns({ stateDir: q.stateDir, gatewayBase, protection: sealing, account, threadId: 'thread-a',
      turns: ['Part 1', 'Part 2', 'Part 3'].map(content => ({ role: 'user', content })) }));
  } finally {
    t.mock.restoreAll();
    syncBuiltinESMExports();
  }
  assert.equal(directorySyncs, 2);
  assert.deepEqual(await q.files(), []);
});

test('turns queued under a sign-in without a recorded account are never sent; its account is recorded once', async t => {
  const q = await setup(t);
  const unbound = createHash('sha256').update('unbound-sign-in').digest('hex');
  await q.add('thread-a', 'user', 'Before the account was recorded.', { account: unbound });
  let recorded = false;
  q.client.captureIdentity = async () => (recorded
    ? { binding: account, generation, tenantId: 'fixture-tenant', accountBound: true }
    : { binding: unbound, generation, tenantId: 'fixture-tenant', accountBound: false });
  // If the account cannot be recorded, nothing is sent and the unverifiable turns are discarded.
  q.client.recordAccount = async () => { throw new Error('sign-in lock busy'); };
  assert.deepEqual(await q.flush().then(({ sent, dropped }) => ({ sent, dropped })), { sent: 0, dropped: 1 });
  await q.add('thread-a', 'user', 'Also before.', { account: unbound });
  const logs = [];
  q.client.recordAccount = async () => { recorded = true; return true; };
  assert.deepEqual(await q.flush({ log: message => logs.push(message) }).then(({ sent, dropped }) => ({ sent, dropped })), { sent: 0, dropped: 1 });
  assert.ok(logs.includes('capture:queue:account-recorded'));
  await q.add('thread-a', 'user', 'After the account was recorded.');
  assert.equal((await q.flush()).sent, 1);
  assert.deepEqual(q.requests.map(({ items }) => items), [['user:After the account was recorded.']]);
});

// A request the engine finished as failed; when every write failed, its record has no error code.
const finished = (status, code) => Object.assign(new Error('HTTP error'),
  { code: 'HTTP_ERROR', status, requestFailure: { ...(code ? { code } : {}), requestId: 'fixture-request' } });
const failureCount = header => ({ failedRequests: header.failedRequests, firstFailedAt: header.firstFailedAt });
const turnHeader = async (q, name) => JSON.parse(await readFile(join(queueDirectory(q.stateDir), name), 'utf8'));
const records = async q => (await readdir(queueDirectory(q.stateDir))).filter(file => /^sending-[a-f\d]{64}\.json$/.test(file));

test('a turn whose request finished as failed is retried under a new key each time, and dropped only after two keys and an hour', async t => {
  const q = await setup(t);
  const started = Date.now();
  let now = started;
  const clock = () => now;
  await q.add('thread-a', 'user', 'A1');
  const [name] = await q.files();
  const { thread } = await turnHeader(q, name);
  const recorded = [];
  q.respondWith(async () => {
    // The key in use is recorded before each request is sent.
    recorded.push(JSON.parse(await readFile(join(queueDirectory(q.stateDir), `sending-${thread}.json`), 'utf8')).key);
    throw finished(503);
  });
  assert.equal((await q.flush({ clock })).error, 'finished');
  assert.deepEqual(failureCount(await turnHeader(q, name)), { failedRequests: 1, firstFailedAt: started });
  assert.deepEqual(await records(q), []);
  // Failing again within the hour, as during a storage incident, it is kept and retried.
  for (const minutes of [1, 59]) {
    now = started + minutes * 60_000;
    assert.equal((await q.flush({ clock, force: true })).dropped, 0);
  }
  assert.deepEqual(failureCount(await turnHeader(q, name)), { failedRequests: 3, firstFailedAt: started });
  const logs = [];
  now = started + QUEUE_LIMITS.failedTurnMs;
  const last = await q.flush({ clock, force: true, log: message => logs.push(message) });
  assert.deepEqual({ sent: last.sent, dropped: last.dropped, error: last.error }, { sent: 0, dropped: 1, error: null });
  assert.ok(logs.includes('capture:queue:dropped:kept-failing'));
  assert.deepEqual(await q.files(), []);
  const keys = q.requests.map(request => request.idempotencyKey);
  assert.equal(new Set(keys).size, 4);
  assert.deepEqual(recorded, keys);
});

test('a turn is never dropped for its first failed request, and is retried however long ago that was', async t => {
  const q = await setup(t);
  let now = Date.now();
  const clock = () => now;
  await q.add('thread-a', 'user', 'A1');
  let failing = true;
  q.respondWith(async () => {
    if (failing) throw finished(504, 'deadline_exceeded');
    return {};
  });
  assert.equal((await q.flush({ clock })).error, 'finished');
  now += 2 * QUEUE_LIMITS.failedTurnMs;
  failing = false;
  assert.equal((await q.flush({ clock, force: true })).sent, 1);
  await q.add('thread-a', 'user', 'A2');
  failing = true;
  assert.equal((await q.flush({ clock })).error, 'finished');
  now += 2 * QUEUE_LIMITS.failedTurnMs;
  assert.equal((await q.flush({ clock, force: true })).dropped, 1);
  assert.deepEqual(q.requests.map(({ items }) => items), [['user:A1'], ['user:A1'], ['user:A2'], ['user:A2']]);
});

test('a clock set back restarts the hour before a failing turn is dropped, rather than prolonging it', async t => {
  const q = await setup(t);
  const started = Date.now();
  let now = started;
  const clock = () => now;
  await q.add('thread-a', 'user', 'A1');
  q.respondWith(async () => { throw finished(503); });
  await q.flush({ clock });
  now = started - 24 * QUEUE_LIMITS.failedTurnMs;
  assert.equal((await q.flush({ clock, force: true })).dropped, 0);
  now += QUEUE_LIMITS.failedTurnMs;
  assert.equal((await q.flush({ clock, force: true })).dropped, 1);
});

test('a replayed failure of the same request counts once', async t => {
  const q = await setup(t);
  await q.add('thread-a', 'user', 'A1');
  const [name] = await q.files();
  let reply = async () => { throw Object.assign(new Error('timed out'), { code: 'REQUEST_TIMEOUT' }); };
  q.respondWith((...args) => reply(...args));
  assert.equal((await q.flush()).error, 'timeout');
  // The engine finished the request meanwhile; resent under the same key, its failure is replayed.
  reply = async () => { throw finished(503); };
  assert.equal((await q.flush()).error, 'finished');
  assert.equal(q.requests[1].idempotencyKey, q.requests[0].idempotencyKey);
  assert.equal((await turnHeader(q, name)).failedRequests, 1);
  assert.equal((await q.flush({ force: true })).error, 'finished');
  assert.notEqual(q.requests[2].idempotencyKey, q.requests[1].idempotencyKey);
  assert.equal((await turnHeader(q, name)).failedRequests, 2);
});
test('the turns of a failed batch are retried alone, so one bad turn holds back only the turns after it, and not for long', async t => {
  const q = await setup(t);
  let now = Date.now();
  const clock = () => now;
  for (const content of ['A1', 'BAD', 'A3']) await q.add('thread-a', 'user', content);
  q.respondWith(async turn => {
    if (turn.items.some(item => item.content === 'BAD')) throw finished(409, 'write_conflict');
    return {};
  });
  assert.equal((await q.flush({ clock })).error, 'finished');
  // Within the hour, the bad turn is kept, and the turn after it waits, so the conversation stays in order.
  const second = await q.flush({ clock, force: true });
  assert.deepEqual({ sent: second.sent, dropped: second.dropped, error: second.error }, { sent: 1, dropped: 0, error: 'finished' });
  now += QUEUE_LIMITS.failedTurnMs;
  const third = await q.flush({ clock, force: true });
  assert.deepEqual({ sent: third.sent, dropped: third.dropped, error: third.error }, { sent: 1, dropped: 1, error: null });
  assert.deepEqual(q.requests.map(({ items }) => items),
    [['user:A1', 'user:BAD', 'user:A3'], ['user:A1'], ['user:BAD'], ['user:BAD'], ['user:A3']]);
  assert.equal(new Set(q.requests.map(request => request.idempotencyKey)).size, 5);
  assert.deepEqual(await q.files(), []);
});

test('a request that stored only some turns settles those, and the others count a failed request', async t => {
  const q = await setup(t);
  for (const content of ['A1', 'BAD', 'LOST', 'A4']) await q.add('thread-a', 'user', content);
  // The engine's partial result (207): one write failed, and another's outcome is unknown.
  const status = content => ({ BAD: 'failed', LOST: 'unknown' })[content] ?? 'stored';
  let reply = async turn => ({ request_id: 'fixture-request', status: 'partial',
    result: { items: turn.items.map((item, index) => ({ index, id: `turn-${index}`, status: status(item.content) })) } });
  q.respondWith((...args) => reply(...args));
  const logs = [];
  const first = await q.flush({ log: message => logs.push(message) });
  assert.deepEqual({ sent: first.sent, dropped: first.dropped, error: first.error }, { sent: 2, dropped: 0, error: 'finished' });
  assert.ok(logs.includes('capture:queue:partly-stored'));
  assert.deepEqual(await records(q), []);
  const remaining = await q.files();
  assert.equal(remaining.length, 2);
  for (const name of remaining) assert.equal((await turnHeader(q, name)).failedRequests, 1);
  // Each is retried alone under a new key. A turn whose outcome was unknown may be stored twice.
  reply = async () => ({ request_id: 'fixture-request', status: 'succeeded' });
  assert.equal((await q.flush({ force: true })).sent, 2);
  assert.deepEqual(q.requests.map(({ items }) => items),
    [['user:A1', 'user:BAD', 'user:LOST', 'user:A4'], ['user:BAD'], ['user:LOST']]);
  assert.equal(new Set(q.requests.map(request => request.idempotencyKey)).size, 3);
  assert.deepEqual(await q.files(), []);
});

test('a sender stopped while settling a partial result removes the stored turns afterwards, never sending them again', async t => {
  const q = await setup(t);
  for (const content of ['A1', 'BAD', 'A3', 'LOST']) await q.add('thread-a', 'user', content);
  const record = join(queueDirectory(q.stateDir), `sending-${conversationKey(gatewayBase, 'thread-a')}.json`);
  const settling = () => {
    try { return Array.isArray(JSON.parse(readFileSync(record, 'utf8')).stored); } catch { return false; }
  };
  // The sender stops just after recording which turns were stored, before it changed any turn.
  let stopped = false;
  const clock = () => {
    if (!stopped && settling()) {
      stopped = true;
      throw new Error('stopped');
    }
    return Date.now();
  };
  q.respondWith(async turn => ({ request_id: 'fixture-request', status: 'partial', result: { items: turn.items.map((item, index) =>
    ({ index, status: ['BAD', 'LOST'].includes(item.content) ? 'failed' : 'stored' })) } }));
  assert.equal((await q.flush({ clock })).error, 'io');
  assert.equal(stopped, true);
  assert.equal((await q.files()).length, 4);
  q.respondWith(async () => ({}));
  const logs = [];
  assert.equal((await q.flush({ log: message => logs.push(message) })).sent, 2);
  assert.ok(logs.includes('capture:queue:partly-stored-after-restart'));
  assert.deepEqual(q.requests.map(({ items }) => items), [['user:A1', 'user:BAD', 'user:A3', 'user:LOST'], ['user:BAD', 'user:LOST']]);
  assert.notEqual(q.requests[1].idempotencyKey, q.requests[0].idempotencyKey);
  assert.deepEqual(await q.files(), []);
  assert.deepEqual(await records(q), []);
});

test('a partial result that does not say which turns were stored has every turn sent again', async t => {
  // No list; a list that does not name the turns; and contradicting reports, either way round.
  for (const items of [undefined, 'not a list', [{ index: 9, status: 'stored' }, { index: '0', status: 'stored' }],
    [{ index: 0, status: 'failed' }, { index: 0, status: 'stored' }, { index: 1, status: 'stored' }, { index: 1, status: 'unknown' }]]) {
    const q = await setup(t);
    await q.add('thread-a', 'user', 'A1');
    await q.add('thread-a', 'user', 'A2');
    let partial = true;
    q.respondWith(async () => (partial ? { request_id: 'fixture-request', status: 'partial', result: { items } } : {}));
    assert.deepEqual(await q.flush().then(({ sent, error }) => ({ sent, error })), { sent: 0, error: 'finished' });
    partial = false;
    assert.equal((await q.flush({ force: true })).sent, 2);
    assert.deepEqual(q.requests.map(({ items: sent }) => sent), [['user:A1', 'user:A2'], ['user:A1'], ['user:A2']]);
  }
});

test('a request still running under its key is not taken for stored: the same batch and key are sent again later', async t => {
  const q = await setup(t);
  await q.add('thread-a', 'user', 'A1');
  await q.add('thread-b', 'user', 'B1');
  let reply = async turn => (turn.thread_id === 'thread-a' ? { request_id: 'fixture-request', status: 'running' } : {});
  q.respondWith((...args) => reply(...args));
  const summary = await q.flush();
  assert.deepEqual({ sent: summary.sent, error: summary.error }, { sent: 1, error: 'unfinished' });
  assert.equal((await q.files()).length, 1);
  assert.equal((await records(q)).length, 1);
  reply = async () => ({ request_id: 'fixture-request', status: 'succeeded' });
  assert.equal((await q.flush({ force: true })).sent, 1);
  assert.equal(q.requests[2].idempotencyKey, q.requests[0].idempotencyKey);
  assert.deepEqual(await q.files(), []);
});
test('turns that a memory reset superseded are dropped, not stored afterwards', async t => {
  const q = await setup(t);
  await q.add('thread-a', 'user', 'A1');
  await q.add('thread-a', 'agent', 'A2');
  await q.add('thread-b', 'user', 'B1');
  q.respondWith(async turn => {
    if (turn.thread_id === 'thread-a') throw finished(503, 'reset_superseded');
    return {};
  });
  const logs = [];
  const summary = await q.flush({ log: message => logs.push(message) });
  assert.deepEqual({ sent: summary.sent, dropped: summary.dropped, error: summary.error }, { sent: 1, dropped: 2, error: null });
  assert.equal(logs.filter(line => line === 'capture:queue:dropped:superseded').length, 2);
  assert.equal(q.requests.length, 2);
  assert.deepEqual(await q.files(), []);
});

test('one conversation\'s failure does not stop the others in the same run', async t => {
  for (const [failure, sameKey] of [[problem(503), true], [problem(409, 'reset_in_progress'), true], [finished(504, 'deadline_exceeded'), false]]) {
    const q = await setup(t);
    await q.add('thread-a', 'user', 'A1');
    await q.add('thread-b', 'user', 'B1');
    await q.add('thread-c', 'user', 'C1');
    let failing = true;
    q.respondWith(async turn => {
      if (failing && turn.thread_id === 'thread-a') throw failure;
      return {};
    });
    const logs = [];
    const summary = await q.flush({ log: message => logs.push(message) });
    assert.equal(summary.sent, 2);
    assert.ok(logs.some(line => line.startsWith('capture:queue:conversation-retry-later:')));
    assert.deepEqual(q.requests.map(request => request.thread), ['thread-a', 'thread-b', 'thread-c']);
    assert.equal((await q.files()).length, 1);
    // A failure before the request finished keeps the batch and key; a finished failure needs a new key.
    failing = false;
    assert.equal((await q.flush({ force: true })).sent, 1);
    assert.equal(q.requests[3].thread, 'thread-a');
    assert.equal(q.requests[3].idempotencyKey === q.requests[0].idempotencyKey, sameKey);
  }
});

test('a failure that would meet every conversation stops the run', async t => {
  for (const [failure, kind] of [[Object.assign(new Error('timed out'), { code: 'REQUEST_TIMEOUT' }), 'timeout'],
    [Object.assign(new Error('offline'), { code: 'NETWORK_ERROR' }), 'transport'], [problem(401), 'auth'], [problem(429), 'throttled']]) {
    const q = await setup(t);
    await q.add('thread-a', 'user', 'A1');
    await q.add('thread-b', 'user', 'B1');
    q.respondWith(async () => { throw failure; });
    assert.equal((await q.flush()).error, kind);
    assert.equal(q.requests.length, 1);
    assert.equal((await q.files()).length, 2);
  }
});

test('a conversation that failed waits for the next run, while turns queued meanwhile elsewhere are sent', async t => {
  const q = await setup(t);
  await q.add('thread-a', 'user', 'A1');
  let arrived = false;
  q.respondWith(async turn => {
    if (turn.thread_id !== 'thread-a') return {};
    if (!arrived) {
      arrived = true;
      await q.add('thread-b', 'user', 'B1');
    }
    throw problem(503);
  });
  const summary = await q.flush();
  assert.equal(summary.sent, 1);
  assert.deepEqual(q.requests.map(request => request.thread), ['thread-a', 'thread-b']);
});

test('a conversation\'s wait grows with its own failures, honors Retry-After and ends once it is sent', async t => {
  const q = await setup(t);
  let now = Date.now();
  const clock = () => now;
  const status = async () => JSON.parse(await readFile(join(queueDirectory(q.stateDir), 'status.json'), 'utf8'));
  const a = conversationKey(gatewayBase, 'thread-a');
  let failing = true;
  q.respondWith(async turn => {
    if (failing && turn.thread_id === 'thread-a') throw problem(503, undefined, { retryAfterSeconds: 45 });
    return {};
  });
  await q.add('thread-a', 'user', 'A1');
  await q.flush({ clock });
  assert.deepEqual([(await status()).conversations[a].failures, (await status()).conversations[a].retryAt], [1, now + 45_000]);
  // Another conversation sent meanwhile leaves it alone, and it is not retried early.
  await q.add('thread-b', 'user', 'B1');
  assert.equal((await q.flush({ clock })).sent, 1);
  assert.equal((await status()).conversations[a].failures, 1);
  assert.equal(q.requests.filter(request => request.thread === 'thread-a').length, 1);
  now += 45_001;
  await q.flush({ clock });
  assert.deepEqual([(await status()).conversations[a].failures, (await status()).conversations[a].retryAt], [2, now + QUEUE_LIMITS.retryBaseMs * 2]);
  failing = false;
  assert.equal((await q.flush({ clock, force: true })).sent, 1);
  await assert.rejects(readFile(join(queueDirectory(q.stateDir), 'status.json')), { code: 'ENOENT' });
});

test('a conversation queued after another one failed is sent at once, and the failed one is not retried early', async t => {
  const q = await setup(t);
  await q.add('thread-a', 'user', 'A1');
  q.respondWith(async turn => {
    if (turn.thread_id === 'thread-a') throw problem(503);
    return {};
  });
  assert.equal((await q.flush()).error, 'server');
  // The failed run is over; a hook in another conversation queues a turn and starts a sender right away.
  await q.add('thread-b', 'user', 'B1');
  let launched = false;
  assert.equal(await startCaptureFlush({ stateDir: q.stateDir, generation, conversation: conversationKey(gatewayBase, 'thread-b'),
    queued: true, launch: async () => { launched = true; } }), true);
  assert.equal(launched, true);
  assert.equal((await q.flush()).sent, 1);
  assert.deepEqual(q.requests.map(request => request.thread), ['thread-a', 'thread-b']);
  // Session start and end retry the waiting conversation.
  q.respondWith(async () => ({}));
  assert.equal((await q.flush({ force: true })).sent, 1);
});

test('a session boundary while a sender is running still has the waiting conversations retried', async t => {
  const q = await setup(t);
  await q.add('thread-a', 'user', 'A1');
  q.respondWith(async () => { throw problem(503); });
  assert.equal((await q.flush()).error, 'server');
  await q.add('thread-b', 'user', 'B1');
  let requested;
  q.respondWith(async turn => {
    if (turn.thread_id === 'thread-b') {
      // Session end fires while this ordinary sender holds the lease; the sender takes over its request.
      requested = await startCaptureFlush({ stateDir: q.stateDir, generation, force: true,
        launch: async () => assert.fail('the running sender takes the request') });
    }
    return {};
  });
  const summary = await q.flush();
  assert.equal(requested, false);
  assert.equal(summary.sent, 2);
  assert.deepEqual(q.requests.map(request => request.thread), ['thread-a', 'thread-b', 'thread-a']);
  assert.deepEqual(await q.files(), []);
  assert.deepEqual((await readdir(queueDirectory(q.stateDir))).filter(name => name === 'force.json'), []);
});

test('a request to retry every conversation that cannot be removed neither stops nor repeats a run', async t => {
  const q = await setup(t);
  await q.add('thread-a', 'user', 'A1');
  // Unlink fails on a directory on every platform, like a request file another program holds open.
  await mkdir(join(queueDirectory(q.stateDir), 'force.json'));
  let relaunched = 0;
  const summary = await q.flush({ relaunch: async () => { relaunched++; } });
  assert.equal(summary.error, null);
  assert.equal(summary.sent, 1);
  assert.equal(relaunched, 0);
  assert.equal(q.requests.length, 1);
  assert.deepEqual(await q.files(), []);
});

const marksOf = async q => (await readdir(queueDirectory(q.stateDir))).filter(name => /^skip-reply-[a-f\d]{64}\.json$/.test(name)).sort();

test('a reply mark is content-free, is used up when asked about, and is bound to its conversation', async t => {
  const q = await setup(t);
  const conversation = { stateDir: q.stateDir, gatewayBase, threadId: 'mh:claude:SECRET_SESSION_ID' };
  let now = 1_700_000_000_000;
  const clock = () => now;
  assert.equal(await takeSkippedReply({ ...conversation, clock }), false);
  await assert.rejects(readdir(queueDirectory(q.stateDir)), { code: 'ENOENT' });

  await markSkippedReply({ ...conversation, clock });
  const [name] = await marksOf(q);
  assert.equal(name, `skip-reply-${conversationKey(gatewayBase, conversation.threadId)}.json`);
  const raw = await readFile(join(queueDirectory(q.stateDir), name), 'utf8');
  assert.deepEqual(JSON.parse(raw), { version: 1, at: now });
  assert.ok(!raw.includes('SECRET_SESSION_ID'));
  assert.equal(await takeSkippedReply({ ...conversation, threadId: 'another', clock }), false);
  assert.equal(await takeSkippedReply({ ...conversation, gatewayBase: 'https://other.example.test', clock }), false);
  assert.equal(await takeSkippedReply({ ...conversation, clock }), true);
  assert.equal(await takeSkippedReply({ ...conversation, clock }), false);
  assert.deepEqual(await marksOf(q), []);

  // The next prompt ends a mark whose reply never came; an expired or damaged one is ignored and removed.
  await markSkippedReply({ ...conversation, clock });
  await clearSkippedReply(conversation);
  assert.deepEqual(await marksOf(q), []);
  await markSkippedReply({ ...conversation, clock });
  now += QUEUE_LIMITS.replyMarkMs + 1;
  assert.equal(await takeSkippedReply({ ...conversation, clock }), false);
  assert.deepEqual(await marksOf(q), []);
  await writeFile(join(queueDirectory(q.stateDir), name), '{"version":');
  assert.equal(await takeSkippedReply({ ...conversation, clock }), false);
  assert.deepEqual(await marksOf(q), []);

  await markSkippedReply({ ...conversation, clock });
  await clearCaptureQueue(q.stateDir);
  assert.deepEqual(await marksOf(q), []);
  await assert.rejects(markSkippedReply({ stateDir: q.stateDir, gatewayBase, threadId: '' }), /invalid-conversation/);
});

test('reply marks stay bounded: expired ones are pruned and the oldest give way', async t => {
  const q = await setup(t);
  let now = 1_700_000_000_000;
  const clock = () => now;
  const mark = threadId => markSkippedReply({ stateDir: q.stateDir, gatewayBase, threadId, clock });
  await mark('old');
  now += QUEUE_LIMITS.replyMarkMs + 1;
  for (let index = 0; index < QUEUE_LIMITS.replyMarks + 10; index++) {
    now += 1;
    await mark(`thread-${index}`);
  }
  const names = await marksOf(q);
  assert.equal(names.length, QUEUE_LIMITS.replyMarks);
  assert.ok(!names.includes(`skip-reply-${conversationKey(gatewayBase, 'old')}.json`));
  assert.ok(names.includes(`skip-reply-${conversationKey(gatewayBase, `thread-${QUEUE_LIMITS.replyMarks + 9}`)}.json`));
  assert.ok(!names.includes(`skip-reply-${conversationKey(gatewayBase, 'thread-0')}.json`));
});

const problemOf = (status, extra = {}) => Object.assign(new Error('request failed'), { code: 'HTTP_ERROR', status, ...extra });

test('a conversation is closed once, after all of its turns were delivered, and others are not', async t => {
  const q = await setup(t);
  await q.add('thread-a', 'user', 'A1');
  await q.add('thread-b', 'user', 'B1');
  await q.add('thread-a', 'agent', 'A2');
  await q.close('thread-a');
  const summary = await q.flush();
  assert.equal(summary.sent, 3);
  assert.equal(summary.closed, 1);
  assert.deepEqual(q.events, ['capture:thread-a', 'close:thread-a', 'capture:thread-b']);
  assert.deepEqual(q.requests.map(request => request.items), [['user:A1', 'agent:A2'], ['user:B1']]);
  assert.equal(q.closes.length, 1);
  assert.match(q.closes[0].idempotencyKey, /^mh-close-[a-f\d]{64}$/);
  assert.equal(q.closes[0].binding, account);
  // The gateway accepted the close, and its job is still to finish: the entry stays until a later run reads the result.
  assert.equal((await q.files()).length, 1);
  assert.deepEqual(q.statuses, []);
  assert.equal((await q.flush({ force: true })).closed, 0);
  assert.deepEqual(q.statuses.map(read => [read.thread, read.requestId, read.binding]), [['thread-a', 'fixture-close', account]]);
  assert.deepEqual(await q.files(), []);
  assert.equal((await q.flush({ force: true })).closed, 0);
  assert.equal(q.closes.length, 1);
  assert.equal(q.statuses.length, 1);
});

test('a close alone starts a sender, is sealed with the conversation hidden, and is sent without any turn left', async t => {
  const q = await setup(t);
  await q.close('mh:claude:SECRET_SESSION_ID');
  const [name] = await q.files();
  const raw = await readFile(join(queueDirectory(q.stateDir), name), 'utf8');
  assert.ok(!raw.includes('SECRET_SESSION_ID'));
  const header = JSON.parse(raw);
  assert.equal(header.kind, 'close');
  assert.deepEqual(Object.keys(header).sort(), ['account', 'gateway', 'kind', 'sealed', 'thread', 'version']);
  const launches = [];
  assert.equal(await startCaptureFlush({ stateDir: q.stateDir, generation, force: true, launch: async options => launches.push(options) }), true);
  assert.equal(launches.length, 1);
  await q.flush();
  assert.deepEqual(q.closes.map(close => close.thread), ['mh:claude:SECRET_SESSION_ID']);
  assert.deepEqual(q.requests, []);
});

test('a close waits for turns that could not be delivered, and goes out with them under unchanged keys', async t => {
  const q = await setup(t);
  await q.add('thread-a', 'user', 'A1');
  await q.close('thread-a');
  q.respondWith(async () => { throw problemOf(503); });
  const failed = await q.flush();
  assert.equal(failed.error, 'server');
  assert.equal(failed.closed, 0);
  assert.deepEqual(q.events, ['capture:thread-a']);
  assert.equal((await q.files()).length, 2);

  q.respondWith(async () => ({}));
  const retried = await q.flush({ force: true });
  assert.equal(retried.sent, 1);
  assert.equal(retried.closed, 1);
  assert.deepEqual(q.events, ['capture:thread-a', 'capture:thread-a', 'close:thread-a']);
  assert.equal((await q.files()).length, 1);
  await q.flush({ force: true });
  assert.deepEqual(q.events.slice(3), ['status:thread-a']);
  assert.deepEqual(await q.files(), []);

  // A close that fails is kept and repeated with its key; the gateway replays it.
  await q.close('thread-b');
  q.respondToClose(async () => { throw problemOf(503); });
  const first = await q.flush({ force: true });
  assert.equal(first.error, 'server');
  assert.equal((await q.files()).length, 1);
  q.respondToClose(async () => ({ request_id: 'fixture-close-b', kind: 'close_thread', status: 'queued' }));
  assert.equal((await q.flush({ force: true })).closed, 1);
  assert.equal(q.closes.at(-1).idempotencyKey, q.closes.at(-2).idempotencyKey);
  await q.flush({ force: true });
  assert.deepEqual(await q.files(), []);
});

test('no close is sent for a conversation after one of its turns was dropped, and later ones are unaffected', async t => {
  const q = await setup(t);
  await q.add('thread-a', 'user', 'BAD');
  await q.close('thread-a');
  await q.add('thread-b', 'user', 'B1');
  await q.close('thread-b');
  q.respondWith(async turn => {
    if (turn.items.some(item => item.content === 'BAD')) throw problemOf(422);
    return {};
  });
  const logs = [];
  const summary = await q.flush({ log: message => logs.push(message) });
  assert.equal(summary.dropped, 1);
  assert.equal(summary.closed, 1);
  assert.deepEqual(q.closes.map(close => close.thread), ['thread-b']);
  // Only the close that was sent is left, until its result is read.
  assert.equal((await q.files()).length, 1);
  await q.flush({ force: true });
  assert.deepEqual(await q.files(), []);
  assert.ok(logs.includes('capture:queue:close-dropped:dropped-turns'));
});

test('a gateway without the close route is asked once per close and never retried', async t => {
  const q = await setup(t);
  await q.close('thread-a');
  q.respondToClose(async () => { throw problemOf(404); });
  const summary = await q.flush();
  assert.equal(summary.closed, 0);
  assert.equal(summary.error, null);
  assert.deepEqual(await q.files(), []);
  assert.equal((await q.flush()).closed, 0);
  assert.equal(q.closes.length, 1);

  // A close the gateway refuses outright is dropped too; every other failure waits like a turn's.
  for (const [status, kept] of [[422, false], [400, false], [409, true], [429, true], [503, true]]) {
    const other = await setup(t);
    await other.close('thread-a');
    other.respondToClose(async () => { throw problemOf(status, status === 409 ? { problem: 'reset_in_progress' } : {}); });
    await other.flush();
    assert.equal((await other.files()).length, kept ? 1 : 0, `status ${status}`);
  }
  // The gateway already holding a close under this key counts as delivered.
  const replayed = await setup(t);
  await replayed.close('thread-a');
  replayed.respondToClose(async () => { throw problemOf(409, { problem: 'idempotency_conflict' }); });
  assert.equal((await replayed.flush()).closed, 1);
  assert.deepEqual(await replayed.files(), []);
});

test('closes keep their place among turns: turns after one go out after it', async t => {
  const q = await setup(t);
  await q.add('thread-a', 'user', 'A1');
  await q.close('thread-a');
  await q.add('thread-a', 'user', 'A2 after a resume');
  await q.flush();
  assert.deepEqual(q.events, ['capture:thread-a', 'close:thread-a', 'capture:thread-a']);
  assert.deepEqual(q.requests.map(request => request.items), [['user:A1'], ['user:A2 after a resume']]);
});

test('a close is sent only for the account that queued it and goes with the queue at sign-out', async t => {
  const q = await setup(t);
  await q.close('thread-a');
  q.signIn({ binding: otherAccount, generation, tenantId: 'fixture-tenant', accountBound: true });
  const summary = await q.flush();
  assert.equal(summary.dropped, 1);
  assert.equal(q.closes.length, 0);
  assert.deepEqual(await q.files(), []);

  q.signIn({ binding: account, generation, tenantId: 'fixture-tenant', accountBound: true });
  await q.close('thread-a');
  await clearCaptureQueue(q.stateDir);
  assert.deepEqual(await q.files(), []);
  await assert.rejects(enqueueClose({ stateDir: q.stateDir, gatewayBase, protection: sealing, account: 'x', threadId: 'thread-a' }), /invalid-close/);
  await assert.rejects(enqueueClose({ stateDir: q.stateDir, gatewayBase, protection: sealing, account, threadId: '' }), /invalid-close/);
});

// The records the gateway gives for a close's request, as a status read returns them.
const closeRecord = (status, extra = {}) => async (_thread, requestId) => ({ request_id: requestId, kind: 'close_thread', status, ...extra });
const running = closeRecord('running');
const succeeded = closeRecord('succeeded');
const failedClose = code => closeRecord('failed', { error: { ...(code ? { code } : {}), message: 'fixture-provider-secret' } });
// Each close is accepted under a request ID of its own: close-1, close-2, and so on.
const acceptCloses = q => q.respondToClose(async () => ({ request_id: `close-${q.closes.length}`, kind: 'close_thread', status: 'queued' }));
const headersOf = async q => Promise.all((await q.files()).map(name => turnHeader(q, name)));

test('an accepted close stays queued, naming only its request, until a later run reads its job and finds it done', async t => {
  const q = await setup(t);
  await q.close('mh:claude:SECRET_SESSION_ID');
  acceptCloses(q);
  const logs = [];
  const first = await q.flush({ log: message => logs.push(message) });
  assert.deepEqual([first.closed, first.error, first.dropped], [1, null, 0]);
  const [header] = await headersOf(q);
  assert.deepEqual([header.kind, header.closeId, header.closeCount], ['close', 'close-1', 1]);
  assert.ok(!JSON.stringify(header).includes('SECRET_SESSION_ID'));
  assert.deepEqual(q.statuses, []);
  // The job finished: succeeded, or partial (the close's steps that could run did).
  for (const reply of [succeeded, closeRecord('partial')]) {
    q.respondToStatus(reply);
    const other = await setup(t);
    await other.close('thread-a');
    acceptCloses(other);
    other.respondToStatus(reply);
    await other.flush();
    assert.equal((await other.flush({ force: true })).closed, 0);
    assert.deepEqual(await other.files(), []);
    assert.deepEqual(other.statuses.map(read => read.requestId), ['close-1']);
  }
  q.respondToStatus(succeeded);
  await q.flush({ force: true });
  assert.deepEqual(await q.files(), []);
  assert.deepEqual(q.statuses.map(read => [read.thread, read.requestId, read.binding]), [['mh:claude:SECRET_SESSION_ID', 'close-1', account]]);
  assert.equal(q.closes.length, 1);
  assert.ok(logs.includes('capture:queue:close-requested'));
});

test('a close that is still running is read again after the usual wait, while the conversation\'s later turns go on', async t => {
  const q = await setup(t);
  let now = Date.now();
  const clock = () => now;
  const a = conversationKey(gatewayBase, 'thread-a');
  const status = async () => JSON.parse(await readFile(join(queueDirectory(q.stateDir), 'status.json'), 'utf8'));
  const hook = () => startCaptureFlush({ stateDir: q.stateDir, generation, clock, launch: async () => {} });
  acceptCloses(q);
  q.respondToStatus(running);
  await q.add('thread-a', 'user', 'A1');
  await q.close('thread-a');
  const first = await q.flush({ clock });
  assert.deepEqual([first.sent, first.closed, first.error], [1, 1, null]);
  assert.deepEqual([(await status()).conversations[a].failures, (await status()).conversations[a].error], [1, 'closing']);
  // Hooks start no sender while that wait lasts, and one started anyway leaves the conversation alone.
  assert.equal(await hook(), false);
  assert.equal((await q.flush({ clock })).sent, 0);
  assert.equal(q.statuses.length, 0);
  now += QUEUE_LIMITS.retryBaseMs + 1;
  assert.equal(await hook(), true);
  // The conversation resumed: its new turn goes out in the run that reads the close again, which is still running.
  await q.add('thread-a', 'user', 'A2 after a resume');
  const again = await q.flush({ clock });
  assert.deepEqual([again.sent, again.error], [1, null]);
  assert.equal(q.statuses.length, 1);
  assert.deepEqual(q.requests.map(request => request.items), [['user:A1'], ['user:A2 after a resume']]);
  assert.deepEqual([(await status()).conversations[a].failures, (await status()).conversations[a].retryAt], [2, now + QUEUE_LIMITS.retryBaseMs * 2]);
  assert.equal(q.closes.length, 1);
  // It finishes: the next read removes it, and nothing waits any more.
  q.respondToStatus(succeeded);
  now += QUEUE_LIMITS.retryBaseMs * 2 + 1;
  await q.flush({ clock });
  assert.deepEqual(await q.files(), []);
  assert.equal(q.statuses.length, 2);
  await assert.rejects(readFile(join(queueDirectory(q.stateDir), 'status.json')), { code: 'ENOENT' });
  assert.equal(await hook(), false);
});

test('a close whose job failed is asked for again under a new key, three closes in all, and then left to the idle gap', async t => {
  const q = await setup(t);
  acceptCloses(q);
  q.respondToStatus(failedClose('episodes_pending'));
  await q.close('thread-a');
  const logs = [];
  const run = () => q.flush({ force: true, log: message => logs.push(message) });
  await run();
  assert.deepEqual((await headersOf(q)).map(header => [header.closeId, header.closeCount]), [['close-1', 1]]);
  await run();
  assert.deepEqual((await headersOf(q)).map(header => [header.closeId, header.closeCount]), [['close-2', 2]]);
  await run();
  assert.deepEqual((await headersOf(q)).map(header => [header.closeId, header.closeCount]), [['close-3', 3]]);
  // The third failed too. No more closes are asked for, and no more reads are made.
  await run();
  assert.deepEqual(await q.files(), []);
  const [first] = q.closes.map(close => close.idempotencyKey);
  assert.match(first, /^mh-close-[a-f\d]{64}$/);
  assert.deepEqual(q.closes.map(close => close.idempotencyKey), [first, `${first}-1`, `${first}-2`]);
  assert.deepEqual(q.statuses.map(read => read.requestId), ['close-1', 'close-2', 'close-3']);
  assert.ok(q.closes.every(close => close.binding === account));
  assert.equal(logs.filter(message => message === 'capture:queue:close-failed:episodes_pending').length, 3);
  assert.ok(logs.includes('capture:queue:close-dropped:gave-up'));
  assert.doesNotMatch(logs.join('\n'), /fixture-provider-secret/);
  await run();
  assert.deepEqual([q.closes.length, q.statuses.length], [3, 3]);
});

test('a failed close needs no new one when the gateway finishes the extraction or a reset made it moot, and any other failure gets one', async t => {
  for (const [reply, closed, dropped] of [
    [failedClose('extraction_deferred'), false, null],
    [failedClose('reset_superseded'), false, 'superseded'],
    [failedClose('episodes_pending'), true],
    [failedClose('job_failed'), true],
    [failedClose('deadline_exceeded'), true],
    [failedClose(), true],
    [closeRecord('cancelled'), false, 'unverifiable'],
  ]) {
    const q = await setup(t);
    acceptCloses(q);
    q.respondToStatus(reply);
    await q.close('thread-a');
    const logs = [];
    await q.flush();
    await q.flush({ force: true, log: message => logs.push(message) });
    // A new close leaves its entry queued for its own job; otherwise the entry is gone.
    assert.deepEqual([q.closes.length, (await q.files()).length], closed ? [2, 1] : [1, 0], `${reply}`);
    assert.equal(logs.includes(`capture:queue:close-dropped:${dropped}`), Boolean(dropped));
  }
});

test('a close whose key the gateway replays as failed moves on to the next key, and gives up after the third', async t => {
  const q = await setup(t);
  await q.close('thread-a');
  let calls = 0;
  q.respondToClose(async () => {
    if (++calls === 1) throw finished(503, 'episodes_pending');
    return { request_id: 'close-2', kind: 'close_thread', status: 'queued' };
  });
  const run = await q.flush();
  assert.deepEqual([run.closed, run.error], [1, null]);
  const [first, second] = q.closes.map(close => close.idempotencyKey);
  assert.equal(second, `${first}-1`);
  assert.deepEqual((await headersOf(q)).map(header => [header.closeId, header.closeCount]), [['close-2', 2]]);
  // Even a failed request that is a 404 or 504 is a replay, not a gateway without the route.
  for (const status of [404, 504]) {
    const other = await setup(t);
    await other.close('thread-a');
    let again = 0;
    other.respondToClose(async () => {
      if (++again === 1) throw finished(status, 'job_failed');
      return { request_id: 'close-2', kind: 'close_thread', status: 'queued' };
    });
    await other.flush();
    assert.equal(other.closes.length, 2, `status ${status}`);
    assert.equal((await other.files()).length, 1);
  }
  // A replay that says the extraction is the gateway's to finish is done, and one a reset superseded is dropped.
  for (const [code, dropped] of [['extraction_deferred', null], ['reset_superseded', 'superseded']]) {
    const other = await setup(t);
    await other.close('thread-a');
    other.respondToClose(async () => { throw finished(503, code); });
    const logs = [];
    await other.flush({ log: message => logs.push(message) });
    assert.equal(other.closes.length, 1);
    assert.deepEqual(await other.files(), []);
    assert.equal(logs.includes(`capture:queue:close-dropped:${dropped}`), Boolean(dropped));
  }
  // Closes that all replay as failed use up the three keys in one run.
  const spent = await setup(t);
  await spent.close('thread-a');
  spent.respondToClose(async () => { throw finished(503, 'episodes_pending'); });
  const logs = [];
  const summary = await spent.flush({ log: message => logs.push(message) });
  assert.deepEqual([summary.closed, summary.error, spent.closes.length], [0, null, 3]);
  assert.deepEqual(await spent.files(), []);
  assert.ok(logs.includes('capture:queue:close-dropped:gave-up'));
});

test('a close whose status cannot be read is read again later, and never holds up the conversation\'s later turns', async t => {
  const resumed = async (reply, extra = {}) => {
    const q = await setup(t);
    acceptCloses(q);
    await q.close('thread-a');
    await q.flush();
    q.respondToStatus(reply);
    await q.add('thread-a', 'user', 'A2 after a resume');
    const logs = [];
    const summary = await q.flush({ force: true, log: message => logs.push(message), ...extra });
    return { q, summary, logs };
  };
  // A server error, a timeout or a lost connection: read again later, and the new turn is sent meanwhile.
  for (const failure of [problem(503), problem(429, undefined, { retryAfterSeconds: 90 }), Object.assign(new Error('timed out'), { code: 'REQUEST_TIMEOUT' }),
    Object.assign(new Error('offline'), { code: 'NETWORK_ERROR' })]) {
    const { q, summary } = await resumed(async () => { throw failure; });
    assert.deepEqual([summary.sent, summary.error, q.closes.length], [1, null, 1], failure.message);
    assert.deepEqual((await headersOf(q)).map(header => [header.closeId, header.closeCount]), [['close-1', 1]]);
  }
  // A request the gateway no longer knows may have finished or not: it is closed again, under the next key.
  const forgotten = await resumed(async () => { throw problem(404, 'request_not_found'); });
  assert.deepEqual([forgotten.summary.sent, forgotten.q.closes.length], [1, 2]);
  assert.equal(forgotten.q.closes[1].idempotencyKey, `${forgotten.q.closes[0].idempotencyKey}-1`);
  assert.deepEqual((await headersOf(forgotten.q)).map(header => [header.closeId, header.closeCount]), [['close-2', 2]]);
  // A gateway with no status route, or one that refuses the read, cannot tell: the entry is dropped, with no new close.
  for (const failure of [problem(404), problem(422), problem(400)]) {
    const { q, summary, logs } = await resumed(async () => { throw failure; });
    assert.deepEqual([summary.sent, q.closes.length], [1, 1], `${failure.status}`);
    assert.deepEqual(await headersOf(q), []);
    assert.ok(logs.includes('capture:queue:close-dropped:unverifiable'));
  }
  // A refused status read (a 401 or 403 on this route alone) or a missing sign-in is read again later. It never stops the run:
  // the conversation's own turns meet a real sign-in problem themselves, and a close that cannot be read pins nothing.
  for (const failure of [problem(401), problem(403), Object.assign(new Error('signed out'), { code: 'NOT_SIGNED_IN' })]) {
    const { q, summary, logs } = await resumed(async () => { throw failure; });
    assert.deepEqual([summary.sent, summary.error, q.closes.length], [1, null, 1], `${failure.status ?? failure.code}`);
    assert.deepEqual((await headersOf(q)).map(header => [header.closeId, header.closeCount]), [['close-1', 1]]);
    assert.ok(logs.includes('capture:queue:close-status-failed:auth'));
  }
  const stuck = await setup(t);
  acceptCloses(stuck);
  await stuck.close('thread-a');
  await stuck.flush();
  stuck.respondToStatus(async () => { throw problem(403); });
  await stuck.add('thread-b', 'user', 'B1');
  assert.deepEqual([(await stuck.flush({ force: true })).error, (await stuck.flush({ force: true })).error], [null, null]);
  assert.deepEqual(stuck.requests.map(request => request.thread), ['thread-b']);
  assert.equal((await stuck.files()).length, 1);
});

test('a close that names no request to follow is done at once, and an accepted one cannot be followed by a client without status reads', async t => {
  for (const reply of [{ kind: 'close_thread' }, {}, null, undefined, { request_id: 'not a request id' }, { request_id: '..' }, { request_id: '.' },
    { request_id: 'close-1', status: 'succeeded' }, { request_id: 'close-1', status: 'partial' }]) {
    const q = await setup(t);
    q.respondToClose(async () => reply);
    await q.close('thread-a');
    assert.equal((await q.flush()).closed, 1);
    assert.deepEqual(await q.files(), [], JSON.stringify(reply));
    assert.deepEqual(q.statuses, []);
  }
  const bare = await setup(t);
  await bare.close('thread-a');
  await bare.flush();
  assert.equal((await bare.files()).length, 1);
  delete bare.client.closeThreadStatus;
  const logs = [];
  await bare.flush({ force: true, log: message => logs.push(message) });
  assert.deepEqual(await bare.files(), []);
  assert.ok(logs.includes('capture:queue:close-dropped:unverifiable'));
  assert.equal(bare.closes.length, 1);
});

test('a close whose answer was lost is asked for again under the same key, which the gateway replays', async t => {
  const q = await setup(t);
  await q.close('thread-a');
  // The gateway accepts the first request, but its answer never reaches the sender, as when the sender stops first.
  q.respondToClose(async (_thread, options) => {
    if (q.closes.length === 1) throw Object.assign(new Error('offline'), { code: 'NETWORK_ERROR' });
    assert.equal(options.idempotencyKey, q.closes[0].idempotencyKey);
    return { request_id: 'close-1', kind: 'close_thread', status: 'queued', replayed: true };
  });
  const lost = await q.flush();
  assert.deepEqual([lost.closed, lost.error], [0, 'transport']);
  assert.deepEqual((await headersOf(q)).map(header => [header.closeId, header.closeCount]), [[undefined, undefined]]);
  const again = await q.flush({ force: true });
  assert.deepEqual([again.closed, again.error], [1, null]);
  assert.equal(q.closes.length, 2);
  assert.equal(q.closes[1].idempotencyKey, q.closes[0].idempotencyKey);
  assert.deepEqual((await headersOf(q)).map(header => [header.closeId, header.closeCount]), [['close-1', 1]]);
  await q.flush({ force: true });
  assert.deepEqual(await q.files(), []);
  assert.equal(q.closes.length, 2);
});

test('progress a close entry records that is not valid makes it unusable, and a turn cannot carry it', async t => {
  const rewrite = async (q, fields) => {
    const [name] = await q.files();
    await writeFile(join(queueDirectory(q.stateDir), name), JSON.stringify({ ...(await turnHeader(q, name)), ...fields }));
  };
  for (const fields of [{ closeCount: 4, closeId: 'close-1' }, { closeCount: 0 }, { closeCount: 1.5 }, { closeCount: '1' },
    { closeCount: 1, closeId: '../close' }, { closeCount: 1, closeId: '..' }, { closeCount: 1, closeId: '.' }, { closeCount: 1, closeId: 'x'.repeat(129) },
    { closeCount: 1, closeId: 7 }, { closeId: 'close-1' }]) {
    const q = await setup(t);
    await q.close('thread-a');
    await rewrite(q, fields);
    const summary = await q.flush({ force: true });
    assert.deepEqual([summary.dropped, q.closes.length, q.statuses.length], [1, 0, 0], JSON.stringify(fields));
    assert.deepEqual(await q.files(), []);
  }
  const turn = await setup(t);
  await turn.add('thread-a', 'user', 'A1');
  await rewrite(turn, { closeCount: 1 });
  assert.deepEqual([(await turn.flush({ force: true })).dropped, turn.requests.length], [1, 0]);
  // Valid progress is taken as it is: the third close's request is read, and no fourth is asked for.
  const used = await setup(t);
  await used.close('thread-a');
  await rewrite(used, { closeCount: 3, closeId: 'close-3' });
  used.respondToStatus(failedClose('episodes_pending'));
  await used.flush({ force: true });
  assert.deepEqual([used.statuses.map(read => read.requestId), used.closes.length, (await used.files()).length], [['close-3'], 0, 0]);
});

test('a close waiting for its job does not disturb the batch recorded for the conversation\'s later turns', async t => {
  const q = await setup(t);
  acceptCloses(q);
  q.respondToStatus(running);
  await q.close('thread-a');
  await q.flush();
  await q.add('thread-a', 'user', 'A2 after a resume');
  q.respondWith(async () => { throw problemOf(503); });
  assert.equal((await q.flush({ force: true })).error, 'server');
  assert.equal((await records(q)).length, 1);
  // A turn queued since is not added to the recorded batch, which is resent exactly, with its key.
  await q.add('thread-a', 'user', 'A3');
  q.respondWith(async () => ({}));
  const retried = await q.flush({ force: true });
  assert.equal(retried.sent, 2);
  assert.deepEqual(q.requests.map(request => request.items), [['user:A2 after a resume'], ['user:A2 after a resume'], ['user:A3']]);
  assert.equal(q.requests[1].idempotencyKey, q.requests[0].idempotencyKey);
  assert.notEqual(q.requests[2].idempotencyKey, q.requests[0].idempotencyKey);
  assert.deepEqual(await records(q), []);
  assert.equal(q.closes.length, 1);
});

test('a close waiting for its job goes with a sign-out, and is not read for another account', async t => {
  const q = await setup(t);
  acceptCloses(q);
  q.respondToStatus(running);
  await q.close('thread-a');
  await q.flush();
  assert.equal((await q.files()).length, 1);
  q.signIn({ binding: otherAccount, generation, tenantId: 'fixture-tenant', accountBound: true });
  assert.equal((await q.flush({ force: true })).dropped, 1);
  assert.deepEqual([q.statuses.length, (await q.files()).length], [0, 0]);

  q.signIn({ binding: account, generation, tenantId: 'fixture-tenant', accountBound: true });
  await q.close('thread-b');
  await q.flush();
  assert.equal((await q.files()).length, 1);
  await clearCaptureQueue(q.stateDir);
  assert.deepEqual(await q.files(), []);
  assert.equal((await q.flush({ force: true })).closed, 0);
  assert.equal(q.statuses.length, 0);
});

const lostMarksOf = async q => (await readdir(queueDirectory(q.stateDir))).filter(name => /^lost-[a-f\d]{64}\.json$/.test(name)).sort();
const DAY = 24 * 60 * 60 * 1000;

// Queue `count` turns of one conversation in as few calls as the queue takes.
async function fillQueue(q, threadId, count) {
  for (let from = 0; from < count; from += QUEUE_LIMITS.batchItems) {
    const turns = Array.from({ length: Math.min(QUEUE_LIMITS.batchItems, count - from) },
      (_, index) => ({ role: 'user', content: `${threadId} turn ${from + index}` }));
    await enqueueTurns({ stateDir: q.stateDir, gatewayBase, protection: sealing, account, threadId, turns });
  }
}

test('a close is not sent for a conversation whose turn was evicted, even when queueing the close made the room', async t => {
  const q = await setup(t);
  await fillQueue(q, 'thread-a', QUEUE_LIMITS.maxEntries);
  // The queue is full: queueing the end of the conversation evicts its oldest turn, and leaves a mark.
  await q.close('thread-a');
  assert.equal((await q.files()).length, QUEUE_LIMITS.maxEntries);
  assert.equal((await lostMarksOf(q)).length, 1);
  // A conversation that is marked keeps its mark while more of its turns make room, rather than rewriting it each time.
  const [markName] = await lostMarksOf(q);
  const markAt = async () => JSON.parse(await readFile(join(queueDirectory(q.stateDir), markName), 'utf8')).at;
  const lostAt = await markAt();
  await q.add('thread-a', 'user', 'After the close', { clock: () => lostAt + 1000 });
  assert.equal(await markAt(), lostAt);
  const logs = [];
  const summary = await q.flush({ log: message => logs.push(message) });
  assert.deepEqual([summary.sent, summary.closed, q.closes.length], [QUEUE_LIMITS.maxEntries - 1, 0, 0]);
  assert.ok(logs.includes('capture:queue:close-dropped:dropped-turns'));
  // The turns that remained went out in order, without the two that made room. The mark outlasts the close it suppressed.
  const sent = q.requests.flatMap(request => request.items);
  assert.deepEqual([sent[0], sent.at(-1)], ['user:thread-a turn 2', 'user:After the close']);
  assert.deepEqual([await q.files(), await lostMarksOf(q)], [[], [markName]]);
  // The conversation resumed and ended again: that end is dropped too, as long as the queue would have kept the lost turn.
  await q.add('thread-a', 'user', 'After a resume');
  await q.close('thread-a');
  await q.flush();
  assert.deepEqual(q.closes, []);
  const later = () => lostAt + QUEUE_LIMITS.maxAgeMs + 60_000;
  await q.add('thread-a', 'user', 'Much later', { clock: later });
  await q.close('thread-a', { clock: later });
  await q.flush({ clock: later });
  assert.deepEqual(q.closes.map(close => close.thread), ['thread-a']);
});

test('a lost turn marks only its own conversation, and an eviction by another conversation\'s turn counts', async t => {
  const q = await setup(t);
  await fillQueue(q, 'thread-x', 150);
  await fillQueue(q, 'thread-a', 49);
  await q.close('thread-a');
  assert.deepEqual(await lostMarksOf(q), []);
  // The queue is full again, and the oldest turn that makes room is thread-x's.
  await q.close('thread-x');
  assert.deepEqual(await lostMarksOf(q), [`lost-${conversationKey(gatewayBase, 'thread-x')}.json`]);
  await q.flush();
  assert.deepEqual(q.closes.map(close => close.thread), ['thread-a']);
  assert.deepEqual(await lostMarksOf(q), [`lost-${conversationKey(gatewayBase, 'thread-x')}.json`]);

  // A turn of another conversation makes room for the one that is queued.
  const other = await setup(t);
  await fillQueue(other, 'thread-x', QUEUE_LIMITS.maxEntries);
  await other.add('thread-a', 'user', 'A1');
  await other.close('thread-a');
  await other.close('thread-x');
  await other.flush();
  assert.deepEqual(other.closes.map(close => close.thread), ['thread-a']);
});

test('a turn the sender dropped in one run still keeps the conversation from being closed in the next', async t => {
  const q = await setup(t);
  await q.add('thread-a', 'user', 'BAD');
  await q.add('thread-a', 'user', 'A2');
  await q.close('thread-a');
  let outage = true;
  q.respondWith(async turn => {
    if (turn.items.some(item => item.content === 'BAD')) throw problemOf(422);
    if (outage) throw problemOf(503);
    return {};
  });
  // The refused turn is dropped; the next one meets an outage, which stops the run before the close.
  const first = await q.flush();
  assert.deepEqual([first.dropped, first.error, q.closes.length], [1, 'server', 0]);
  assert.equal((await lostMarksOf(q)).length, 1);
  outage = false;
  const logs = [];
  const second = await q.flush({ force: true, log: message => logs.push(message) });
  assert.deepEqual([second.sent, second.closed, q.closes.length], [1, 0, 0]);
  assert.ok(logs.includes('capture:queue:close-dropped:dropped-turns'));
  assert.equal((await q.files()).length, 0);
  assert.equal((await lostMarksOf(q)).length, 1);
});

test('every close of a conversation that lost a turn is dropped, whether they come together or in later runs', async t => {
  const q = await setup(t);
  await q.add('thread-a', 'user', 'BAD');
  await q.close('thread-a');
  await q.close('thread-a');
  q.respondWith(async () => { throw problemOf(422); });
  const logs = [];
  await q.flush({ log: message => logs.push(message) });
  assert.deepEqual(q.closes, []);
  assert.equal(logs.filter(message => message === 'capture:queue:close-dropped:dropped-turns').length, 2);
  // Another end later, with no turn between, is dropped too.
  await q.close('thread-a');
  await q.flush({ force: true });
  assert.deepEqual([q.closes, await q.files()], [[], []]);
});

test('a loss mark is refreshed by a later loss, so a conversation that keeps losing turns stays marked', async t => {
  const q = await setup(t);
  let now = Date.now();
  const clock = () => now;
  const loseTurn = async () => {
    await q.add('thread-a', 'user', 'BAD', { clock });
    await q.flush({ clock, force: true });
  };
  q.respondWith(async () => { throw problemOf(422); });
  await loseTurn();
  const [markName] = await lostMarksOf(q);
  const markAt = async () => JSON.parse(await readFile(join(queueDirectory(q.stateDir), markName), 'utf8')).at;
  const first = await markAt();
  // A loss soon after leaves the mark as it was; one after the refresh interval rewrites it.
  now += QUEUE_LIMITS.lostMarkRefreshMs / 2;
  await loseTurn();
  assert.equal(await markAt(), first);
  now += QUEUE_LIMITS.lostMarkRefreshMs;
  await loseTurn();
  assert.equal(await markAt(), now);
  // A loss 6.5 days on refreshes it again, so the mark still stands more than 7 days after the first loss.
  now += 6.5 * DAY;
  await loseTurn();
  now += 0.8 * DAY;
  await q.close('thread-a', { clock });
  q.respondWith(async () => ({}));
  await q.flush({ clock, force: true });
  assert.deepEqual(q.closes, []);
  assert.ok(now - first > QUEUE_LIMITS.maxAgeMs);
  // Once the queue would no longer have kept the latest lost turn, the conversation can be closed.
  now += QUEUE_LIMITS.maxAgeMs;
  await q.add('thread-a', 'user', 'A fresh turn', { clock });
  await q.close('thread-a', { clock });
  await q.flush({ clock, force: true });
  assert.deepEqual(q.closes.map(close => close.thread), ['thread-a']);
});

test('a turn the sender drops for any reason leaves a mark: failing for good, unreadable or superseded by a reset', async t => {
  // Superseded by a memory reset.
  const reset = await setup(t);
  await reset.add('thread-a', 'user', 'A1');
  reset.respondWith(async () => { throw finished(409, 'reset_superseded'); });
  assert.equal((await reset.flush()).dropped, 1);
  assert.equal((await lostMarksOf(reset)).length, 1);

  // Failed under a second key, an hour after the first.
  const failing = await setup(t);
  let now = Date.now();
  const clock = () => now;
  await failing.add('thread-a', 'user', 'A1', { clock });
  failing.respondWith(async () => { throw finished(503); });
  await failing.flush({ clock });
  assert.deepEqual(await lostMarksOf(failing), []);
  now += 61 * 60 * 1000;
  assert.equal((await failing.flush({ clock, force: true })).dropped, 1);
  assert.equal((await lostMarksOf(failing)).length, 1);

  // A turn that cannot be opened.
  const unreadable = await setup(t);
  await unreadable.add('thread-a', 'user', 'Unreadable.');
  const tampered = { ...sealing, async unprotect(value) {
    const text = await sealing.unprotect(value);
    if (text.includes('Unreadable.')) throw new Error('tampered');
    return text;
  } };
  assert.equal((await unreadable.flush({ protectionFor: () => tampered })).dropped, 1);
  assert.equal((await lostMarksOf(unreadable)).length, 1);
  // Each of these conversations is not closed.
  for (const q of [reset, unreadable]) {
    await q.close('thread-a');
    await q.flush({ force: true });
    assert.deepEqual(q.closes, []);
  }
});

test('turns that expired in the queue keep their conversation from being closed, whether queueing or the sender found them', async t => {
  const q = await setup(t);
  let now = Date.now();
  const clock = () => now;
  await q.add('thread-a', 'user', 'Old turn', { clock });
  await q.add('thread-b', 'user', 'Old turn of another conversation', { clock });
  now += 8 * DAY;
  // Queueing the end of one conversation discards the expired turns of both.
  await q.close('thread-a', { clock });
  assert.equal((await lostMarksOf(q)).length, 2);
  await q.close('thread-b', { clock });
  await q.flush({ clock });
  assert.deepEqual([q.requests, q.closes], [[], []]);
  assert.deepEqual(await q.files(), []);
  assert.equal((await lostMarksOf(q)).length, 2);

  // Found by the sender, before any end is queued.
  const sender = await setup(t);
  now = Date.now();
  await sender.add('thread-a', 'user', 'Old turn', { clock });
  now += 8 * DAY;
  assert.equal((await sender.flush({ clock })).dropped, 1);
  assert.equal((await lostMarksOf(sender)).length, 1);
  await sender.close('thread-a', { clock });
  await sender.flush({ clock });
  assert.deepEqual(sender.closes, []);

  // An expired end loses nothing but itself: the conversation's next end is sent.
  const ends = await setup(t);
  now = Date.now();
  await ends.close('thread-a', { clock });
  now += 8 * DAY;
  await ends.add('thread-a', 'user', 'A fresh turn', { clock });
  await ends.close('thread-a', { clock });
  await ends.flush({ clock });
  assert.deepEqual(ends.closes.map(close => close.thread), ['thread-a']);
});

test('a close that was asked for already is not dropped for a turn that is lost afterwards', async t => {
  const q = await setup(t);
  acceptCloses(q);
  q.respondToStatus(running);
  await q.close('thread-a');
  await q.flush();
  assert.equal((await headersOf(q)).length, 1);
  await q.add('thread-a', 'user', 'BAD');
  q.respondWith(async () => { throw problemOf(422); });
  await q.flush({ force: true });
  assert.equal((await lostMarksOf(q)).length, 1);
  // The close the gateway accepted finishes as it would have, and the mark waits for the conversation's next end.
  q.respondToStatus(succeeded);
  await q.flush({ force: true });
  assert.deepEqual(await q.files(), []);
  assert.equal(q.closes.length, 1);
  assert.equal((await lostMarksOf(q)).length, 1);
});

test('a close whose job failed is not asked for again once a turn of the conversation was lost, and its entry is dropped', async t => {
  // A failed job, and a request the gateway no longer knows, are the two ways a read ends in a new close.
  for (const reply of [failedClose('episodes_pending'), async () => { throw problem(404, 'request_not_found'); }]) {
    const q = await setup(t);
    acceptCloses(q);
    q.respondToStatus(running);
    await q.close('thread-a');
    await q.flush();
    // A turn queued after the close is refused for good, which marks the conversation.
    await q.add('thread-a', 'user', 'BAD');
    q.respondWith(async () => { throw problemOf(422); });
    await q.flush({ force: true });
    assert.equal((await lostMarksOf(q)).length, 1);
    q.respondToStatus(reply);
    const logs = [];
    await q.flush({ force: true, log: message => logs.push(message) });
    assert.equal(q.closes.length, 1);
    assert.deepEqual(await q.files(), []);
    assert.ok(logs.includes('capture:queue:close-dropped:dropped-turns'));
    // Nothing is read or asked for afterwards: the two reads are the ones made before the entry was dropped.
    await q.flush({ force: true });
    assert.deepEqual([q.closes.length, q.statuses.length], [1, 2]);
    assert.equal((await lostMarksOf(q)).length, 1);
  }
});

test('a close that the gateway replays as failed is not sent under the next key when a turn was lost meanwhile', async t => {
  const q = await setup(t);
  await q.close('thread-a');
  q.respondToClose(async () => {
    // What another hook leaves when it queues turns past the limit while this sender is talking to the gateway.
    await writeFile(join(queueDirectory(q.stateDir), `lost-${conversationKey(gatewayBase, 'thread-a')}.json`), JSON.stringify({ version: 1, at: Date.now() }));
    throw finished(503, 'episodes_pending');
  });
  const logs = [];
  const summary = await q.flush({ log: message => logs.push(message) });
  assert.deepEqual([summary.closed, summary.error, q.closes.length], [0, null, 1]);
  assert.deepEqual(await q.files(), []);
  assert.deepEqual(logs.filter(message => message.startsWith('capture:queue:close-')), ['capture:queue:close-failed:episodes_pending', 'capture:queue:close-dropped:dropped-turns']);
});

test('loss marks hold no content, go with a sign-out, and stay bounded: expired, damaged and the oldest give way', async t => {
  const q = await setup(t);
  await q.add('mh:claude:SECRET_SESSION_ID', 'user', 'BAD');
  q.respondWith(async () => { throw problemOf(422); });
  await q.flush();
  const [name] = await lostMarksOf(q);
  assert.equal(name, `lost-${conversationKey(gatewayBase, 'mh:claude:SECRET_SESSION_ID')}.json`);
  const path = join(queueDirectory(q.stateDir), name);
  const raw = await readFile(path, 'utf8');
  assert.deepEqual(Object.keys(JSON.parse(raw)).sort(), ['at', 'version']);
  assert.doesNotMatch(`${name}${raw}`, /SECRET_SESSION_ID|BAD/);
  if (process.platform !== 'win32') assert.equal((await lstat(path)).mode & 0o777, 0o600);
  await clearCaptureQueue(q.stateDir);
  assert.deepEqual(await lostMarksOf(q), []);

  // More marks than the bound, one too old to matter and one damaged; the next loss tidies them.
  const bounded = await setup(t);
  const now = Date.now();
  await bounded.add('thread-new', 'user', 'BAD');
  const directory = queueDirectory(bounded.stateDir);
  const markName = label => `lost-${createHash('sha256').update(label).digest('hex')}.json`;
  for (let index = 0; index < QUEUE_LIMITS.lostMarks - 1; index++) {
    await writeFile(join(directory, markName(`recent-${index}`)), JSON.stringify({ version: 1, at: now - 1000 - index }));
  }
  await writeFile(join(directory, markName('expired')), JSON.stringify({ version: 1, at: now - 8 * DAY }));
  await writeFile(join(directory, markName('damaged')), 'not json');
  await writeFile(join(directory, markName('older')), JSON.stringify({ version: 1, at: now - 5 * DAY }));
  bounded.respondWith(async () => { throw problemOf(422); });
  await bounded.flush();
  const kept = await lostMarksOf(bounded);
  assert.equal(kept.length, QUEUE_LIMITS.lostMarks);
  assert.ok(kept.includes(`lost-${conversationKey(gatewayBase, 'thread-new')}.json`));
  for (const gone of ['expired', 'damaged', 'older']) assert.ok(!kept.includes(markName(gone)), gone);
  assert.ok(kept.includes(markName(`recent-${QUEUE_LIMITS.lostMarks - 2}`)));
});
