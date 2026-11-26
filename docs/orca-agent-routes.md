# Agents, chats and the routes Progress may use (#54)

Most agents in Orca are **native chats**: Orca's `agents.list` reports them as a
live session with `terminalId: null`, and nothing about them is a terminal. This
note records what Orca actually lets a plugin do with each surface, so Progress
only offers what exists and says plainly where it doesn't. It was written against
Orca's plugin host API 1.10 (`/Applications/Orca.app/Contents/Resources/plugins/types/orca-host.d.ts`)
and the `orca` CLI on this computer.

## What is supported

| Need | Terminal agent | Native chat |
| --- | --- | --- |
| Identity | `agents.list` row: `sessionId`, `terminalId`, `agent` (kind), `state`, `task`. One workspace per call (`workspaceId`, host API 1.10) | Same row, with `terminalId: null`. `orca agent show <orca session id> --json` also reports `kind: "chat"` (read-only, CLI side) |
| Navigation | `terminal.focus { terminalId }` (host API 1.7, worker, desktop) | **No host method focuses a chat.** The nearest supported route is `workspace.open { workspaceId }` (1.3), which shows the workspace whose tab the chat lives in |
| Sending text | `terminal.sendText { terminalId, text, enter }` → `{ accepted }` (1.0, worker only). For a person in a shell, `orca terminal send` | **No plugin method puts text in a chat** at any minor ≤ 1.10. A person (or an agent with a shell) can use `orca orchestration send --to orca_session_id:<id> --type status --subject … --body …`, which needs a caller identity of its own |
| Receipt | `terminal.sendText`'s `accepted` means Orca took the text (Progress's *Delivered*); the agent's own `orca-progress question answer` is the acknowledgment | Only the agent's own `question answer` (acknowledgment). No delivery can be claimed |
| Feature detection | `orca.host.has(method)` (synchronous, host API 1.2) and `orca.api.{major, minor}`; without `has`, the call is the only answer | The row itself: `terminalId === null` |

## What Progress does with that

- **Answering a question** (`adapter.answer-target`, `adapter.deliver-answer`,
  `client/send-answer.tsx`): the asking session is the `by` of the run's
  `question.ask` event — the Orca session id the agent's own command recorded —
  matched against `agents.list`'s `sessionId`. Never a title, never an agent kind,
  never another agent in the workspace.
  - Live terminal agent and a host with `terminal.sendText` → the record's one-line
    reply is typed into that terminal, and the delivery (`accepted`/`failed`) is
    recorded against the very answer that was typed.
  - Live **chat**, or a host that says it has no `terminal.sendText` → the panel is
    answered `chat_unsupported` / `no_host_route`. The answer is still saved
    durably, nothing is sent anywhere, no delivery is recorded, and the panel shows
    **Copy answer** with the same line the worker would have typed.
  - The agent is not live → `asker_gone`, as before.
- **Opening an agent** (`adapter.open-agent`: "Open the chat with …"): the session
  is found by its Orca session id in the worker's shared agent scan. A terminal
  agent's pane is focused (`terminal.focus`); a chat's workspace is shown
  (`workspace.open`). Nothing moves unless a person pressed, and a host without
  the route answers `{ opened: false }` instead of pretending.

## Why the plugin does not send orchestration mail to a chat

`orca orchestration send` is a real, supported route for a *person or an agent*
with a shell. A plugin worker has no Orca session of its own, and the CLI validates
the sender (`session_caller_unknown` for an unknown one), so Progress would have to
impersonate a session to use it; a GUI-launched worker also cannot rely on `orca`
being on its `PATH`. Progress therefore leaves that route to the person, and says
so in the panel instead of hiding the action.

## Not verified live

Nothing in this note was exercised against a real agent: tests use fake hosts, and
no message was sent to any agent. Whether a chat's own environment really carries
`ORCA_AGENT_SESSION_ID` (what makes `by` match `agents.list`'s `sessionId`) still
needs an owner-run check in Orca.
