# Memory House for GitHub Copilot: the complete guide

Memory House gives your coding agent a memory that lasts across sessions. It remembers your preferences, decisions and fixes, brings them back when they help, and can share what you learn with your team through shared hierarchies.

This single file is the whole guide. It matches plugin version **0.16.0**.

> **Availability.** This guide is for the **GitHub Copilot app** (the Copilot CLI works too). The **Claude Code** and **Codex** plugins are not active right now; we will release them soon.

1. [Install and sign in](#1-install-and-sign-in): add the plugin, sign in, check it works
2. [The MCP tools](#2-the-mcp-tools): every tool, what it does and its inputs
3. [Hierarchies and shared memory](#3-hierarchies-and-shared-memory): the defaults, then the full flow from creating a hierarchy to sharing and reviewing memories
4. [Import your Copilot history](#4-import-your-copilot-history): bring in past sessions and Copilot's saved memories
5. [Telemetry and feedback](#5-telemetry-and-feedback): exactly what we collect, how to opt out, and how to give feedback

Text like *"Do I have any Memory House invitations?"* is something you can say to the agent; the tool names next to it are what the agent calls for you.

## 1. Install and sign in

### What you need

- **Node.js 20 or newer.** The plugin's hooks and canvas run on it.
- **A web browser** for the Microsoft sign-in.
- **An unlocked OS credential store** that keeps your sign-in: the macOS Keychain, Windows PowerShell with DPAPI, or Linux `secret-tool` with an unlocked Secret Service. There is no plain-text fallback.
- **Your organization's permission** to use plugins, remote MCP servers and conversation capture.

### Install the plugin

The plugin is installed from its GitHub repository, `aayush3011/amt-copilot-plugin` (the `main` branch).

**In the GitHub Copilot app**

**Step 1. Open Customize.** Click **Customize** in the app sidebar. The **Browse** and **Installed** tabs are on this page. Select **Plugin** in the drop-down menu.

![The Customize page: Customize selected in the sidebar, the Browse and Installed tabs, and the Add button](assets/getting-started/app-1-customize.png)

**Step 2. Add the marketplace.** On the **Customize** page, select the marketplace settings control next to the marketplace dropdown to open **Manage marketplaces**. Enter the repository in **Source**, then choose **Add**:

```text
https://github.com/aayush3011/amt-copilot-plugin
```

![Manage marketplaces, with the repository URL in the Source box and the Add button](assets/getting-started/app-2-manage-marketplaces.png)

Only the **Source** box and the **Add** button matter here. The other marketplaces in the screenshot are not part of this install, and your list will differ. You can also use the Copilot CLI commands below instead and continue at step 3. The app picks up plugins installed with the CLI.

You would see **memory-house** marketplace, be added now. Listing all the skills, canvas, and MCP server as part of the plugin.

![The memory-house plugin details: enabled, version 0.16.0, and its skills](assets/getting-started/app-4-plugin-details.png)


**Step 3. Install the plugin.** Open **Browse**, search for `memory`, and click **Install** next to **memory-house**. Approve the MCP connection and the hooks when asked.

![Browse, searching for memory: the memory-house plugin and its Install button](assets/getting-started/app-3-browse-install.png)

**Step 4. Check that it is on.** Open **Installed** and check that the plugin is **Enabled**. If it is disabled, click **Enable**. And scroll to the MCP, Canvas and Skills sections to check that they are enabled too. The plugin is now installed and ready to sign in.


**Step 5. Start a new session.** Skills, MCP tools and the canvas load only when a session starts.

**Or with the Copilot CLI.** The app runs the Copilot CLI under the hood, so a plugin installed this way shows up in the app too:

```bash
copilot plugin marketplace add aayush3011/amt-copilot-plugin
copilot plugin install memory-house@memory-house-marketplace
copilot plugin list    # should list memory-house@memory-house-marketplace (v0.16.0)
```

Then start a new session. In an interactive Copilot CLI session, the same two steps are `/plugin marketplace add …` and `/plugin install …`. Install one copy only: don't also configure a second Memory House MCP server or duplicate hooks.

### Sign in

Sign-in has two parts. Do them one after the other, because both use the same local port (33418).

1. **Plugin sign-in (hooks and canvas).** In a chat, run `/memory-house:mh-login`.
   - The agent first shows a short telemetry notice (see [section 5](#5-telemetry-and-feedback)).
   - Microsoft's sign-in page then opens in your browser. Choose your account and finish MFA there, never in chat. The first time, Microsoft may show one more step to approve Memory House tool access with the same account. Allow up to seven minutes in total.
   - Your sign-in is kept in the OS credential store and renews silently. Every Copilot session of the same OS user on this machine shares it.
2. **MCP sign-in (tools).** The Copilot app signs in to the Memory House MCP server separately. Open **Customize → Installed**, find the Memory House MCP server and choose **Sign in**. In the CLI, use `/mcp`.

Remote and cloud sessions, other OS users and headless sessions run elsewhere and need their own sign-in.

### Check that it works

1. Run `/memory-house:mh-status`. The agent reports whether you are signed in, your tenant and when your access token expires. It checks the plugin's sign-in only: it does not test the MCP sign-in and does not prove that the hooks run.
2. Ask *"Who am I signed in as in Memory House?"* (the `whoami` tool) and *"Show my Memory House memories."* (`get_memories`). A new account has no memories yet.
3. Open the canvas with `/memory-house:mh-show`. It lists your personal memories and every hierarchy Space you can read, 50 at a time (choose **Show more** for the next 50), refreshes itself, and has the **Import memory** and **Feedback** buttons used in sections 4 and 5.

![The Memory House canvas on a new account, before any memories exist](assets/getting-started/01-canvas-empty.png)

A new account starts empty, as above. Memories appear after a few turns of conversation (they are extracted in the background) or after you import your history ([section 4](#4-import-your-copilot-history)). The canvas runs locally on `127.0.0.1` and uses the plugin's sign-in. You can filter by type, including **Insight** (a note that combines several of your facts; **All** doesn't list insights, so pick **Insight** to see them), and search the text of your memories: the search looks through all of them, case doesn't matter, and the matches come 50 at a time with **Show more** for the next page. It matches a memory's text only, not its ID, node or tags. You can't delete or share memories from it; ask the agent. If it says you are not signed in, run `/memory-house:mh-login` and choose **Refresh**.

![The canvas when you are not signed in](assets/getting-started/02-canvas-signed-out.png)

### What the plugin does for you

| What | How it works |
| --- | --- |
| **Remembers automatically** | Hooks send each of your prompts and the agent's final answer to Memory House, which extracts what is worth keeping in the background. Tool output and the agent's private reasoning are never sent, and common credentials are filtered out first. Text the host writes in your place, such as autopilot's completion-review and continuation prompts, is left out together with the reply to it. If Memory House is unreachable or your sign-in expired, turns wait in an encrypted local queue (up to 200 turns or 7 days) and are sent later. Signing out discards them. When a session ends, the plugin tells Memory House the conversation is over, once all its turns are delivered, so its episode is written right away. Memory House does that in the background; if it reports that it could not, the plugin asks again the next time you use the agent, up to three times in all. A session that ends without that, such as a crash, or one that lost a turn (for example when the queue was full), is closed after a quiet period. Copilot CLI builds from before November 2026 report a session end after every response; the plugin ignores those, so update the CLI to get this. |
| **Recalls automatically** | On the first prompt of a session that is at least 20 characters long, Memory House adds up to 10 relevant memories to the conversation, each with its type and date, within an 8 KiB budget. Nothing is added when nothing relevant is found. After that, the agent searches with the MCP tools when it needs more. |
| **Remembers on request** | Say *"Remember in Memory House that I prefer concise examples."* The hooks capture that message and extraction turns it into a memory, so it may not be searchable right away. |
| **Deletes only when asked** | The agent deletes memories only when you explicitly ask. |

> Capture sends conversation text to your Memory House deployment. Credential filtering is best effort, not complete data-loss protection, so use Memory House only where your data policy allows it. A successful `mh-status` proves you are signed in, not that your app runs the hooks.

### Commands

| Command | What it does |
| --- | --- |
| `/memory-house:mh-login` | Sign in |
| `/memory-house:mh-logout` | Sign out: stops the plugin's requests and deletes its stored sign-in on this device. It doesn't revoke your Microsoft tokens or the app's MCP sign-in |
| `/memory-house:mh-status` | Check your sign-in |
| `/memory-house:mh-memory` | Search or list your memories, or remember something |
| `/memory-house:mh-show` | Open the canvas |
| `/memory-house:mh-export` | Export your memories, personal and shared, to a JSON file (see [Export your memories](#export-your-memories)) |
| `/memory-house:mh-telemetry` | Explain, check or change telemetry (see [section 5](#5-telemetry-and-feedback)) |

The `use-memory` skill has no command: the agent loads it during real work and searches when earlier preferences, decisions, fixes or commands could help. Login, logout and export run only when you ask.

### Export your memories

`/memory-house:mh-export` writes your memories to one JSON file: your personal memories and the memories in every shared Space you can read. Run it when you want a copy of what Memory House holds, for example to keep a backup.

- **Where the file goes.** In the Copilot app the agent saves it in the session's files folder (`~/.copilot/session-state/<session-id>/files/`). Say a path if you want it somewhere else. In hosts without a session files folder, the agent asks you where to save it.
- **What is in it.** `{ "exported_at", "count", "memories": [...] }`, with each memory as Memory House returns it. Superseded memories are left out unless you ask for them.
- **What you see in chat.** Only the file's path and the number of memories. The memories themselves never pass through the model.
- **Safety.** It never overwrites an existing file. It uses the plugin's own sign-in, so if you aren't signed in, run `/memory-house:mh-login` first.

### Update, remove and troubleshoot

- **Update to the latest version:** `copilot plugin update memory-house@memory-house-marketplace`, then start a new session.
- **Remove the plugin:** `copilot plugin uninstall memory-house@memory-house-marketplace`. Run `/memory-house:mh-logout` first if you also want to delete the stored sign-in.
- **Tools or commands missing, or missing after an update:** start a new session. Check that the plugin and its `memory-house` MCP server are enabled and that your organization allows remote MCP servers. Then run `/memory-house:mh-login` and sign in to the MCP connection.
- **"Not signed in" or sign-in expired:** run `/memory-house:mh-login`. Hooks never prompt you. Conditional Access, revoked sessions or missing consent may need you or an administrator to act. If sign-in times out, check your connection and credential store, and finish one sign-in before starting the other.
- **Credential store unavailable:** unlock the Keychain or Secret Service. Linux needs `secret-tool` (often the `libsecret-tools` package) and Windows needs PowerShell with DPAPI. Never paste credential cache contents into chat.
- **401 or 403 from Memory House:** your account may lack access or consent. Contact your Memory House administrator.
- **Canvas missing in the app:** start a new session after installing or updating, and check that the `plugin:memory-house:memory-canvas` extension isn't disabled in the app's extension settings.

## 2. The MCP tools

The plugin connects your agent to the Memory House MCP server. Its tools cover your personal memories and shared memory. You rarely call them yourself. You ask in plain language and the agent picks the tool:

| You say | The agent uses |
| --- | --- |
| *"Search Memory House for my TypeScript preferences."* | `search_memories` |
| *"Show my 20 newest memories."* | `get_memories` |
| *"Remember in Memory House that I prefer concise examples."* | no tool call needed: the hooks already captured your message, and extraction creates the memory |
| *"Delete that memory."* (the agent confirms first) | `delete_memory` |
| *"Do I have any Memory House invitations?"* | `list_my_memberships` |
| *"Which hierarchies and Spaces can I see?"* | `list_hierarchies`, `get_hierarchy` |
| *"Show the SDK project Space and its sharing policy."* | `get_space` |

Your app may show the tools with a prefix, for example `memory-house-search_memories`. There are 31 tools: 11 for your personal memories and 20 for shared memory. The tools you see depend on what your Memory House deployment enables; if your app's tool list differs from this section, the app's list is authoritative. Your identity comes from your Microsoft sign-in: no tool takes a user, tenant or endpoint to act as.

### Your personal memories

#### Find and read memories

| Tool | What it does | Main inputs |
| --- | --- | --- |
| `search_memories` | Searches your memories. By default it ranks facts, procedures, episodes and insights together. | `query`; `top_k` (1-50, default 5); `memory_types` (`fact`, `procedural`, `episodic`, `insight`); `thread_id` |
| `get_memories` | Lists your memories, newest first. | `page_size` (1-50, default 10); `cursor` for the next page; `memory_types` (`fact`, `procedural`, `episodic`, `insight`); `thread_id` |
| `get_memory` | Reads one memory by ID, from your personal memories or a shared Space you can read. | `memory_id`; `space` if the ID exists in more than one space you can read |

Use `search_memories` to find what is relevant and `get_memories` to browse. There is no separate episode search: pass `memory_types: ["episodic"]` to `search_memories` to narrow a search to episodes. There are no tools to list or search a shared Space's memories: the canvas shows them, and `get_memory` reads one by its ID.

#### Save

| Tool | What it does | Main inputs |
| --- | --- | --- |
| `add_memory` | Stores 1-50 conversation turns in your personal memory (up to 256 KiB). Memories are extracted from the turns in the background, so saving is asynchronous. | `thread_id`; `items` (each with `role`, `content` and, for a turn that happened earlier than now, `occurred_at`); `idempotency_key` |
| `close_thread` | Tells Memory House a conversation is over, so it extracts the conversation's remaining turns, writes its last episode and, when conversation summaries are on, updates its summary. It runs in the background, so closing is asynchronous. | `thread_id`; `idempotency_key` |

Hooks capture your conversations automatically, so you do not need `add_memory` to remember something: say "remember this" in chat and the memory appears after background extraction. An item's `occurred_at` is when the turn was said, as an RFC 3339 timestamp with a time zone, for example `2026-09-18T20:35:00+05:30`. Give it for turns from the past, such as imported sessions, and leave it out for turns happening now.

The plugin's hooks also close a conversation when its session ends, so `close_thread` is for a conversation you save yourself with `add_memory`: call it after the last turn is saved, and the conversation's last episode is written right away instead of after a quiet period.

#### Delete

Both delete tools are destructive. The agent should use them only when you explicitly ask, after confirming what will be deleted.

| Tool | What it does | Main inputs |
| --- | --- | --- |
| `delete_memory` | Deletes one of your memories and the records merged into it. Deleting a fact also deletes the insights that cite it. | `memory_id`; `idempotency_key` |
| `delete_all_memories` | Resets all of your own memories. It can't reset another user's. | `user_id` (your exact user object ID); `idempotency_key` |

#### Summaries

Memory House generates conversation and user summaries by itself, and keeps your memories consolidated; there are no tools to start either. These read what is saved:

| Tool | What it does | Main inputs |
| --- | --- | --- |
| `get_thread_summary` | Reads the saved summaries for one of your conversations. | `thread_id` |
| `get_user_summary` | Reads your saved user summary (`exists: false` means you don't have one yet). | none |

#### Check progress

Saves, deletes, resets and closes run in the background. Each returns a `request_id`, and one tool follows it. A failed job is reported as status data, not as a failed call.

| Tool | What it does | Main inputs |
| --- | --- | --- |
| `get_request_status` | Reads the status of a request that `add_memory`, `delete_memory`, `delete_all_memories` or `close_thread` returned. | `kind` (`write` for `add_memory`, `delete` for `delete_memory`, `reset` for `delete_all_memories`, `close` for `close_thread`); `request_id`; `memory_id` (the deleted memory: required for `delete`, refused for the other kinds); `thread_id` (the closed conversation: required for `close`, refused for the other kinds) |

When retrying a write, pass the same `idempotency_key`, especially after an unknown outcome, so it isn't applied twice. A close is retried the same way, except after a close that failed: the same key returns the failed result again, so close again with a new `idempotency_key`.

#### Identity

| Tool | What it does | Main inputs |
| --- | --- | --- |
| `whoami` | Shows who you're signed in as. It describes your identity only and doesn't grant any access. | none |

### Shared memory tools

Shared memory is organized as hierarchies of **Spaces**, for example an organization, its teams and their projects. Your **Private Space** stands for your personal memory. Memory House creates it the first time you use one of these tools, so no tool creates one. You join a Space by accepting an invitation, and accepting a **contributor** invitation is also your consent to share: Memory House then shares suitable facts and episodes from your Private Space with that Space. [Section 3](#3-hierarchies-and-shared-memory) walks through the whole flow.

These tools are always available. Seeing a tool grants nothing: the server checks your memberships and roles on every call, and most changes need a Space administrator or reviewer role.

IDs look like `hierarchy:<uuid>` for hierarchies, `node:<uuid>` for Spaces, `private:<uuid>` for your Private Space and `membership:<uuid>` for memberships. People and services are named as `user:<object-id>`, `agent:<app-id>` or `servicePrincipal:<object-id>`.

#### Browse hierarchies and Spaces

| Tool | What it does | Main inputs |
| --- | --- | --- |
| `list_hierarchies` | Lists the hierarchies you can see. | none |
| `get_hierarchy` | Reads a hierarchy and the Spaces in it you can see, each with its path and promotion policy. | `hierarchy_id` |
| `get_space` | Reads a Space: its path, status, promotion policy and guidance. Its `etag` is the `if_match` for `update_space`, and its `policy_version` is the `if_match` for `update_space_policy`. | `space_id` |
| `get_learning_space_access` | Lists the Spaces where you hold permissions, and your role assignments with whether each is in effect. | none |

#### Join Spaces and manage access

| Tool | What it does | Main inputs |
| --- | --- | --- |
| `list_my_memberships` | Lists your Space memberships, including invitations waiting for you (state `proposed`). A contributor invitation shows the `sharing_terms` that accepting it agrees to. Contributor memberships also show `sharing_status` (`pending`, `active`, `stopped`, `needs_consent` or `inactive`), and `current_sharing_terms` when the terms to agree to now differ. | optional `state`, `hierarchy_id`, `space_id`, `continuation_token` |
| `transition_membership` | Accepts or declines an invitation, or withdraws from a membership. A membership manager can also remove a member. Accepting a contributor invitation is your consent to share your private memories, so the agent must show you its terms and accept only after you explicitly agree (see [step 5 in section 3](#step-5-read-the-terms-then-accept-or-decline)). | `membership_id`; `action` (`accept`, `decline`, `withdraw`, `remove`); `if_match`; `sharing_terms_digest` (required to accept a contributor invitation that states sharing terms) |
| `set_membership_sharing` | Stops or resumes sharing your private memories with a Space you contribute to, without leaving it. Resuming after the Space moved is consent to its current terms, so the agent must show them and resume only after you explicitly agree. | `membership_id` (your accepted contributor membership); `sharing` (`false` stops, `true` resumes); `if_match`; `sharing_terms_digest` (required to resume after the Space moved) |
| `propose_membership` | Invites someone into a Space as `shared_reader` or `contributor`. They become a member only after accepting. A contributor invitation to a leaf Space states sharing terms, and accepting them is the invitee's consent to share. | `space_id`, `identity_id`, `role`; optional `inheritance` (`local` by default, or `subtree` to include descendant Spaces) |
| `list_space_memberships` | Lists a Space's memberships, if you manage them. | `space_id`; optional `state`, `continuation_token` |
| `assign_space_role` | Assigns `space_administrator` or `promotion_reviewer` on a Space. Reader and contributor access comes only from accepted memberships. | `space_id`, `identity_id`, `role`; optional `inheritance` |
| `list_space_roles` | Lists a Space's role assignments, if you manage roles. Each `version` is the `if_match` for `revoke_space_role`. | `space_id`; optional `continuation_token` |
| `revoke_space_role` | Revokes a role assignment. | `assignment_id`, `if_match` |

#### Create and change hierarchies

| Tool | What it does | Main inputs |
| --- | --- | --- |
| `register_hierarchy` | Creates a hierarchy of Spaces from one definition and makes you administrator of its root. Returns each new Space's ID by its key. | `definition`: a `name` and `spaces`, each with a unique `key`, a `name` and, except for the root, a `parent_key`; optional `idempotency_key` |
| `update_space` | Renames a Space, replaces its metadata, moves it (not the root) under another Space in the same hierarchy, or archives or restores it. Omitted fields stay unchanged. | `space_id`, `if_match` (the `etag` from `get_space`); optional `name`, `metadata`, `parent_id`, `status` (`archived`, `active`) |
| `update_space_policy` | Replaces a Space's whole promotion policy and guidance. Omitted fields take their defaults, so start from the `promotion_policy` and `guidance` that `get_space` returns. By default (`automatic_promotion` on, `require_human_approval` off) Memory House approves and publishes qualifying candidates itself. | `space_id`, `policy`, `if_match` (the `policy_version` from `get_space`); optional `guidance` (omitting it clears it) |

#### Review the memories shared into a Space

Memory House shares memories by itself, so there is no tool to submit one. These tools show what was shared and let reviewers and administrators act on it.

| Tool | What it does | Main inputs |
| --- | --- | --- |
| `list_promotion_candidates` | Lists a destination Space's candidates that you submitted or that copy your memories, in any state, and, if you review there, those you could approve now. A private memory's candidate shows to reviewers only while it qualifies, its owner still shares and the memory is unchanged. Once published, it stays listed without the memory's text. | `space_id`; optional `after` |
| `get_promotion_candidate` | Reads a candidate and one of its revisions, the current one by default; its `current_revision` is the `candidate_revision` for a review. If a candidate wasn't shared, its `qualification` shows why (reason codes, or a score below the Space's minimum), and a retired one shows its `retired_reason`. | `candidate_id`; optional `candidate_revision` |
| `review_promotion_candidate` | Approves or rejects a candidate's current revision, as a reviewer of its Space. The decision can't be changed, and a rejection is final: the candidate is never published and that memory's text is never submitted to that Space again. | `candidate_id`, `candidate_revision`, `decision` (`approve`, `reject`) |
| `get_publication_status` | Reads the publication state of a promoted memory. Its `etag` is the `if_match` for `moderate_publication`. | `space_id`, `memory_id` |
| `moderate_publication` | Quarantines a published memory (reviewers and administrators), or retires or restores it (administrators). History is kept. | `space_id`, `memory_id`, `action` (`quarantine`, `retire`, `restore`), `reason`, `if_match` |

Publishing isn't an MCP tool: only Memory House's own worker publishes. By default (`automatic_promotion` on, `require_human_approval` off) it approves and publishes qualifying candidates itself. A Space can require a person to approve them instead (see `update_space_policy`).

### Changes, retries and paging

- **`if_match`:** tools that change an existing record take the `etag` from your last read, or the `version` a list item carries (for `update_space_policy`, the `policy_version` from `get_space`). If the record changed since, the call fails with `precondition_failed`; read it again and decide again. It isn't retried for you.
- **`idempotency_key`:** `add_memory`, `delete_memory`, `delete_all_memories` and `close_thread` take one so that a retry isn't applied twice. `register_hierarchy` returns the key it used, and generates one if you don't pass it. Pass the same key to retry after an unknown outcome, but a new one after a close that failed.
- **Paging:** pass the returned continuation token as `continuation_token`. Candidate lists take it as `after`.
- **Times:** `occurred_at` on an `add_memory` turn is an ISO 8601 timestamp with a timezone.
- **Destructive tools:** `update_space`, `update_space_policy`, `transition_membership`, `set_membership_sharing`, `review_promotion_candidate`, `revoke_space_role` and `moderate_publication` change or remove existing records, and a rejection by `review_promotion_candidate` is final. The agent should run them only when you ask.

## 3. Hierarchies and shared memory

Shared memory lets a team benefit from what its members learn. This section explains the model, the defaults on this deployment, and the whole flow from creating a hierarchy to sharing, reading and reviewing memories. Each step names the MCP tools involved (all described in [section 2](#2-the-mcp-tools)). You ask in plain language and the agent calls them.

### The idea

A **hierarchy** is a tree of **Spaces**, for example organization → team → project. Your own memories live in your **Private Space**. When you join a project Space as a **contributor**, Memory House shares suitable memories from your Private Space into it, and, within each Space's rules, they can move up to the team and organization Spaces above. Everyone who can read a Space can then find those memories.

```text
Contoso                  root: whoever creates the hierarchy administers it
└── Platform team
    └── SDK project      leaf: contributors share their memories here
```

| Word | Meaning |
| --- | --- |
| Hierarchy | A tree of Spaces with exactly one root. Its ID looks like `hierarchy:<uuid>` |
| Space | A place that holds shared memories. Its ID looks like `node:<uuid>` |
| Private Space | Stands for your personal memory as a source for sharing. Its ID looks like `private:<uuid>`. Memory House creates it for you the first time you use a shared-memory tool, so you never create it |
| Membership | Your place in a Space. An invitation is a membership in state `proposed` until you accept it |
| Sharing terms | The text a contributor invitation states. Accepting it is your consent to share |
| Candidate | A copy of one of your memories on its way into a Space, until it is published |
| Dreaming | Memory House's background pass that consolidates your memories. A memory is shared right after its pass, or within minutes of you accepting or resuming sharing if it has already been through one |

| Role | What it lets you do | How you get it |
| --- | --- | --- |
| `space_administrator` | Manage a Space and the Spaces below it: rename, move or archive them, set their policy, invite people, assign roles, approve candidates and moderate published memories | You get it on the root when you create a hierarchy. An administrator can assign it |
| `promotion_reviewer` | Approve or reject candidates, and quarantine published memories | An administrator assigns it |
| `contributor` | Read the Space and share your own memories into it | Accept a contributor invitation, which is your consent to share |
| `shared_reader` | Read the Space | Accept a shared-reader invitation |

### Defaults on this deployment

Nothing special is configured, so every Space uses Memory House's standard defaults. A Space administrator can change a Space's policy (step 2).

| Setting | What it does | Default here |
| --- | --- | --- |
| Who can create a hierarchy | Who may call `register_hierarchy` | Any signed-in user. The creator administers the root and, through it, every Space below |
| `automatic_promotion` | Memory House may approve and publish qualifying candidates itself | **On** |
| `require_human_approval` | A reviewer must approve every candidate | **Off** |
| `allow_self_approval` | A reviewer may approve a candidate made from their own memory | On |
| `minimum_score` | The quality score a candidate must reach. Approval never overrides it | **75** |
| `allowed_memory_types` | The memory types the Space takes | `fact` and `episodic` |
| Procedures and insights | Never shared | n/a |
| Where private memories enter | Leaf Spaces only (a Space with no child Spaces) | n/a |
| Invitation scope (`inheritance`) | `local` covers only the named Space, `subtree` includes the Spaces below it | `local` |
| Limits | One root per hierarchy, up to 32 levels and 10,000 Spaces | n/a |

In short: **once you accept a contributor invitation, suitable facts and episodes are shared and published automatically**, with no reviewer involved, unless the Space's administrator switched on human approval.

### The flow at a glance

| Step | Who | What happens | Tools |
| --- | --- | --- | --- |
| 1 | Admin | Create the hierarchy | `register_hierarchy`, `get_hierarchy` |
| 2 | Admin | Optional: set policy and reviewers | `get_space`, `update_space_policy`, `assign_space_role` |
| 3 | Admin | Invite people | `whoami`, `propose_membership` |
| 4 | Invitee | See the invitation and its terms | `list_my_memberships` |
| 5 | Invitee | Accept or decline | `transition_membership` |
| 6 | Memory House | Shares, approves and publishes in the background | none |
| 7 | Members | Read shared memory | `list_hierarchies`, `get_hierarchy`, `get_space`, `get_memory`, and the canvas |
| 8 | Reviewers | Approve or reject, where a person must approve | `list_promotion_candidates`, `review_promotion_candidate` |
| 9 | Contributors | Stop, resume or leave | `set_membership_sharing`, `transition_membership` |
| 10 | Admins | Manage Spaces and moderate published memories | `update_space`, `update_space_policy`, `moderate_publication` and more |

### Part A. Admin: create a hierarchy and invite people

#### Step 1. Create the hierarchy

> *"Create a Memory House hierarchy called Contoso with a root Space Contoso, a child Space Platform team under it, and SDK project under that."*

The agent calls `register_hierarchy` with a definition like this. Exactly one Space, the root, has no `parent_key`, and the keys are only labels used inside the definition:

```json
{
  "name": "Contoso",
  "spaces": [
    { "key": "org", "name": "Contoso" },
    { "key": "platform", "name": "Platform team", "parent_key": "org" },
    { "key": "sdk", "name": "SDK project", "parent_key": "platform" }
  ]
}
```

You become administrator of the root and of every Space below it. The result lists each new Space's ID by its key (`key_to_space_id`). A Space in the definition can also carry its own `policy`, `guidance` and `metadata`, shaped as in step 2.

Check the result with *"Show the Contoso hierarchy."* (`get_hierarchy`, `get_space`).

#### Step 2. Set a policy and reviewers (optional)

Skip this step to keep the defaults. To require a person to approve what is shared into a Space:

> *"Show the sharing policy of SDK project."*
>
> *"Make SDK project require human approval, and make user:\<id\> a reviewer."*

The agent reads the current policy with `get_space` (it returns the policy, the guidance and a `policy_version`), replaces it with `update_space_policy` (it replaces the **whole** policy, so omitted fields fall back to their defaults, and it passes that `policy_version` as `if_match`) and gives the reviewer the `promotion_reviewer` role with `assign_space_role`. A policy looks like this:

```json
{
  "automatic_promotion": false,
  "require_human_approval": true,
  "allow_self_approval": false,
  "minimum_score": 75,
  "allowed_memory_types": ["fact", "episodic"]
}
```

A Space can also carry optional **guidance** that describes what it is for: a `description`, `example_topics`, `usually_unsuitable_topics` and `considerations`. Omitted guidance is cleared.

#### Step 3. Invite people

Everyone you invite needs to give you their ID. Each person asks *"Who am I signed in as?"* (`whoami`) and sends you the `user:<object-id>` it shows.

> *"Invite user:\<id\> to SDK project as a contributor."*

The agent calls `propose_membership` with the Space, the person's ID, a role and, optionally, an `inheritance` scope:

| Role | Gives | Notes |
| --- | --- | --- |
| `contributor` | Read access, and the person can share their memories into the Space | To a **leaf** Space, the invitation states **sharing terms** |
| `shared_reader` | Read access | States no terms and shares nothing |

`inheritance` is `local` (the default, only this Space) or `subtree` (this Space and the Spaces below it). A contributor invitation to a Space that has child Spaces states no terms and shares nothing.

An invitee becomes a member only after accepting. See pending invitations with *"Who has pending invitations for SDK project?"* (`list_space_memberships`, state `proposed`).

### Part B. Invitee: accept or decline

#### Step 4. See your invitations

> *"Do I have any Memory House invitations?"*

The agent calls `list_my_memberships` (state `proposed`). Each invitation shows the Space, the role and the scope. A contributor invitation also shows its `sharing_terms`: the text you would agree to, and a `digest` that identifies that exact text.

#### Step 5. Read the terms, then accept or decline

> *"Accept the invitation to SDK project."*   or   *"Decline it."*

For a contributor invitation the agent must:

1. **Show you the full terms text** (`current_sharing_terms` if present, otherwise `sharing_terms`).
2. **Wait for your explicit yes.**
3. Call `transition_membership` with `action: accept`, the membership's `version` as `if_match`, and the terms' `digest` as `sharing_terms_digest`.

**What you agree to.** While you are a contributor and sharing is on, Memory House may copy your suitable memories into that Space word for word, including memories you already have and ones you write later, and published copies may move up to the Spaces above it. Only facts and episodes are shared. Procedures and insights never are. You can stop at any time (step 9); copies already shared stay.

| You answer | Result |
| --- | --- |
| Accept a contributor invitation | You are a contributor and sharing starts (`sharing_status` `active`). Memory House creates your Private Space for you if you don't have one yet |
| Accept a shared-reader invitation | You can read the Space. Nothing is shared |
| Decline (`transition_membership` with `decline`) | Nothing is shared and you get no access |

If the call fails, the agent can fix it:

- **422 `sharing_terms_required`:** the digest was missing. The agent passes it.
- **409 `sharing_terms_changed`:** the terms changed after you read them. The agent shows you the new terms and asks again.

### Part C. After you join

#### Step 6. What Memory House does next

You do nothing. In the background:

1. **Memories that have already been through dreaming go first.** When you accept, resume sharing or agree to a moved Space's new terms, Memory House's background sweep, which runs every 5 minutes, picks them up and starts sharing them within about 5 to 10 minutes.
2. **Newer memories go out after their own dreaming pass.** Memory House extracts memories from your turns as usual. After about 10 quiet minutes, or 20 new facts, it consolidates them ("dreaming") and shares them right after.
3. **Each memory is checked first.** Facts and episodes are shared word for word. Credentials, payment card numbers and US Social Security numbers are refused. A screening model then refuses a memory that may hold anyone's personal data or could steer the assistants that read it.
4. Candidates that reach the Space's minimum score are **approved and published by Memory House itself** (the default). If the Space requires a person, they wait for a reviewer (step 8).
5. Published memories can move up to the parent Space by the same rules.

Expect roughly **10 to 20 minutes** from writing a memory to seeing it in the Space. Memory House shares copies and your own memories stay yours. A candidate holds no copy of the text, so if you delete a memory before it is published, it is no longer shared. There is no tool to share one memory on demand: sharing is automatic, within the terms you agreed to.

To see what was shared into a Space, ask *"What of mine has been shared with SDK project?"* (`list_promotion_candidates`). Candidates that copy your memories stay listed once published, without the memory's text.

#### Step 7. Read shared memory

| You ask | Tools |
| --- | --- |
| *"Which hierarchies and Spaces can I see? What access do I have?"* | `list_hierarchies`, `get_hierarchy`, `get_space`, `get_learning_space_access` |
| *"Show that shared memory in full."* (you give its ID) | `get_memory`, with the memory's `space` if the ID is in more than one Space |

There is no tool to list or search a Space's memories. The canvas lists every Space you can read under **Shared hierarchy**, with its memories. Until you join a Space it says you are not a member of any Learning Space yet.

#### Step 8. Review candidates

Needed only where a Space requires a person to approve, and for administrators who want to look. Reviewers and administrators:

> *"What is waiting for review in SDK project?"*
>
> *"Show that candidate."*   then   *"Approve it."*   or   *"Reject it."*

The agent uses `list_promotion_candidates`, `get_promotion_candidate` and `review_promotion_candidate` (`approve` or `reject`).

- A decision can't be changed. **A rejection is final:** that memory's text is never submitted to that Space again.
- Approval never overrides qualification: a candidate below the minimum score can't be approved.
- A reviewer sees a private memory's candidate only while it could be approved now: it qualifies, its owner still shares and the memory hasn't changed.

#### Step 9. Stop, resume or leave

| You want to | Say | Tools |
| --- | --- | --- |
| Pause sharing with a Space without leaving it | *"Stop sharing my memories with SDK project."* | `set_membership_sharing` with `sharing: false`. Nothing more is shared there, candidates still waiting included. Copies already shared stay and may still move up |
| Resume | *"Resume sharing with SDK project."* | `set_membership_sharing` with `sharing: true`. Also shares what you wrote while it was stopped. If the Space has moved, the agent first shows you its current terms and passes their `digest` as `sharing_terms_digest` |
| Leave a Space | *"Leave SDK project."* | `transition_membership` with `withdraw`. Ends sharing. Copies already shared stay. If you rejoin, what was already shared isn't shared again |

#### Step 10. Administer Spaces and moderate

For administrators (some actions also for reviewers):

| You want to | Tools |
| --- | --- |
| Rename a Space, change its metadata, move it, archive or restore it | `update_space` |
| Read or change a Space's policy and guidance | `get_space`, `update_space_policy` |
| See a Space's members and invitations | `list_space_memberships` |
| Remove a member | `transition_membership` with `remove` |
| Give or take away the administrator or reviewer role | `assign_space_role`, `list_space_roles`, `revoke_space_role` |
| Quarantine a published memory (reviewers and administrators), or retire or restore it (administrators). History is kept | `moderate_publication` |
| See the state of a published memory | `get_publication_status` |

Moving a Space, or one of its ancestors, pauses its contributors' sharing until each of them agrees to the new terms (`needs_consent`). A Space that gains a child Space, or is paused or archived, takes no more private memories (`inactive`).

### Sharing status

`list_my_memberships` shows a `sharing_status` for each contributor membership:

| Status | Meaning |
| --- | --- |
| `pending` | You are invited, and accepting shares |
| `active` | Your memories are shared with the Space |
| `stopped` | You stopped sharing. If the Space moved meanwhile, `current_sharing_terms` shows what resuming agrees to |
| `needs_consent` | The Space moved, so sharing waits until you agree to its current terms |
| `inactive` | Nothing is shared there now: the Space isn't a leaf, your role ended, or the Space is paused or archived |

### When sharing doesn't work

| What you see | Likely reason | What to do |
| --- | --- | --- |
| Nothing is shared yet, and you accepted a few minutes ago | It is too early: memories that have already been through dreaming go out with the next 5-minute sweep, and newer ones right after their own dreaming pass | Allow about 20 minutes |
| Nothing is shared, and `sharing_status` isn't `active` | You stopped sharing, the Space moved, or it can't take memories now | Check `list_my_memberships`: `stopped` means resume, `needs_consent` means agree to the new terms, `inactive` means the Space isn't a leaf, is paused or archived, or your role ended |
| Some memories are shared and others aren't | Only facts and episodes that reach the minimum score and pass the safety screen are shared | Nothing to fix. Procedures and insights are never shared |
| Candidates exist, but nothing is published | The Space requires a person to approve | A reviewer approves them (step 8) |
| A memory you expected is missing from the Space | The Space takes only one memory type, or its candidate was retired because the memory changed, was deleted or was replaced | Check `list_promotion_candidates` |
| `precondition_failed` | The record changed since the agent read it | The agent reads it again and decides again |
| A permission error | You don't hold the role the action needs | Ask a Space administrator |

You can see your own candidates, in any state, with `list_promotion_candidates` and read one in full with `get_promotion_candidate`. A candidate that wasn't shared says why. Each code below is in the candidate's `qualification.verification.reason_codes` (verification) or in its `qualification.reason_codes` (qualification).

| Code | Meaning | Found in |
| --- | --- | --- |
| `candidate_sensitive` | The memory holds a credential | verification |
| `personal_data` | The memory holds personal data, such as a US Social Security number or a payment card number, or the screening model couldn't rule it out | verification |
| `injection_risk` | The memory could steer the assistants that read it | verification |
| `assessment_refused` | The screening model declined to assess the memory | verification |
| `assessment_invalid` | The screening model gave an unusable answer twice | verification |
| `memory_type` | The Space doesn't take this type of memory | qualification |
| `source_inactive` | The memory was replaced or deprecated | qualification |
| `too_short` | The memory has fewer words than the Space requires | qualification |

A score below the Space's minimum has no code: `qualified` is false and `qualification.score` shows the score.

## 4. Import your Copilot history

Bring in what you already have: your past GitHub Copilot sessions, and the facts Copilot saved with its own memory tool. The same flow works for Claude Code history.

### Import steps

**Step 1. Open the canvas.** Run `/memory-house:mh-show`.

**Step 2. Choose Import memory, then GitHub Copilot** (or **Claude Code**).

![Choosing which agent to import from](assets/getting-started/03-import-choose-agent.png)

**Step 3. Choose what to import.**

- **Copilot memories:** the facts Copilot saved with its memory tool on this device. One click imports them.
- **Recent sessions:** your own recent sessions on this device are listed, newest first. Tick the ones you want and choose **Import**. Their conversation turns are sent.

![Copilot memories or recent sessions](assets/getting-started/04-import-choose-kind.png)

**Step 4. Check the result.** You get a confirmation. Memory House extracts memories in the background, usually within a minute or two. Choose **Refresh** in the canvas to see them.

![The confirmation after an import](assets/getting-started/05-import-result.png)

### What happens to your data

- **It goes to your personal memories**, not to a shared Space. Imported memories are ordinary personal memories, so if you contribute to a Space, suitable ones can be shared with it like any other (section 3).
- **Sessions become conversation turns**, one thread per session, and saved memories become turns on one thread per source. Both go through the same extraction as live capture, so you get extracted facts, episodes and summaries rather than raw copies.
- **Text is filtered for credentials first**, and the runtime context Copilot adds is removed. Prompts the host wrote in your place (autopilot's completion-review and continuation prompts, and an old plugin cleanup prompt) are left out, together with the reply to each.
- **Each turn keeps the time it was said, and a stored session is closed.** The plugin sends the time of the session event each turn came from, so Memory House dates what it extracts as the conversation happened. A past session sends no later turn to end it, so once every turn of a session is stored, the plugin tells Memory House the session is over, and Memory House extracts its last turns and writes its final episode right away. A session with a turn that wasn't stored is not closed. A turn whose event has no usable time is sent without one. Saved memories carry no times and are not closed.
- **Your local history is only read**, never changed. Copilot sessions are read from `~/.copilot/session-state` and Claude Code sessions from `~/.claude/projects` (or from the folders named by `COPILOT_HOME` and `CLAUDE_CONFIG_DIR`).
- **Importing the same thing again doesn't create duplicates**, and an unchanged session isn't closed a second time, unless Memory House reports that closing it failed: importing it again then closes it again, up to three times in all. The exception to the duplicates is a session you imported with an earlier plugin version: its turns didn't carry times then, so importing it again sends it as new.
- **Limits:** the picker lists your newest 100 sessions and one import takes up to 200. Turns are sent in batches of up to 50 turns or 240 KB.

## 5. Telemetry and feedback

### Telemetry in short

Memory House is in internal dogfooding, so detailed retrieval telemetry is **on by default** and you can **opt out at any time**. It is **metadata only**: your prompts, the agent's answers, search text and memory text are never part of it. Records are kept for **60 days**.

This is the notice the agent shows you when you sign in (version 2026-11-06.3):

> Memory House collects retrieval telemetry by default while we dogfood it internally.
>
> **What's collected:** for each memory search, its time and settings; how many results came back, with their types and positions; which results were added to your conversation and why others were left out; and whether the request succeeded. If you rate a recall in the review canvas, your ratings and the reasons you pick are collected too. These records are linked by random IDs. If the review canvas invites you to rate a recall, whether that invitation was shown, opened or dismissed is collected as well.
>
> **What isn't collected:** your prompts, answers, search text or memory text. Reviewing a recall shows your memories as they are now; no copy of what was recalled is kept.
>
> **How long it's kept:** 60 days from collection, in your account's Cosmos DB and in Memory House telemetry (Kusto). A rating is kept for 60 days from when you first submit it; changing or withdrawing it doesn't extend that. Only your latest ratings count, but earlier versions already sent to telemetry (at most 20 per recall) remain until then. Resetting your memories deletes all of it sooner.
>
> **Who can see it:** designated Memory House maintainers, as metadata only. They don't get your memory text through it.
>
> **Opting out:** you can opt out at any time. Opting out stops new collection immediately; what was already collected is kept until its retention ends. Your memories and the existing count-only usage telemetry are unaffected.

### What we collect

A **recall** is one set of search results. Memory House gives each recall a random ID and uses it to link the records below, so a rating can be tied to the exact recall it is about.

| Record | Created when | What it holds |
| --- | --- | --- |
| **Recall** | Memory House runs a search for the plugin's automatic recall, or for an agent's MCP search | The time; the status or an error code; the client's name, version and trigger; the search settings; and for each result its original **rank**, **slot** (`ranked`, `preference`, `procedure`, `insight`, `episode` or `backfill`), **memory type**, **rerank score**, **age bucket** (under 1 day, 7 days, 30 days, 90 days, or 90 days and older) and whether it has a **conflict** |
| **Delivery** | Automatic recall only | For each result, whether it was given to the conversation in full, partly or not at all, and why it was left out (`budget`, `duplicate_in_session`, `no_content`, `invalid_item`, `top_k` or `filtered_type`); the 8 KiB byte budget and the bytes supplied |
| **Request outcome** | Automatic recall only | How the recall ended (`ok`, `empty`, `timeout`, `http_error`, `network_error` or `invalid_response`), the number of attempts, the elapsed time and the HTTP status |
| **Feedback** | Only when you choose **Submit feedback** in the canvas | Your answers and reasons (below), the revision number and timestamps |
| **Invitation** | The canvas shows, opens or dismisses a feedback invitation | The action (`shown`, `opened` or `dismissed`) and the invitation-policy version |
| **Usage statistics** | Every search, extraction and deduplication | Count-only data: the *shape* of a query (length, lines, terms, share of symbols, whether it has a code block), search settings, result counts, positions, types and scores, candidate counts and timings; for extraction, turn and token counts, which app sent the turns, batch progress, facts extracted and duplicates found |

The client trigger is `auto_recall_first_prompt` for the plugin's automatic recall, `agent_tool` for a search by the agent through the MCP server, and `user_command` for ratings and invitations in the canvas.

Every record also carries a timestamp, the environment, your Memory House customer ID, and the random IDs that link the records of one recall. The server also keeps each result's memory ID, scope and a revision fingerprint so it can tell whether a memory changed since the recall; those references are not exported to the telemetry tables.

### What we don't collect

Your prompts, the agent's answers, memory text, search text, raw error bodies, screenshots and free-text feedback. There is no free-text box in the feedback form.

### Retention, opt out and your status

- **Kept for 60 days.** A rating's clock starts when you first submit it. Changing or withdrawing it doesn't extend it. Resetting your memories deletes your telemetry sooner.
- **Opt out** in either of two ways: in the canvas, open **Feedback** and choose **Opt out of new collection**, or run `/memory-house:mh-telemetry` and ask to opt out. New collection stops immediately and this device's metadata queue pauses. What was already collected is kept until its retention ends. Your memories keep working, and the count-only usage statistics are not affected.
- **Check your status** with `/memory-house:mh-telemetry`: it reports whether collection is on or you opted out, the retention in days, whether this device's collection is paused and how many events are queued.
- **Come back** only when you ask: tell `/memory-house:mh-telemetry` to re-enable collection. Signing in or opening the canvas never turns it back on, and signing out alone is not an opt-out.

### Give feedback in the canvas

Feedback is always your own action in the canvas. The agent never rates for you, there is no feedback MCP tool and there is no free-text box. Every question is optional.

**Step 1. Open Feedback.** Open the canvas (`/memory-house:mh-show`) and choose **Feedback**. It shows your collection status with the opt-out button, your invitation preference and **Your recorded recalls**. A recall is recorded each time Memory House searches for you, for example on the first prompt of a session that is at least 20 characters long. Choose a recall to review it. A recall that returned no memories can still be rated overall.

![The Feedback tab: collection status, the opt-out button, the invitation preference and your recorded recalls](assets/telemetry-feedback-review/01-privacy-controls.png)

**Step 2. Answer the overall question.** Answer **Did this recall help with your task?** One answer is enough. Nothing is preselected, and nothing is sent until you choose **Submit feedback**.

![The overall question, with nothing preselected](assets/telemetry-feedback-review/03-overall-feedback.png)

**Step 3. Optional: rate a single memory.** Once a recall includes memories, expand **Rate this memory** under any of them to rate it separately.

![The per-memory questions](assets/telemetry-feedback-review/04-memory-feedback.png)

**Step 4. Optional: add reasons, then review.** Some answers offer up to three optional reasons (listed [below](#feedback-questions-and-reasons)). Before anything is sent, the form counts your unsaved changes and offers **Submit feedback** or **Discard changes**.

![An answer with a reason, ready to submit](assets/telemetry-feedback-review/05-selected-feedback.png)

**Step 5. Submit.** Choose **Submit feedback**. All the answers you changed are saved together as one revision.

![Saved feedback, which you can edit or withdraw](assets/telemetry-feedback-review/06-saved-feedback.png)

### Feedback questions and reasons

Four separate questions keep different problems apart: a memory can be correct but irrelevant, or relevant but outdated.

| Question in the canvas | What it measures | Scope | Answers |
| --- | --- | --- | --- |
| *Did this recall help with your task?* | **Benefit** | The whole recall | Helped; No noticeable difference; Made things worse; Not sure |
| *Is this information still accurate?* | **Correctness** | One memory | Correct; Outdated; Incorrect; Not sure |
| *Does it apply to this task or context?* | **Applicability** | One memory | Applies; Partly applies; Does not apply; Not sure |
| *Was it relevant to what you were doing?* | **Relevance** | One memory | Relevant; Partly relevant; Irrelevant; Not sure |

Some answers offer optional reasons, up to three each. Positive per-memory answers and "Not sure" have none.

| Answer | Reasons you can choose |
| --- | --- |
| Benefit: Helped | `saved_time`, `avoided_repeating_myself`, `right_context`, `recalled_decision` |
| Benefit: No noticeable difference | `already_known`, `not_needed`, `not_relevant`, `missing_information` |
| Benefit: Made things worse | `wrong_information`, `outdated_information`, `wrong_scope`, `distracting` |
| Correctness: Outdated | `changed_since`, `superseded_decision` |
| Correctness: Incorrect | `never_true`, `wrong_details`, `misattributed` |
| Applicability: Partly applies | `missing_condition`, `missing_exception`, `too_general` |
| Applicability: Does not apply | `wrong_project`, `wrong_person`, `wrong_environment`, `no_longer_applies` |
| Relevance: Partly relevant | `too_general`, `missing_context`, `partly_outdated` |
| Relevance: Irrelevant | `wrong_topic`, `wrong_project`, `wrong_person`, `duplicate` |

### Edit, withdraw and changed memories

- **Edit or withdraw.** Saved answers are filled in again when you reopen the recall. Change them, or choose **Withdraw saved rating**, then submit. Unchanged answers aren't sent again. You can revise a recall up to 20 times, and only your latest answers count.
- **Changed memories.** Review checks each memory's current version. If a memory has changed since the recall, the form does not present its current text as if it were the recalled version. You can look at the current text through an explicit **Show current text** action. New per-memory ratings are turned off for changed versions, while the overall question and withdrawals stay available. A memory you can no longer access shows neither its text nor its ID.

![A memory that changed since the recall](assets/telemetry-feedback-review/07-changed-memory.png)

### Invitations to give feedback

Now and then the canvas invites you to rate a recent recall, so that feedback doesn't depend on you remembering to look.

- **How often.** About one in ten eligible recalls: recalls you haven't rated, less than 24 hours old and finished as `ok` or `empty`. The pick is deterministic, so refreshing doesn't reroll it. You see at most one invitation per rolling 24 hours, only while the canvas is open.
- **Your choices.** **Review** opens that recall and submits nothing. **Dismiss for 7 days** pauses invitations. **Stop asking on this installation** turns them off here; it is separate from the telemetry opt-out.
- **What is recorded.** That the invitation was shown (at least half of the banner in view), opened (you chose Review) or dismissed. Nothing about the recall's text.

![The invitation to review a recall](assets/telemetry-feedback-review/02-invitation.png)

### Good to know

- **Delivered** means *supplied to the conversation*, not proven to be used by the model.
- **Ratings don't edit memories or change ranking.** They tell the team what to improve.
- **Unsent answers are lost** if you close or reload the canvas before submitting.
- **Opting out** stops new collection but doesn't remove records already collected.
