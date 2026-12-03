# claude-home-fleet

One Claude Code setup for every machine at home (macOS, Linux, Windows), and a small `fleet` command to hand work from one machine to another.

- **Settings, CLAUDE.md, skills, agents, commands** live in this repo and are linked or merged into `~/.claude` by `scripts/install.mjs`.
- **Project memory** (`~/.claude/projects/<key>/memory`) is shared through a separate store: a private git repo **or** a Google Drive folder.
- **Delegation**: `fleet delegate winbox my-app "task"` starts an unattended `claude -p` run on another machine, in its own git worktree, and `fleet runs winbox <id>` reads the result later.

Walkthrough (Vietnamese and English): https://luonghongthuan.com/en/blog/claude-code-home-fleet-sync-delegate/

Full video: [English](https://youtu.be/c_I0IV4cckU) · [Tiếng Việt](https://youtu.be/sXraHBSch78)

2-minute video: [English](https://youtu.be/7RmABLxDem8) · [Tiếng Việt](https://youtu.be/belSg1dK9LM) · Shorts: [EN](https://youtu.be/0Aw3uWZ6mCs) · [VI](https://youtu.be/b0yHDXE59Tk)

## Layout

| Path | Goes to | Notes |
|---|---|---|
| `skills/`, `skills-mac/`, `skills-linux/`, `skills-windows/` | `~/.claude/skills/<name>` | symlink (junction on Windows); `skills-<os>` only on that OS |
| `agents/`, `commands/` | `~/.claude/agents`, `~/.claude/commands` | every machine |
| `CLAUDE.shared.md` + `machines/<machine>.md` | imported by a generated `~/.claude/CLAUDE.md` | machine = contents of `~/.claude-home-machine` |
| `settings/base.json` + `settings/<os>.json` + `settings/<machine>.json` | merged into `~/.claude/settings.json` | objects merge, arrays union, scalars overwrite, local keys kept |
| `fleet.config.json` | read by the scripts | hosts, repos, memory backend; override per machine in `fleet.config.local.json` (git-ignored) |

Whatever the installer replaces goes to `~/.claude/backups/claude-home-<timestamp>/`. The installer is idempotent; `--dry-run` shows what it would do.

Never put secrets in this repo or in the memory store. Keep them in a folder outside every synced path and reference them by path.

## Install on each machine

Requirements: Node.js 20+, git, Claude Code (native install), OpenSSH client. On the machines that receive delegated work: an SSH server.

```bash
git clone https://github.com/<you>/claude-home-fleet.git ~/claude-home-fleet
echo laptop > ~/.claude-home-machine          # linuxbox, winbox, ... (default: mac / linux / windows)
node ~/claude-home-fleet/scripts/install.mjs --dry-run
node ~/claude-home-fleet/scripts/install.mjs
```

Windows (PowerShell):

```powershell
git clone https://github.com/<you>/claude-home-fleet.git $HOME\claude-home-fleet
Set-Content $HOME\.claude-home-machine winbox
node $HOME\claude-home-fleet\scripts\install.mjs
```

Add `~/.local/bin` to `PATH` so the `fleet` command is found.

## Memory store

Pick one backend in `fleet.config.json` → `memory.backend`, then map each project to its path key on every machine in `memory.projects`. The key is the project's absolute path with every non-alphanumeric character replaced by `-` (look in `~/.claude/projects/` on that machine).

### Git (private repo)

```bash
node ~/claude-home-fleet/scripts/memory-sync.mjs init
git -C ~/claude-memory remote add origin git@github.com:<you>/claude-memory.git   # PRIVATE
git -C ~/claude-memory add -A && git -C ~/claude-memory commit -m init && git -C ~/claude-memory push -u origin main
```

Other machines: `git clone <private url> ~/claude-memory`, then run the installer. Hooks pull on `SessionStart` and push on `Stop`; `*.md merge=union` keeps both sides when two machines edit the same file; `MEMORY.md` is rebuilt per machine and git-ignored, so `metadata.machine: winbox` facts only show up on `winbox`.

### Google Drive

Two ways, and you can mix them per machine with `fleet.config.local.json`:

1. **Google Drive for desktop** (macOS, Windows). Set the account to *Mirror files* so every file is on local disk, put the store inside the Drive folder and point `memory.dir` at it, for example `~/Library/CloudStorage/GoogleDrive-<account>/My Drive/claude-memory` on macOS or `C:/Users/you/My Drive/claude-memory` on Windows (check the real path in Drive's preferences). Drive does the syncing; the hooks only rebuild the index. `MEMORY.md` is shared in this mode, so machine-only facts are listed everywhere with "(only on winbox)".
2. **rclone bisync** (Linux, or anywhere without Drive for desktop). `rclone config` a Drive remote, set `memory.drive.rcloneRemote` to e.g. `gdrive:claude-memory`, then `node scripts/memory-sync.mjs init` once (it creates the baseline with `--resync`). Hooks run `rclone bisync` with `--conflict-resolve newer`; the losing copy stays as `<file>.conflict1` for you to merge.

The config repo itself can live in Drive too: set `sync.backend` to `drive`, keep the folder inside Drive (or set `sync.drive.rcloneRemote`), and `fleet sync` will skip `git pull`.

## Delegating work

Describe hosts and repos in `fleet.config.json`, then from any machine:

```bash
fleet hosts
fleet delegate winbox my-app "Fix the flaky test in test/date.test.ts and commit on the run branch"
fleet delegate linuxbox my-app --here "Summarise what changed in the last 20 commits"
fleet delegate winbox my-app -f prompt.md
fleet runs winbox                    # list
fleet runs winbox 20261202-191929-e696
```

What happens:

1. `fleet` SSHes to the host and pipes the prompt into `node <fleetDir>/scripts/agent.mjs enqueue`.
2. The agent writes `~/.claude-home/runs/<id>/` (prompt, meta, status) and starts the run detached: a background process on macOS/Linux, a scheduled task in the logged-in session on Windows.
3. Worktree mode creates `~/.claude-home/worktrees/run-<id>` on branch `agent/run-<id>` from the default branch, runs `repoSetup` (e.g. `npm ci`), links shared memory into the worktree's project key, then runs `claude -p --output-format json` with `delegate.claudeArgs`.
4. `status.json`, `result.md`, `result.json`, `stderr.log`, `run.log` stay in the run folder until you read them. You can close the laptop in the meantime.

### Per-OS notes

- **macOS target**: over SSH the login keychain is locked, so Claude reports "Not logged in". Run `claude setup-token` once on that Mac and save the token to `~/.config/claude-home/oauth-token` (`chmod 600`); the agent exports it as `CLAUDE_CODE_OAUTH_TOKEN`. Enable *Remote Login* in System Settings.
- **Linux target**: non-interactive SSH does not read `~/.bashrc`, so `~/.local/bin` may be missing from `PATH`; the agent looks there for `claude` itself. If your distro kills user processes on logout, run `loginctl enable-linger $USER`.
- **Windows target**: enable the OpenSSH Server feature. Git and `gh` credentials live in the interactive session's keyring, which an SSH session cannot read, so runs start as a scheduled task with `LogonType Interactive` (the user must be logged in). Finished tasks are removed on the next enqueue.

`claude -p` denies any tool that needs approval unless it is allowed: tune `delegate.claudeArgs` (`--allowedTools`, `--permission-mode`, `--max-turns`). The target machine's own `~/.claude/settings.json` and `CLAUDE.md` apply as well, which is one more reason to sync them.

## Test

```bash
npm test
```

The tests run the installer logic, the memory index and a full worktree run with a fake `claude` binary (`FLEET_CLAUDE_BIN`), on macOS, Linux and Windows in CI.

## License

MIT
