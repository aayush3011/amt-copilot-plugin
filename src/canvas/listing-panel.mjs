// The part of the canvas page that loads the memory list one page at a time. It is a separate script string,
// like INVITATION_SCRIPT, so tests can run it without a browser. It uses the page script's globals: state,
// $, HEADERS, render, rowFor, showError, errorText and esc.
//
// The server shapes every page on its own. Show more asks for the page after the last one, sending the scopes
// already shown so that their rows stay in the tree, and how the last page was searched, so that the listing
// goes on as it began. It goes on with the filters of the list on show (state.listed), which are not the filters
// in state.filters if a reload with new ones failed. mergeCanvasPages adds that page to the list. A
// reload (Refresh, new filters, an import) starts again from the first page and supersedes any request still
// running, so a slow response for old filters is never shown.
export const LISTING_SCRIPT = `
  function mergeCanvasPages(previous, page) {
    const groups = {};
    const seen = new Set();
    for (const source of [previous?.groups || {}, page.groups || {}]) {
      for (const [scope, list] of Object.entries(source)) {
        for (const memory of list) {
          // A memory can reach the next page when newer ones arrive between the two requests.
          if (seen.has(memory.id)) continue;
          seen.add(memory.id);
          (groups[scope] ||= []).push(memory);
        }
      }
    }
    for (const list of Object.values(groups)) {
      list.sort((a, b) => String(b.created_at || '').localeCompare(String(a.created_at || '')));
    }
    return {
      ...page,
      rows: (page.rows || []).map(row => ({ ...row, count: (groups[row.scope] || []).length })),
      groups,
      total: seen.size,
    };
  }

  // Refresh and Show more are disabled while a request they could race with is running.
  function setBusy() {
    $('refresh').disabled = state.loading;
    $('showMore').disabled = state.loading || state.loadingMore;
    $('showMore').textContent = state.loadingMore ? 'Loading...' : 'Show more';
  }

  // The auto-refresh timer reloads only when that disturbs nothing: not after Show more, when a reload would
  // put the list back on its first page, and not while a request runs, which a reload would supersede, so a
  // response slower than the interval would never be shown.
  function refreshDue() {
    return state.pages <= 1 && !state.loading && !state.loadingMore;
  }

  // The filters the list on show was loaded with. A reload that fails leaves that list, and the cursor that
  // continues it, on show, so Show more goes on with these filters and not with ones applied since.
  function listedFilters() {
    return state.listed ? state.listed.filters : state.filters;
  }

  // What to tell the user about a search. The gateway searches every memory when it applies the text; when it
  // does not (a gateway from before that filter), only the memories already loaded are searched.
  function searchNote(data) {
    return listedFilters().search && data.has_more && !data.server_search
      ? 'Search covers the memories loaded so far. Select Show more to search further back.' : '';
  }

  function query(filters, more) {
    const params = new URLSearchParams();
    if (filters.search) params.set('search', filters.search);
    for (const type of filters.memoryTypes) params.append('memory_types', type);
    if (filters.includeSuperseded) params.set('include_superseded', 'true');
    if (more) {
      params.set('cursor', state.data.next_cursor);
      // The page after this one is searched as this one was: by the gateway, or here on the memories loaded.
      if (filters.search) params.set('search_mode', state.data.server_search ? 'gateway' : 'local');
      for (const row of state.data.rows) params.append('known_scope', row.scope);
    }
    return params;
  }

  async function load({ more = false } = {}) {
    // Show more waits for a first page that is loading: its answer replaces the list the cursor belongs to.
    if (more && (state.loading || state.loadingMore || !state.data?.next_cursor)) return;
    // A first page is loaded with the filters as they are now. Show more goes on with the ones the list on show
    // was loaded with, which are not the same if loading the first page of new filters failed.
    const filters = more ? listedFilters() : state.filters;
    const version = more ? state.version : ++state.version;
    if (more) {
      state.loadingMore = true;
    } else {
      state.loading = true;
      state.loadingMore = false;
    }
    setBusy();
    try {
      const response = await fetch('/api/memory?' + query(filters, more), { headers: HEADERS, cache: 'no-store' });
      if (version !== state.version) return;
      if (response.status === 401) {
        showError('Not signed in to Memory House. Run <code>/mh-login</code> in a chat, then select Refresh.');
        return;
      }
      if (!response.ok) { showError(esc(await errorText(response))); return; }
      const page = await response.json();
      if (version !== state.version) return;
      state.data = more ? mergeCanvasPages(state.data, page) : page;
      if (!more) state.listed = { filters };
      state.pages = more ? state.pages + 1 : 1;
      if (state.selected && !rowFor(state.selected)) state.selected = null;
      showError('');
      render();
    } catch {
      if (version === state.version) showError('Could not reach the Memory House canvas. Close and reopen it if this continues.');
    } finally {
      if (version === state.version) {
        if (more) state.loadingMore = false;
        else state.loading = false;
      }
      setBusy();
    }
  }
`;
