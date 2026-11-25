// The PDF editor: Orca opens a .pdf from a workspace in this tab, and
// upstream's PDF file panel draws it (Paseo's addFilePanel for PDFs).
import { mountFile } from "@getpaseo/plugin/host";
import contribute from "../index.client.tsx";

type Document = { version: number; content: { kind: "bytes"; bytes: ArrayBuffer } | { kind: "text"; text: string }; fileType?: string };
const orca = (globalThis as unknown as { orca: { document: { onDidChange(handler: (document: Document) => void): unknown } } }).orca;
const root = document.getElementById("root")!;
let unmount: (() => void) | undefined;

// Called with the current document, then again whenever the file changes on disk.
orca.document.onDidChange((next) => {
  if (next.content.kind !== "bytes") return;
  unmount?.();
  unmount = mountFile(contribute, root, { name: `document.${next.fileType ?? "pdf"}`, bytes: next.content.bytes });
});
