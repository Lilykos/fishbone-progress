// Wait for the state a test is about to assert, instead of sleeping a guessed
// number of milliseconds (#101). A fixed budget fails on a loaded machine even
// though the panel is behaving; a deadline that ends at the first matching read
// only fails when the state really never arrives, and says what it wanted and
// what it last saw when it does.
export const WAIT_TIMEOUT_MS = 20_000;
export const WAIT_STEP_MS = 25;

export type WaitOptions = {
  /** The latest time to give up; the wait still ends at once when the state holds. */
  timeout?: number;
  /** How long to pause between reads when the state does not hold yet. */
  step?: number;
};

export async function waitFor<T>(read: () => Promise<T> | T, done: (value: T) => boolean, label: string, options: WaitOptions = {}): Promise<T> {
  const timeout = options.timeout ?? WAIT_TIMEOUT_MS;
  const step = options.step ?? WAIT_STEP_MS;
  const deadline = Date.now() + timeout;
  for (;;) {
    const value = await read();
    if (done(value)) return value;
    if (Date.now() >= deadline) {
      throw new Error(`Timed out after ${timeout}ms waiting for ${label}; last value: ${describe(value)}`);
    }
    if (step > 0) await new Promise((resolve) => setTimeout(resolve, step));
  }
}

// The last value in the failure message: text is quoted as the test read it, and
// anything else is JSON, so a wrong dashboard or a missing button is diagnosable
// from the failure alone.
function describe(value: unknown): string {
  if (typeof value === "string") return JSON.stringify(value.length > 1_000 ? `${value.slice(0, 1_000)}…` : value);
  try {
    return JSON.stringify(value) ?? String(value);
  } catch {
    return String(value);
  }
}
