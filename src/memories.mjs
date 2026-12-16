// Local memory commands for the Memory House skills, run as `node runtime/memories.mjs <command>`.
//
//   export --out <file or folder> [--include-superseded]
//       Writes every memory the signed-in user can read, personal and from each shared Space, to one JSON file:
//       { "exported_at", "count", "memories": [the records as the gateway lists them] }.
//
// It uses the plugin's own sign-in, the one the hooks and the canvas use. The memories go to the file and never
// to standard output, which carries only the path and the count, so they do not pass through the agent. An
// existing file is never overwritten, and nothing is written unless the whole listing succeeded.
import { realpathSync } from 'node:fs';
import { stat, writeFile } from 'node:fs/promises';
import { homedir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { createClient, LISTING_MEMORY_TYPES } from './client.mjs';
import { loadConfig } from './config.mjs';
import { MemoryHouseError, safeError } from './errors.mjs';

// Fifty memories a page, so this stops far beyond any real collection rather than looping on a faulty cursor.
const MAX_PAGES = 5000;
const USAGE = 'Usage: node runtime/memories.mjs export --out <file or folder> [--include-superseded]';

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
  if (info) throw fail('EXPORT_EXISTS', 'That file already exists. Memory House never overwrites a file; choose a new name or a folder.');
  const parent = await stat(dirname(path)).catch(() => null);
  if (!parent?.isDirectory()) throw fail('EXPORT_FOLDER_MISSING', 'The folder for that file does not exist.');
  return path;
}

/**
 * Export the signed-in user's memories to `out`. Insights are included; superseded memories only when asked.
 * Returns { path, count }; a failure at any page leaves no file behind.
 */
export async function exportMemories({ client, out, includeSuperseded = false, now = () => new Date() }) {
  const date = now();
  const path = await exportPath(out, date);
  const memories = [];
  const seen = new Set();
  let cursor;
  for (let page = 0; page < MAX_PAGES; page++) {
    const result = await client.getMemories({
      memory_types: [...LISTING_MEMORY_TYPES],
      include_superseded: includeSuperseded,
      ...(cursor === undefined ? {} : { cursor }),
    });
    for (const item of result.items) {
      // A memory can reach the next page when newer ones arrive during the export; keep it once.
      if (typeof item?.id === 'string') {
        if (seen.has(item.id)) continue;
        seen.add(item.id);
      }
      memories.push(item);
    }
    if (!result.has_more) {
      const body = `${JSON.stringify({ exported_at: date.toISOString(), count: memories.length, memories }, null, 2)}\n`;
      try {
        // Exclusive create: an existing file, or a link, is an error rather than something to write through.
        await writeFile(path, body, { flag: 'wx', mode: 0o600 });
      } catch (error) {
        if (error.code === 'EEXIST') throw fail('EXPORT_EXISTS', 'That file already exists. Memory House never overwrites a file; choose a new name or a folder.');
        throw fail('EXPORT_WRITE_FAILED', 'Memory House could not write the export file. Check the folder and its permissions.');
      }
      return { path, count: memories.length };
    }
    if (result.next_cursor === cursor) throw fail('INVALID_RESPONSE', 'Memory House repeated a page of the listing, so the export stopped.');
    cursor = result.next_cursor;
  }
  throw fail('EXPORT_TOO_LARGE', 'The listing did not end after 5000 pages, so the export stopped.');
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
  const result = await runMemoriesCommand(process.argv.slice(2));
  if (result.error) process.exitCode = 1;
}
