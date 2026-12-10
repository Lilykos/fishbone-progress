// #172: the panel numbers every task from its id, so a title carries no
// numbering of its own. One word for every run, whatever `--item-label` said.
export const ITEM_LABEL = "Task";

// "T03" → "Task 03", "T105" → "Task 105". An id that isn't T<digits> is shown as it is.
export function taskLabel(id: string): string {
  const match = /^T(\d+)$/i.exec(id);
  return match ? `${ITEM_LABEL} ${match[1]!.padStart(2, "0")}` : id;
}

// A self-number a title carries from before the panel numbered tasks: "Task 03:",
// "Ticket 03 –", "T03 -", "Task #03:" (a separator of : - – — . then a space, and
// the text after it must not start with a digit). Issue numbers ("#172: fix"),
// bare "03." and numbers inside the title ("Task 3 - 4 plan", "2024. Year plan")
// are not self-numbers and stay whole.
const SELF_NUMBER = /^\s*(?:task|ticket|t)\s*#?\s*\d+\s*[:\-–—.]\s+(?=\D)/i;

export function stripSelfNumber(title: string): string {
  const rest = title.replace(SELF_NUMBER, "");
  if (rest === title) return title;
  // Never strip down to nothing: a title that is only a number stays as written.
  return rest.trim() || title;
}

// The name a task shows in the panel: its number from the id, then its title.
export function taskTitle(ticket: { id: string; title: string }): string {
  return `${taskLabel(ticket.id)}: ${stripSelfNumber(ticket.title)}`;
}
