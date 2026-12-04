# Security

## Reporting a vulnerability

Please don't open a public issue for a security problem. Report it privately with GitHub's private vulnerability reporting: on [the repository](https://github.com/Lilykos/orca-tidemark), open **Security → Report a vulnerability** (or go to `/security/advisories/new`). Include the Orca and macOS versions, the steps to reproduce, and what you expected to happen.

## Scope

- **Platform:** macOS only. Reports that depend on Linux or Windows behavior are out of scope.
- **What Fishbone Progress can do:** it runs as a trusted worker inside Orca and can read the workspaces Orca gives it, write its own progress files under `~/.local/state/tidemark/` (moved once from `~/.local/state/orca-progress/`, which is left as a link), copy deliverables into the dashboard's attachments, open files and focus terminals, show notifications, and type text into an agent's terminal, but only when you press Send. The panel's Install buttons write `~/.local/bin/fishbone-progress` (and remove the `~/.local/bin/tidemark` and `~/.local/bin/orca-progress` launchers an earlier version wrote), remove the `tidemark` and `orca-progress` skill links an earlier version made, and link the skill into `~/.agents/skills`, `~/.claude/skills` and `~/.codex/skills`.
- **In scope:** ways for content in a worktree, an agent, or another process to escape the focused workspace, run commands, or make the panel do something you did not ask for; path traversal; and HTML or Markdown in deliverables that runs scripts or reaches the network in the panel.
- **Out of scope:** problems in Orca itself, in Paseo Progress upstream (report those to its maintainers), and in the agents you run.
