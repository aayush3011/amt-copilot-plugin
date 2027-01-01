import test from 'node:test';
import assert from 'node:assert/strict';
import { request } from 'node:http';
import { appendFile, mkdir, mkdtemp, readFile, rm, utimes, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { loadConfig } from '../src/config.mjs';
import { createClient } from '../src/client.mjs';
import { MemoryHouseError } from '../src/errors.mjs';
import { createGateway, loadCanvasData, shapeCanvasData, summarizeCanvasData } from '../src/canvas/data.mjs';
import { importMemories, importSessions, listSessions } from '../src/canvas/importers.mjs';
import { canvasActionError, startCanvasServer } from '../src/canvas/index.mjs';
import { fixtureDeployment } from './helpers/deployment.mjs';
import { mockGateway } from './helpers/gateway.mjs';

const ROOT = 'node:11111111-1111-4111-8111-111111111111';
const PYTHON = 'node:22222222-2222-4222-8222-222222222222';
const BRANCH = 'node:33333333-3333-4333-8333-333333333333';
const DOTNET = 'node:44444444-4444-4444-8444-444444444444';
const ORPHAN = 'node:99999999-9999-4999-8999-999999999999';
// GET /v1/spaces/{id} responses: path joins the names from the hierarchy's root.
const SPACES = [
  { id: BRANCH, hierarchy_id: 'hierarchy:1', parent_id: PYTHON, name: 'hotfix-4.14.x', path: 'Cosmos DB SDKs/Python SDK/hotfix-4.14.x', depth: 3, status: 'active' },
  { id: ROOT, hierarchy_id: 'hierarchy:1', parent_id: null, name: 'Cosmos DB SDKs', path: 'Cosmos DB SDKs', depth: 1, status: 'active', metadata: { description: 'Demo root' } },
  { id: PYTHON, hierarchy_id: 'hierarchy:1', parent_id: ROOT, name: 'Python SDK', path: 'Cosmos DB SDKs/Python SDK', depth: 2, status: 'active' },
  { id: DOTNET, hierarchy_id: 'hierarchy:1', parent_id: ROOT, name: '.NET SDK', path: 'Cosmos DB SDKs/.NET SDK', depth: 2, status: 'active' },
];
// Learning Spaces records carry space_key; old-1 keeps the scope_key of earlier stores.
const MEMORIES = [
  { id: 'personal-1', space_key: 'user:fixture', memory_type: 'fact', content: 'I prefer pytest -k for focused runs.', created_at: '2026-10-01T00:00:00Z', source: { application: 'github-copilot', source: 'github-copilot' } },
  { id: 'branch-1', space_key: BRANCH, memory_type: 'procedural', content: 'Install packages through the approved package feed.', created_at: '2026-10-03T00:00:00Z', tags: ['pip'] },
  { id: 'python-1', space_key: PYTHON, memory_type: 'fact', content: 'Curator note: run the emulator tests before release.', created_at: '2026-10-02T00:00:00Z' },
  { id: 'orphan-1', space_key: ORPHAN, memory_type: 'fact', content: 'A Space the caller cannot list.', created_at: '2026-10-04T00:00:00Z' },
  { id: 'old-1', scope_key: 'user:fixture', memory_type: 'fact', content: 'Superseded preference.', created_at: '2026-09-01T00:00:00Z', superseded_by: 'personal-1' },
];

async function signedIn(t, gateway, { signIn = true } = {}) {
  const home = await mkdtemp(join(tmpdir(), 'memory-house-canvas-'));
  t.after(() => rm(home, { recursive: true, force: true }));
  const config = loadConfig({ home, deployment: fixtureDeployment(gateway.base), env: { MH_ALLOW_INSECURE_LOCALHOST: '1' } });
  const client = createClient({ config, acquireToken: async () => ({ accessToken: 'fixture-access-1', expiresAt: Math.floor(Date.now() / 1000) + 3600 }) });
  if (!signIn) await client.logout();
  return { home, client, gateway: createGateway({ client }) };
}

async function hierarchyGateway(t) {
  const gateway = await mockGateway(t);
  gateway.state.spaces = SPACES;
  gateway.state.whoami = { ...gateway.state.whoami, read_spaces: ['user:fixture', ...SPACES.map(space => space.id)] };
  gateway.state.memories = MEMORIES;
  return gateway;
}

function raw(url, { method = 'GET', path = '/', headers = {}, body } = {}) {
  const target = new URL(url);
  return new Promise((resolve, reject) => {
    const req = request({ host: target.hostname, port: target.port, method, path, headers }, res => {
      let text = '';
      res.setEncoding('utf8');
      res.on('data', chunk => { text += chunk; });
      res.on('end', () => resolve({ status: res.statusCode, headers: res.headers, text, json: () => JSON.parse(text) }));
    });
    req.on('error', reject);
    req.end(body);
  });
}

test('canvas data lists personal memories and every readable Learning Space by path', async t => {
  const gateway = await hierarchyGateway(t);
  const { gateway: client } = await signedIn(t, gateway);
  const data = await loadCanvasData(client);
  assert.equal(data.principal, 'user:fixture');
  assert.equal(data.tenant, 'tenant-fixture');
  assert.deepEqual(data.warnings, []);
  assert.equal(data.has_more, false);
  assert.equal(data.next_cursor, null);
  assert.equal(data.total, 4);
  assert.deepEqual(data.rows.map(row => [row.kind, row.name, row.depth, row.count]), [
    ['personal', 'Personal', 0, 1],
    ['root', 'Cosmos DB SDKs', 0, 0],
    ['node', '.NET SDK', 1, 0],
    ['node', 'Python SDK', 1, 1],
    ['node', 'hotfix-4.14.x', 2, 1],
    ['unlisted', 'Unlisted node', 0, 1],
  ]);
  assert.equal(data.rows[4].path, 'Cosmos DB SDKs / Python SDK / hotfix-4.14.x');
  assert.equal(data.rows[1].description, 'Demo root');
  const [branch] = data.groups[BRANCH];
  assert.equal(branch.scope_kind, 'node');
  assert.equal(branch.scope_label, 'hotfix-4.14.x');
  assert.equal(branch.scope_path, 'Cosmos DB SDKs / Python SDK / hotfix-4.14.x');
  assert.deepEqual(branch.tags, ['pip']);
  assert.equal(data.groups['user:fixture'][0].source, 'github-copilot');
  assert.equal(data.groups[ORPHAN][0].scope_kind, 'unlisted');

  const listing = gateway.state.requests.filter(entry => entry.path === '/inference/memory/memories');
  assert.equal(listing.length, 1);
  assert.deepEqual(listing[0].query, [['page_size', '50']]);
  // whoami lists the readable Spaces and each is named once; the canvas no longer calls /v1/me/reach.
  const spaces = gateway.state.requests.filter(entry => entry.path.startsWith('/inference/memory/v1/spaces/'));
  assert.deepEqual(spaces.map(entry => decodeURIComponent(entry.path.split('/').pop())).sort(), SPACES.map(space => space.id).sort());
  assert.equal(gateway.state.requests.some(entry => entry.path.endsWith('/v1/me/reach')), false);
  for (const call of [gateway.state.requests.find(entry => entry.path === '/inference/memory/whoami'), ...spaces]) {
    assert.match(call.authorization, /^Bearer fixture-access-/);
  }
});

test('the canvas sends its search to the gateway as content_contains, which matches memory text only', async t => {
  const gateway = await hierarchyGateway(t);
  const { gateway: client } = await signedIn(t, gateway);
  const listings = () => gateway.state.requests.filter(entry => entry.path === '/inference/memory/memories');
  const searched = await loadCanvasData(client, { search: '  EMULATOR ' });
  assert.deepEqual(listings().at(-1).query, [['page_size', '50'], ['content_contains', 'EMULATOR']]);
  assert.equal(searched.total, 1);
  assert.equal(searched.server_search, true);
  assert.deepEqual(Object.keys(searched.groups), [PYTHON]);
  assert.equal(searched.rows.find(row => row.scope === BRANCH).count, 0);
  // The gateway matches the text of a memory, so a node's name, a memory's ID or a tag finds nothing.
  for (const search of ['hotfix', 'branch-1', 'pip']) assert.equal((await loadCanvasData(client, { search })).total, 0, search);
  // A blank search is no search: nothing is sent and the page is not marked as searched.
  const blank = await loadCanvasData(client, { search: '   ' });
  assert.equal(blank.server_search, false);
  assert.equal(blank.total, 4);
  assert.equal(listings().at(-1).query.some(([key]) => key === 'content_contains'), false);
});

test('canvas filters pass type and superseded visibility to the listing', async t => {
  const gateway = await hierarchyGateway(t);
  const { gateway: client } = await signedIn(t, gateway);
  // Insights can be listed when a request names them; unknown types and the removed count are ignored.
  const filtered = await loadCanvasData(client, { memoryTypes: ['fact', 'bogus', 'insight'], includeSuperseded: true, search: 'emulator', limit: 3 });
  assert.equal(filtered.has_more, false);
  assert.equal('limit' in filtered, false);
  const [listing] = gateway.state.requests.filter(entry => entry.path === '/inference/memory/memories');
  assert.deepEqual(listing.query, [
    ['page_size', '50'], ['memory_types', 'fact'], ['memory_types', 'insight'], ['include_superseded', 'true'], ['content_contains', 'emulator'],
  ]);
  const all = await loadCanvasData(client, { includeSuperseded: true });
  assert.equal(all.groups['user:fixture'].find(item => item.id === 'old-1').superseded, true);
});

test('a search pages with the gateway: its cursor continues the same text, and another text cannot reuse it', async t => {
  const gateway = await pagedGateway(t);
  const { gateway: client } = await signedIn(t, gateway);
  const listings = () => gateway.state.requests.filter(entry => entry.path === '/inference/memory/memories');
  const first = await loadCanvasData(client, { search: 'note' });
  assert.equal(first.total, 50);
  assert.equal(first.has_more, true);
  assert.equal(first.server_search, true);
  const next = await loadCanvasData(client, { search: 'note' }, { cursor: first.next_cursor, knownScopes: first.rows.map(row => row.scope) });
  assert.equal(next.total, 50);
  assert.equal(next.server_search, true);
  assert.deepEqual(listings().at(-1).query, [['page_size', '50'], ['content_contains', 'note'], ['cursor', first.next_cursor]]);
  await assert.rejects(loadCanvasData(client, { search: 'other' }, { cursor: first.next_cursor }), { code: 'HTTP_ERROR', status: 422 });
  // The gateway's search reaches memories that no page loaded yet, and a short result ends on its first page.
  const few = await loadCanvasData(client, { search: 'NOTE 7.' });
  assert.equal(few.total, 1);
  assert.equal(few.has_more, false);
  assert.equal(few.next_cursor, null);
});

test('a gateway from before content_contains is listed without it and searched here, then asked again later', async t => {
  const gateway = await hierarchyGateway(t);
  gateway.state.contentSearch = false;
  const { gateway: client } = await signedIn(t, gateway);
  const listings = () => gateway.state.requests.filter(entry => entry.path === '/inference/memory/memories');
  let time = Date.parse('2026-12-09T00:00:00Z');
  const now = () => time;

  const first = await loadCanvasData(client, { search: 'hotfix' }, { now });
  // The refused request, then the same page listed without the filter.
  assert.deepEqual(listings().map(entry => entry.query), [[['page_size', '50'], ['content_contains', 'hotfix']], [['page_size', '50']]]);
  assert.equal(first.server_search, false);
  // Without the gateway's search, the loaded memories are matched on text, node, ID and tag, as they were.
  assert.deepEqual(Object.keys(first.groups), [BRANCH]);
  assert.deepEqual(Object.keys((await loadCanvasData(client, { search: 'pip' }, { now })).groups), [BRANCH]);
  assert.deepEqual(Object.keys((await loadCanvasData(client, { search: 'branch-1' }, { now })).groups), [BRANCH]);
  assert.equal(listings().length, 4);

  // Once the gateway was updated, it is asked again after a while and searches for itself.
  gateway.state.contentSearch = true;
  time += 5 * 60 * 1000;
  assert.equal((await loadCanvasData(client, { search: 'emulator' }, { now })).server_search, false);
  time += 5 * 60 * 1000;
  const updated = await loadCanvasData(client, { search: 'emulator' }, { now });
  assert.equal(updated.server_search, true);
  assert.equal(updated.total, 1);
  assert.deepEqual(listings().at(-1).query, [['page_size', '50'], ['content_contains', 'emulator']]);
});

test('a listing that began without the gateway\'s search goes on without it, and one that began with it cannot go on without it', async t => {
  const gateway = await pagedGateway(t);
  gateway.state.contentSearch = false;
  const { gateway: client } = await signedIn(t, gateway);
  const listings = () => gateway.state.requests.filter(entry => entry.path === '/inference/memory/memories');
  let time = Date.parse('2026-12-09T00:00:00Z');
  const now = () => time;

  const first = await loadCanvasData(client, { search: 'note' }, { now });
  assert.deepEqual([first.server_search, first.has_more], [false, true]);
  // The gateway is updated, and the wait before it is asked again has passed, before the next page is asked for.
  gateway.state.contentSearch = true;
  time += 11 * 60 * 1000;
  const next = await loadCanvasData(client, { search: 'note' }, { now, cursor: first.next_cursor, searchMode: 'local' });
  assert.deepEqual([next.server_search, next.total], [false, 50]);
  assert.deepEqual(listings().at(-1).query, [['page_size', '50'], ['cursor', first.next_cursor]]);

  // A listing that starts over asks the gateway again, and its cursor goes on with the gateway's own search.
  const again = await loadCanvasData(client, { search: 'note' }, { now });
  assert.equal(again.server_search, true);
  const onward = await loadCanvasData(client, { search: 'note' }, { now, cursor: again.next_cursor, searchMode: 'gateway' });
  assert.equal(onward.server_search, true);
  assert.deepEqual(listings().at(-1).query, [['page_size', '50'], ['content_contains', 'note'], ['cursor', again.next_cursor]]);

  // The gateway refuses the filter again while a listing that began with it is open: that listing cannot go on, and
  // says so, rather than listing the rest without the filter under a cursor that belongs to the search.
  gateway.state.contentSearch = false;
  await assert.rejects(loadCanvasData(client, { search: 'note' }, { now, cursor: again.next_cursor, searchMode: 'gateway' }), { code: 'LISTING_CHANGED' });
  // A new listing then goes without the filter at once, until the wait is over.
  gateway.state.requests.length = 0;
  assert.equal((await loadCanvasData(client, { search: 'note' }, { now })).server_search, false);
  assert.deepEqual(listings().map(entry => entry.query), [[['page_size', '50']]]);
});

test('only a refusal of content_contains by name makes the canvas search without the gateway', async t => {
  const gateway = await pagedGateway(t);
  const { gateway: client } = await signedIn(t, gateway);
  // A stale cursor is refused with 422 too, but about the cursor: that reaches the caller and changes nothing.
  await assert.rejects(loadCanvasData(client, { search: 'note' }, { cursor: 'not-a-cursor' }), { code: 'HTTP_ERROR', status: 422 });
  gateway.state.requests.length = 0;
  const page = await loadCanvasData(client, { search: 'note' });
  assert.equal(page.server_search, true);
  assert.equal(gateway.state.requests.filter(entry => entry.path === '/inference/memory/memories').length, 1);
  // Other listing failures are not taken for a gateway without the filter either.
  gateway.state.listingStatus = 503;
  await assert.rejects(loadCanvasData(client, { search: 'note' }), { code: 'HTTP_ERROR', status: 503 });
});

// 120 memories, one of them in a Space the caller cannot name, newest first by created_at.
async function pagedGateway(t) {
  const gateway = await hierarchyGateway(t);
  gateway.state.memories = Array.from({ length: 120 }, (_, index) => ({
    id: `m-${String(index).padStart(3, '0')}`, space_key: index === 7 ? ORPHAN : 'user:fixture', memory_type: 'fact',
    content: `Note ${index}.`, created_at: new Date(Date.UTC(2026, 9, 1, 0, 0, 120 - index)).toISOString(),
  }));
  return gateway;
}

test('the canvas loads one page of 50 and continues from the gateway cursor', async t => {
  const gateway = await pagedGateway(t);
  const { gateway: client } = await signedIn(t, gateway);
  const listings = () => gateway.state.requests.filter(entry => entry.path === '/inference/memory/memories');

  const first = await loadCanvasData(client);
  assert.equal(first.total, 50);
  assert.equal(first.has_more, true);
  assert.equal(typeof first.next_cursor, 'string');
  assert.deepEqual(listings().map(entry => entry.query), [[['page_size', '50']]]);
  // The memory in the Space nobody can name is on this page, so its scope has a row.
  assert.equal(first.rows.find(row => row.scope === ORPHAN).count, 1);

  const second = await loadCanvasData(client, {}, { cursor: first.next_cursor, knownScopes: first.rows.map(row => row.scope) });
  assert.equal(second.total, 50);
  assert.equal(second.has_more, true);
  assert.deepEqual(listings().at(-1).query, [['page_size', '50'], ['cursor', first.next_cursor]]);
  // The page itself holds none of that scope's memories, but the panel already shows it, so its row stays.
  assert.equal(second.groups[ORPHAN], undefined);
  assert.deepEqual(second.rows.find(row => row.scope === ORPHAN), { scope: ORPHAN, kind: 'unlisted', name: 'Unlisted node', path: ORPHAN, depth: 0, count: 0 });
  // Without the panel's scopes, a later page only lists what it holds.
  const bare = await loadCanvasData(client, {}, { cursor: first.next_cursor });
  assert.equal(bare.rows.some(row => row.scope === ORPHAN), false);

  const last = await loadCanvasData(client, {}, { cursor: second.next_cursor, knownScopes: second.rows.map(row => row.scope) });
  assert.equal(last.total, 20);
  assert.equal(last.has_more, false);
  assert.equal(last.next_cursor, null);
});

test('a cursor is used only with the filters that produced it, and bad values are refused before any request', async t => {
  const gateway = await pagedGateway(t);
  const { gateway: client } = await signedIn(t, gateway);
  const first = await loadCanvasData(client, { memoryTypes: ['fact'] });
  const next = await loadCanvasData(client, { memoryTypes: ['fact'] }, { cursor: first.next_cursor });
  assert.equal(next.total, 50);
  await assert.rejects(loadCanvasData(client, { memoryTypes: ['procedural'] }, { cursor: first.next_cursor }), { code: 'HTTP_ERROR', status: 422 });
  gateway.state.requests.length = 0;
  await assert.rejects(loadCanvasData(client, {}, { cursor: 7 }), { code: 'INVALID_PAYLOAD' });
  assert.equal(gateway.state.requests.filter(entry => entry.path === '/inference/memory/memories').length, 0);
});

test('the paging scopes a panel sends are limited and only name rows', () => {
  const rows = scopes => shapeCanvasData({ listing: { items: [] }, knownScopes: scopes }).rows.map(row => row.scope);
  assert.deepEqual(rows(['user:me', 'node:one', 'plain', 7, '', null, 'node:one']), ['user:me', 'node:one', 'plain']);
  assert.equal(rows(Array.from({ length: 300 }, (_, index) => `node:${index}`)).length, 200);
  assert.deepEqual(rows('node:one'), []);
});

test('promoted copies show where they came from and why, from metadata or the older summary', () => {
  const nodes = [{ id: BRANCH, name: 'hotfix-4.14.x', path: 'Cosmos DB SDKs/Python SDK/hotfix-4.14.x' }];
  const metadata = {
    promoted_from_scope: BRANCH,
    promotion_origin_principal: 'user:origin',
    topology_assessment: { rationale: 'Applies to every Python SDK branch.' },
    promoted_at: '2026-10-09T00:00:00Z',
  };
  const legacy = { from_scope: BRANCH, origin: 'user:origin', rationale: 'Applies to every Python SDK branch.', promoted_at: '2026-10-09T00:00:00Z' };
  for (const item of [{ metadata }, { promotion: legacy }]) {
    const data = shapeCanvasData({
      nodes,
      listing: { items: [{ id: 'm1', scope_key: PYTHON, memory_type: 'fact', content: 'Use the approved feed.', ...item }] },
    });
    assert.deepEqual(Object.values(data.groups).flat()[0].promotion, {
      from_scope: BRANCH,
      from_label: 'Cosmos DB SDKs / Python SDK / hotfix-4.14.x',
      origin: 'user:origin',
      rationale: 'Applies to every Python SDK branch.',
      promoted_at: '2026-10-09T00:00:00Z',
    });
  }
  const plain = shapeCanvasData({ listing: { items: [{ id: 'm2', scope_key: 'user:me', memory_type: 'fact', content: 'x', metadata: {} }] } });
  assert.equal(Object.values(plain.groups).flat()[0].promotion, null);
});

test('identity and Space failures degrade to warnings; listing and sign-in failures are fatal', async t => {
  const gateway = await hierarchyGateway(t);
  const { gateway: client } = await signedIn(t, gateway);
  gateway.state.spaceStatus = 503;
  const unnamed = await loadCanvasData(client);
  assert.equal(unnamed.principal, 'user:fixture');
  assert.equal(unnamed.warnings.length, 1);
  assert.doesNotMatch(JSON.stringify(unnamed), /fixture-provider-secret/);
  assert.deepEqual(unnamed.rows.map(row => row.kind), ['personal', 'unlisted', 'unlisted', 'unlisted']);

  gateway.state.spaceStatus = 200;
  gateway.state.whoamiStatus = 500;
  const degraded = await loadCanvasData(client);
  assert.equal(degraded.principal, null);
  assert.equal(degraded.warnings.length, 1);
  assert.doesNotMatch(JSON.stringify(degraded), /fixture-provider-secret/);
  assert.deepEqual(degraded.rows.map(row => row.kind), ['personal', 'unlisted', 'unlisted', 'unlisted']);

  gateway.state.listingStatus = 500;
  await assert.rejects(loadCanvasData(client), { code: 'HTTP_ERROR' });
  const { gateway: signedOut } = await signedIn(t, gateway, { signIn: false });
  await assert.rejects(loadCanvasData(signedOut), error => {
    assert.equal(error.code, 'NOT_SIGNED_IN');
    assert.equal(canvasActionError(error).code, 'not_signed_in');
    return true;
  });
});

test('the refresh summary is compact reference data labelled by node path', async t => {
  const gateway = await hierarchyGateway(t);
  const { gateway: client } = await signedIn(t, gateway);
  const summary = summarizeCanvasData(await loadCanvasData(client), { maxItems: 2, maxChars: 20 });
  assert.equal(summary.referenceOnly, true);
  assert.equal(summary.total, 4);
  assert.equal(summary.truncated, true);
  assert.deepEqual(summary.memories.map(item => item.scope), ['Personal', 'Cosmos DB SDKs / Python SDK']);
  assert.equal(summary.memories[1].content, 'Curator note: run th...');
  assert.ok(summary.scopes.some(scope => scope.name === 'hotfix-4.14.x' && scope.count === 1));
});

test('canvas server serves a nonce-protected panel and guards every API route', async t => {
  const gateway = await hierarchyGateway(t);
  const { client } = await signedIn(t, gateway);
  const server = await startCanvasServer({ gateway: { client }, roots: { copilot: join(tmpdir(), 'none-c'), claude: join(tmpdir(), 'none-d') } });
  t.after(() => server.close());
  const { port } = new URL(server.url);
  assert.match(server.url, /^http:\/\/127\.0\.0\.1:\d+\/$/);
  const host = `127.0.0.1:${port}`;

  const page = await raw(server.url, { headers: { Host: host, 'Sec-Fetch-Site': 'cross-site' } });
  assert.equal(page.status, 200);
  const nonce = page.headers['content-security-policy'].match(/script-src 'nonce-([^']+)'/)[1];
  assert.ok(page.text.includes(`<script nonce="${nonce}">`));
  assert.ok(page.text.includes(JSON.stringify(server.token)));
  assert.equal(page.headers['cache-control'], 'no-store');
  assert.equal(page.headers['cross-origin-resource-policy'], undefined);
  assert.equal((await raw(server.url, { headers: { Host: `rebound.example:${port}` } })).status, 403);

  const api = (headers, path = '/api/memory') => raw(server.url, { path, headers: { Host: host, ...headers } });
  assert.equal((await api({})).status, 403);
  assert.equal((await api({ 'x-mh-canvas-token': `${server.token}x` })).status, 403);
  assert.equal((await api({ 'x-mh-canvas-token': server.token, 'Sec-Fetch-Site': 'cross-site' })).status, 403);
  assert.equal((await api({ 'x-mh-canvas-token': server.token, Host: `evil.example:${port}` })).status, 403);
  assert.equal((await api({ 'x-mh-canvas-token': server.token }, '/api/unknown')).status, 404);

  const ok = await api({ 'x-mh-canvas-token': server.token, 'Sec-Fetch-Site': 'same-origin' }, '/api/memory?search=approved');
  assert.equal(ok.status, 200);
  assert.equal(ok.headers['cross-origin-resource-policy'], 'same-origin');
  const data = ok.json();
  assert.equal(data.total, 1);
  // The route hands its search text to the gateway, which searches every memory.
  assert.equal(data.server_search, true);
  assert.equal(data.rows.find(row => row.scope === BRANCH).path, 'Cosmos DB SDKs / Python SDK / hotfix-4.14.x');

  const badSource = await api({ 'x-mh-canvas-token': server.token }, '/api/import/sessions?source=cursor');
  assert.equal(badSource.status, 400);
  assert.equal(badSource.json().error, 'INVALID_PAYLOAD');
  const post = (path, body, headers = {}) => raw(server.url, {
    method: 'POST', path, body, headers: { Host: host, 'x-mh-canvas-token': server.token, 'Content-Type': 'application/json', ...headers },
  });
  assert.equal((await post('/api/import/memories', '{"source":"copilot"}', { 'Content-Type': 'text/plain' })).status, 415);
  assert.equal((await post('/api/import/memories', '[]')).status, 400);
  assert.equal((await post('/api/import/memories', JSON.stringify({ source: 'copilot', pad: 'x'.repeat(70_000) }))).status, 413);
  assert.equal((await post('/api/import/sessions', JSON.stringify({ source: 'copilot', ids: ['../escape'] }))).status, 400);
});

test('canvas server returns one page per request and continues it from a cursor and the scopes shown', async t => {
  const gateway = await pagedGateway(t);
  const { client } = await signedIn(t, gateway);
  const server = await startCanvasServer({ gateway: { client }, roots: { copilot: tmpdir(), claude: tmpdir() } });
  t.after(() => server.close());
  const api = path => raw(server.url, { path, headers: { Host: new URL(server.url).host, 'x-mh-canvas-token': server.token } });

  const first = await api('/api/memory?limit=3');
  assert.equal(first.status, 200);
  const page = first.json();
  assert.equal(page.total, 50);
  assert.equal(page.has_more, true);
  assert.equal('limit' in page, false);
  assert.equal(page.rows.find(row => row.scope === ORPHAN).count, 1);

  const query = new URLSearchParams({ cursor: page.next_cursor });
  for (const row of page.rows) query.append('known_scope', row.scope);
  const second = (await api(`/api/memory?${query}`)).json();
  assert.equal(second.total, 50);
  assert.equal(second.rows.find(row => row.scope === ORPHAN).count, 0);
  const listings = gateway.state.requests.filter(entry => entry.path === '/inference/memory/memories');
  assert.deepEqual(listings.at(-1).query, [['page_size', '50'], ['cursor', page.next_cursor]]);

  // An empty cursor is the first page; one the gateway does not know fails without leaking its text.
  assert.equal((await api('/api/memory?cursor=')).json().total, 50);
  const stale = await api('/api/memory?cursor=not-a-cursor');
  assert.equal(stale.status, 502);
  assert.doesNotMatch(stale.text, /invalid_cursor/);
});

test('canvas server continues a search as the page before it was searched, and says when that cannot be', async t => {
  const open = async gateway => {
    const { client } = await signedIn(t, gateway);
    const server = await startCanvasServer({ gateway: { client }, roots: { copilot: tmpdir(), claude: tmpdir() } });
    t.after(() => server.close());
    return path => raw(server.url, { path, headers: { Host: new URL(server.url).host, 'x-mh-canvas-token': server.token } });
  };
  const listingsOf = gateway => gateway.state.requests.filter(entry => entry.path === '/inference/memory/memories');

  // The gateway has no search yet: the first page is listed without it and carries that listing's cursor. The
  // gateway gets the filter before Show more, and the next page still goes on without it.
  const old = await pagedGateway(t);
  old.state.contentSearch = false;
  const apiOld = await open(old);
  const first = (await apiOld('/api/memory?search=note')).json();
  assert.deepEqual([first.server_search, first.has_more], [false, true]);
  old.state.contentSearch = true;
  const next = (await apiOld(`/api/memory?search=note&cursor=${first.next_cursor}&search_mode=local`)).json();
  assert.deepEqual([next.server_search, next.total], [false, 50]);
  assert.deepEqual(listingsOf(old).at(-1).query, [['page_size', '50'], ['cursor', first.next_cursor]]);

  // A search the gateway took goes on with it, and a mode the server does not know is taken for none.
  const current = await pagedGateway(t);
  const apiCurrent = await open(current);
  const started = (await apiCurrent('/api/memory?search=note')).json();
  assert.equal(started.server_search, true);
  for (const mode of ['gateway', 'bogus']) {
    const onward = (await apiCurrent(`/api/memory?search=note&cursor=${started.next_cursor}&search_mode=${mode}`)).json();
    assert.equal(onward.server_search, true, mode);
    assert.deepEqual(listingsOf(current).at(-1).query, [['page_size', '50'], ['content_contains', 'note'], ['cursor', started.next_cursor]]);
  }
  // The filter goes away mid-listing: a clear message, not a page from the wrong listing.
  current.state.contentSearch = false;
  const changed = await apiCurrent(`/api/memory?search=note&cursor=${started.next_cursor}&search_mode=gateway`);
  assert.equal(changed.status, 502);
  assert.equal(changed.json().error, 'LISTING_CHANGED');
  assert.match(changed.json().message, /Select Refresh/);
});

test('canvas server reports a missing sign-in as 401 without leaking gateway text', async t => {
  const gateway = await hierarchyGateway(t);
  const { client } = await signedIn(t, gateway, { signIn: false });
  const server = await startCanvasServer({ gateway: { client }, roots: { copilot: tmpdir(), claude: tmpdir() } });
  t.after(() => server.close());
  const response = await raw(server.url, { path: '/api/memory', headers: { Host: new URL(server.url).host, 'x-mh-canvas-token': server.token } });
  assert.equal(response.status, 401);
  assert.equal(response.json().error, 'not_signed_in');
  assert.equal(gateway.state.requests.length, 0);
});

async function historyFixture(t) {
  const home = await mkdtemp(join(tmpdir(), 'memory-house-history-'));
  t.after(() => rm(home, { recursive: true, force: true }));
  const copilot = join(home, 'copilot', 'session-state');
  const claude = join(home, 'claude', 'projects');
  const lines = values => `${values.map(value => typeof value === 'string' ? value : JSON.stringify(value)).join('\n')}\n`;

  const newer = join(copilot, 'aaaaaaaa-0000-4000-8000-000000000001');
  await mkdir(newer, { recursive: true });
  await writeFile(join(newer, 'events.jsonl'), lines([
    { type: 'session.start', data: { startTime: '2026-10-01T10:00:00Z', context: { cwd: '/work/azure-sdk-for-python' } } },
    { type: 'user.message', data: { interactionId: 'i1', content: 'Install azure-cosmos 4.14 for the **emulator** tests. api_key=sk-abcdefghijklmnopqrstuvwx' } },
    { type: 'assistant.message', data: { interactionId: 'i1', content: 'Checking the feed.' } },
    { type: 'assistant.message', data: { interactionId: 'i1', content: 'Installed it from the approved package feed.', phase: 'final_answer' } },
    { type: 'assistant.message', data: { interactionId: 'i1', content: 'Trailing commentary.' } },
    { type: 'tool.execution_complete', data: { success: true, toolTelemetry: { properties: { operation: 'storeMemory' }, restrictedProperties: { memoryFact: 'Use the approved package feed for pip installs.' } } } },
    { type: 'tool.execution_complete', data: { success: false, toolTelemetry: { properties: { operation: 'storeMemory' }, restrictedProperties: { memoryFact: 'Failed write.' } } } },
    { type: 'user.message', data: { interactionId: 'i2', content: 'Unanswered question' } },
    '{"type":"user.message","data":{"interactionId":"i3","content":"partial',
  ]));
  const older = join(copilot, 'aaaaaaaa-0000-4000-8000-000000000002');
  await mkdir(older, { recursive: true });
  await writeFile(join(older, 'events.jsonl'), lines([
    { type: 'user.message', data: { interactionId: 'x', content: 'The user explicitly invoked the "/mh-show" skill.' } },
    { type: 'assistant.message', data: { interactionId: 'x', content: 'Opened the canvas.' } },
    { type: 'tool.execution_complete', data: { success: true, toolTelemetry: { properties: { operation: 'storeMemory' }, restrictedProperties: { memoryFact: 'Use the approved package feed for pip installs.' } } } },
  ]));
  await utimes(join(older, 'events.jsonl'), new Date('2026-01-01'), new Date('2026-01-01'));
  await mkdir(join(copilot, 'not a session'), { recursive: true });

  const project = join(claude, '-work-azure-sdk-for-net');
  await mkdir(join(project, 'memory', 'nested'), { recursive: true });
  await writeFile(join(project, 'bbbbbbbb-0000-4000-8000-000000000003.jsonl'), lines([
    { type: 'user', cwd: '/work/azure-sdk-for-net', timestamp: '2026-10-02T09:00:00Z', message: { role: 'user', content: 'Run the .NET emulator tests.' } },
    { type: 'assistant', timestamp: '2026-10-02T09:00:05Z', message: { role: 'assistant', content: [{ type: 'text', text: 'Starting.' }] } },
    { type: 'user', message: { role: 'user', content: [{ type: 'tool_result', content: 'ok' }] } },
    { type: 'assistant', isSidechain: true, message: { role: 'assistant', content: [{ type: 'text', text: 'Subagent noise.' }] } },
    { type: 'assistant', message: { role: 'assistant', content: [{ type: 'thinking', thinking: 'hidden' }, { type: 'text', text: 'All emulator tests passed.' }] } },
  ]));
  await writeFile(join(project, 'memory', 'MEMORY.md'), '- [Feed](feed.md)\n');
  await writeFile(join(project, 'memory', 'feed.md'), '---\nname: feed\ntype: project\n---\nRestore NuGet packages from the approved feed.\n');
  await writeFile(join(project, 'memory', 'nested', 'empty.md'), '---\nname: empty\n---\n');
  return { home, roots: { copilot, claude } };
}

test('session listing reads newest local Copilot and Claude history with filtered previews', async t => {
  const { roots } = await historyFixture(t);
  const copilot = await listSessions('copilot', roots);
  assert.deepEqual(copilot.map(session => session.session_id), ['aaaaaaaa-0000-4000-8000-000000000001', 'aaaaaaaa-0000-4000-8000-000000000002']);
  const [session, older] = copilot;
  assert.equal(session.turn_count, 1);
  assert.equal(session.cwd, '/work/azure-sdk-for-python');
  assert.equal(session.last_agent_turn, 'Installed it from the approved package feed.');
  assert.match(session.label, /^Install azure-cosmos 4\.14 for the emulator tests\./);
  assert.doesNotMatch(JSON.stringify(copilot), /sk-abcdefghijklmnop|explicitly invoked/);
  assert.equal(older.label, older.session_id);
  assert.equal(older.last_user_turn, '');

  const claude = await listSessions('claude', roots);
  assert.equal(claude.length, 1);
  assert.equal(claude[0].turn_count, 1);
  assert.equal(claude[0].last_agent_turn, 'All emulator tests passed.');
  assert.deepEqual(await listSessions('copilot', { copilot: join(roots.copilot, 'missing'), claude: roots.claude }), []);
  await assert.rejects(listSessions('cursor', roots), { code: 'INVALID_PAYLOAD' });
});

test('session import sends sanitized extraction batches once, keyed for idempotent replays', async t => {
  const gateway = await mockGateway(t);
  const { gateway: client } = await signedIn(t, gateway);
  const { roots } = await historyFixture(t);
  const ids = ['aaaaaaaa-0000-4000-8000-000000000001', 'aaaaaaaa-0000-4000-8000-000000000002', 'not-listed'];
  const first = await importSessions({ gateway: client, source: 'copilot', ids, roots });
  assert.deepEqual(first, { source: 'copilot', sessions: 2, messages: 3, skipped: 1, failed: 0, unknown: 0, batches: 2 });
  const [newer, older] = gateway.state.insertions;
  assert.equal(newer.body.extract, true);
  assert.equal(newer.body.thread_id, 'mh:import:copilot:aaaaaaaa-0000-4000-8000-000000000001');
  assert.deepEqual(newer.body.items.map(item => [item.role, item.source]), [['user', 'github-copilot'], ['agent', 'github-copilot']]);
  assert.match(newer.body.items[0].content, /api_key: \[REDACTED\]/);
  assert.equal(newer.body.items[1].content, 'Installed it from the approved package feed.');
  assert.deepEqual(older.body.items.map(item => item.role), ['agent']);
  assert.match(newer.key, /^mh-import-[0-9a-f]{64}$/);

  const replay = await importSessions({ gateway: client, source: 'copilot', ids, roots });
  assert.deepEqual(replay, first);
  assert.equal(gateway.state.insertions.length, 2);
  const keys = gateway.state.requests.filter(entry => entry.path === '/inference/memory/memory').map(entry => entry.headers['idempotency-key']);
  assert.deepEqual(keys.slice(2), keys.slice(0, 2));

  const claude = await importSessions({ gateway: client, source: 'claude', ids: ['bbbbbbbb-0000-4000-8000-000000000003'], roots });
  assert.equal(claude.messages, 2);
  // Only the answer's own event decides its time, and the answer here has none.
  assert.deepEqual(gateway.state.insertions.at(-1).body.items, [
    { role: 'user', content: 'Run the .NET emulator tests.', source: 'claude-code', occurred_at: '2026-10-02T09:00:00.000Z' },
    { role: 'agent', content: 'All emulator tests passed.', source: 'claude-code' },
  ]);
  await assert.rejects(importSessions({ gateway: client, source: 'copilot', ids: [], roots }), { code: 'INVALID_PAYLOAD' });
});

test('session import drops host prompts together with their replies', async t => {
  const gateway = await mockGateway(t);
  const { gateway: client } = await signedIn(t, gateway);
  const home = await mkdtemp(join(tmpdir(), 'memory-house-host-'));
  t.after(() => rm(home, { recursive: true, force: true }));
  const roots = { copilot: join(home, 'copilot'), claude: join(home, 'claude') };
  const text = name => readFile(new URL(`./fixtures/harness-text/${name}.txt`, import.meta.url), 'utf8');
  const [nudge, review, cleanup] = await Promise.all([text('autopilot-nudge'), text('completion-review'), text('cleanup-prompt')]);
  const pasted = `Update the getting-started doc with this new prompt\n\n${cleanup}\n\nAnd mention the app flow.`;
  const quoted = 'Drop the cleanup prompt ("Before doing anything else, ask me exactly this and wait for my reply…") from capture.';
  const lines = values => `${values.map(value => JSON.stringify(value)).join('\n')}\n`;

  const copilotId = 'dddddddd-0000-4000-8000-000000000005';
  await mkdir(join(roots.copilot, copilotId), { recursive: true });
  await writeFile(join(roots.copilot, copilotId, 'events.jsonl'), lines([
    { type: 'session.start', data: { startTime: '2026-10-05T10:00:00Z', context: { cwd: '/work/app' } } },
    { type: 'user.message', data: { interactionId: 'q1', content: 'Prefer focused tests.' } },
    { type: 'assistant.message', data: { interactionId: 'q1', content: 'The focused tests pass.', phase: 'final_answer' } },
    // The CLI records an autopilot nudge with no content; its text is in transformedContent.
    { type: 'user.message', data: { interactionId: 'q2', content: '', transformedContent: nudge, source: 'autopilot' } },
    { type: 'assistant.message', data: { interactionId: 'q2', content: 'Continuing with the tests.' } },
    { type: 'user.message', data: { interactionId: 'q3', content: nudge } },
    { type: 'assistant.message', data: { interactionId: 'q3', content: 'Still working on it.' } },
    { type: 'user.message', data: { interactionId: 'q4', content: review } },
    { type: 'assistant.message', data: { interactionId: 'q4', content: '{"verdict":"incomplete"}', phase: 'final_answer' } },
    { type: 'user.message', data: { interactionId: 'q5', content: pasted } },
    { type: 'assistant.message', data: { interactionId: 'q5', content: 'May I run the commands for you?' } },
    { type: 'user.message', data: { interactionId: 'q6', content: quoted } },
    { type: 'assistant.message', data: { interactionId: 'q6', content: 'Dropped it from capture.' } },
  ]));
  const claudeId = 'eeeeeeee-0000-4000-8000-000000000006';
  const project = join(roots.claude, '-work-app');
  await mkdir(project, { recursive: true });
  const reply = value => ({ type: 'assistant', message: { role: 'assistant', content: [{ type: 'text', text: value }] } });
  await writeFile(join(project, `${claudeId}.jsonl`), lines([
    { type: 'user', cwd: '/work/app', timestamp: '2026-10-06T09:00:00Z', message: { role: 'user', content: 'Run the unit tests.' } },
    reply('All unit tests passed.'),
    { type: 'user', message: { role: 'user', content: review } },
    reply('{"verdict":"incomplete"}'),
    { type: 'user', message: { role: 'user', content: pasted } },
    reply('May I run the commands for you?'),
    { type: 'user', message: { role: 'user', content: 'Now run the integration tests.' } },
    reply('The integration tests pass.'),
  ]));

  const [copilotSession] = await listSessions('copilot', roots);
  assert.equal(copilotSession.turn_count, 2);
  assert.equal(copilotSession.last_user_turn, quoted);
  const [claudeSession] = await listSessions('claude', roots);
  assert.equal(claudeSession.turn_count, 2);
  assert.equal(claudeSession.last_agent_turn, 'The integration tests pass.');

  const copilot = await importSessions({ gateway: client, source: 'copilot', ids: [copilotId], roots });
  assert.equal(copilot.messages, 4);
  assert.equal(copilot.skipped, 0);
  assert.deepEqual(gateway.state.insertions.at(-1).body.items.map(item => item.content),
    ['Prefer focused tests.', 'The focused tests pass.', quoted, 'Dropped it from capture.']);
  const claude = await importSessions({ gateway: client, source: 'claude', ids: [claudeId], roots });
  assert.equal(claude.messages, 4);
  assert.equal(claude.skipped, 0);
  assert.deepEqual(gateway.state.insertions.at(-1).body.items.map(item => item.content),
    ['Run the unit tests.', 'All unit tests passed.', 'Now run the integration tests.', 'The integration tests pass.']);
});

test('imported turns carry the time of the session event they came from, and none when an event has no usable time', async t => {
  const gateway = await mockGateway(t);
  const { gateway: client } = await signedIn(t, gateway);
  const home = await mkdtemp(join(tmpdir(), 'memory-house-times-'));
  t.after(() => rm(home, { recursive: true, force: true }));
  const roots = { copilot: join(home, 'copilot'), claude: join(home, 'claude') };
  const lines = values => `${values.map(value => JSON.stringify(value)).join('\n')}\n`;
  const copilotId = 'ffffffff-0000-4000-8000-000000000007';
  await mkdir(join(roots.copilot, copilotId), { recursive: true });
  await writeFile(join(roots.copilot, copilotId, 'events.jsonl'), lines([
    { type: 'session.start', timestamp: '2026-10-05T10:00:00.000Z', data: { startTime: '2026-10-05T10:00:00Z' } },
    { type: 'user.message', timestamp: '2026-10-05T10:01:00.250Z', data: { interactionId: 'q1', content: 'First question.' } },
    { type: 'assistant.message', timestamp: '2026-10-05T10:01:05.000Z', data: { interactionId: 'q1', content: 'Working on it.' } },
    { type: 'assistant.message', timestamp: '2026-10-05T10:02:00+02:00', data: { interactionId: 'q1', content: 'First answer.', phase: 'final_answer' } },
    { type: 'assistant.message', timestamp: '2026-10-05T10:03:00.000Z', data: { interactionId: 'q1', content: 'Trailing commentary.' } },
    { type: 'user.message', timestamp: 'yesterday', data: { interactionId: 'q2', content: 'Second question.' } },
    { type: 'assistant.message', data: { interactionId: 'q2', content: 'Second answer.' } },
  ]));
  const claudeId = 'ffffffff-0000-4000-8000-000000000008';
  const project = join(roots.claude, '-work-app');
  await mkdir(project, { recursive: true });
  const text = (timestamp, value) => ({ type: 'assistant', timestamp, message: { role: 'assistant', content: [{ type: 'text', text: value }] } });
  await writeFile(join(project, `${claudeId}.jsonl`), lines([
    { type: 'user', cwd: '/work/app', timestamp: '2026-10-06T09:00:00.000Z', message: { role: 'user', content: 'Run the tests.' } },
    text('2026-10-06T09:00:05.000Z', 'Starting.'),
    { type: 'user', timestamp: '2026-10-06T09:00:06.000Z', message: { role: 'user', content: [{ type: 'tool_result', content: 'ok' }] } },
    text('2026-10-06T09:00:30.000Z', 'All tests passed.'),
  ]));

  await importSessions({ gateway: client, source: 'copilot', ids: [copilotId], roots });
  assert.deepEqual(gateway.state.insertions.at(-1).body.items, [
    { role: 'user', content: 'First question.', source: 'github-copilot', occurred_at: '2026-10-05T10:01:00.250Z' },
    { role: 'agent', content: 'First answer.', source: 'github-copilot', occurred_at: '2026-10-05T08:02:00.000Z' },
    { role: 'user', content: 'Second question.', source: 'github-copilot' },
    { role: 'agent', content: 'Second answer.', source: 'github-copilot' },
  ]);
  await importSessions({ gateway: client, source: 'claude', ids: [claudeId], roots });
  assert.deepEqual(gateway.state.insertions.at(-1).body.items, [
    { role: 'user', content: 'Run the tests.', source: 'claude-code', occurred_at: '2026-10-06T09:00:00.000Z' },
    { role: 'agent', content: 'All tests passed.', source: 'claude-code', occurred_at: '2026-10-06T09:00:30.000Z' },
  ]);

  // The times are part of the batch the idempotency key is made from, so a replay is still recognised.
  const sent = gateway.state.insertions.length;
  await importSessions({ gateway: client, source: 'copilot', ids: [copilotId], roots });
  assert.equal(gateway.state.insertions.length, sent);
  const items = gateway.state.insertions.flatMap(({ body }) => body.items);
  assert.ok(items.every(item => item.occurred_at === undefined || /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/.test(item.occurred_at)));
});

test('event times written in any RFC 3339 form are sent in one normal form, and a time that is not RFC 3339 sends none', async t => {
  const gateway = await mockGateway(t);
  const { gateway: client } = await signedIn(t, gateway);
  const home = await mkdtemp(join(tmpdir(), 'memory-house-times-'));
  t.after(() => rm(home, { recursive: true, force: true }));
  const roots = { copilot: join(home, 'copilot'), claude: join(home, 'claude') };
  const id = 'ffffffff-0000-4000-8000-000000000009';
  await mkdir(join(roots.copilot, id), { recursive: true });
  const event = (type, timestamp, interactionId, content, extra = {}) => ({ type, timestamp, data: { interactionId, content, ...extra } });
  await writeFile(join(roots.copilot, id, 'events.jsonl'), `${[
    { type: 'session.start', timestamp: '2026-10-05T10:00:00.000Z', data: { startTime: '2026-10-05T10:00:00Z' } },
    // A lower-case t and z are RFC 3339 too, alone or with an offset or a fraction.
    event('user.message', '2026-10-05t10:01:00z', 'q1', 'Lower-case t and z.'),
    event('assistant.message', '2026-10-05T10:01:30.500z', 'q1', 'Answer one.', { phase: 'final_answer' }),
    event('user.message', '2026-10-05t12:03:00.25+02:00', 'q2', 'Lower-case t with an offset.'),
    event('assistant.message', '2026-10-05T10:04:00-00:00', 'q2', 'Answer two.', { phase: 'final_answer' }),
    event('user.message', '2026-10-05T10:05:00.123456Z', 'q3', 'A longer fraction.'),
    // Not RFC 3339: a space for the separator, no time zone, a time that does not exist.
    event('assistant.message', '2026-10-05 10:05:30Z', 'q3', 'Answer three.', { phase: 'final_answer' }),
    event('user.message', '2026-10-05T10:06:00', 'q4', 'No time zone.'),
    event('assistant.message', '2026-13-45T10:06:30Z', 'q4', 'Answer four.', { phase: 'final_answer' }),
  ].map(value => JSON.stringify(value)).join('\n')}\n`);

  await importSessions({ gateway: client, source: 'copilot', ids: [id], roots });
  assert.deepEqual(gateway.state.insertions.at(-1).body.items.map(({ content, occurred_at }) => [content, occurred_at]), [
    ['Lower-case t and z.', '2026-10-05T10:01:00.000Z'],
    ['Answer one.', '2026-10-05T10:01:30.500Z'],
    ['Lower-case t with an offset.', '2026-10-05T10:03:00.250Z'],
    ['Answer two.', '2026-10-05T10:04:00.000Z'],
    ['A longer fraction.', '2026-10-05T10:05:00.123Z'],
    ['Answer three.', undefined],
    ['No time zone.', undefined],
    ['Answer four.', undefined],
  ]);
});

// A Copilot session of long questions and short answers: 2 turns per pair, enough pairs to need several batches.
const BIG_SESSION = 'cccccccc-0000-4000-8000-000000000004';
async function bigSession(roots, pairs = 40) {
  const directory = join(roots.copilot, BIG_SESSION);
  await mkdir(directory, { recursive: true });
  const events = [];
  for (let n = 0; n < pairs; n++) {
    events.push({ type: 'user.message', data: { interactionId: `q${n}`, content: `Question ${n} ${'x'.repeat(9000)}` } });
    events.push({ type: 'assistant.message', data: { interactionId: `q${n}`, content: `Answer ${n}` } });
  }
  await writeFile(join(directory, 'events.jsonl'), `${events.map(value => JSON.stringify(value)).join('\n')}\n`);
  return BIG_SESSION;
}

test('session import splits large sessions within AMT request limits and stops at the first failure', async t => {
  const gateway = await mockGateway(t);
  const { gateway: client } = await signedIn(t, gateway);
  const { roots } = await historyFixture(t);
  await bigSession(roots);
  const result = await importSessions({ gateway: client, source: 'copilot', ids: [BIG_SESSION], roots });
  assert.equal(result.messages, 80);
  assert.ok(result.batches >= 2);
  for (const { body } of gateway.state.insertions) {
    assert.ok(body.items.length <= 50);
    assert.ok(Buffer.byteLength(JSON.stringify(body)) <= 240 * 1024);
  }
  // Every batch is stored, so the session is closed once, after the last of them and not after each.
  assert.deepEqual(gateway.state.closes.map(close => close.thread_id), [`mh:import:copilot:${BIG_SESSION}`]);
  const order = gateway.state.requests.map(entry => entry.path.split('/').pop()).filter(name => ['memory', 'close'].includes(name));
  assert.equal(order.length, result.batches + 1);
  assert.deepEqual(order.slice(-2), ['memory', 'close']);

  gateway.state.insertStatus = 503;
  const failed = await importSessions({ gateway: client, source: 'copilot', ids: ['aaaaaaaa-0000-4000-8000-000000000001'], roots });
  assert.equal(failed.messages, 0);
  assert.equal(failed.error.code, 'HTTP_ERROR');
  assert.doesNotMatch(JSON.stringify(failed), /fixture-provider-secret/);
  // A session whose batch failed is not closed.
  assert.equal(gateway.state.closes.length, 1);
});

// A gateway whose answers a test chooses, to see which sessions importSessions closes and when. `answer` builds
// the reply to one batch; `close` the reply to one close, or throws.
function stubGateway({ answer = body => batchResult(body), close } = {}) {
  const calls = { posts: [], closes: [], order: [] };
  return {
    calls,
    async json(path, { body, headers }) {
      calls.posts.push({ path, body, key: headers['Idempotency-Key'] });
      calls.order.push('post');
      return { data: await answer(body, calls.posts.length) };
    },
    client: {
      async closeThread(thread, options) {
        calls.closes.push({ thread, ...options });
        calls.order.push('close');
        return close ? close(thread, calls.closes.length) : { request_id: 'fixture-close', kind: 'close_thread', status: 'queued' };
      },
    },
  };
}

// The gateway's reply to one batch: its items stored, except the ones counted as failed, unknown or pending.
function batchResult(body, { failed = 0, unknown = 0, pending = 0 } = {}) {
  const stored = body.items.length - failed - unknown - pending;
  return {
    request_id: 'fixture-request', kind: 'insert', status: failed || unknown || pending ? 'partial' : 'succeeded',
    result: { items: [], count: body.items.length, succeeded: stored, failed, unknown },
  };
}

const httpError = status => new MemoryHouseError('HTTP_ERROR', `Memory House request failed (HTTP ${status}).`, { status });

test('a session is closed only when every one of its batches is confirmed stored', async t => {
  const { roots } = await historyFixture(t);
  await bigSession(roots, 60);
  const SHORT = ['aaaaaaaa-0000-4000-8000-000000000001'];
  const run = async (ids, gateway) => ({ gateway, result: await importSessions({ gateway, source: 'copilot', ids, roots }) });

  // All stored: one close, after the last batch, under a key made from the thread and every batch sent.
  const complete = await run([BIG_SESSION], stubGateway());
  const batchCount = complete.gateway.calls.posts.length;
  assert.ok(batchCount >= 3);
  assert.deepEqual(complete.gateway.calls.order, [...complete.gateway.calls.posts.map(() => 'post'), 'close']);
  assert.deepEqual(complete.gateway.calls.closes.map(close => close.thread), [`mh:import:copilot:${BIG_SESSION}`]);
  const [{ idempotencyKey }] = complete.gateway.calls.closes;
  assert.match(idempotencyKey, /^mh-import-close-[0-9a-f]{64}$/);
  assert.equal(complete.gateway.calls.closes[0].binding, undefined);
  const again = await run([BIG_SESSION], stubGateway());
  assert.equal(again.gateway.calls.closes[0].idempotencyKey, idempotencyKey);
  // Another session has a key of its own.
  assert.notEqual((await run(SHORT, stubGateway())).gateway.calls.closes[0].idempotencyKey, idempotencyKey);

  // A batch with a failed, unknown, unfinished or unconfirmed item leaves its session open, wherever it is among
  // the session's batches.
  const replies = {
    'a failed item': body => batchResult(body, { failed: 1 }),
    'an unknown item': body => batchResult(body, { unknown: 1 }),
    'an item still pending': body => batchResult(body, { pending: 1 }),
    'a request still queued': () => ({ request_id: 'fixture-request', kind: 'insert', status: 'queued' }),
    'a request still running': () => ({ request_id: 'fixture-request', kind: 'insert', status: 'running', replayed: true }),
    'no outcome': () => ({}),
  };
  for (const [name, reply] of Object.entries(replies)) {
    for (const [where, badBatch] of [['first', 1], ['middle', 2], ['last', batchCount]]) {
      const answer = (body, n) => (n === badBatch ? reply(body) : batchResult(body));
      const run1 = await run([BIG_SESSION], stubGateway({ answer }));
      assert.deepEqual(run1.gateway.calls.closes, [], `${name} (${where})`);
      assert.equal(run1.result.error, undefined);
      assert.equal(run1.result.batches, batchCount);
    }
  }
  // The totals still count what the gateway reported.
  const partial = await run(SHORT, stubGateway({ answer: body => batchResult(body, { failed: 1 }) }));
  assert.equal(partial.result.failed, 1);
  assert.equal(partial.result.messages, 1);
  assert.deepEqual(partial.gateway.calls.closes, []);
});

test('only the sessions that were stored are closed, in order, and a request that throws ends the import', async t => {
  const { roots } = await historyFixture(t);
  const ids = ['aaaaaaaa-0000-4000-8000-000000000001', 'aaaaaaaa-0000-4000-8000-000000000002'];
  const threads = ids.map(id => `mh:import:copilot:${id}`);

  // The first session is stored and closed before the second is sent; the second is partly stored and stays open.
  const mixed = stubGateway({ answer: (body, n) => batchResult(body, n === 2 ? { failed: 1 } : {}) });
  const result = await importSessions({ gateway: mixed, source: 'copilot', ids, roots });
  assert.deepEqual(mixed.calls.order, ['post', 'close', 'post']);
  assert.deepEqual(mixed.calls.closes.map(close => close.thread), [threads[0]]);
  assert.deepEqual([result.sessions, result.messages, result.failed, result.error], [2, 2, 1, undefined]);

  // A request that fails ends the import: the session being sent is not closed, an earlier one stays closed.
  const failing = stubGateway({ answer: (body, n) => { if (n === 2) throw httpError(503); return batchResult(body); } });
  const stopped = await importSessions({ gateway: failing, source: 'copilot', ids, roots });
  assert.equal(stopped.error.code, 'HTTP_ERROR');
  assert.deepEqual(failing.calls.order, ['post', 'close', 'post']);
  assert.deepEqual(failing.calls.closes.map(close => close.thread), [threads[0]]);

  // A session with nothing left to send after filtering is neither sent nor closed.
  const quiet = join(roots.copilot, 'dddddddd-0000-4000-8000-000000000005');
  await mkdir(quiet, { recursive: true });
  await writeFile(join(quiet, 'events.jsonl'), [
    { type: 'user.message', data: { interactionId: 'n1', content: '<system_notification>Runtime note.</system_notification>' } },
    { type: 'assistant.message', data: { interactionId: 'n1', content: '<system_notification>Another note.</system_notification>' } },
  ].map(value => `${JSON.stringify(value)}\n`).join(''));
  const nothing = stubGateway();
  const filtered = await importSessions({ gateway: nothing, source: 'copilot', ids: ['dddddddd-0000-4000-8000-000000000005'], roots });
  assert.deepEqual([filtered.sessions, filtered.skipped, filtered.batches], [0, 2, 0]);
  assert.deepEqual(nothing.calls.order, []);
});

test('a close that fails never fails the import, and a gateway without the route is asked once', async t => {
  const { roots } = await historyFixture(t);
  const ids = ['aaaaaaaa-0000-4000-8000-000000000001', 'aaaaaaaa-0000-4000-8000-000000000002'];
  // Sessions, messages (2 turns and 1), failed, unknown and the error of an import that went through.
  const outcome = result => [result.sessions, result.messages, result.failed, result.unknown, result.error];
  const THROUGH = [2, 3, 0, 0, undefined];

  // A failure that may pass leaves the other sessions to be closed.
  for (const failure of [httpError(503), httpError(409), httpError(429), new MemoryHouseError('REQUEST_TIMEOUT', 'Memory House close timed out.'),
    new MemoryHouseError('NOT_SIGNED_IN', 'Memory House is disabled on this device.'), new Error('unexpected')]) {
    const flaky = stubGateway({ close: (_, n) => { if (n === 1) throw failure; return { status: 'queued' }; } });
    assert.deepEqual(outcome(await importSessions({ gateway: flaky, source: 'copilot', ids, roots })), THROUGH);
    assert.equal(flaky.calls.closes.length, 2, failure.message);
  }
  // A gateway that answers 404 has no close route: one request tells so, and the rest of the import sends none.
  const old = stubGateway({ close: () => { throw httpError(404); } });
  assert.deepEqual(outcome(await importSessions({ gateway: old, source: 'copilot', ids, roots })), THROUGH);
  assert.deepEqual(old.calls.order, ['post', 'close', 'post']);
  // The next import asks again, in case the gateway was updated.
  await importSessions({ gateway: old, source: 'copilot', ids: [ids[0]], roots });
  assert.equal(old.calls.closes.length, 2);
  // A client without a close, such as an older one, imports as before.
  const bare = stubGateway();
  bare.client = {};
  assert.deepEqual(outcome(await importSessions({ gateway: bare, source: 'copilot', ids, roots })), THROUGH);
  assert.deepEqual(bare.calls.order, ['post', 'post']);
  delete bare.client;
  assert.deepEqual(outcome(await importSessions({ gateway: bare, source: 'copilot', ids, roots })), THROUGH);
});

test('an imported session is closed after its batches, replayed for an unchanged re-import and closed again when it grew', async t => {
  const gateway = await mockGateway(t);
  const { gateway: client } = await signedIn(t, gateway);
  const { roots } = await historyFixture(t);
  const ids = ['aaaaaaaa-0000-4000-8000-000000000001', 'aaaaaaaa-0000-4000-8000-000000000002'];
  const threads = ids.map(id => `mh:import:copilot:${id}`);
  const closeRequests = () => gateway.state.requests.filter(entry => entry.path.endsWith('/close'));

  await importSessions({ gateway: client, source: 'copilot', ids, roots });
  // Each session's batch goes first and its close right after: a POST to its encoded route, with no body.
  const order = gateway.state.requests.map(entry => entry.path.split('/').pop()).filter(name => ['memory', 'close'].includes(name));
  assert.deepEqual(order, ['memory', 'close', 'memory', 'close']);
  assert.deepEqual(gateway.state.closes.map(close => close.thread_id), threads);
  const [first] = closeRequests();
  assert.equal(first.method, 'POST');
  assert.equal(first.path, `/inference/memory/threads/${encodeURIComponent(threads[0])}/close`);
  assert.equal(first.body, undefined);
  assert.equal(first.authorization, 'Bearer fixture-access-1');
  const [keyOne, keyTwo] = gateway.state.closes.map(close => close.key);
  assert.match(keyOne, /^mh-import-close-[0-9a-f]{64}$/);
  assert.notEqual(keyOne, keyTwo);

  // The same sessions again: the batches replay, and so do the closes, so no further close job is queued.
  await importSessions({ gateway: client, source: 'copilot', ids, roots });
  assert.equal(gateway.state.insertions.length, 2);
  assert.deepEqual(closeRequests().map(entry => entry.headers['idempotency-key']), [keyOne, keyTwo, keyOne, keyTwo]);
  assert.equal(gateway.state.closes.length, 2);

  // A session that grew since is sent as new turns and closed again, under a key of its own: the earlier close
  // is replayed for 24 hours, and would leave the new turns open.
  await appendFile(join(roots.copilot, ids[0], 'events.jsonl'), [
    { type: 'user.message', data: { interactionId: 'i4', content: 'A later question.' } },
    { type: 'assistant.message', data: { interactionId: 'i4', content: 'A later answer.', phase: 'final_answer' } },
  ].map(value => `${JSON.stringify(value)}\n`).join(''));
  await importSessions({ gateway: client, source: 'copilot', ids: [ids[0]], roots });
  assert.equal(gateway.state.closes.length, 3);
  assert.equal(gateway.state.closes[2].thread_id, threads[0]);
  assert.notEqual(gateway.state.closes[2].key, keyOne);
  assert.deepEqual(gateway.state.insertions.at(-1).body.items.map(item => item.content).slice(-2), ['A later question.', 'A later answer.']);
});

test('an imported session whose close failed in the background is closed again, under a new key, each time it is imported again', async t => {
  const gateway = await mockGateway(t);
  const { gateway: client } = await signedIn(t, gateway);
  const { roots } = await historyFixture(t);
  const ids = ['aaaaaaaa-0000-4000-8000-000000000001'];
  const importAgain = async () => {
    const result = await importSessions({ gateway: client, source: 'copilot', ids, roots });
    assert.equal(result.error, undefined);
  };
  const finishJobs = () => { for (const job of gateway.state.closeJobs.values()) job.read = true; };
  const closeRequests = () => gateway.state.requests.filter(entry => entry.path.endsWith('/close'));
  // The first two close jobs fail after the gateway accepted them, as a job can; the third succeeds.
  gateway.state.closeOutcomes.push('episodes_pending', 'job_failed', 'succeeded');

  await importAgain();
  assert.equal(gateway.state.closes.length, 1);
  // While the job has not finished, the same key replays it: it is the same close, not another.
  await importAgain();
  assert.equal(gateway.state.closes.length, 1);
  assert.equal(closeRequests().length, 2);

  // The job failed: the key replays that failure, so the session is closed under the next key.
  finishJobs();
  await importAgain();
  assert.equal(gateway.state.closes.length, 2);
  finishJobs();
  await importAgain();
  assert.equal(gateway.state.closes.length, 3);
  const keys = gateway.state.closes.map(close => close.key);
  assert.equal(new Set(keys).size, 3);
  assert.ok(keys.every(key => /^mh-import-close-[0-9a-f]{64}$/.test(key)));
  assert.deepEqual(gateway.state.closes.map(close => close.thread_id), Array(3).fill(`mh:import:copilot:${ids[0]}`));

  // The third close succeeded: its replay ends the search, and nothing more is asked.
  finishJobs();
  const before = closeRequests().length;
  await importAgain();
  assert.equal(gateway.state.closes.length, 3);
  assert.deepEqual(closeRequests().slice(before).map(entry => entry.headers['idempotency-key']), keys);
});

test('a close that keeps failing is asked for three times in all, and one that needs no new close is asked for once', async t => {
  const { roots } = await historyFixture(t);
  const ids = ['aaaaaaaa-0000-4000-8000-000000000001', 'aaaaaaaa-0000-4000-8000-000000000002'];
  const replayed = (status, code) => new MemoryHouseError('HTTP_ERROR', `Memory House close failed (HTTP ${status}).`,
    { status, requestFailure: { ...(code ? { code } : {}), requestId: 'fixture-close' } });
  const outcome = result => [result.sessions, result.messages, result.failed, result.unknown, result.error];

  // Every key replays as failed: three closes for each session, each under a new key, and the import goes through.
  const failing = stubGateway({ close: () => { throw replayed(503, 'episodes_pending'); } });
  assert.deepEqual(outcome(await importSessions({ gateway: failing, source: 'copilot', ids, roots })), [2, 3, 0, 0, undefined]);
  assert.deepEqual(failing.calls.closes.map(close => close.thread), ['mh:import:copilot:' + ids[0], 'mh:import:copilot:' + ids[0],
    'mh:import:copilot:' + ids[0], 'mh:import:copilot:' + ids[1], 'mh:import:copilot:' + ids[1], 'mh:import:copilot:' + ids[1]]);
  const [first, second, third, other] = failing.calls.closes.map(close => close.idempotencyKey);
  assert.equal(new Set([first, second, third, other]).size, 4);
  assert.ok([first, second, third].every(key => /^mh-import-close-[0-9a-f]{64}$/.test(key)));

  // A failure with another code, a 404 or a 504 is a failed request, not a missing route; the first retry goes through.
  for (const failure of [replayed(404, 'job_failed'), replayed(504, 'deadline_exceeded'), replayed(503)]) {
    const once = stubGateway({ close: (_, n) => { if (n === 1) throw failure; return { request_id: 'fixture-close', status: 'queued' }; } });
    assert.deepEqual(outcome(await importSessions({ gateway: once, source: 'copilot', ids, roots })), [2, 3, 0, 0, undefined]);
    assert.equal(once.calls.closes.length, 3, `${failure.status}`);
    assert.equal(once.calls.closes[1].idempotencyKey === once.calls.closes[0].idempotencyKey, false);
  }

  // The gateway finishes the extraction itself, or a reset made the close moot: nothing more to ask.
  for (const code of ['extraction_deferred', 'reset_superseded']) {
    const done = stubGateway({ close: () => { throw replayed(503, code); } });
    assert.deepEqual(outcome(await importSessions({ gateway: done, source: 'copilot', ids, roots })), [2, 3, 0, 0, undefined]);
    assert.equal(done.calls.closes.length, 2, code);
  }
  // A gateway without the route is still told apart: one 404 without a failed request stops the closes of the import.
  const absent = stubGateway({ close: () => { throw httpError(404); } });
  await importSessions({ gateway: absent, source: 'copilot', ids, roots });
  assert.equal(absent.calls.closes.length, 1);
});

test('memory import sends deduplicated saved memories as user turns on one thread and requests no reconcile', async t => {
  const gateway = await mockGateway(t);
  const { gateway: client } = await signedIn(t, gateway);
  const { roots } = await historyFixture(t);
  const copilot = await importMemories({ gateway: client, source: 'copilot', roots });
  assert.deepEqual(copilot, { source: 'copilot', memories: 1, skipped: 1, failed: 0, unknown: 0, batches: 1 });
  assert.deepEqual(gateway.state.insertions[0].body, {
    extract: true,
    thread_id: 'mh:import-memories:copilot',
    items: [{ role: 'user', content: 'Use the approved package feed for pip installs.', source: 'copilot-cli-memory' }],
  });
  assert.match(gateway.state.insertions[0].key, /^mh-import-[0-9a-f]{64}$/);

  const claude = await importMemories({ gateway: client, source: 'claude', roots });
  assert.equal(claude.memories, 1);
  assert.equal(claude.skipped, 0);
  assert.deepEqual(gateway.state.insertions.at(-1).body, {
    extract: true,
    thread_id: 'mh:import-memories:claude',
    items: [{ role: 'user', content: 'Restore NuGet packages from the approved feed.', source: 'claude-code-memory' }],
  });

  const empty = await importMemories({ gateway: client, source: 'claude', roots: { copilot: roots.copilot, claude: join(roots.claude, 'none') } });
  assert.deepEqual(empty, { source: 'claude', memories: 0, skipped: 0, failed: 0, unknown: 0, batches: 0 });
  assert.equal(gateway.state.insertions.length, 2);
  assert.equal(gateway.state.reconciles, 0);
  // Saved memories are turns on a thread of their own that nothing ends, so no close is sent for them.
  assert.equal(gateway.state.closes.length, 0);
  assert.equal(gateway.state.requests.some(entry => entry.path.endsWith('/close')), false);
});

test('memory import splits many saved memories into AMT-sized batches on one thread', async t => {
  const gateway = await mockGateway(t);
  const { gateway: client } = await signedIn(t, gateway);
  const { roots } = await historyFixture(t);
  const memoryRoot = join(roots.claude, '-work-azure-sdk-for-net', 'memory');
  for (let n = 0; n < 120; n++) await writeFile(join(memoryRoot, `note-${n}.md`), `Saved note ${n}.\n`);
  const result = await importMemories({ gateway: client, source: 'claude', roots });
  assert.deepEqual(result, { source: 'claude', memories: 121, skipped: 0, failed: 0, unknown: 0, batches: 3 });
  assert.deepEqual(gateway.state.insertions.map(({ body }) => body.items.length), [50, 50, 21]);
  assert.ok(gateway.state.insertions.every(({ body }) => body.extract === true && body.thread_id === 'mh:import-memories:claude'));
});
