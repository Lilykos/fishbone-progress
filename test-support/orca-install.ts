// An installed plugin as Orca lays it out on the owner's Mac (#282):
// plugins/<key>/<64-hex content hash>/ holds one version, beside plugins/<key>/current,
// which is a regular FILE whose content is that hash (no trailing newline). Older
// versions may stay beside it or be deleted. Tests use this layout, never a folder
// named `current`, which Orca doesn't make.
import { mkdir, rm, writeFile } from "node:fs/promises";
import { join } from "node:path";

export const PLUGIN_KEY = "lilykos.fishbone-progress";

// Three fake content hashes, one per version a test installs.
export const HASH = { a: "a".repeat(64), b: "b".repeat(64), c: "c".repeat(64) };

export function keyFolder(home: string): string {
  return join(home, "plugins", PLUGIN_KEY);
}

// Writes one version the way Orca unpacks it, and returns its folder. The command
// is a minimal dist/server/cli.js: it prints which copy ran and its arguments, and exits 0.
export async function installCopy(home: string, hash: string, { version = "1.0.2", skill = "first" } = {}): Promise<string> {
  const folder = join(keyFolder(home), hash);
  await mkdir(join(folder, "dist", "server"), { recursive: true });
  await mkdir(join(folder, "skills", "fishbone-progress"), { recursive: true });
  await mkdir(join(keyFolder(home), ".install-provenance"), { recursive: true });
  await writeFile(join(folder, "orca-plugin.json"), JSON.stringify({ id: "fishbone-progress" }));
  await writeFile(join(folder, "package.json"), JSON.stringify({ version }));
  await writeFile(join(folder, "README.md"), `# fishbone Progress\n\n## Changelog\n\n### ${version}\n\n- **Installed copy.** Version ${version}.\n`);
  await writeFile(join(folder, "skills", "fishbone-progress", "SKILL.md"), `---\nname: fishbone-progress\ndescription: Installed copy ${version}\n---\n# Skill ${skill}\n`);
  await writeFile(join(folder, "dist", "server", "cli.js"), commandSource(hash));
  return folder;
}

export function commandSource(copy: string): string {
  return `console.log(JSON.stringify({ copy: ${JSON.stringify(copy)}, args: process.argv.slice(2) }));\n`;
}

// Points `current` at a version, the way Orca does: the file holds the hash.
export async function setCurrent(home: string, hash: string): Promise<void> {
  await writeFile(join(keyFolder(home), "current"), hash);
}

// Orca deletes a version it no longer uses.
export async function removeCopy(home: string, hash: string): Promise<void> {
  await rm(join(keyFolder(home), hash), { recursive: true, force: true });
}
