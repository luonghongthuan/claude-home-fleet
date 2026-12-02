---
description: Write a self-contained prompt for the current task and delegate it to another machine
argument-hint: <host> <repo>
---

Summarise the task we are working on as a prompt another Claude session can run with no access to this conversation: goal, relevant files, decisions already made, how to verify, what to report back. Save it to `.claude-handoff.md`, show it to me, and after I confirm run `fleet delegate $ARGUMENTS -f .claude-handoff.md`.
