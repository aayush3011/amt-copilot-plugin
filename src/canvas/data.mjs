// Memory House canvas data: the caller's memories from GET /memories, labelled and grouped by the
// Learning Spaces they can read. GET /whoami lists those Spaces (read_spaces) and GET /v1/spaces/{id}
// names each one. All calls use the plugin's cached Entra authentication; nothing here stores credentials.
import { createClient, LISTING_MEMORY_TYPES, MemoryHouseError, sendRequest } from '../client.mjs';

const isObject = value => value !== null && typeof value === 'object' && !Array.isArray(value);
const text = (value, max = 4096) => (typeof value === 'string' && value.length <= max ? value : null);
// Shared Learning Spaces have node:<id> IDs, which their memories carry as space_key.
const NODE_PREFIX = 'node:';
// whoami lists at most 20 readable Spaces; this bounds the lookups if a gateway lists more.
const MAX_SPACES = 50;
const MAX_TIMEOUT_MS = 300_000;
// Scopes the panel already shows, sent back with each further page so the tree keeps their rows.
const MAX_KNOWN_SCOPES = 200;
// Gateways (by client) that refused `content_contains` as unknown, and when. They are asked again after this long.
const contentSearchRefused = new WeakMap();
const CONTENT_SEARCH_RETRY_MS = 10 * 60 * 1000;
/** A signed-in gateway client plus an authenticated JSON request helper for canvas-only routes. */
export function createGateway(options = {}) {
  const fetchImpl = options.fetch ?? globalThis.fetch;
  const client = options.client ?? createClient({ ...options.clientOptions, fetch: fetchImpl });
  async function json(path, { method = 'GET', body, headers = {}, operation = 'request', timeoutMs } = {}) {
    const token = await client.getAccessToken();
    const limit = Math.min(Math.max(timeoutMs ?? client.config.timeoutMs, 1), MAX_TIMEOUT_MS);
    return sendRequest({
      url: `${client.config.gatewayBase}${path}`, fetch: fetchImpl, timeoutMs: limit,
      maxResponseBytes: client.config.maxResponseBytes, method, body, operation,
      headers: { ...headers, Authorization: `Bearer ${token}` },
    });
  }
  return Object.freeze({ client, json });
}

export function normalizeFilters(filters = {}) {
  return {
    search: typeof filters.search === 'string' ? filters.search.trim().slice(0, 256) : '',
    memoryTypes: [...new Set((Array.isArray(filters.memoryTypes) ? filters.memoryTypes : [])
      .filter(type => LISTING_MEMORY_TYPES.includes(type)))],
    includeSuperseded: filters.includeSuperseded === true,
  };
}

const scopeList = value => [...new Set((Array.isArray(value) ? value : [])
  .filter(scope => typeof scope === 'string' && scope.length > 0 && scope.length <= 256))].slice(0, MAX_KNOWN_SCOPES);

function validWho(data) {
  if (!isObject(data) || !text(data.principal, 512)) return null;
  const spaces = Array.isArray(data.read_spaces) ? data.read_spaces.filter(space => text(space, 256)) : [];
  return { principal: data.principal, tenant: text(data.tenant_id, 512), readSpaces: [...new Set(spaces)] };
}

// One GET /v1/spaces/{id} response, in the shape the tree uses; path joins the names from the root.
function validSpace(data, id) {
  if (!isObject(data) || data.id !== id || !text(data.name, 1024)) return null;
  return {
    id,
    name: data.name,
    path: text(data.path, 8192) ?? data.name,
    parentId: text(data.parent_id, 256),
    description: text(isObject(data.metadata) ? data.metadata.description : null, 4096),
  };
}

/** Names the shared Spaces whoami lists; a Space that fails to load is counted, not fatal. */
async function loadSpaces(gateway, who) {
  const ids = who.readSpaces.filter(id => id.startsWith(NODE_PREFIX)).slice(0, MAX_SPACES);
  const loaded = await Promise.allSettled(
    ids.map(id => gateway.json(`/v1/spaces/${encodeURIComponent(id)}`, { operation: 'space' })));
  const spaces = loaded.flatMap((result, index) => {
    const space = result.status === 'fulfilled' ? validSpace(result.value.data, ids[index]) : null;
    return space ? [space] : [];
  });
  return { spaces, missing: ids.length - spaces.length };
}

/**
 * One page of the listing. The search text goes to the gateway as `content_contains`, so it covers every
 * memory and pages like the rest. A gateway that predates that filter refuses it by name: the page is listed
 * without it, the canvas searches the memories it has loaded, as it did, and the gateway is asked again after
 * a while, in case it was updated.
 *
 * A cursor belongs to the listing that made it, with the search or without. So the pages that follow one
 * (`mode`: `gateway` or `local`, as the panel got it with that page) are listed the same way, whatever the
 * gateway can do by now; only a listing that starts over asks the gateway afresh. If the gateway no longer
 * takes the filter part-way through a listing it began with the filter, the listing cannot continue.
 */
async function listPage(gateway, filters, cursor, now, mode) {
  const { client } = gateway;
  const base = { memory_types: filters.memoryTypes, include_superseded: filters.includeSuperseded, ...(cursor ? { cursor } : {}) };
  if (filters.search) {
    const continuing = Boolean(cursor) && (mode === 'gateway' || mode === 'local');
    const refused = contentSearchRefused.get(client);
    const ask = continuing ? mode === 'gateway' : refused === undefined || now() - refused >= CONTENT_SEARCH_RETRY_MS;
    if (ask) {
      try {
        return { page: await client.getMemories({ ...base, content_contains: filters.search }), searched: true };
      } catch (error) {
        if (error?.status !== 422 || !error.extraForbidden?.includes('content_contains')) throw error;
        contentSearchRefused.set(client, now());
        if (continuing) {
          throw new MemoryHouseError('LISTING_CHANGED', 'The gateway no longer searches memories, so the list cannot continue. Select Refresh to start again.');
        }
      }
    }
  }
  return { page: await client.getMemories(base), searched: false };
}

/**
 * Load one page of the canvas: the newest memories (or, with `cursor`, the page after an earlier one), shaped
 * for display. A listing failure (including "not signed in") rejects; a failed identity or Space read only
 * adds a warning so memories still render. `knownScopes` are the scopes the panel already shows, which keep
 * their rows in the tree when the new page holds none of their memories. `searchMode` says how the page
 * before `cursor` was searched (see listPage).
 */
export async function loadCanvasData(gateway, filters = {}, { cursor, knownScopes = [], now = Date.now, searchMode } = {}) {
  const selected = normalizeFilters(filters);
  const identity = gateway.json('/whoami', { operation: 'identity' }).then(response => validWho(response.data));
  const [listing, who, named] = await Promise.allSettled([
    listPage(gateway, selected, cursor, now, searchMode),
    identity,
    identity.then(caller => (caller ? loadSpaces(gateway, caller) : null)),
  ]);
  if (listing.status === 'rejected') throw listing.reason;
  const warnings = [];
  const caller = who.status === 'fulfilled' ? who.value : null;
  if (!caller) warnings.push('Your signed-in identity could not be loaded, so shared memories are shown by Space ID.');
  const spaces = named.status === 'fulfilled' && named.value ? named.value : { spaces: [], missing: 0 };
  if (spaces.missing) warnings.push('Some Learning Spaces could not be loaded, so their memories are shown by Space ID.');
  return shapeCanvasData({
    who: caller, nodes: spaces.spaces, listing: listing.value.page, filters: selected, warnings, knownScopes,
    searched: listing.value.searched,
  });
}

function displayPath(path) {
  return String(path || '').split('/').filter(Boolean).join(' / ');
}

function memoryText(item) {
  for (const key of ['content', 'text', 'summary', 'title', 'name']) {
    if (typeof item[key] === 'string' && item[key].trim()) return item[key];
  }
  return '';
}

function shapeRecord(item, nodes, principal) {
  // Learning Spaces records carry space_key; records from earlier stores call it scope_key.
  const scope = typeof item.space_key === 'string' ? item.space_key
    : typeof item.scope_key === 'string' ? item.scope_key : '';
  const node = nodes.get(scope);
  const personal = scope.startsWith('user:') && (!principal || scope === principal);
  const kind = personal ? 'personal' : node ? 'node' : scope.startsWith(NODE_PREFIX) ? 'unlisted' : 'other';
  const source = isObject(item.source) ? text(item.source.source, 256) ?? text(item.source.application, 256) : null;
  return {
    id: item.id,
    scope_key: scope,
    scope_kind: kind,
    scope_label: personal ? 'Personal' : node ? node.name : kind === 'unlisted' ? 'Unlisted node' : scope || 'Unknown scope',
    scope_path: node ? displayPath(node.path) : '',
    type: text(item.memory_type, 64) ?? text(item.type, 64),
    content: memoryText(item),
    tags: Array.isArray(item.tags) ? item.tags.filter(tag => typeof tag === 'string').slice(0, 20) : [],
    created_at: text(item.created_at, 64),
    updated_at: text(item.updated_at, 64),
    salience: typeof item.salience === 'number' ? item.salience : null,
    confidence: typeof item.confidence === 'number' ? item.confidence : null,
    source,
    superseded: typeof item.superseded_by === 'string' && item.superseded_by.length > 0,
    promotion: shapePromotion(promotionDetails(item), nodes),
  };
}

// A promoted copy records where it came from and why in its metadata. AMT releases that
// returned no metadata sent the same values as a separate `promotion` summary.
function promotionDetails(item) {
  const metadata = isObject(item.metadata) ? item.metadata : null;
  if (metadata && typeof metadata.promoted_from_scope === 'string') {
    const assessment = isObject(metadata.topology_assessment) ? metadata.topology_assessment : {};
    return {
      from_scope: metadata.promoted_from_scope,
      origin: metadata.promotion_origin_principal,
      rationale: metadata.assessment_rationale ?? assessment.rationale,
      promoted_at: metadata.promoted_at,
    };
  }
  return isObject(item.promotion) ? item.promotion : null;
}

function shapePromotion(value, nodes) {
  if (!isObject(value)) return null;
  const from = text(value.from_scope, 256);
  const node = from ? nodes.get(from) : null;
  const promotion = {
    from_scope: from,
    from_label: node ? displayPath(node.path) : from,
    origin: text(value.origin, 256),
    rationale: text(value.rationale, 2000),
    promoted_at: text(value.promoted_at, 64),
  };
  return Object.values(promotion).some(Boolean) ? promotion : null;
}

function matchesSearch(record, needle) {
  return [record.content, record.id, record.scope_label, record.scope_path, ...record.tags]
    .some(value => String(value || '').toLowerCase().includes(needle));
}

const byName = (a, b) => a.name.localeCompare(b.name, undefined, { sensitivity: 'base' }) || a.id.localeCompare(b.id);
const newestFirst = (a, b) => String(b.created_at || '').localeCompare(String(a.created_at || ''));

/**
 * Pure shaping step: groups one page of memories by scope and lays out Personal, then the hierarchy tree.
 * `knownScopes` (scopes shown from earlier pages) get rows even when this page has none of their memories.
 * `searched` says the gateway already applied the search text to this page; otherwise the page's memories
 * are searched here, on their content, id, node and tags.
 */
export function shapeCanvasData({ who = null, nodes = [], listing, filters = {}, warnings = [], knownScopes = [], searched = false }) {
  const selected = normalizeFilters(filters);
  const known = scopeList(knownScopes);
  const byId = new Map(nodes.map(node => [node.id, node]));
  const principal = who?.principal ?? null;
  const needle = selected.search.toLowerCase();
  const groups = {};
  const seen = new Set();
  let total = 0;
  for (const item of Array.isArray(listing?.items) ? listing.items : []) {
    if (!isObject(item) || typeof item.id !== 'string' || seen.has(item.id)) continue;
    seen.add(item.id);
    const record = shapeRecord(item, byId, principal);
    if (needle && !searched && !matchesSearch(record, needle)) continue;
    (groups[record.scope_key] ||= []).push(record);
    total += 1;
  }
  for (const list of Object.values(groups)) list.sort(newestFirst);
  const count = scope => (groups[scope] || []).length;

  const rows = [];
  const personalScopes = new Set(principal ? [principal] : []);
  for (const scope of [...Object.keys(groups), ...known]) if (scope.startsWith('user:')) personalScopes.add(scope);
  for (const scope of personalScopes) {
    rows.push({ scope, kind: 'personal', name: 'Personal', path: '', depth: 0, count: count(scope) });
  }

  const children = new Map();
  for (const node of nodes) {
    const parent = node.parentId && byId.has(node.parentId) ? node.parentId : null;
    if (!children.has(parent)) children.set(parent, []);
    children.get(parent).push(node);
  }
  const visited = new Set();
  const walk = (parent, depth) => {
    for (const node of (children.get(parent) || []).sort(byName)) {
      if (visited.has(node.id)) continue;
      visited.add(node.id);
      rows.push({
        scope: node.id, kind: parent === null ? 'root' : 'node', name: node.name,
        path: displayPath(node.path), description: node.description, depth, count: count(node.id),
      });
      walk(node.id, depth + 1);
    }
  };
  walk(null, 0);

  for (const scope of [...new Set([...Object.keys(groups), ...known])].sort()) {
    if (personalScopes.has(scope) || visited.has(scope)) continue;
    const unlisted = scope.startsWith(NODE_PREFIX);
    rows.push({
      scope, kind: unlisted ? 'unlisted' : 'other', name: unlisted ? 'Unlisted node' : scope,
      path: scope, depth: 0, count: count(scope),
    });
  }

  // Whether more memories follow this page, and the cursor that fetches them.
  const more = listing?.has_more === true && typeof listing.next_cursor === 'string' && listing.next_cursor.length > 0;
  return {
    principal,
    tenant: who?.tenant ?? null,
    rows,
    groups,
    total,
    has_more: more,
    next_cursor: more ? listing.next_cursor : null,
    // The search covers every memory when the gateway applied it, and only the loaded ones otherwise.
    server_search: Boolean(needle) && searched,
    warnings,
    updatedAt: new Date().toISOString(),
  };
}

/** A compact snapshot for the agent-facing refresh action. */
export function summarizeCanvasData(data, { maxItems = 100, maxChars = 1000 } = {}) {
  const memories = [];
  for (const row of data.rows) {
    for (const record of data.groups[row.scope] || []) {
      if (memories.length >= maxItems) break;
      memories.push({
        scope: row.kind === 'personal' ? 'Personal' : row.path || row.name,
        type: record.type,
        content: record.content.length > maxChars ? `${record.content.slice(0, maxChars)}...` : record.content,
        created_at: record.created_at,
      });
    }
  }
  return {
    principal: data.principal,
    total: data.total,
    truncated: data.has_more || memories.length < data.total,
    scopes: data.rows.map(({ scope, kind, name, path, count }) => ({ scope, kind, name, path, count })),
    memories,
    warnings: data.warnings,
    referenceOnly: true,
  };
}
