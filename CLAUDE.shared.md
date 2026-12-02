# Shared rules (every machine)

Loaded on every machine from the claude-home-fleet repo. Change it there, not in `~/.claude/CLAUDE.md`.

## How to work
- Build exactly what was asked; offer extras in one line.
- Run the tests before saying something works, and paste the failing output when they fail.
- Commit messages in English, imperative mood.

## Safety
- Secrets live outside every synced folder (for example `~/secrets` or a password manager). Reference them by path; never print, commit or sync them.
- Ask before any command that deletes data or touches production.

## Memory
- Project memory is shared across machines (see `fleet.config.json` → `memory`). Write one fact per file with frontmatter.
- A fact that is only true on one machine gets `metadata.machine: <name>` so other machines leave it out of their index.

## Other machines
- `fleet hosts` lists them. Hand long tasks to another machine with `fleet delegate <host> <repo> "task"` and read the result with `fleet runs <host> <id>`.
