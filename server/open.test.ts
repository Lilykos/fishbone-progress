// #307: the size-limit refusals in server/open.ts, with their exact
// `formatBytes` messages. server/progress.test.ts already asserts these paths
// are refused (/too large to preview/, and /720 KiB|too large/); what it does
// not pin is the wording a person reads — the size as written, and the limit
// beside it — so each refusal is spelled out here in full.
import assert from "node:assert/strict";
import { execFile } from "node:child_process";
import { mkdir, mkdtemp, realpath, rm, truncate, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { promisify } from "node:util";
import test, { type TestContext } from "node:test";
import { runCli } from "./cli.ts";
import { MAX_HOST_OPEN_BYTES, MAX_PREVIEW_BYTES, openDeliverable, PIECED_LIMIT_BYTES, previewDeliverable, readDeliverablePiece } from "./open.ts";

// Every dashboard here lives under a throwaway HOME, as in progress.test.ts.
process.env.GIT_CONFIG_GLOBAL = "/dev/null";
process.env.GIT_CONFIG_NOSYSTEM = "1";
const HOME = await realpath(await mkdtemp(join(tmpdir(), "fishbone-progress-open-home-")));
process.env.HOME = HOME;
test.after(() => rm(HOME, { recursive: true, force: true }));

const git = async (cwd: string, ...args: string[]) =>
  (await promisify(execFile)("git", ["-c", "user.name=t", "-c", "user.email=t@t", ...args], { cwd })).stdout;

async function run(t: TestContext) {
  const directory = await realpath(await mkdtemp(join(tmpdir(), "fishbone-progress-open-")));
  t.after(() => rm(directory, { recursive: true, force: true }));
  await git(directory, "init", "-q");
  const cli = async (...argv: string[]) => {
    const out: string[] = [];
    const code = await runCli(argv, { cwd: directory, out: (line) => out.push(line) });
    assert.equal(code, 0, argv.join(" ") + "\n" + out.join("\n"));
  };
  await cli("start", "Open limits");
  return { directory, cli };
}

test("an image just past the inline limit is refused with its size and the 720 KiB limit in the message", async (t) => {
  const w = await run(t);
  await mkdir(join(w.directory, "shots"));
  await writeFile(join(w.directory, "shots", "over.png"), Buffer.alloc(MAX_PREVIEW_BYTES + 1));
  await w.cli("deliverable", "add", "Over", "shots/over.png");
  // 720 KiB + 1 byte reads as 721 KiB: formatBytes rounds up below a MiB.
  await assert.rejects(previewDeliverable(w.directory, "D1"), (error: Error) => {
    assert.equal(error.message, "shots/over.png is 721 KiB, too large to preview here (720 KiB inline image limit).");
    return true;
  });
});

test("an image exactly at the inline limit still previews", async (t) => {
  const w = await run(t);
  await mkdir(join(w.directory, "shots"));
  await writeFile(join(w.directory, "shots", "limit.png"), Buffer.alloc(MAX_PREVIEW_BYTES));
  await w.cli("deliverable", "add", "Limit", "shots/limit.png");
  const preview = await previewDeliverable(w.directory, "D1");
  assert.equal(preview.kind, "image");
  assert.equal(preview.bytes, MAX_PREVIEW_BYTES);
});

test("a video past the pieced limit is refused by preview and by piece, with its size in MiB", async (t) => {
  const w = await run(t);
  await mkdir(join(w.directory, "clips"));
  const clip = join(w.directory, "clips", "huge.mp4");
  await writeFile(clip, Buffer.alloc(0));
  await truncate(clip, PIECED_LIMIT_BYTES.video + 1);
  await w.cli("deliverable", "add", "Huge", "clips/huge.mp4");
  const message = "clips/huge.mp4 is 200.0 MiB, too large to preview.";
  await assert.rejects(previewDeliverable(w.directory, "D1"), (error: Error) => error.message === message);
  await assert.rejects(readDeliverablePiece(w.directory, "D1", 0), (error: Error) => error.message === message);
});

test("a PDF past the host-open limit is refused with its size, the limit, and where to open it instead", async (t) => {
  const w = await run(t);
  await writeFile(join(w.directory, "big.pdf"), "%PDF");
  await truncate(join(w.directory, "big.pdf"), MAX_HOST_OPEN_BYTES + 1);
  await w.cli("deliverable", "add", "Big", "big.pdf");
  const handed: string[] = [];
  await assert.rejects(
    openDeliverable(w.directory, "D1", async (path) => {
      handed.push(path);
    }),
    (error: Error) => {
      assert.equal(
        error.message,
        "big.pdf is 64.0 MiB, too large to hand to its app from here (the limit is 64.0 MiB). Open it from its folder instead.",
      );
      return true;
    },
  );
  assert.deepEqual(handed, [], "nothing past the limit reaches the app that would open it");
});
