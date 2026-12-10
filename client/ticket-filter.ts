import { useState } from "react";
import { finishedToFold, isFinished, type Ticket } from "../shared/dashboard";
import { taskTitle } from "../shared/task.ts";

// The ticket list's filters: All, Working, Waiting, Blocked and Done. They only
// read the statuses shared/dashboard.ts already derives; waiting is the order of
// work (not started, or held behind another ticket), never a problem. Done is
// every finished ticket, in full: it is where the All tab's fold row leads.
export const TICKET_FILTERS = ["all", "working", "waiting", "blocked", "done"] as const;
export type TicketFilter = (typeof TICKET_FILTERS)[number];

export type TicketCategory = "working" | "waiting" | "blocked" | "finished";

// The same reading as the row's icon and the stuck list: a ticket that is blocked
// only because it waits for another is waiting, not stuck.
// Exported for tests.
export function ticketCategory(ticket: Ticket): TicketCategory {
  if (isFinished(ticket)) return "finished";
  if (ticket.status === "working") return "working";
  if (ticket.status === "blocked" && !ticket.waitingFor) return "blocked";
  return "waiting";
}

function compact(text: string): string {
  return text.toLowerCase().replace(/[^a-z0-9]+/g, "");
}

// Searches a ticket's title and its id, however the id is typed: "Ticket 03",
// "ticket03", "03" and "3" all find Ticket 03. A query of only punctuation is
// no query.
function matchesQuery(ticket: Ticket, query: string): boolean {
  const words = query.trim().toLowerCase();
  if (!words) return true;
  if (ticket.title.toLowerCase().includes(words)) return true;
  // The panel's name for the task, so "Task 03" finds it as shown.
  if (taskTitle(ticket).toLowerCase().includes(words)) return true;
  const wanted = compact(words);
  if (!wanted) return false;
  if (compact(ticket.id).includes(wanted)) return true;
  // "3" finds "Ticket 03": compare the id's number without leading zeros.
  if (!/^\d+$/.test(words)) return false;
  const digits = /(\d+)$/.exec(compact(ticket.id));
  return Boolean(digits && String(Number(digits[1])) === String(Number(words)));
}

// Exported for tests.
export function filterTickets(tickets: Ticket[], query: string, filter: TicketFilter): Ticket[] {
  return tickets.filter((ticket) => {
    const category = ticketCategory(ticket);
    const wanted = filter === "all" ? true : filter === "done" ? category === "finished" : category === filter;
    return wanted && matchesQuery(ticket, query);
  });
}

// How much each filter would show for this search, so a filter that would show
// nothing says so before it's chosen.
export function filterCounts(tickets: Ticket[], query = ""): Record<TicketFilter, number> {
  const counted = {
    all: 0,
    working: 0,
    waiting: 0,
    blocked: 0,
    done: 0,
  };
  for (const ticket of tickets.filter((candidate) => matchesQuery(candidate, query))) {
    counted.all++;
    const category = ticketCategory(ticket);
    if (category === "finished") counted.done++;
    else counted[category]++;
  }
  return counted;
}

// What the list draws: the finished tickets All folds into one row (only while some
// work is still shown), and the rest, in plan order. Done is the unfolded list the
// fold row leads to, so it never folds again.
export function ticketRows(tickets: Ticket[], query: string, filter: TicketFilter): { shown: Ticket[]; folded: Ticket[]; rest: Ticket[] } {
  const shown = filterTickets(tickets, query, filter);
  if (filter === "done") return { shown, folded: [], rest: shown };
  const folded = finishedToFold(shown);
  const foldedIds = new Set(folded.map((ticket) => ticket.id));
  return { shown, folded, rest: shown.filter((ticket) => !foldedIds.has(ticket.id)) };
}

// The search, the filter and the ticket whose dialog is open, kept per workspace
// for the app session like the finished fold and the history tab: polling and
// leaving the workspace don't lose them. A new run is a different set of tickets,
// so the view belongs to the run it was made for and starts over when that changes:
// ids such as "Ticket 01" are reused, and the old dialog would open on another ticket.
interface TicketView {
  // The run this view belongs to (its startedAt), null before a run exists.
  run: string | null;
  query: string;
  filter: TicketFilter;
  open: string | null;
}

const views = new Map<string, TicketView>();

function defaultView(run: string | null): TicketView {
  return { run, query: "", filter: "all", open: null };
}

// Nothing to keep: an empty search, All, and no dialog.
function isDefault(view: TicketView): boolean {
  return view.query === "" && view.filter === "all" && view.open === null;
}

// Only a view that differs from the default is held, so a workspace that is back
// where it started leaves no entry behind.
// Exported for tests.
export function ticketView(workspaceId: string, run: string | null = null): TicketView {
  const held = views.get(workspaceId);
  if (!held) return defaultView(run);
  if (held.run !== run) {
    // A new run: the last run's search, filter and open ticket mean nothing here.
    views.delete(workspaceId);
    return defaultView(run);
  }
  return held;
}

export function useTicketView(workspaceId: string, run: string | null = null) {
  const held = ticketView(workspaceId, run);
  const [state, setState] = useState<TicketView>(() => ({ ...held }));
  // The store is the truth across renders; the state only tells React to draw.
  // A run change resets the store outside an update, so the drawn state follows it.
  const drawn = state.run === held.run ? state : held;
  const update = (patch: Partial<TicketView>) => {
    // Read the store again, so two presses in one render can't clobber each other.
    const next = { ...ticketView(workspaceId, held.run), ...patch };
    if (isDefault(next)) views.delete(workspaceId);
    else views.set(workspaceId, next);
    setState(next);
  };
  return {
    ...drawn,
    // Something to clear: an empty search with All chosen filters nothing.
    filtering: drawn.query.trim() !== "" || drawn.filter !== "all",
    setQuery: (query: string) => update({ query }),
    setFilter: (filter: TicketFilter) => update({ filter }),
    setOpen: (open: string | null) => update({ open }),
    // Keeps the open ticket: Clear is about the search and the filter.
    clear: () => update({ query: "", filter: "all" }),
  };
}

export type TicketViewState = ReturnType<typeof useTicketView>;
