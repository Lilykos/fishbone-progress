// Headless Chrome must never reach the owner's login keychain (#266): on macOS an
// unmocked keychain raises "Chrome Safe Storage" prompts during the browser checks.
// The launch args are checked without starting Chrome.
import assert from "node:assert/strict";
import test from "node:test";
import { chromeLaunchArgs } from "./browser.ts";

test("headless Chrome launches with a mock keychain and a basic password store", () => {
  const args = chromeLaunchArgs("/tmp/profile-x");
  assert.ok(args.includes("--use-mock-keychain"), "missing --use-mock-keychain");
  assert.ok(args.includes("--password-store=basic"), "missing --password-store=basic");
  assert.ok(args.includes("--user-data-dir=/tmp/profile-x"), "missing the temp profile");
});
