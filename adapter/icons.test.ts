import "../test-support/dom.ts";
import assert from "node:assert/strict";
import test from "node:test";
import { createElement as h } from "react";
import { act } from "react";
import { createRoot } from "react-dom/client";
import { Icon } from "@getpaseo/plugin/client/ui";
import { attachmentIcon, type Attachment } from "../shared/attachments.ts";
import { ICONS } from "./icons.ts";

async function render(name: string) {
  const container = document.createElement("div");
  document.body.append(container);
  const root = createRoot(container);
  await act(async () => root.render(h(Icon, { name })));
  return { container, unmount: () => act(async () => root.unmount()) };
}

test("every attachment icon mapping has a registered glyph", () => {
  const cases: Array<[string, Attachment, string]> = [
    ["image preview", { ref: "D1", title: "Image", path: "image.png" }, "Image"],
    ["video preview", { ref: "D2", title: "Video", path: "video.mp4" }, "Video"],
    ["PDF preview", { ref: "D3", title: "PDF", path: "report.pdf" }, "BookOpenText"],
    ["text preview", { ref: "D4", title: "Text", path: "notes.md" }, "FileText"],
    ["HTML preview", { ref: "D5", title: "HTML", path: "page.html" }, "FileCode"],
    ["file kind", { ref: "D6", title: "File", path: "data.bin", kind: "file" }, "File"],
    ["folder kind", { ref: "D7", title: "Folder", path: "reports/", kind: "folder" }, "Folder"],
    ["report kind", { ref: "D8", title: "Report", path: "report.md", kind: "report" }, "FileChartColumn"],
    ["screenshot kind", { ref: "D9", title: "Screenshot", path: "screen.png", kind: "screenshot" }, "Image"],
    ["link kind", { ref: "D10", title: "Link", url: "https://example.com" , kind: "link" }, "Globe"],
    ["URL fallback", { ref: "Q1.1", title: "Web", url: "https://example.com" }, "Globe"],
    ["missing path fallback", { ref: "Q1.2", title: "Missing" }, "File"],
    ["folder path fallback", { ref: "Q1.3", title: "Folder", path: "reports/" }, "Folder"],
    ["unknown extension fallback", { ref: "Q1.4", title: "Unknown", path: "archive.bin" }, "File"],
  ];

  for (const [label, attachment, expected] of cases) {
    const name = attachmentIcon(attachment);
    assert.equal(name, expected, label);
    assert.ok(name in ICONS, `${label} maps to unregistered icon ${name}`);
  }
});

test("new deliverable glyphs render, while unknown icons draw nothing", async () => {
  for (const name of ["Image", "Video", "FileCode", "File", "FileChartColumn", "Globe"]) {
    const view = await render(name);
    assert.ok(view.container.querySelector("svg"), `${name} should render an SVG glyph`);
    await view.unmount();
  }

  const unknown = await render("NoSuchIcon");
  assert.equal(unknown.container.innerHTML, "");
  await unknown.unmount();
});
