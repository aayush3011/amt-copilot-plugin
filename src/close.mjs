// What becomes of a close request. The gateway answers a close (POST /threads/{id}/close) at once, with a
// request that a job finishes later, and the job can fail. It replays a request's result under the same
// Idempotency-Key for 24 hours, failures included, so a close that failed has to be asked for again under a
// new key. GET /threads/{id}/close/{request_id} reads the request's record.

// A request's ID, as the gateway names it in a record and a failed request's error body. It is used as a URL path
// segment, so `.` and `..`, which a URL resolves to another route, are not IDs.
export const REQUEST_ID = /^(?!\.{1,2}$)[A-Za-z0-9._:-]{1,128}$/;

// Closes asked for per conversation end: the first, then up to two more, each after the previous one failed.
export const CLOSE_ATTEMPTS = 3;

const CODE = /^[a-z][a-z\d_]{0,63}$/i;

/**
 * What a close that failed with this error code needs next: `done` when the extraction that is left is finished
 * by the gateway's own sweeper (`extraction_deferred`), `moot` when a memory reset superseded it, so that
 * there is nothing to close (`reset_superseded`), and otherwise `retry`: ask again under a new key. That
 * covers a last episode that could not be written yet (`episodes_pending`), a failed step, a missed
 * deadline and a failure that names no code.
 */
export function failedClose(code) {
  const state = code === 'extraction_deferred' ? 'done' : code === 'reset_superseded' ? 'moot' : 'retry';
  return { state, ...(typeof code === 'string' ? { code } : {}) };
}

/**
 * Reads a close request's record, as the status route returns it, into `{ state, code? }`: `done` (succeeded,
 * or partial), `pending` (queued or running), `unknown` (a status this plugin does not know), or what
 * `failedClose` says for a failed request.
 */
export function closeState(record) {
  const status = record !== null && typeof record === 'object' ? record.status : undefined;
  if (status === 'succeeded' || status === 'partial') return { state: 'done' };
  if (status === 'queued' || status === 'running') return { state: 'pending' };
  if (status !== 'failed') return { state: 'unknown' };
  const code = record.error?.code;
  return failedClose(typeof code === 'string' && CODE.test(code) ? code.toLowerCase() : undefined);
}
