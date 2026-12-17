---
name: mh-export
description: Export your Memory House memories, personal and from shared Spaces, to a local JSON file, only when the user explicitly asks.
---

Use this skill only for an explicit user request to export or back up their Memory House memories.
Do not export on your own initiative.

Run the plugin's export helper yourself. It is `runtime/memories.mjs` in the installed plugin,
two folders above the folder that contains this SKILL.md:

```bash
node "<folder containing this SKILL.md>/../../runtime/memories.mjs" export --out "<folder or file>"
```

The helper uses the plugin's own sign-in, reads every memory the user can read (their personal
memories and those of every shared Space) and writes them to one JSON file:
`{ "exported_at", "count", "memories" }`, with each memory as Memory House lists it. It prints one
JSON line with only the file's `path` and the `count` of memories, so the memories never pass
through you. Do not open, print or summarize the file unless the user asks you to. A large
collection can take a minute or more, so allow time for the command to finish.

Where to save it:

- In the GitHub Copilot app, pass this session's files folder, the artifacts directory you were
  given (`~/.copilot/session-state/<session-id>/files/`), unless the user names another path.
  Given a folder, the helper names the file `memory-house-export-<time>.json`.
- Claude Code and Codex have no session files folder. Ask the user for a path first.

The helper never overwrites an existing file. If it reports `EXPORT_EXISTS`, run it again with a
new file name or a folder. If it reports `EXPORT_FOLDER_MISSING`, ask the user for a folder that
exists. It exports active memories. Add `--include-superseded` only when the user also wants the
outdated ones that newer memories replaced.

Tell the user the `path` and the `count`, and that the file holds their memory text, so it should be
kept private. If `count` is 0, say that there was nothing to export.

If the output has an `error` with a sign-in code such as `NOT_SIGNED_IN` or `ENTRA_AUTH_REQUIRED`,
suggest the `mh-login` skill, but do not invoke it unless the user asks. For other errors, report
the safe message without claiming the export succeeded. Never display, read or copy access tokens,
refresh tokens or sign-in cache files, and do not work around a failure by calling gateway
endpoints directly.
