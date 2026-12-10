// Display helpers shared by the panel and the `show` command. Times are shown
// in the viewer's local time zone.

const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

// Text that is meant for an agent's terminal, on one line, carrying nothing a
// terminal would take as a key: C0 controls, DEL and the C1 controls (8-bit
// escapes such as U+009B). A line break becomes a space, so a bare CR can't
// overwrite what was printed before it, and runs of spaces collapse.
// One definition, used when an answer is typed into a terminal (#47) and when a
// review comment is recorded and printed (#53, F6).
export function oneLine(value: string): string {
  return value
    .replace(/[\u0000-\u001f\u007f-\u009f]+/g, (run) => (/[\r\n\t]/.test(run) ? " " : ""))
    .replace(/ +/g, " ")
    .trim();
}

// Durations in the compact style the other plugins and most dashboards use:
// "45m", "2h", "2h 15m". Minutes are whole, so a measured time reads exactly as counted.
// The floor/h/m decomposition lives here only (#299): the panel's formatters
// in client/i18n.ts build on splitMinutes too, so the arithmetic cannot drift
// between the compact CLI wording and the panel's catalog wording.
interface SplitMinutes {
  hours: number;
  minutes: number;
  whole: number;
}

export function splitMinutes(totalMin: number): SplitMinutes {
  const whole = Math.max(0, Math.floor(totalMin));
  return { whole, hours: Math.floor(whole / 60), minutes: whole % 60 };
}

// The spent-or-zero decision (#299): under a minute spent is zero spent.
export function isZeroSpent(totalMin: number): boolean {
  return totalMin < 1;
}

export function formatMinutes(totalMin: number): string {
  const { hours, minutes, whole } = splitMinutes(totalMin);
  if (whole < 1) return "<1m";
  if (!hours) return `${minutes}m`;
  return minutes ? `${hours}h ${minutes}m` : `${hours}h`;
}

// A measured duration, never "<1m" for nothing: a ticket that has not spent a
// minute yet spent zero, and says so.
// Exported for tests.
export function formatSpent(totalMin: number): string {
  return isZeroSpent(totalMin) ? "0m" : formatMinutes(totalMin);
}

// A ticket's size in points, the way a row or a recap says it: "3 points", "1 point".
export function formatPoints(points: number): string {
  return `${points} ${points === 1 ? "point" : "points"}`;
}

// A ticket's real time beside its size (#230): "took 21m, 3 points" once it is done,
// "12m, 3 points" while it is worked, and "3 points" alone before a minute is spent.
export function formatActual(actualMin: number, points: number, done: boolean): string {
  if (done) return `took ${formatSpent(actualMin)}, ${formatPoints(points)}`;
  return actualMin >= 1 ? `${formatMinutes(actualMin)}, ${formatPoints(points)}` : formatPoints(points);
}

// The run's time in the headline (#230): once everything is done, how long it took:
// "took 1h 20m". While work remains, the time worked so far, and when the forecast
// exists, how much is left: "worked 1h 20m, about 2h left". The left time is work time,
// not wall-clock: parallel workers finish sooner than it says. Named, so worked, left
// and took can never be swapped at a call site (#299) — the panel's twin takes the
// same options (client/i18n.ts).
export interface FormatWorkDoneOptions {
  workedMin: number;
  leftMin: number | null;
  tookMin?: number;
}

export function formatWorkDone({ workedMin, leftMin, tookMin }: FormatWorkDoneOptions): string {
  if (tookMin !== undefined) return `took ${formatSpent(tookMin)}`;
  const worked = `worked ${formatSpent(workedMin)}`;
  return leftMin === null ? worked : `${worked}, about ${formatSpent(leftMin)} left`;
}

// A byte size for a message: KiB rounded up below a MiB, MiB to one decimal
// at and above it. One definition for the worker's and the command's too-large
// errors (#298); the command only ever names sizes past its 32 MiB snapshot
// limit with it, where it reads exactly as its old MiB-only helper did.
export function formatBytes(size: number): string {
  return size < 1024 * 1024 ? `${Math.ceil(size / 1024)} KiB` : `${(size / 1024 / 1024).toFixed(1)} MiB`;
}

// Intentionally a different presentation from the panel's formatClientClock
// (Intl) (#299): this compact terminal form and that panel form show the same
// instant differently, on purpose — do not "fix" one into the other.
export function formatClock(iso: string): string {
  const date = new Date(iso);
  const hours = date.getHours();
  const minutes = String(date.getMinutes()).padStart(2, "0");
  return `${MONTHS[date.getMonth()]} ${date.getDate()}, ${hours % 12 || 12}:${minutes} ${hours < 12 ? "AM" : "PM"}`;
}

export function formatAgo(iso: string, nowMs: number): string {
  const minutes = (nowMs - Date.parse(iso)) / 60_000;
  return minutes < 1 ? "just now" : `${formatMinutes(minutes)} ago`;
}

export function minutesSince(iso: string, nowMs: number): number {
  return Math.max(0, (nowMs - Date.parse(iso)) / 60_000);
}
