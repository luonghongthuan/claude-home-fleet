---
name: fleet-delegate
description: Hand a task to another machine at home and read its result later. Use when the user says "run this on the Windows box", "delegate this", "let the server do it", or when a task will take long and this machine may sleep.
---

# Delegate work to another machine

1. `fleet hosts` to see the machines and `fleet.config.json` → `repos` to see which repos each one has.
2. Write the task as a complete prompt: goal, files, how to verify, what to report. The other machine cannot ask questions.
3. Start it:
   - `fleet delegate <host> <repo> "task"` creates a git worktree on branch `agent/run-<id>` (safe for edits).
   - `fleet delegate <host> <repo> --here "task"` runs in the repo itself (use for read-only work).
   - `fleet delegate <host> <repo> -f prompt.md` for long prompts.
4. Tell the user the run id. Check later with `fleet runs <host>` (list) and `fleet runs <host> <id>` (status, result, stderr tail).
5. When a run failed, read `stderr.log` and `run.log` under `~/.claude-home/runs/<id>/` on that host before retrying.
