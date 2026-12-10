// The message of anything thrown: an Error's own message, else its string
// form. One home for the extraction the adapter, worker and command each
// re-implemented (#310).
export function messageOf(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

// Paseo wraps a handler's error as "Request failed: <message> requestType=… code=…".
export function errorText(error: unknown, fallback: string): string {
  const message = (error as { message?: unknown } | null)?.message;
  if (typeof message !== "string") return fallback;
  return (
    message
      .replace(/^Request failed: /, "")
      .replace(/ requestType=\S+(?: code=\S+)?$/, "")
      .trim() || fallback
  );
}
