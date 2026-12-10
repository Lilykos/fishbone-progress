// The one spelling of this plugin's id and command name (#310), plus the
// shape of Orca's version folders: Orca installs each version under
// plugins/<key>/<64-hex content hash>. A pure module, so the browser panel
// (client/pills) can import beside the worker, the command and the skill —
// server/launcher.ts's node:fs code cannot go there. The launcher script
// the panel writes is standalone generated code, so it interpolates
// HASH_FOLDER_RE.source instead of importing.
export const PLUGIN_ID = "fishbone-progress" as const;
export const COMMAND_NAME: string = PLUGIN_ID;
// One version folder's name: Orca's content hash.
export const HASH_FOLDER_RE = /^[0-9a-f]{64}$/;
// A version folder's tail: /plugins/<key>/<content hash> at the path's end,
// capturing "/plugins/<key>" for the launcher and the key for open-panel.
export const PLUGIN_HASH_PATH_RE = /([\\/]plugins[\\/][^\\/]+)[\\/][0-9a-f]{64}$/;
