// Added for Orca: the workspace the Orca panel shows, for Orca-only parts of
// the client (send-answer.tsx). The panel host provides it; outside Orca, as in
// upstream's tests, it is null and those parts draw nothing.
import { createContext, useContext } from "react";

export const WorkspaceIdContext = createContext<string | null>(null);

export function useOrcaWorkspaceId(): string | null {
  const id: unknown = useContext(WorkspaceIdContext);
  return typeof id === "string" && id ? id : null;
}
