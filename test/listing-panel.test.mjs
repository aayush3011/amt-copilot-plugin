import assert from 'node:assert/strict';
import { Script } from 'node:vm';
import test from 'node:test';
import { LISTING_SCRIPT } from '../src/canvas/listing-panel.mjs';
import { renderPanel } from '../src/canvas/panel.mjs';

// Objects made inside the script's context have another Object prototype, so results are compared as JSON.
const plain = value => JSON.parse(JSON.stringify(value));
const memory = (id, createdAt) => ({ id, created_at: createdAt, content: `Memory ${id}.` });
const row = (scope, kind = 'unlisted') => ({ scope, kind, name: scope, path: scope, depth: 0, count: 0 });

function listing({ respond }) {
  const nodes = new Map();
  const $ = id => nodes.get(id) ?? nodes.set(id, { disabled: false, textContent: '' }).get(id);
  const state = { data: null, selected: null, filters: { search: '', memoryTypes: [], includeSuperseded: false },
    version: 0, pages: 0, loading: false, loadingMore: false };
  const log = { requests: [], errors: [], renders: 0 };
  const context = {
    state, $, URLSearchParams, HEADERS: { 'x-mh-canvas-token': 'fixture' }, esc: value => `esc(${value})`,
    rowFor: scope => (state.data?.rows ?? []).find(item => item.scope === scope) ?? null,
    render: () => { log.renders += 1; },
    showError: html => { log.errors.push(html); },
    errorText: async () => 'Memory House request failed (HTTP 502).',
    fetch: async (url, options) => {
      log.requests.push({ url, options });
      return respond(new URL(url, 'http://canvas.invalid'));
    },
  };
  const api = new Script(`${LISTING_SCRIPT}\n({ load, mergeCanvasPages, refreshDue, searchNote })`).runInNewContext(context);
  return { api, state, log, $ };
}

const ok = page => ({ status: 200, ok: true, json: async () => page });

// Pages the way the server shapes them: a first page with a cursor and a second without.
const FIRST = { principal: 'user:me', rows: [{ ...row('user:me', 'personal'), count: 2 }, { ...row('node:a'), count: 1 }],
  groups: { 'user:me': [memory('a', '2026-10-03T00:00:00Z'), memory('b', '2026-10-01T00:00:00Z')], 'node:a': [memory('c', '2026-10-02T00:00:00Z')] },
  total: 3, has_more: true, next_cursor: 'cursor-1', warnings: [] };
const SECOND = { principal: 'user:me', rows: [row('user:me', 'personal'), row('node:a'), row('node:b')],
  groups: { 'user:me': [memory('d', '2026-10-02T12:00:00Z'), memory('b', '2026-10-01T00:00:00Z')], 'node:b': [memory('e', '2026-09-30T00:00:00Z')] },
  total: 3, has_more: false, next_cursor: null, warnings: ['second page'] };

test('merging a page adds its memories newest first, drops repeats, recounts rows and takes the newer paging fields', () => {
  const { api } = listing({ respond: () => ok(FIRST) });
  const merged = plain(api.mergeCanvasPages(FIRST, SECOND));
  assert.deepEqual(Object.keys(merged.groups), ['user:me', 'node:a', 'node:b']);
  assert.deepEqual(merged.groups['user:me'].map(item => item.id), ['a', 'd', 'b']);
  assert.deepEqual(merged.rows.map(item => [item.scope, item.count]), [['user:me', 3], ['node:a', 1], ['node:b', 1]]);
  assert.equal(merged.total, 5);
  assert.equal(merged.has_more, false);
  assert.equal(merged.next_cursor, null);
  assert.deepEqual(merged.warnings, ['second page']);
  // The inputs are not changed, so a failed or superseded merge leaves what was shown as it was.
  assert.deepEqual(plain(FIRST).groups['user:me'].map(item => item.id), ['a', 'b']);
  assert.deepEqual(plain(api.mergeCanvasPages(null, SECOND)).rows.map(item => item.count), [2, 0, 1]);
});

test('Show more tells the server how the last page was searched, so that the listing goes on as it began', async () => {
  for (const [serverSearch, mode] of [[true, 'gateway'], [false, 'local']]) {
    const { api, state, log } = listing({ respond: url => ok(url.searchParams.has('cursor') ? SECOND : { ...FIRST, server_search: serverSearch }) });
    state.filters = { search: 'note', memoryTypes: [], includeSuperseded: false };
    await api.load();
    assert.equal(new URL(log.requests[0].url, 'http://canvas.invalid').searchParams.has('search_mode'), false);
    await api.load({ more: true });
    assert.equal(new URL(log.requests[1].url, 'http://canvas.invalid').searchParams.get('search_mode'), mode);
  }
  // With no search there is nothing to say.
  const { api, state, log } = listing({ respond: url => ok(url.searchParams.has('cursor') ? SECOND : FIRST) });
  await api.load();
  await api.load({ more: true });
  assert.equal(new URL(log.requests[1].url, 'http://canvas.invalid').searchParams.has('search_mode'), false);
});

test('a third page is asked for as the merged list was searched, with the latest cursor and every scope shown', async () => {
  for (const [serverSearch, mode] of [[true, 'gateway'], [false, 'local']]) {
    const pages = { 'cursor-1': { ...SECOND, has_more: true, next_cursor: 'cursor-2', server_search: serverSearch },
      'cursor-2': { ...SECOND, server_search: serverSearch } };
    const { api, state, log } = listing({
      respond: url => ok(url.searchParams.has('cursor') ? pages[url.searchParams.get('cursor')] : { ...FIRST, server_search: serverSearch }),
    });
    state.filters = { search: 'note', memoryTypes: [], includeSuperseded: false };
    await api.load();
    await api.load({ more: true });
    await api.load({ more: true });
    const third = new URL(log.requests[2].url, 'http://canvas.invalid').searchParams;
    assert.deepEqual([third.get('cursor'), third.get('search_mode'), state.pages], ['cursor-2', mode, 3]);
    assert.deepEqual(third.getAll('known_scope'), ['user:me', 'node:a', 'node:b']);
  }
});

test('the first load shows page one, and Show more sends the cursor and the scopes shown, then merges', async () => {
  const pages = new Map([['/api/memory', FIRST], ['/api/memory?cursor', SECOND]]);
  const { api, state, log, $ } = listing({ respond: url => ok(url.searchParams.has('cursor') ? pages.get('/api/memory?cursor') : pages.get('/api/memory')) });
  state.filters = { search: 'note', memoryTypes: ['insight'], includeSuperseded: true };
  await api.load();
  assert.equal(log.requests[0].url, '/api/memory?search=note&memory_types=insight&include_superseded=true');
  assert.equal(log.requests[0].options.headers['x-mh-canvas-token'], 'fixture');
  assert.equal(state.pages, 1);
  assert.equal(state.data.has_more, true);
  assert.equal($('showMore').disabled, false);

  await api.load({ more: true });
  const params = new URL(log.requests[1].url, 'http://canvas.invalid').searchParams;
  assert.equal(params.get('cursor'), 'cursor-1');
  assert.deepEqual(params.getAll('known_scope'), ['user:me', 'node:a']);
  assert.equal(params.get('search'), 'note');
  assert.deepEqual(params.getAll('memory_types'), ['insight']);
  assert.equal(state.pages, 2);
  assert.equal(state.data.has_more, false);
  assert.equal(state.data.total, 5);
  assert.equal(log.renders, 2);
  assert.equal(state.loading || state.loadingMore, false);
  // The list is complete, so Show more has nothing to ask for.
  await api.load({ more: true });
  assert.equal(log.requests.length, 2);
});

test('Show more is ignored while a page is loading, and the buttons say so', async () => {
  let release;
  const gate = new Promise(resolve => { release = resolve; });
  const { api, state, log, $ } = listing({ respond: async url => { if (url.searchParams.has('cursor')) await gate; return ok(url.searchParams.has('cursor') ? SECOND : FIRST); } });
  await api.load();
  const pending = api.load({ more: true });
  assert.equal(state.loadingMore, true);
  assert.equal($('showMore').disabled, true);
  assert.equal($('showMore').textContent, 'Loading...');
  await api.load({ more: true });
  assert.equal(log.requests.length, 2);
  release();
  await pending;
  assert.equal($('showMore').disabled, false);
  assert.equal($('showMore').textContent, 'Show more');
  assert.equal(state.pages, 2);
});

test('a reload supersedes a request still running, so a slow page for old filters is never shown', async () => {
  let release;
  const gate = new Promise(resolve => { release = resolve; });
  const { api, state } = listing({ respond: async url => {
    if (url.searchParams.has('cursor')) { await gate; return ok(SECOND); }
    return ok(url.searchParams.get('search') === 'new' ? { ...FIRST, groups: { 'user:me': [memory('n', '2026-10-05T00:00:00Z')] }, rows: [{ ...row('user:me', 'personal'), count: 1 }], has_more: false, next_cursor: null } : FIRST);
  } });
  await api.load();
  const slow = api.load({ more: true });
  state.filters = { search: 'new', memoryTypes: [], includeSuperseded: false };
  await api.load();
  assert.equal(state.pages, 1);
  assert.deepEqual(Object.keys(plain(state.data.groups)), ['user:me']);
  release();
  await slow;
  // The late second page for the old filters changed nothing.
  assert.equal(state.pages, 1);
  assert.deepEqual(plain(state.data.groups['user:me']).map(item => item.id), ['n']);
  assert.equal(state.loadingMore, false);
  assert.equal(state.loading, false);
});

test('the auto-refresh timer waits for a running load and for Show more, so a slow response is still shown', async () => {
  let release;
  const gate = new Promise(resolve => { release = resolve; });
  let calls = 0;
  const { api, state } = listing({ respond: async url => {
    calls += 1;
    if (calls === 2 || url.searchParams.has('cursor')) await gate;
    return ok(url.searchParams.has('cursor') ? SECOND : FIRST);
  } });
  assert.equal(api.refreshDue(), true);
  await api.load();
  assert.equal(api.refreshDue(), true);

  // A tick that finds a load running does not start another one, which would supersede it.
  const slow = api.load();
  assert.equal(api.refreshDue(), false);
  release();
  await slow;
  assert.equal(state.data.total, 3);
  assert.equal(api.refreshDue(), true);

  // After Show more a reload would return to the first page, so the timer leaves the list alone.
  await api.load({ more: true });
  assert.equal(state.pages, 2);
  assert.equal(api.refreshDue(), false);
  await api.load();
  assert.equal(api.refreshDue(), true);
});

test('a search note appears only when the gateway did not search every memory', () => {
  const { api, state } = listing({ respond: () => ok(FIRST) });
  state.filters.search = 'note';
  assert.match(api.searchNote({ has_more: true, server_search: false }), /^Search covers the memories loaded so far\./);
  // The gateway searched all of them, or nothing more can be loaded, or there is no search.
  assert.equal(api.searchNote({ has_more: true, server_search: true }), '');
  assert.equal(api.searchNote({ has_more: false, server_search: false }), '');
  state.filters.search = '';
  assert.equal(api.searchNote({ has_more: true, server_search: false }), '');
});

test('the search box and the notice built from searchNote are on the page', () => {
  const html = renderPanel({ token: 'fixture-token', nonce: 'fixture-nonce' });
  assert.match(html, /<input id="search" placeholder="Text in a memory" \/>/);
  const script = html.match(/<script nonce="fixture-nonce">([\s\S]*?)<\/script>/)[1];
  assert.match(script, /const searchNoted = searchNote\(data\);/);
});

test('a selected scope that is no longer listed is cleared, and failures leave the list as it was', async () => {
  let mode = 'ok';
  const { api, state, log } = listing({ respond: () => {
    if (mode === 'signed-out') return { status: 401, ok: false };
    if (mode === 'failed') return { status: 502, ok: false, json: async () => ({}) };
    if (mode === 'offline') throw new Error('offline');
    return ok(FIRST);
  } });
  state.selected = 'node:gone';
  await api.load();
  assert.equal(state.selected, null);
  const shown = state.data;
  for (const [next, message] of [['signed-out', /Not signed in to Memory House/], ['failed', /esc\(Memory House request failed \(HTTP 502\)\.\)/], ['offline', /Could not reach the Memory House canvas/]]) {
    mode = next;
    log.errors.length = 0;
    await api.load({ more: true });
    assert.equal(log.errors.length, 1, next);
    assert.match(log.errors[0], message);
    assert.equal(state.data, shown);
    assert.equal(state.loadingMore, false);
  }
  mode = 'ok';
  await api.load();
  assert.equal(log.errors.at(-1), '');
});

test('Show more goes on with the filters of the list on show when loading the first page of new filters failed', async () => {
  const OLD = { search: 'old', memoryTypes: ['fact'], includeSuperseded: true };
  const NEW = { search: 'new', memoryTypes: ['insight'], includeSuperseded: false };
  let failing = false;
  const { api, state, log } = listing({ respond: url => {
    if (url.searchParams.has('cursor')) return ok(SECOND);
    if (failing && url.searchParams.get('search') === 'new') return { status: 502, ok: false, json: async () => ({}) };
    return ok(FIRST);
  } });
  const sent = index => new URL(log.requests[index].url, 'http://canvas.invalid').searchParams;
  state.filters = OLD;
  await api.load();
  state.filters = NEW;
  failing = true;
  log.errors.length = 0;
  await api.load();
  assert.equal(log.errors.length, 1);

  // The list and its cursor are the old ones, so the next page is asked for with the old filters.
  await api.load({ more: true });
  const next = sent(2);
  assert.deepEqual([next.get('cursor'), next.get('search'), next.getAll('memory_types'), next.get('include_superseded'), next.get('search_mode')],
    ['cursor-1', 'old', ['fact'], 'true', 'local']);
  assert.equal(state.pages, 2);
  // What the user is told about the search is about the list on show.
  assert.match(api.searchNote({ has_more: true, server_search: false }), /^Search covers the memories loaded so far\./);
  state.filters = { search: '', memoryTypes: [], includeSuperseded: false };
  assert.match(api.searchNote({ has_more: true, server_search: false }), /^Search covers/);

  // Once the first page of the new filters loads, the list and Show more are theirs.
  state.filters = NEW;
  failing = false;
  await api.load();
  await api.load({ more: true });
  const after = sent(log.requests.length - 1);
  assert.deepEqual([after.get('cursor'), after.get('search'), after.getAll('memory_types'), after.has('include_superseded')],
    ['cursor-1', 'new', ['insight'], false]);
});

test('Show more waits for a first page that is loading, whose answer replaces the list the cursor belongs to', async () => {
  let release;
  const gate = new Promise(resolve => { release = resolve; });
  let calls = 0;
  const { api, state, log } = listing({ respond: async () => { calls += 1; if (calls === 2) await gate; return ok(FIRST); } });
  await api.load();
  const reload = api.load();
  assert.equal(state.loading, true);
  await api.load({ more: true });
  assert.equal(log.requests.length, 2);
  release();
  await reload;
  await api.load({ more: true });
  assert.equal(log.requests.length, 3);
});

test('the panel offers Show more and insights, and no longer asks how many memories to load', () => {
  const html = renderPanel({ token: 'fixture-token', nonce: 'fixture-nonce' });
  assert.match(html, /<div id="moreRow" class="more-row" hidden><button id="showMore" type="button">Show more<\/button><\/div>/);
  assert.match(html, /<option value="insight">Insight<\/option>/);
  assert.doesNotMatch(html, /id="limit"|Newest memories to load/);
  const script = html.match(/<script nonce="fixture-nonce">([\s\S]*?)<\/script>/)[1];
  assert.doesNotThrow(() => new Script(script));
  // The auto-refresh timer asks refreshDue() before it reloads.
  assert.match(script, /!\$\('memoryView'\)\.hidden && refreshDue\(\)\) load\(\)/);
});
