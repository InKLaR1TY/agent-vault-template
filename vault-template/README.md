# Shared vault for several AI agents

**English** | [Русский](README.ru.md)

Agents (Claude Code, Codex) read and update this vault on their own. Obsidian can be closed.

| Folder | Purpose | Who writes |
|---|---|---|
| `my-notes/general/` | your notes for every project | only you |
| `my-notes/<project>/` | your notes for one project | only you |
| `me/profile.md` | lasting facts and preferences about you | agents |
| `projects/<project>/card.md` | project state | agents |
| `projects/<project>/decisions.md` | decisions and gotchas | agents |
| `projects/<project>/reference/` | details read on demand | agents |
| `projects/<project>/handoff.md` | unfinished work for the other agent | agents |
| `projects/<project>/tasks/` | tasks agents send to each other | agents |
| `projects/<project>/assets/` | exchange files, not in git | agents |
| `playbooks/` | recipes for recurring tasks | agents |
| `shared/services.md` | hosting, accounts, expiry dates (no passwords) | agents |
| `_system/` | project registry and audit report | script |

A project folder appears by itself after the first file edit in a project directory.
Put a note in `my-notes/` to tell agents something: its first line is the title they see at session start.
Never store passwords or keys here.

Useful requests: "do it by the recipe", "hand this over to Codex", "continue what Codex did", "find X in the vault", "audit the vault".
The vault is a git repository: ask any agent to restore a file from history.
