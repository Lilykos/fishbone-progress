# Agents, chats and the routes Progress may use (#54)

Written against **Orca 1.4.277 on 2026-11-26**: plugin host API 1.10
(`/Applications/Orca.app/Contents/Resources/plugins/types/orca-host.d.ts`) and the
`orca` CLI shipped with it (`orca --version` → `1.4.277`).

Most agents in Orca are **native chats**. This note records what Orca actually lets
a plugin do with each surface, so Progress only offers what exists and says plainly
where it doesn't.

## What is supported

| Need | Terminal agent | Native chat |
| --- | --- | --- |
| Identity | `agents.list` row: `sessionId`, `terminalId`, `agent` (kind), `state`, `task`. One workspace per call (`workspaceId`, host API 1.10) | Same row, with `terminalId: null`. `orca agent show <orca session id> --json` also reports `kind: "chat"` (read-only, CLI side) |
| Navigation | `terminal.focus { terminalId }` (host API 1.7, worker, desktop) | **No host method focuses a chat.** The nearest supported route is `workspace.open { workspaceId }` (1.3), which shows the workspace whose tab the chat lives in |
| Sending text | `terminal.sendText { terminalId, text, enter }` → `{ accepted }` (1.0, worker only). For a person in a shell, `orca terminal send` | **No plugin method puts text in a chat** at any minor ≤ 1.10. A person (or an agent with a shell) can use `orca orchestration send --to orca_session_id:<id> --type status --subject … --body …`, which needs a caller identity of its own |
| Receipt | `terminal.sendText`'s `accepted` means Orca took the text (Progress's *Delivered*); the agent's own `orca-progress question answer` is the acknowledgment | Only the agent's own `question answer` (acknowledgment). No delivery can be claimed |
| Feature detection | `orca.host.has(method)` (synchronous, host API 1.2) and `orca.api.{major, minor}`; without `has`, the call is the only answer | The row itself: `terminalId === null` (an inference — see below) |

## `terminalId: null` is read as "native chat" — an inference, not a contract

`orca-host.d.ts` types `agents.list`'s `terminalId` as `string | null` and never says
what `null` means; the neighbouring `agent.status.changed` only talks about "an agent
in a terminal pane". Progress therefore **infers** a native chat from a live row with
no terminal, and both the panel and this note say what Orca lists rather than
asserting a fact Orca does not promise.

What the running worker actually showed on Orca 1.4.277 (seen by the coordinator on
2026-11-27): every chat row `agents.list` returned had `terminalId: null` **and
`title: null`**, while `orca agent list` marks the same sessions `kind: "chat"`. A
plugin worker cannot ask `orca agent show` for that `kind`, so the row is all it has.
A `null` could in principle also mean a terminal agent not yet tied to a pane. The
behavior is safe either way, because the terminal path is taken **only** when a
`terminalId` is present (`adapter/server.ts`, `answerTarget`): a row without one is
never typed into, whatever the reason for the missing terminal, and the worst case
is a chat-shaped explanation for an agent that has no terminal yet.

## What Progress does with that

- **Answering a question** (`adapter.answer-target`, `adapter.deliver-answer`,
  `client/send-answer.tsx`): the `question.ask` event records who asked the way
  `ticket claim` records an owner (#96). `by` is still Orca's session id, but
  `agents.list` never reports that id, so the event also carries `byWorkspaceId`,
  `byPath`, `byAgentKind` and (when its environment publishes one) `byNativeAgentId`,
  from one bounded `orca agent show "$ORCA_AGENT_SESSION_ID" --json` at `question ask`
  time. The worker finds the asker in its shared scan across every workspace,
  because an asker usually runs in its own worktree:
  - a recorded native id is an exact identity; a miss is `asker_gone`, and the
    workspace and kind are never a substitute (#96 F1);
  - otherwise the recorded workspace and kind, used only when exactly one agent of
    that kind is listed there; several live ones is `ambiguous`, never a pick
    (#96 N1);
  - a question written before these fields records `by` alone, so only an exact
    Orca id can find it, and a miss reads `no_session` (can't place it), not
    `asker_gone`.
  - **only an exact native id may be typed into.** A match by workspace and kind
    is #96's rule for showing an owner's dots, which is display; an answer is
    keystrokes in a terminal, and the asker may have ended with another agent of
    its kind now the only one there. Such a match is therefore answered
    `unconfirmed` ("Can't confirm this is the agent that asked"), never sent, and
    the panel offers **Copy answer** instead. The same holds for a chat found that
    way: a chat is `chat_unsupported` because no route can type into a chat at
    all.
  - Live terminal agent and a host with `terminal.sendText` → the record's one-line
    reply is typed into that terminal, and the delivery (`accepted`/`failed`) is
    recorded against the very answer that was typed.
  - Live **chat**, or a host that says it has no `terminal.sendText` → the panel is
    answered `chat_unsupported` / `no_host_route`. The answer is still saved
    durably, nothing is sent anywhere, no delivery is recorded, and the panel shows
    **Copy answer** with the same line the worker would have typed.
  - An identified agent that is no longer live → `asker_gone`.
- **Opening an agent** (`adapter.open-agent`: "Open the chat with …"): the session
  is found by its Orca session id in the worker's shared agent scan. A terminal
  agent's pane is focused (`terminal.focus`); a chat's workspace is shown
  (`workspace.open`). Nothing moves unless a person pressed, and a host without
  the route answers `{ opened: false }` instead of pretending. The shared scan is
  cached for five seconds for the panel's polls; a press re-reads it when it is
  older than one second (`OPEN_AGENT_SCAN_MS`), so a click does not act on a row
  the agent has already left, and does not pay for a scan a poll just made.

## Why the plugin does not send orchestration mail to a chat

`orca orchestration send` is a documented CLI route. Its help lists `--on <server>`
mailing "a terminal or chat agent (`--to term_… or orca_session_id:…`)" and says a
sender in no Run must use `run:<id>`/`dispatch:<id>`; the in-Run `--to` forms it
lists are run, dispatch and bot, so **whether `--to orca_session_id:<id>` works
locally for a chat is not shown by the help**. One probe was made while writing this
note — `send --to orca_session_id:<a made-up id>` — and it was refused with
`session_caller_unknown: No Orca agent session … exists on this host. No message was
sent.` That was **observed once and not reproduced** (a reviewer cannot send, and
this note makes no claim about how a successful send behaves).

Either way a plugin worker has no Orca session of its own, so Progress does not use
this route; a GUI-launched worker also cannot rely on `orca` being on its `PATH`.
Progress leaves the CLI to the person, and says so in the panel instead of hiding the
action.

## Not verified live

Nothing in this note was exercised against a real agent: tests use fake hosts, and
no message was sent to any agent. Still open for an owner-run check in Orca:

- Whether a chat's own environment really carries `ORCA_AGENT_SESSION_ID`, and
  whether `orca agent show` answers for a chat session in every Orca build. The
  answer routes no longer depend on the id spaces matching (the recorded workspace,
  kind and native id do the work), but a chat with none of them recorded would
  answer `no_session` — honest, and inert there.
- That a chat row is always `terminalId: null` (the inference above rests on one
  observation on 1.4.277) and that `title: null` is what the panel should expect for
  chats.
- The real webview clipboard behind the panel's **Copy answer** (tested under jsdom
  with a fake `navigator.clipboard`) and the button's VoiceOver announcement.
