# Memory House MCP tools

These are the tools your agent can call through the remote Memory House MCP server. They are defined by that server, not by this plugin. Your app may show them with a prefix, for example `memory-house-search_memories`. The tools you see depend on what your Memory House deployment enables; if your app's tool list differs from this page, the app's list is authoritative.

There are 31 tools, in two areas:

- **Your personal memories (11 tools):** finding, saving and deleting memories, closing conversations, reading summaries, and checking on background jobs.
- **[Shared memory](#shared-memory-hierarchies-and-spaces) (20 tools):** hierarchies of Spaces, memberships, sharing and roles, and reviewing the memories that are shared into Spaces.

Your identity comes from your Microsoft sign-in. No tool takes a user, tenant or endpoint to act as.

## Find and read memories

| Tool | What it does | Main inputs |
| --- | --- | --- |
| `search_memories` | Searches your memories. By default it ranks facts, procedures, episodes and insights together. | `query`; `top_k` (1-50, default 5); `memory_types` (`fact`, `procedural`, `episodic`, `insight`); `thread_id` |
| `get_memories` | Lists your memories, newest first. | `page_size` (1-50, default 10); `cursor` for the next page; `memory_types` (`fact`, `procedural`, `episodic`, `insight`); `thread_id` |
| `get_memory` | Reads one memory by ID, from your personal memories or a shared Space you can read. | `memory_id`; `space` if the ID exists in more than one space you can read |

Use `search_memories` to find what is relevant and `get_memories` to browse. There is no separate episode search: pass `memory_types: ["episodic"]` to `search_memories` to narrow a search to episodes. There are no tools to list or search a shared Space's memories: the Memory House canvas (`/memory-house:mh-show`) shows them, and `get_memory` reads one by its ID.

## Save

| Tool | What it does | Main inputs |
| --- | --- | --- |
| `add_memory` | Stores 1-50 conversation turns in your personal memory (up to 256 KiB). Memories are extracted from the turns in the background, so saving is asynchronous. | `thread_id`; `items` (each with `role`, `content` and, for a turn that happened earlier than now, `occurred_at`); `idempotency_key` |
| `close_thread` | Tells Memory House a conversation is over, so it extracts the conversation's remaining turns, writes its last episode and, when conversation summaries are on, updates its summary. It runs in the background, so closing is asynchronous. | `thread_id`; `idempotency_key` |

Hooks capture your conversations automatically, so you do not need `add_memory` to remember something: say "remember this" in chat and the memory appears after background extraction. An item's `occurred_at` is when the turn was said, as an RFC 3339 timestamp with a time zone, for example `2026-09-18T20:35:00+05:30`. Give it for turns from the past, such as imported sessions, and leave it out for turns happening now.

The plugin's hooks also close a conversation when its session ends, so `close_thread` is for a conversation you save yourself with `add_memory`: call it after the last turn is saved, and the conversation's last episode is written right away instead of after a quiet period.

## Delete

Both delete tools are destructive. The agent should use them only when you explicitly ask, after confirming what will be deleted.

| Tool | What it does | Main inputs |
| --- | --- | --- |
| `delete_memory` | Deletes one of your memories and the records merged into it. Deleting a fact also deletes the insights that cite it. | `memory_id`; `idempotency_key` |
| `delete_all_memories` | Resets all of your own memories. It can't reset another user's. | `user_id` (your exact user object ID); `idempotency_key` |

## Summaries

Memory House generates conversation and user summaries by itself, and keeps your memories consolidated; there are no tools to start either. These read what is saved:

| Tool | What it does | Main inputs |
| --- | --- | --- |
| `get_thread_summary` | Reads the saved summaries for one of your conversations. | `thread_id` |
| `get_user_summary` | Reads your saved user summary (`exists: false` means you don't have one yet). | none |

## Check progress

Saves, deletes, resets and closes run in the background. Each returns a `request_id`, and one tool follows it. A failed job is reported as status data, not as a failed call.

| Tool | What it does | Main inputs |
| --- | --- | --- |
| `get_request_status` | Reads the status of a request that `add_memory`, `delete_memory`, `delete_all_memories` or `close_thread` returned. | `kind` (`write` for `add_memory`, `delete` for `delete_memory`, `reset` for `delete_all_memories`, `close` for `close_thread`); `request_id`; `memory_id` (the deleted memory: required for `delete`, refused for the other kinds); `thread_id` (the closed conversation: required for `close`, refused for the other kinds) |

When retrying a write, pass the same `idempotency_key`, especially after an unknown outcome, so it isn't applied twice. A close is retried the same way, except after a close that failed: the same key returns the failed result again, so close again with a new `idempotency_key`.

## Identity

| Tool | What it does | Main inputs |
| --- | --- | --- |
| `whoami` | Shows who you're signed in as. It describes your identity only and doesn't grant any access. | none |

## Shared memory: hierarchies and Spaces

Shared memory is organized as hierarchies of **Spaces**, for example an organization, its teams and their projects. Your **Private Space** stands for your personal memory. Memory House creates it the first time you use one of the shared-memory (Learning Spaces) tools below, so no tool creates one. You join a Space by accepting an invitation, and accepting a **contributor** invitation is also your consent to share: Memory House then shares suitable facts and episodes from your Private Space with that Space (see [Share your memories](#share-your-memories)). By default Memory House also approves and publishes them; a Space can require a reviewer to approve them instead.

These tools are always available. Seeing a tool grants nothing: the server checks your memberships and roles on every call, and most changes need a Space administrator or reviewer role.

IDs look like `hierarchy:<uuid>` for hierarchies, `node:<uuid>` for Spaces, `private:<uuid>` for your Private Space and `membership:<uuid>` for memberships. People and services are named as `user:<object-id>`, `agent:<app-id>` or `servicePrincipal:<object-id>`.

### Browse hierarchies and Spaces

| Tool | What it does | Main inputs |
| --- | --- | --- |
| `list_hierarchies` | Lists the hierarchies you can see. | none |
| `get_hierarchy` | Reads a hierarchy and the Spaces in it you can see, each with its path and promotion policy. | `hierarchy_id` |
| `get_space` | Reads a Space: its path, status, promotion policy and guidance. Its `etag` is the `if_match` for `update_space`, and its `policy_version` is the `if_match` for `update_space_policy`. | `space_id` |
| `get_learning_space_access` | Lists the Spaces where you hold permissions, and your role assignments with whether each is in effect. | none |

### Join Spaces and manage access

| Tool | What it does | Main inputs |
| --- | --- | --- |
| `list_my_memberships` | Lists your Space memberships, including invitations waiting for you (state `proposed`). A contributor invitation shows the `sharing_terms` that accepting it agrees to. Contributor memberships also show `sharing_status` (`pending`, `active`, `stopped`, `needs_consent` or `inactive`), and `current_sharing_terms` when the terms to agree to now differ. | optional `state`, `hierarchy_id`, `space_id`, `continuation_token` |
| `transition_membership` | Accepts or declines an invitation, or withdraws from a membership. A membership manager can also remove a member. Accepting a contributor invitation is your consent to share your private memories, so the agent must show you its terms and accept only after you explicitly agree (see [Share your memories](#share-your-memories)). | `membership_id`; `action` (`accept`, `decline`, `withdraw`, `remove`); `if_match`; `sharing_terms_digest` (required to accept a contributor invitation that states sharing terms) |
| `set_membership_sharing` | Stops or resumes sharing your private memories with a Space you contribute to, without leaving it. Resuming after the Space moved is consent to its current terms, so the agent must show them and resume only after you explicitly agree. | `membership_id` (your accepted contributor membership); `sharing` (`false` stops, `true` resumes); `if_match`; `sharing_terms_digest` (required to resume after the Space moved) |
| `propose_membership` | Invites someone into a Space as `shared_reader` or `contributor`. They become a member only after accepting. A contributor invitation to a leaf Space states sharing terms, and accepting them is the invitee's consent to share. | `space_id`, `identity_id`, `role`; optional `inheritance` (`local` by default, or `subtree` to include descendant Spaces) |
| `list_space_memberships` | Lists a Space's memberships, if you manage them. | `space_id`; optional `state`, `continuation_token` |
| `assign_space_role` | Assigns `space_administrator` or `promotion_reviewer` on a Space. Reader and contributor access comes only from accepted memberships. | `space_id`, `identity_id`, `role`; optional `inheritance` |
| `list_space_roles` | Lists a Space's role assignments, if you manage roles. Each `version` is the `if_match` for `revoke_space_role`. | `space_id`; optional `continuation_token` |
| `revoke_space_role` | Revokes a role assignment. | `assignment_id`, `if_match` |

### Create and change hierarchies

| Tool | What it does | Main inputs |
| --- | --- | --- |
| `register_hierarchy` | Creates a hierarchy of Spaces from one definition and makes you administrator of its root. Returns each new Space's ID by its key. | `definition`: a `name` and `spaces`, each with a unique `key`, a `name` and, except for the root, a `parent_key`; optional `idempotency_key` |
| `update_space` | Renames a Space, replaces its metadata, moves it (not the root) under another Space in the same hierarchy, or archives or restores it. Omitted fields stay unchanged. | `space_id`, `if_match` (the `etag` from `get_space`); optional `name`, `metadata`, `parent_id`, `status` (`archived`, `active`) |
| `update_space_policy` | Replaces a Space's whole promotion policy and guidance. Omitted fields take their defaults, so start from the `promotion_policy` and `guidance` that `get_space` returns. By default (`automatic_promotion` on, `require_human_approval` off) Memory House approves and publishes qualifying candidates itself. | `space_id`, `policy`, `if_match` (the `policy_version` from `get_space`); optional `guidance` (omitting it clears it) |

### Review the memories shared into a Space

Memory House shares memories by itself, so there is no tool to submit one. These tools show what was shared and let reviewers and administrators act on it.

| Tool | What it does | Main inputs |
| --- | --- | --- |
| `list_promotion_candidates` | Lists a destination Space's candidates that you submitted or that copy your memories, in any state, and, if you review there, those you could approve now. A private memory's candidate shows to reviewers only while it qualifies, its owner still shares and the memory is unchanged. Once published, it stays listed without the memory's text. | `space_id`; optional `after` |
| `get_promotion_candidate` | Reads a candidate and one of its revisions, the current one by default; its `current_revision` is the `candidate_revision` for a review. If a candidate wasn't shared, its `qualification` shows why (reason codes, or a score below the Space's minimum), and a retired one shows its `retired_reason`. | `candidate_id`; optional `candidate_revision` |
| `review_promotion_candidate` | Approves or rejects a candidate's current revision, as a reviewer of its Space. The decision can't be changed, and a rejection is final: the candidate is never published and that memory's text is never submitted to that Space again. | `candidate_id`, `candidate_revision`, `decision` (`approve`, `reject`) |
| `get_publication_status` | Reads the publication state of a promoted memory. Its `etag` is the `if_match` for `moderate_publication`. | `space_id`, `memory_id` |
| `moderate_publication` | Quarantines a published memory (reviewers and administrators), or retires or restores it (administrators). History is kept. | `space_id`, `memory_id`, `action` (`quarantine`, `retire`, `restore`), `reason`, `if_match` |

Publishing isn't an MCP tool: only Memory House's own worker publishes. By default (`automatic_promotion` on, `require_human_approval` off) it approves and publishes qualifying candidates itself. A Space can require a person to approve them instead (see `update_space_policy`).

### Share your memories

Your memories reach a shared Space through sharing, which you agree to by accepting a contributor invitation. Only a contributor invitation to a leaf Space states sharing terms; reader invitations and invitations to other Spaces share nothing.

- **Consent.** The agent must show you the terms text (`current_sharing_terms` if present, otherwise `sharing_terms`) and accept with `transition_membership` only after you explicitly agree, passing the terms' `digest` as `sharing_terms_digest`. Without it the call fails with 422 `sharing_terms_required`. If the terms changed in the meantime it fails with 409 `sharing_terms_changed`, and the agent shows you the new terms and asks again.
- **What is shared.** Memory House shares suitable facts and episodes from your Private Space with that Space, word for word. Memories that have already been through a consolidation pass ("dreaming") go out within about 5 to 10 minutes of accepting (its sweep runs every 5 minutes); newer memories go out right after their own pass. Procedures and insights aren't shared, and a Space can narrow what it takes to facts or to episodes. By default Memory House also approves and publishes the copies, which may later move up to the Spaces above. A Space can require a person to approve them instead.
- **Stopping and resuming.** `set_membership_sharing` with `sharing: false` stops all future sharing with that Space, candidates still waiting included, without leaving it. Copies already shared stay and may still move up. Stopping is a pause: resuming (`sharing: true`) also shares the memories you wrote while it was stopped.
- **When the Space moves.** `list_my_memberships` then shows `sharing_status` `needs_consent`, or `stopped` with `current_sharing_terms`. Resuming is consent to those terms: the agent shows you their text and resumes only after you explicitly agree, passing their `digest` as `sharing_terms_digest`.

### Common tasks

- **Join a Space you were invited to:** `list_my_memberships` with `state: "proposed"`, then `transition_membership` with `action: "accept"` and the membership's `version` as `if_match`. For a contributor invitation, the agent first shows you its sharing terms and accepts only after you agree, passing the terms' `digest` as `sharing_terms_digest`.
- **Share a learning with a team:** accept a contributor invitation to the team's Space, agreeing to its terms. Memory House then shares suitable facts and episodes from your Private Space: the ones that have already been through dreaming within about 5 to 10 minutes, newer ones right after their own pass. `set_membership_sharing` stops or resumes sharing. Where the Space requires a person to approve, its reviewers use `review_promotion_candidate`.
- **Set up a hierarchy:** `register_hierarchy`, then `propose_membership` for each person and `assign_space_role` for reviewers.

### Changes, retries and paging

- **`if_match`:** tools that change an existing record take the `etag` from your last read, or the `version` a list item carries (for `update_space_policy`, the `policy_version` from `get_space`). If the record changed since, the call fails with `precondition_failed`; read it again and decide again. It isn't retried for you.
- **`idempotency_key`:** `add_memory`, `delete_memory`, `delete_all_memories` and `close_thread` take one so that a retry isn't applied twice. `register_hierarchy` returns the key it used, and generates one if you don't pass it. Pass the same key to retry after an unknown outcome, but a new one after a close that failed.
- **Paging:** pass the returned continuation token as `continuation_token`. Candidate lists take it as `after`.
- **Times:** `occurred_at` on an `add_memory` turn is an ISO 8601 timestamp with a timezone.
- **Destructive tools:** `update_space`, `update_space_policy`, `transition_membership`, `set_membership_sharing`, `review_promotion_candidate`, `revoke_space_role` and `moderate_publication` change or remove existing records, and a rejection by `review_promotion_candidate` is final. The agent should run them only when you ask.
