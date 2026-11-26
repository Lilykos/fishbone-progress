const ORCA_REPLY_BYTES = 1024 * 1024;

// Match Orca's panel transport: it JSON-encodes `{ output: value }` and limits
// the entire reply, then the panel receives a JSON-decoded copy.
export function orcaReply<T>(value: T): T {
  const envelope = { output: value };
  const encoded = JSON.stringify(envelope);
  if (Buffer.byteLength(encoded, "utf8") > ORCA_REPLY_BYTES) throw new Error("Orca reply exceeds the 1 MiB transport limit");
  return JSON.parse(encoded).output as T;
}
