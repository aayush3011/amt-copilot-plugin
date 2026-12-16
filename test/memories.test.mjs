import assert from 'node:assert/strict';
import { mkdir, readFile, readdir, stat, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import test from 'node:test';
import { exportMemories, runMemoriesCommand } from '../src/memories.mjs';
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
