import assert from 'node:assert/strict';
import { EventEmitter } from 'node:events';
import { createRequire, syncBuiltinESMExports } from 'node:module';
import { chmod, lstat, mkdir, readFile, readdir, stat, symlink, utimes, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import test from 'node:test';
import { discardPendingExports, exportMemories, guardExports, runMemoriesCommand } from '../src/memories.mjs';
import { fixtureDeployment } from './helpers/deployment.mjs';
import { seedEntraSession } from './helpers/entra.mjs';
import { mockGateway } from './helpers/gateway.mjs';
import { isolatedEnvironment } from './helpers/runtime.mjs';

const NODE = 'node:11111111-1111-4111-8111-111111111111';
const TYPES = ['fact', 'episodic', 'procedural', 'insight'];
const NOW = () => new Date('2026-12-07T17:52:06.983Z');

const stored = count => Array.from({ length: count }, (_, index) => ({
  id: `memory-${String(index).padStart(3, '0')}`, space_key: index % 5 === 0 ? NODE : 'user:fixture',
  memory_type: TYPES[index % TYPES.length], content: `Private note ${index}.`, created_at: `2026-10-01T00:${String(index % 60).padStart(2, '0')}:00Z`,
  tags: ['export'], metadata: { rank: index },
}));

async function setup(t, { signedIn = true } = {}) {
  const gateway = await mockGateway(t);
  const env = await isolatedEnvironment(t);
  const deployment = fixtureDeployment(gateway.base);
  const pluginRoot = join(env.HOME, 'plugin');
  await mkdir(pluginRoot);
  await writeFile(join(pluginRoot, 'deployment.json'), JSON.stringify(deployment));
  if (signedIn) await seedEntraSession(env, deployment);
  const folder = join(env.HOME, 'exports');
  await mkdir(folder);
  const output = [];
  const run = (args, extra = {}) => runMemoriesCommand(args, { env, pluginRoot, now: NOW, ...extra, stdout: { write: line => output.push(line) } });
  const listings = () => gateway.state.requests.filter(entry => entry.path === '/inference/memory/memories');
  return { gateway, folder, output, run, listings };
}

test('export writes every page, personal and shared, insights included, to one private file and prints only its path and count', async t => {
  const s = await setup(t);
  s.gateway.state.memories = stored(120);
  const result = await s.run(['export', '--out', s.folder]);
  const path = join(s.folder, 'memory-house-export-20261207T175206983Z.json');
  assert.deepEqual(result, { path, count: 120 });
  // The memories go to the file; standard output is one JSON line with nothing but the path and the count.
  assert.equal(s.output.length, 1);
  assert.deepEqual(JSON.parse(s.output[0]), { path, count: 120 });
  assert.doesNotMatch(s.output.join(''), /Private note/);

  const file = JSON.parse(await readFile(path, 'utf8'));
  assert.deepEqual(Object.keys(file), ['exported_at', 'count', 'memories']);
  assert.equal(file.exported_at, '2026-12-07T17:52:06.983Z');
  assert.equal(file.count, 120);
  assert.deepEqual(file.memories, s.gateway.state.memories);
  if (process.platform !== 'win32') assert.equal((await stat(path)).mode & 0o777, 0o600);

  // Three pages of 50, followed by their cursors, with all four memory types and without replaced memories.
  assert.equal(s.listings().length, 3);
  assert.deepEqual(s.listings().map(entry => entry.query.filter(([key]) => key === 'page_size')), Array(3).fill([['page_size', '50']]));
  assert.deepEqual(s.listings()[0].query.filter(([key]) => key === 'memory_types').map(([, value]) => value), TYPES);
  assert.deepEqual(s.listings().map(entry => entry.query.find(([key]) => key === 'cursor')?.[1] ?? null), [null, 'fixture-cursor-1', 'fixture-cursor-2']);
  assert.equal(s.listings().some(entry => entry.query.some(([key]) => key === 'include_superseded')), false);
});

test('superseded memories are exported only when asked for', async t => {
  const s = await setup(t);
  s.gateway.state.memories = [...stored(3), { id: 'old-1', space_key: 'user:fixture', memory_type: 'fact', content: 'Replaced.', superseded_by: 'memory-000' }];
  const active = JSON.parse(await readFile((await s.run(['export', '--out', s.folder])).path, 'utf8'));
  assert.deepEqual(active.memories.map(item => item.id), ['memory-000', 'memory-001', 'memory-002']);
  const all = await s.run(['export', '--out', join(s.folder, 'with-superseded.json'), '--include-superseded']);
  assert.equal(all.count, 4);
  assert.ok(s.listings().at(-1).query.some(([key, value]) => key === 'include_superseded' && value === 'true'));
  assert.equal(JSON.parse(await readFile(all.path, 'utf8')).memories.at(-1).id, 'old-1');
});

test('export never overwrites a file, and a file name or a folder must be usable', async t => {
  const s = await setup(t);
  s.gateway.state.memories = stored(2);
  const target = join(s.folder, 'mine.json');
  await writeFile(target, 'KEEP');
  assert.equal((await s.run(['export', '--out', target])).error.code, 'EXPORT_EXISTS');
  assert.equal(await readFile(target, 'utf8'), 'KEEP');
  // A folder gets a new file named by the time, so repeating the same instant is refused too.
  assert.equal((await s.run(['export', '--out', s.folder])).count, 2);
  const repeat = await s.run(['export', '--out', s.folder]);
  assert.equal(repeat.error.code, 'EXPORT_EXISTS');
  assert.equal((await readdir(s.folder)).filter(name => name.startsWith('memory-house-export-')).length, 1);

  assert.equal((await s.run(['export', '--out', join(s.folder, 'missing', 'x.json')])).error.code, 'EXPORT_FOLDER_MISSING');
  const named = await s.run(['export', `--out=${join(s.folder, 'named.json')}`]);
  assert.equal(named.count, 2);
  assert.equal(JSON.parse(await readFile(named.path, 'utf8')).count, 2);
});

test('export needs a command and one destination, and asks for nothing before that is clear', async t => {
  const s = await setup(t);
  for (const args of [[], ['import'], ['export'], ['export', '--out'], ['export', '--out', ''], ['export', '--out', 'a', '--out', 'b'],
    ['export', '--out', s.folder, '--all'], ['export', 's']]) {
    assert.equal((await s.run(args)).error.code, 'USAGE', JSON.stringify(args));
  }
  assert.equal(s.gateway.state.requests.length, 0);
  assert.equal((await readdir(s.folder)).length, 0);
});

test('a failed page leaves no file, and a missing sign-in is reported before any request', async t => {
  const s = await setup(t);
  s.gateway.state.memories = stored(120);
  let pages = 0;
  const failing = async (url, options) => {
    if (new URL(url).pathname.endsWith('/memories') && ++pages === 2) {
      return new Response(JSON.stringify({ error: 'fixture-provider-secret' }), { status: 503 });
    }
    return fetch(url, options);
  };
  const failed = await s.run(['export', '--out', s.folder], { fetch: failing });
  assert.equal(failed.error.code, 'HTTP_ERROR');
  assert.doesNotMatch(s.output.join(''), /fixture-provider-secret|Private note/);
  assert.deepEqual(await readdir(s.folder), []);

  const signedOut = await setup(t, { signedIn: false });
  const result = await signedOut.run(['export', '--out', signedOut.folder]);
  assert.match(result.error.code, /^(NOT_SIGNED_IN|ENTRA_AUTH_REQUIRED)$/);
  assert.equal(signedOut.gateway.state.requests.filter(entry => entry.path.endsWith('/memories')).length, 0);
  assert.deepEqual(await readdir(signedOut.folder), []);
});

test('export keeps a memory once when it reaches a second page, and stops on a repeated cursor or a listing that never ends', async t => {
  const folder = join((await isolatedEnvironment(t)).HOME, 'unit');
  await mkdir(folder);
  const pages = [
    { items: [{ id: 'a' }, { id: 'b' }, { note: 'no id' }], count: 3, has_more: true, next_cursor: 'one' },
    { items: [{ id: 'b' }, { id: 'c' }, { note: 'no id' }], count: 3, has_more: false, next_cursor: null },
  ];
  const calls = [];
  const client = { getMemories: async options => { calls.push(options); return pages[calls.length - 1]; } };
  const done = await exportMemories({ client, out: join(folder, 'a.json'), now: NOW });
  assert.equal(done.count, 5);
  assert.deepEqual(JSON.parse(await readFile(done.path, 'utf8')).memories, [{ id: 'a' }, { id: 'b' }, { note: 'no id' }, { id: 'c' }, { note: 'no id' }]);
  assert.deepEqual(calls.map(options => options.cursor), [undefined, 'one']);

  const stuck = { getMemories: async () => ({ items: [{ id: 'x' }], count: 1, has_more: true, next_cursor: 'same' }) };
  await assert.rejects(exportMemories({ client: stuck, out: join(folder, 'b.json') }), { code: 'INVALID_RESPONSE' });
  let counter = 0;
  const endless = { getMemories: async () => ({ items: [], count: 0, has_more: true, next_cursor: `cursor-${counter++}` }) };
  await assert.rejects(exportMemories({ client: endless, out: join(folder, 'c.json') }), { code: 'EXPORT_TOO_LARGE' });
  assert.equal(counter, 5000);
  assert.deepEqual((await readdir(folder)).sort(), ['a.json']);
});

const TEMPORARY = /^\.memory-house-export-[0-9a-f]{12}\.tmp$/;
const stubPage = (page, last) => ({
  items: stored(50).map(item => ({ ...item, id: `page-${page}-${item.id}` })), count: 50, has_more: !last, next_cursor: last ? null : `cursor-${page}`,
});

test('the export is written as the pages arrive, to a temporary file that is published only when the listing is complete', async t => {
  const folder = join((await isolatedEnvironment(t)).HOME, 'stream');
  await mkdir(folder);
  const pages = [stubPage(0, false), stubPage(1, false), stubPage(2, true)];
  const out = join(folder, 'export.json');
  const sizes = [];
  let calls = 0;
  const client = {
    getMemories: async () => {
      // While the listing is read, the folder holds one temporary file, and the destination does not exist yet.
      const names = await readdir(folder);
      assert.equal(names.length, 1, names.join(', '));
      assert.match(names[0], TEMPORARY);
      sizes.push((await stat(join(folder, names[0]))).size);
      return pages[calls++];
    },
  };
  const done = await exportMemories({ client, out, now: NOW });
  assert.deepEqual(done, { path: out, count: 150 });
  // Each page was already in the file when the next was asked for.
  assert.ok(sizes[0] > 0 && sizes[1] > sizes[0] && sizes[2] > sizes[1], sizes.join(' < '));
  assert.deepEqual(await readdir(folder), ['export.json']);

  // The file is the pretty-printed object the export always wrote, with room for the count ahead of the memories.
  const text = await readFile(out, 'utf8');
  assert.match(text, /^  "count": 150, +$/m);
  const expected = JSON.stringify({ exported_at: NOW().toISOString(), count: 150, memories: pages.flatMap(page => page.items) }, null, 2);
  assert.equal(text.replace(/^(  "count": \d+,) +$/m, '$1'), `${expected}\n`);
  assert.deepEqual(Object.keys(JSON.parse(text)), ['exported_at', 'count', 'memories']);
  if (process.platform !== 'win32') assert.equal((await stat(out)).mode & 0o777, 0o600);

  // An empty listing is an export of nothing, in the same shape.
  const empty = await exportMemories({ client: { getMemories: async () => ({ items: [], count: 0, has_more: false, next_cursor: null }) },
    out: join(folder, 'empty.json'), now: NOW });
  assert.equal(empty.count, 0);
  assert.deepEqual(JSON.parse(await readFile(empty.path, 'utf8')), { exported_at: NOW().toISOString(), count: 0, memories: [] });
});

test('a file that appears while the listing is read is never replaced, and nothing else is left in the folder', async t => {
  const folder = join((await isolatedEnvironment(t)).HOME, 'race');
  await mkdir(folder);
  const target = join(folder, 'mine.json');
  const client = {
    getMemories: async () => {
      await writeFile(target, 'KEEP');
      return { items: [{ id: 'a' }], count: 1, has_more: false, next_cursor: null };
    },
  };
  await assert.rejects(exportMemories({ client, out: target, now: NOW }), { code: 'EXPORT_EXISTS' });
  assert.equal(await readFile(target, 'utf8'), 'KEEP');
  assert.deepEqual(await readdir(folder), ['mine.json']);

  // A link that appears there is not written through either.
  if (process.platform !== 'win32') {
    const victim = join(folder, 'victim.txt');
    await writeFile(victim, 'PRIVATE');
    const link = join(folder, 'linked.json');
    const trap = { getMemories: async () => { await symlink(victim, link); return { items: [{ id: 'a' }], count: 1, has_more: false, next_cursor: null }; } };
    await assert.rejects(exportMemories({ client: trap, out: link, now: NOW }), { code: 'EXPORT_EXISTS' });
    assert.equal(await readFile(victim, 'utf8'), 'PRIVATE');
    assert.equal((await lstat(link)).isSymbolicLink(), true);
    assert.deepEqual((await readdir(folder)).sort(), ['linked.json', 'mine.json', 'victim.txt']);
  }
});

test('a file system without hard links gets a private copy, which refuses an existing file the same way', async t => {
  const folder = join((await isolatedEnvironment(t)).HOME, 'copy');
  await mkdir(folder);
  const promises = createRequire(import.meta.url)('node:fs/promises');
  t.mock.method(promises, 'link', async () => { throw Object.assign(new Error('no hard links here'), { code: 'EPERM' }); });
  syncBuiltinESMExports();
  try {
    const client = { getMemories: async () => ({ items: [{ id: 'a', content: 'Note.' }], count: 1, has_more: false, next_cursor: null }) };
    const done = await exportMemories({ client, out: join(folder, 'copied.json'), now: NOW });
    assert.deepEqual(JSON.parse(await readFile(done.path, 'utf8')).memories, [{ id: 'a', content: 'Note.' }]);
    if (process.platform !== 'win32') assert.equal((await stat(done.path)).mode & 0o777, 0o600);
    assert.deepEqual(await readdir(folder), ['copied.json']);

    // The copy never replaces a file that is there.
    const target = join(folder, 'mine.json');
    const racing = { getMemories: async () => { await writeFile(target, 'KEEP'); return client.getMemories(); } };
    await assert.rejects(exportMemories({ client: racing, out: target, now: NOW }), { code: 'EXPORT_EXISTS' });
    assert.equal(await readFile(target, 'utf8'), 'KEEP');

    // A copy that stops part-way leaves nothing that could pass for an export.
    t.mock.method(promises, 'copyFile', async (_source, destination) => {
      await writeFile(destination, '{"partial":');
      throw Object.assign(new Error('disk full'), { code: 'ENOSPC' });
    });
    syncBuiltinESMExports();
    await assert.rejects(exportMemories({ client, out: join(folder, 'partial.json'), now: NOW }), { code: 'EXPORT_WRITE_FAILED' });
    assert.deepEqual((await readdir(folder)).sort(), ['copied.json', 'mine.json']);
    t.mock.restoreAll();

    // A file system that refuses to set a mode at all, as some network shares do, does not undo a finished export.
    t.mock.method(promises, 'link', async () => { throw Object.assign(new Error('no hard links here'), { code: 'EPERM' }); });
    t.mock.method(promises, 'chmod', async () => { throw Object.assign(new Error('not permitted'), { code: 'EPERM' }); });
    syncBuiltinESMExports();
    const unmoded = await exportMemories({ client, out: join(folder, 'unmoded.json'), now: NOW });
    assert.deepEqual(JSON.parse(await readFile(unmoded.path, 'utf8')).memories, [{ id: 'a', content: 'Note.' }]);
    assert.deepEqual((await readdir(folder)).sort(), ['copied.json', 'mine.json', 'unmoded.json']);
  } finally {
    t.mock.restoreAll();
    syncBuiltinESMExports();
  }
});

test('a signal that ends the command removes the temporary file of an export in progress', { skip: process.platform === 'win32' }, async t => {
  const folder = join((await isolatedEnvironment(t)).HOME, 'signal');
  await mkdir(folder);
  const exits = [];
  const proc = Object.assign(new EventEmitter(), { exit: code => { exits.push(code); } });
  guardExports(proc);
  let release;
  const stalled = new Promise(resolve => { release = resolve; });
  let ready;
  const started = new Promise(resolve => { ready = resolve; });
  const client = { getMemories: async () => { ready(); await stalled; return { items: [{ id: 'a' }], count: 1, has_more: false, next_cursor: null }; } };
  const exporting = exportMemories({ client, out: join(folder, 'export.json'), now: NOW });
  const settled = exporting.then(() => null, error => error);
  await started;
  assert.match((await readdir(folder)).join(), /^\.memory-house-export-[0-9a-f]{12}\.tmp$/);
  proc.emit('SIGTERM');
  assert.deepEqual(exits, [143]);
  assert.deepEqual(await readdir(folder), []);
  // The command is ending; if it went on instead, nothing would be published from the file that was removed.
  release();
  assert.equal((await settled).code, 'EXPORT_WRITE_FAILED');
  assert.deepEqual(await readdir(folder), []);

  // Each signal ends the process as it would by default, and with no export in progress there is nothing to remove.
  for (const [signal, code] of [['SIGINT', 130], ['SIGHUP', 129], ['SIGTERM', 143]]) {
    const other = Object.assign(new EventEmitter(), { exit: value => { exits.push(value); } });
    guardExports(other);
    other.emit(signal);
    assert.equal(exits.at(-1), code, signal);
  }
  discardPendingExports();
});

test('an export removes the temporary files that killed exports left, and only those', { skip: process.platform === 'win32' }, async t => {
  const folder = join((await isolatedEnvironment(t)).HOME, 'stale');
  await mkdir(folder);
  const names = { stale: '.memory-house-export-aaaaaaaaaaaa.tmp', recent: '.memory-house-export-bbbbbbbbbbbb.tmp',
    notOurs: '.memory-house-export-not-ours.tmp', unrelated: 'notes.txt', linked: '.memory-house-export-cccccccccccc.tmp' };
  for (const name of [names.stale, names.recent, names.notOurs, names.unrelated]) await writeFile(join(folder, name), 'x');
  const victim = join(folder, 'victim.txt');
  await writeFile(victim, 'PRIVATE');
  await symlink(victim, join(folder, names.linked));
  const old = new Date(Date.now() - 2 * 60 * 60 * 1000);
  for (const name of [names.stale, names.notOurs, names.unrelated]) await utimes(join(folder, name), old, old);
  const client = { getMemories: async () => ({ items: [], count: 0, has_more: false, next_cursor: null }) };
  await exportMemories({ client, out: join(folder, 'export.json'), now: NOW });
  // A recent temporary file may belong to an export still running, and a link is never followed or removed.
  assert.deepEqual((await readdir(folder)).sort(), [names.linked, names.notOurs, names.recent, names.unrelated, 'export.json', 'victim.txt'].sort());
  assert.equal(await readFile(victim, 'utf8'), 'PRIVATE');
});

test('a folder that cannot be written fails before any request, and leaves nothing behind', { skip: process.platform === 'win32' || process.getuid?.() === 0 }, async t => {
  const folder = join((await isolatedEnvironment(t)).HOME, 'locked');
  await mkdir(folder);
  await chmod(folder, 0o500);
  t.after(() => chmod(folder, 0o700).catch(() => {}));
  let requests = 0;
  const client = { getMemories: async () => { requests += 1; return { items: [], count: 0, has_more: false, next_cursor: null }; } };
  await assert.rejects(exportMemories({ client, out: folder, now: NOW }), { code: 'EXPORT_WRITE_FAILED' });
  assert.equal(requests, 0);
  await chmod(folder, 0o700);
  assert.deepEqual(await readdir(folder), []);
});
