# agent-vault-template

**English** | [Русский](README.ru.md)

An empty, ready-to-install shared memory for several AI coding agents (Claude Code and Codex): a git-tracked Obsidian-compatible vault of project cards, decisions, recipes and handoffs, plus a small Node engine that loads it at session start, keeps it tidy, finds things, audits it and lets one agent delegate routine work to the other.

The release contains structure and instructions only. No personal data.

## Use
1. Download the zip of the version you want from the Releases page and unpack it.
2. Tell your agent: "Set up the vault from INSTALL.md in this folder."
   Or run it yourself: `node install.js --vault <folder>`.

Requirements: Node 18+, git. Windows, macOS and Linux paths are handled; hooks are tested on Windows.

## What the engine gives you
- Session-start hook: profile, project card, recipes, notes and tasks are loaded automatically.
- `vault.js find`, `audit`, `last`, `delegate`, `finish`: search, review, read the other agent's last session, hand work to it.
- `vault.js stats`: how many characters and tokens the vault costs per session, which files are biggest or over their limits.
- Secret guard: if an agent writes something that looks like a key or password into the vault, it is warned at once (the value itself is never printed).
- `node install.js --status` or `--check-update` tells you when a newer release exists (set `AGENT_VAULT_NO_NETWORK=1` to disable).

## Layout
- `vault-template/` empty vault skeleton and its README
- `engine/` the scripts installed to `~/.agent-vault`
- `agents/` instruction templates for `CLAUDE.md` and `AGENTS.md`
- `README.ru.md`, `vault-template/README.ru.md` Russian versions of the readmes
- `install.js` installer and updater
- `scripts/leakcheck.js`, `.githooks/pre-push` leak check and push guard
- `tests/` installer and engine tests (`npm test`)
- `scripts/export.js` builds `dist/agent-vault-template-v<version>.zip` after a leak check
