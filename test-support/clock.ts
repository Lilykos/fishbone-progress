// The one fixed clock the browser fixtures and checks share (#305). Each file
// used to redefine its own `ago`/`at` over its own base epoch (2026-11-26T09:00,
// 10:00 and 12:00, 2026-09-27T19:59, …), so the same "two hours before the
// run's now" was spelled differently everywhere and a fixture's times could not
// be compared at a glance. Now there is one documented base:
//
//   BASE = 2026-11-26T12:00:00.000Z — the "now" most fixtures already used.
//
// `atMin(n)` is BASE + n minutes (negative n is before BASE); `agoIso(n)` is
// the common case spelled the way fixtures spell it, BASE − n minutes, with an
// optional explicit `fromMs` for a fixture whose clock is shifted (the
// screenshots fixture shifts Date itself). Fixtures whose times must stay
// relative to the real wall clock — the header's and the tooltip stacking
// check's, so the panel reads them as recent — use `recentIso(n)`, the same
// subtraction from `Date.now()` instead of from BASE. Everything returns an
// ISO string, as the dashboard types ask for.

export const BASE_ISO = "2026-11-26T12:00:00.000Z";
export const BASE_MS = Date.parse(BASE_ISO);

const MINUTE_MS = 60_000;

/** The instant `n` minutes after BASE (before BASE when `n` is negative), as ISO. */
export function atMin(n: number): string {
  return new Date(BASE_MS + n * MINUTE_MS).toISOString();
}

/** The instant `n` minutes before `fromMs` (BASE by default), as ISO. */
export function agoIso(n: number, fromMs: number = BASE_MS): string {
  return new Date(fromMs - n * MINUTE_MS).toISOString();
}

/** The instant `n` minutes before the real now, as ISO, for fixtures whose
 * times must read as recent to a panel running on the wall clock. */
export function recentIso(n: number): string {
  return agoIso(n, Date.now());
}
