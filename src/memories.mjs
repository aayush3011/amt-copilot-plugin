// Local memory commands for the Memory House skills, run as `node runtime/memories.mjs <command>`.
//
//   export --out <file or folder> [--include-superseded]
//       Writes every memory the signed-in user can read, personal and from each shared Space, to one JSON file:
//       { "exported_at", "count", "memories": [the records as the gateway lists them] }.
//
// It uses the plugin's own sign-in, the one the hooks and the canvas use. The memories go to the file and never
// to standard output, which carries only the path and the count, so they do not pass through the agent. They are
// written to a temporary file beside the destination as each page arrives, so memory holds one page at a time,
// and the file is published only once the whole listing was read. An existing file is never overwritten. A
// signal that ends the command removes the temporary file; one that was left by a killed command is removed by
// the next export into that folder.
import { constants, realpathSync, unlinkSync } from 'node:fs';
import { randomBytes } from 'node:crypto';
import { chmod, copyFile, link, lstat, open, readdir, stat, unlink } from 'node:fs/promises';
import { constants as osConstants, homedir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { createClient, LISTING_MEMORY_TYPES } from './client.mjs';
import { loadConfig } from './config.mjs';
import { MemoryHouseError, safeError } from './errors.mjs';

// Fifty memories a page, so this stops far beyond any real collection rather than looping on a faulty cursor.
const MAX_PAGES = 5000;
const USAGE = 'Usage: node runtime/memories.mjs export --out <file or folder> [--include-superseded]';
const EXISTS = 'That file already exists. Memory House never overwrites a file; choose a new name or a folder.';
const WRITE_FAILED = 'Memory House could not write the export file. Check the folder and its permissions.';
// The temporary files of the exports in progress, which a signal removes.
const pending = new Set();
const TEMPORARY = /^\.memory-house-export-[0-9a-f]{12}\.tmp$/;
// A temporary file this old belongs to an export that was killed; the next export into the folder removes it.
const STALE_MS = 60 * 60 * 1000;
const SIGNALS = ['SIGINT', 'SIGTERM', 'SIGHUP'];
// The memories sit one level inside the pretty-printed object.
const INDENT = '    ';
// The count is known only at the end, so the file reserves room for it ahead of the memories (the digits and a
// comma, padded with spaces to this width) and it is written there last. That keeps the keys in their documented
// order while the memories are never held all at once.
const COUNT_ROOM = 14;

const fail = (code, message) => new MemoryHouseError(code, message);

function parseExport(flags) {
  const options = { out: undefined, includeSuperseded: false };
  for (let index = 0; index < flags.length; index++) {
    const flag = flags[index];
    if (flag === '--include-superseded') {
      options.includeSuperseded = true;
    } else if (flag === '--out' || flag.startsWith('--out=')) {
      const value = flag === '--out' ? flags[++index] : flag.slice('--out='.length);
      if (typeof value !== 'string' || !value.trim() || options.out !== undefined) throw fail('USAGE', USAGE);
      options.out = value;
    } else {
      throw fail('USAGE', USAGE);
    }
  }
  if (options.out === undefined) throw fail('USAGE', USAGE);
  return options;
}

const stamp = date => date.toISOString().replace(/[-:.]/g, '');

/** The file to write: the given path, or for a folder a new file named by the time of the export. */
async function exportPath(out, date) {
  const requested = out === '~' || out.startsWith('~/') ? join(homedir(), out.slice(1)) : out;
  const path = resolve(requested);
  const info = await stat(path).catch(error => (error.code === 'ENOENT' ? null : Promise.reject(error)));
  if (info?.isDirectory()) return join(path, `memory-house-export-${stamp(date)}.json`);
  if (info) throw fail('EXPORT_EXISTS', EXISTS);
  const parent = await stat(dirname(path)).catch(() => null);
  if (!parent?.isDirectory()) throw fail('EXPORT_FOLDER_MISSING', 'The folder for that file does not exist.');
  return path;
}

/**
 * Move the finished file to its name without ever replacing what is there: a hard link fails if anything, even
 * a link, already has that name. A file system without hard links (some network shares and removable drives)
 * gets a copy that refuses an existing file the same way.
 */
async function publish(temporary, path) {
  try {
    await link(temporary, path);
    return;
  } catch (error) {
    if (error.code === 'EEXIST') throw fail('EXPORT_EXISTS', EXISTS);
  }
  try {
    await copyFile(temporary, path, constants.COPYFILE_EXCL);
  } catch (error) {
    if (error.code === 'EEXIST') throw fail('EXPORT_EXISTS', EXISTS);
    // A copy that stopped part-way must not be left to look like an export.
    await unlink(path).catch(() => {});
    throw fail('EXPORT_WRITE_FAILED', WRITE_FAILED);
  }
  // The copy has the temporary file's private mode. Some file systems refuse to set a mode at all, and a finished
  // export is not undone for that.
  await chmod(path, 0o600).catch(() => {});
}

/** Remove the temporary files that killed exports left in `folder`, which are older than any export lasts. */
async function sweepStale(folder) {
  const names = await readdir(folder).catch(() => []);
  for (const name of names) {
    if (!TEMPORARY.test(name)) continue;
    const path = join(folder, name);
    const info = await lstat(path).catch(() => null);
    if (info?.isFile() && Date.now() - info.mtimeMs > STALE_MS) await unlink(path).catch(() => {});
  }
}

/** Remove the temporary files of the exports in progress. It is synchronous, so a signal handler can run it. */
export function discardPendingExports() {
  for (const path of pending) {
    try {
      unlinkSync(path);
    } catch {
      // Not created yet, or already gone.
    }
  }
  pending.clear();
}

/**
 * End the process on SIGINT, SIGTERM or SIGHUP the way it would end by default, after removing the temporary
 * files of its exports: the `finally` of an export does not run when a signal ends the process.
 */
export function guardExports(proc = process) {
  for (const signal of SIGNALS) {
    proc.once(signal, () => {
      discardPendingExports();
      proc.exit(128 + osConstants.signals[signal]);
    });
  }
}

/**
 * Export the signed-in user's memories to `out`. Insights are included; superseded memories only when asked.
 * Returns { path, count }; a failure at any page leaves no file behind.
 */
export async function exportMemories({ client, out, includeSuperseded = false, now = () => new Date() }) {
  const date = now();
  const path = await exportPath(out, date);
  await sweepStale(dirname(path));
  const temporary = join(dirname(path), `.memory-house-export-${randomBytes(6).toString('hex')}.tmp`);
  pending.add(temporary);
  let file = null;
  try {
    try {
      file = await open(temporary, 'wx', 0o600);
    } catch {
      throw fail('EXPORT_WRITE_FAILED', WRITE_FAILED);
    }
    const write = async (text, position) => {
      try {
        await file.write(text, position);
      } catch {
        throw fail('EXPORT_WRITE_FAILED', WRITE_FAILED);
      }
    };
    const head = `{\n  "exported_at": ${JSON.stringify(date.toISOString())},\n  "count": `;
    await write(`${head}${'0,'.padEnd(COUNT_ROOM)}\n  "memories": [`);
    const seen = new Set();
    let count = 0;
    let cursor;
    for (let page = 0; page < MAX_PAGES; page++) {
      const result = await client.getMemories({
        memory_types: [...LISTING_MEMORY_TYPES],
        include_superseded: includeSuperseded,
        ...(cursor === undefined ? {} : { cursor }),
      });
      const items = [];
      for (const item of result.items) {
        // A memory can reach the next page when newer ones arrive during the export; keep it once.
        if (typeof item?.id === 'string') {
          if (seen.has(item.id)) continue;
          seen.add(item.id);
        }
        items.push(`${INDENT}${JSON.stringify(item, null, 2).replaceAll('\n', `\n${INDENT}`)}`);
      }
      if (items.length) {
        await write(`${count ? ',' : ''}\n${items.join(',\n')}`);
        count += items.length;
      }
      if (!result.has_more) {
        await write(`${count ? '\n  ' : ''}]\n}\n`);
        await write(`${count},`.padEnd(COUNT_ROOM), Buffer.byteLength(head));
        await file.close().catch(() => { throw fail('EXPORT_WRITE_FAILED', WRITE_FAILED); });
        file = null;
        await publish(temporary, path);
        return { path, count };
      }
      if (result.next_cursor === cursor) throw fail('INVALID_RESPONSE', 'Memory House repeated a page of the listing, so the export stopped.');
      cursor = result.next_cursor;
    }
    throw fail('EXPORT_TOO_LARGE', 'The listing did not end after 5000 pages, so the export stopped.');
  } finally {
    await file?.close().catch(() => {});
    await unlink(temporary).catch(() => {});
    pending.delete(temporary);
  }
}

export async function runMemoriesCommand(argv, {
  env = process.env, pluginRoot, stdout = process.stdout, acquireToken, fetch, now,
} = {}) {
  let result;
  try {
    const [command, ...flags] = argv;
    if (command !== 'export') throw fail('USAGE', USAGE);
    const options = parseExport(flags);
    const configured = loadConfig({ env, ...(pluginRoot ? { pluginRoot } : {}) });
    // A page of 50 memories can be large; the export is not the place for the default response cap.
    const config = { ...configured, maxResponseBytes: Math.max(configured.maxResponseBytes, 8 * 1024 * 1024) };
    result = await exportMemories({ client: createClient({ config, env, acquireToken, fetch }), now, ...options });
  } catch (error) {
    result = { error: safeError(error) };
  }
  stdout.write(`${JSON.stringify(result)}\n`);
  return result;
}

const invoked = (() => {
  try { return Boolean(process.argv[1]) && import.meta.url === pathToFileURL(realpathSync(process.argv[1])).href; } catch { return false; }
})();
if (invoked) {
  guardExports();
  const result = await runMemoriesCommand(process.argv.slice(2));
  if (result.error) process.exitCode = 1;
}
