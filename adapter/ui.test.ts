import "../test-support/dom.ts";
import assert from "node:assert/strict";
import test from "node:test";
import { createElement as h } from "react";
import { act } from "react";
import { mount } from "../test-support/mount.tsx";
import { fakeOrcaHost } from "../test-support/orca-fakes.ts";
import { copyText, Icon, Markdown, Modal, pageDocument, type PageTarget, ToastHost, useToast } from "@getpaseo/plugin/client/ui";

async function render(element: ReturnType<typeof h>) {
  const view = await mount(element, { client: false, settleMs: 0 });
  return { container: view.container, rerender: (next: ReturnType<typeof h>) => view.rerender(next, 0), unmount: view.unmount };
}

// The panel's global `orca`, recording what the UI asks of it.
function stubOrca() {
  const calls: unknown[][] = [];
  (globalThis as Record<string, unknown>).orca = {
    plugin: { request: async (...args: unknown[]) => void calls.push(["request", ...args]) },
    // Recorded through the fake's onCall (#304), its answers realistic:
    // shell.openExternal is a void host method, scripted to resolve as Orca's
    // own call does; anything else the UI asked of the host would refuse.
    host: fakeOrcaHost({ workspaces: [], allowWorkerCalls: true, onCall: (method, params) => void calls.push(params === undefined ? ["host", method] : ["host", method, params]), answers: { "shell.openExternal": () => undefined } }).host,
    settings: { get: async () => undefined, set: async () => {}, onDidChange: () => ({ dispose() {} }) },
    on: () => ({ dispose() {} }),
  };
  return calls;
}

test("an icon upstream names draws, and an unknown one draws nothing", async () => {
  const known = await render(h(Icon, { name: "ListChecks", size: 14, color: "red" }));
  assert.ok(known.container.querySelector("svg"));
  const unknown = await render(h(Icon, { name: "NoSuchIcon", size: 14, color: "red" }));
  assert.equal(unknown.container.innerHTML, "");
});

test("a modal shows its title while open, and closes on Escape and on its backdrop", async () => {
  const changes: boolean[] = [];
  const view = await render(h(Modal, { title: "Ticket 01", open: true, onOpenChange: (open: boolean) => void changes.push(open), children: h(Modal.Content, { children: h("span", null, "Body") }) }));
  assert.match(document.body.textContent ?? "", /Ticket 01/);
  assert.match(document.body.textContent ?? "", /Body/);
  await act(async () => void document.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true })));
  const backdrop = document.querySelector("[data-modal-backdrop]") as HTMLElement;
  await act(async () => void backdrop.dispatchEvent(new MouseEvent("click", { bubbles: true })));
  assert.deepEqual(changes, [false, false]);
  await view.rerender(h(Modal, { title: "Ticket 01", open: false, onOpenChange: () => {}, children: "Body" }));
  assert.doesNotMatch(document.body.textContent ?? "", /Ticket 01/);
  await view.unmount();
});

test("a modal moves focus inside, marks the background inert, and restores its opener", async () => {
  const background = document.createElement("main");
  background.setAttribute("inert", "");
  background.setAttribute("aria-hidden", "false");
  document.body.append(background);
  const opener = document.createElement("button");
  opener.textContent = "Open";
  background.append(opener);
  opener.focus();

  const view = await render(h(Modal, {
    title: "Focus dialog", open: true, onOpenChange: () => {},
    children: h(Modal.Content, { children: h("button", null, "First control") }),
  }));
  try {
    const dialog = document.querySelector('[role="dialog"]') as HTMLElement;
    assert.ok(dialog.contains(document.activeElement));
    assert.equal((document.activeElement as HTMLElement).getAttribute("aria-label"), "Close");
    assert.notEqual(document.activeElement, opener);
    assert.equal(dialog.getAttribute("aria-modal"), "true");
    assert.equal(dialog.style.outline, "none", "the dialog container draws no focus ring of its own");
    assert.equal(background.hasAttribute("inert"), true);
    assert.equal(background.getAttribute("aria-hidden"), "true");

    await view.rerender(h(Modal, { title: "Focus dialog", open: false, onOpenChange: () => {}, children: "Body" }));
    assert.equal(document.activeElement, opener);
    assert.equal(background.hasAttribute("inert"), true);
    assert.equal(background.getAttribute("aria-hidden"), "false");
  } finally {
    await view.unmount();
    background.remove();
  }
});

test("Tab wraps in both directions within the active modal", async () => {
  const view = await render(h(Modal, {
    title: "Keyboard dialog", open: true, onOpenChange: () => {},
    children: h(Modal.Content, { children: h("div", null, h("button", null, "First"), h("button", null, "Last")) }),
  }));
  const dialog = document.querySelector('[role="dialog"]') as HTMLElement;
  const candidates = [...dialog.querySelectorAll<HTMLElement>('button, [role="button"], [tabindex]:not([tabindex="-1"])')];
  const first = candidates[0]!;
  const last = candidates.at(-1)!;
  const tab = new KeyboardEvent("keydown", { key: "Tab", bubbles: true, cancelable: true });
  act(() => {
    last.focus();
    document.dispatchEvent(tab);
  });
  assert.equal(document.activeElement, first);
  assert.equal(tab.defaultPrevented, true);

  const reverseTab = new KeyboardEvent("keydown", { key: "Tab", shiftKey: true, bubbles: true, cancelable: true });
  act(() => {
    first.focus();
    document.dispatchEvent(reverseTab);
  });
  assert.equal(document.activeElement, last);
  assert.equal(reverseTab.defaultPrevented, true);
  await view.unmount();
});

test("only the top modal consumes Escape, restores focus, and survives callback rerenders", async () => {
  const changes: string[] = [];
  const onOuter = () => { changes.push("outer"); };
  const onInner = () => { changes.push("inner"); };
  const dialogs = (innerOpen: boolean, outerChanged = onOuter, innerChanged = onInner) => h("div", null,
    h(Modal, { title: "Outer", open: true, onOpenChange: outerChanged, children: h(Modal.Content, { children: h("button", null, "Outer action") }) }),
    h(Modal, { title: "Inner", open: innerOpen, onOpenChange: innerChanged, children: h(Modal.Content, { children: h("button", null, "Inner action") }) }),
  );
  const view = await render(dialogs(false));
  const outerAction = [...document.querySelectorAll('[role="dialog"] button')].find((button) => button.textContent === "Outer action") as HTMLElement;
  act(() => outerAction.focus());
  await view.rerender(dialogs(true));
  const innerAction = [...document.querySelectorAll<HTMLElement>('[role="dialog"] button')].find((button) => button.textContent === "Inner action");
  const innerDialog = [...document.querySelectorAll<HTMLElement>('[role="dialog"]')].find((dialog) => dialog.getAttribute("aria-label") === "Inner")!;
  const outerDialog = [...document.querySelectorAll<HTMLElement>('[role="dialog"]')].find((dialog) => dialog.getAttribute("aria-label") === "Outer")!;
  const innerClose = innerDialog.querySelector<HTMLElement>('[aria-label="Close"]')!;
  const innerTab = new KeyboardEvent("keydown", { key: "Tab", bubbles: true, cancelable: true });
  act(() => {
    innerAction?.focus();
    innerAction?.dispatchEvent(innerTab);
  });
  assert.equal(document.activeElement, innerClose);
  assert.equal(innerTab.defaultPrevented, true);
  const event = new KeyboardEvent("keydown", { key: "Escape", bubbles: true, cancelable: true });
  let bubbled = false;
  document.body.addEventListener("keydown", () => { bubbled = true; }, { once: true });
  innerAction?.dispatchEvent(event);
  assert.deepEqual(changes, ["inner"]);
  assert.equal(event.defaultPrevented, true);
  assert.equal(bubbled, false);

  await view.rerender(dialogs(false, () => { changes.push("outer-rerender"); }, () => { changes.push("inner-rerender"); }));
  assert.equal(document.activeElement, outerAction);
  assert.equal(outerDialog.parentElement?.hasAttribute("inert"), false);
  assert.equal(outerDialog.parentElement?.getAttribute("aria-hidden"), null);
  await view.rerender(dialogs(false, () => { changes.push("outer-new"); }, () => {}));
  assert.equal(document.activeElement, outerAction);
  await view.unmount();
});

test("closing a modal tolerates an opener removed from the document", async () => {
  const opener = document.createElement("button");
  document.body.append(opener);
  opener.focus();
  const view = await render(h(Modal, { title: "Removed opener", open: true, onOpenChange: () => {}, children: "Body" }));
  opener.remove();
  await view.rerender(h(Modal, { title: "Removed opener", open: false, onOpenChange: () => {}, children: "Body" }));
  assert.equal(document.querySelector('[role="dialog"]'), null);
  await view.unmount();
});

test("closing a remaining nested modal restores the opener after its outer layer was removed", async () => {
  const opener = document.createElement("button");
  opener.textContent = "Background opener";
  document.body.append(opener);
  opener.focus();
  const dialogs = (outerOpen: boolean, innerOpen: boolean) => h("div", null,
    h(Modal, { title: "Outer layer", open: outerOpen, onOpenChange: () => {}, children: h(Modal.Content, { children: h("button", null, "Outer action") }) }),
    h(Modal, { title: "Inner layer", open: innerOpen, onOpenChange: () => {}, children: h(Modal.Content, { children: h("button", null, "Inner action") }) }),
  );
  const view = await render(dialogs(true, false));
  try {
    const outerAction = [...document.querySelectorAll<HTMLElement>('[role="dialog"] button')].find((button) => button.textContent === "Outer action")!;
    act(() => outerAction.focus());
    await view.rerender(dialogs(true, true));
    await view.rerender(dialogs(false, true));
    assert.equal(document.querySelector('[aria-label="Inner layer"]') !== null, true);
    await view.rerender(dialogs(false, false));
    assert.equal(document.activeElement, opener);
  } finally {
    await view.unmount();
    opener.remove();
  }
});

test("body children added during a modal are hidden and inert, then regain their prior attributes", async () => {
  const view = await render(h(Modal, { title: "Body observer", open: true, onOpenChange: () => {}, children: "Body" }));
  const removedWhileOpen = document.createElement("aside");
  removedWhileOpen.setAttribute("inert", "");
  removedWhileOpen.setAttribute("aria-hidden", "false");
  const keptUntilClose = document.createElement("aside");
  keptUntilClose.setAttribute("aria-hidden", "mixed");
  try {
    await act(async () => {
      document.body.append(removedWhileOpen);
      await Promise.resolve();
    });
    assert.equal(removedWhileOpen.getAttribute("aria-hidden"), "true");
    await act(async () => {
      removedWhileOpen.remove();
      await Promise.resolve();
    });
    assert.equal(removedWhileOpen.hasAttribute("inert"), true);
    assert.equal(removedWhileOpen.getAttribute("aria-hidden"), "false");

    await act(async () => {
      document.body.append(keptUntilClose);
      await Promise.resolve();
    });
    assert.equal(keptUntilClose.hasAttribute("inert"), true);
    assert.equal(keptUntilClose.getAttribute("aria-hidden"), "true");
    await view.rerender(h(Modal, { title: "Body observer", open: false, onOpenChange: () => {}, children: "Body" }));
    assert.equal(keptUntilClose.hasAttribute("inert"), false);
    assert.equal(keptUntilClose.getAttribute("aria-hidden"), "mixed");
  } finally {
    await view.unmount();
    removedWhileOpen.remove();
    keptUntilClose.remove();
  }
});

test("hidden controls and hidden ancestors are excluded from focus and Tab boundaries", async () => {
  const view = await render(h(Modal, {
    title: "Visibility dialog", open: true, onOpenChange: () => {},
    children: h(Modal.Content, { children: h("div", null,
      h("div", { style: { display: "none" } }, h("button", null, "Hidden first")),
      h("button", null, "Visible first"),
      h("button", null, "Visible last"),
      h("div", { style: { visibility: "hidden" } }, h("button", null, "Hidden last")),
    ) }),
  }));
  try {
    const dialog = document.querySelector('[role="dialog"]') as HTMLElement;
    const hiddenFirst = [...dialog.querySelectorAll<HTMLElement>("button")].find((button) => button.textContent === "Hidden first")!;
    const visibleLast = [...dialog.querySelectorAll<HTMLElement>("button")].find((button) => button.textContent === "Visible last")!;
    assert.equal(dialog.contains(document.activeElement), true);
    assert.equal(document.activeElement !== hiddenFirst, true);

    const tab = new KeyboardEvent("keydown", { key: "Tab", bubbles: true, cancelable: true });
    act(() => {
      visibleLast.focus();
      document.dispatchEvent(tab);
    });
    assert.equal(document.activeElement === dialog.querySelector('[aria-label="Close"]'), true);
    assert.equal(tab.defaultPrevented, true);

    const reverseTab = new KeyboardEvent("keydown", { key: "Tab", shiftKey: true, bubbles: true, cancelable: true });
    act(() => {
      (dialog.querySelector('[aria-label="Close"]') as HTMLElement).focus();
      document.dispatchEvent(reverseTab);
    });
    assert.equal(document.activeElement === visibleLast, true);
    assert.equal(reverseTab.defaultPrevented, true);
  } finally {
    await view.unmount();
  }
});

test("autofocus skips a CSS-hidden target", async () => {
  const view = await render(h(Modal, {
    title: "Hidden autofocus", open: true, onOpenChange: () => {},
    children: h(Modal.Content, { children: h("div", null,
      h("div", { style: { display: "none" }, dangerouslySetInnerHTML: { __html: "<button autofocus>Hidden autofocus</button>" } }),
      h("button", null, "Visible action"),
    ) }),
  }));
  try {
    const dialog = document.querySelector('[role="dialog"]') as HTMLElement;
    const hiddenAutofocus = dialog.querySelector<HTMLElement>("[autofocus]")!;
    const close = dialog.querySelector<HTMLElement>('[aria-label="Close"]')!;
    assert.equal(hiddenAutofocus.hasAttribute("autofocus"), true);
    assert.equal(document.activeElement === close, true);
  } finally {
    await view.unmount();
  }
});

test("Markdown renders formatting and drops scripts and event handlers", async () => {
  const view = await render(h(Markdown, null, "**bold** <script>window.hacked = 1</script> <img src=\"x.png\" onerror=\"window.hacked = 1\"> [web](https://example.com)"));
  assert.ok(view.container.querySelector("strong"));
  assert.equal(view.container.querySelector("script"), null);
  assert.equal(view.container.querySelector("img")?.getAttribute("onerror"), null);
  assert.equal((globalThis as Record<string, unknown>).hacked, undefined);
});

// Sanitizer checks read the tree the browser built, not the HTML string: a
// payload that survives as text but re-parses into live markup is caught too.
// Live tags are the ones that load, run, submit or navigate; `unsafe` flags a
// URL attribute, and any event handler or SMIL `attributeName="href"` is live.
// A bare button, textarea or select does nothing without a form, so only the
// page's forbid list (which removes them) counts them.
const LIVE_TAGS = ["script", "style", "iframe", "frame", "frameset", "object", "embed", "applet", "form", "input", "meta", "link", "base"];
const URL_ATTRS = new Set(["href", "src", "action", "formaction", "srcdoc", "data", "poster", "background", "srcset", "ping", "codebase", "dynsrc", "lowsrc"]);
function liveLeftovers(root: ParentNode, unsafe: (value: string, attr: string) => boolean, tags = LIVE_TAGS): string[] {
  const found: string[] = [];
  for (const node of root.querySelectorAll("*")) {
    const tag = node.localName;
    const csp = tag === "meta" && node.getAttribute("http-equiv") === "Content-Security-Policy";
    if (tags.includes(tag) && !csp) found.push(`<${tag}>`);
    if (node.getAttribute("attributename")?.toLowerCase().includes("href")) found.push(`${tag} attributeName=href`);
    for (const attr of [...node.attributes]) {
      if (attr.localName.toLowerCase().startsWith("on")) found.push(`${tag} ${attr.name}`);
      else if (URL_ATTRS.has(attr.localName.toLowerCase()) && unsafe(attr.value.replace(/[\u0000- \u007f-\u009f]/g, "").toLowerCase(), attr.name)) {
        found.push(`${tag} ${attr.name}=${attr.value}`);
      }
    }
  }
  return found;
}
// Markdown keeps `data:image/*` on an image's src (DOMPurify's DATA_URI_TAGS):
// an image cannot run script. Every other data: URL is out.
const unsafeMarkdownUrl = (value: string, attr: string) =>
  /^(?:javascript|vbscript):/.test(value) || (value.startsWith("data:") && !(attr === "src" && value.startsWith("data:image/")));
const unsafePageUrl = (value: string, attr: string) => !(attr === "src" && value.startsWith("data:"));
const PAGE_TAGS = [...LIVE_TAGS.filter((tag) => tag !== "style"), "button", "textarea", "select", "option", "optgroup", "datalist", "output"];

const MARKDOWN_RAW_HTML = [
  '<svg onload="window.hacked = 1"><circle r="1"/></svg>',
  '<details open ontoggle="window.hacked = 1"><summary>x</summary></details>',
  '<form action="javascript:window.hacked = 1"><button formaction="javascript:window.hacked = 1">go</button></form>',
  '<input autofocus onfocus="window.hacked = 1">',
  "<style>@import url(https://example.com/x.css);</style><p>after</p>",
  '<meta http-equiv="refresh" content="0;url=https://example.com/">',
  '<link rel="stylesheet" href="https://example.com/x.css">',
  '<base href="https://example.com/">',
  '<iframe srcdoc="<script>window.hacked = 1</script>"></iframe>',
  '<object data="javascript:window.hacked = 1"></object>',
  '<embed src="data:text/html,<script>window.hacked=1</script>">',
  '<math href="javascript:window.hacked = 1"><mi>x</mi></math>',
  '<svg><a xlink:href="javascript:window.hacked = 1"><text>click</text></a></svg>',
  '<svg><animate attributeName="href" values="javascript:window.hacked = 1"/><a><text>x</text></a></svg>',
  '<svg><set attributeName="href" to="javascript:window.hacked = 1"/><a><text>x</text></a></svg>',
];

// Mutation-XSS shapes: markup that a sanitizer sees as inert text (a comment,
// an attribute value, raw-text or foreign content) and a browser re-parses live.
const MARKDOWN_MUTATION = [
  '<noscript><p title="</noscript><img src=x onerror=window.hacked=1>">',
  '<math><mtext><table><mglyph><style><!--</style><img title="--&gt;&lt;img src=1 onerror=window.hacked=1&gt;">',
  "<form><math><mtext></form><form><mglyph><style></math><img src onerror=window.hacked=1>",
  '<svg></p><style><a id="</style><img src=1 onerror=window.hacked=1>">',
  "<svg><style><img src=x onerror=window.hacked=1></style></svg>",
  '<math><mi><mtext><table><mglyph><svg><mtext><textarea><path id="</textarea><img src onerror=window.hacked=1>">',
  '<xmp><p title="</xmp><img src=x onerror=window.hacked=1>">',
  '<iframe><p title="</iframe><img src=x onerror=window.hacked=1>">',
  '<textarea><img title="</textarea><img src=x onerror=window.hacked=1>">',
  "<template><style></template><img src=x onerror=window.hacked=1>",
];

const MARKDOWN_URLS = [
  "[a](javascript:window.hacked=1)",
  "[b](JaVaScRiPt:window.hacked=1)",
  "[c](&#106;avascript:window.hacked=1)",
  "[d](java&#x09;script:window.hacked=1)",
  "[e](data:text/html;base64,PHNjcmlwdD53aW5kb3cuaGFja2VkPTE8L3NjcmlwdD4=)",
  "![f](data:image/svg+xml,%3Csvg%20onload%3D%22window.hacked%3D1%22%2F%3E)",
  "[g](vbscript:msgbox)",
  '<a href="javascript:window.hacked=1">h</a>',
  '<a href=" javascript:window.hacked=1">i</a>',
  '<img src="x" srcset="javascript:window.hacked=1 1x">',
];

test("the leftover check finds live markup and passes a clean tree", () => {
  const parse = (html: string) => new DOMParser().parseFromString(html, "text/html");
  assert.deepEqual(liveLeftovers(parse('<a href="javascript:x">y</a><svg onload="1"></svg>'), unsafeMarkdownUrl), ["a href=javascript:x", "svg onload"]);
  assert.deepEqual(liveLeftovers(parse('<p><a href="https://example.com/">ok</a></p>'), unsafeMarkdownUrl), []);
});

test("Markdown leaves no live markup from raw HTML payloads", async () => {
  for (const payload of MARKDOWN_RAW_HTML) {
    const view = await render(h(Markdown, null, payload));
    try {
      assert.deepEqual(liveLeftovers(view.container, unsafeMarkdownUrl), [], payload);
      assert.deepEqual(liveLeftovers(new DOMParser().parseFromString(view.container.innerHTML, "text/html"), unsafeMarkdownUrl), [], `re-parsed: ${payload}`);
    } finally {
      await view.unmount();
    }
  }
  // The control: formatting and a safe link still render.
  const kept = await render(h(Markdown, null, "**kept** [ok](https://example.com/)"));
  assert.ok(kept.container.querySelector("strong"));
  assert.equal(kept.container.querySelector("a")?.getAttribute("href"), "https://example.com/");
  await kept.unmount();
});

test("Markdown leaves no mutation-XSS payload live after the browser re-parses it", async () => {
  for (const payload of MARKDOWN_MUTATION) {
    const view = await render(h(Markdown, null, payload));
    try {
      assert.deepEqual(liveLeftovers(view.container, unsafeMarkdownUrl), [], payload);
      assert.deepEqual(liveLeftovers(new DOMParser().parseFromString(view.container.innerHTML, "text/html"), unsafeMarkdownUrl), [], `re-parsed: ${payload}`);
    } finally {
      await view.unmount();
    }
  }
});

test("Markdown links and images never carry javascript:, vbscript: or data: URLs", async () => {
  for (const source of MARKDOWN_URLS) {
    const view = await render(h(Markdown, null, source));
    try {
      assert.deepEqual(liveLeftovers(view.container, unsafeMarkdownUrl), [], source);
    } finally {
      await view.unmount();
    }
  }
});

// DOMPurify 3.5 allows `command`, `commandfor` and the popover attributes, so a
// Markdown button could show or close a dialog or popover by id. Markdown has no
// use for a button or those attributes, on any element.
const INVOKER_ATTRS = ["command", "commandfor", "popovertarget", "popovertargetaction"];
const MARKDOWN_INVOKERS = [
  '<button command="show-modal" commandfor="x">Open</button>',
  "<button popovertarget=x>Toggle</button>",
  '<button popovertarget="x" popovertargetaction="show">Show</button>',
  '<div popovertarget="x">Div</div>',
  '<a href="https://example.com/" command="close" commandfor="x">Link</a>',
];

test("Markdown drops buttons and the attributes that drive a dialog or popover", async () => {
  for (const payload of MARKDOWN_INVOKERS) {
    const view = await render(h(Markdown, null, payload));
    try {
      assert.equal(view.container.querySelector("button"), null, payload);
      const kept = [...view.container.querySelectorAll("*")].flatMap((node) =>
        INVOKER_ATTRS.filter((attr) => node.hasAttribute(attr)).map((attr) => `${node.localName} ${attr}`),
      );
      assert.deepEqual(kept, [], payload);
    } finally {
      await view.unmount();
    }
  }
  // The control: ordinary report Markdown still renders.
  const control = await render(h(Markdown, null, "# Report\n\n- one\n- two\n\n*soft* **bold** `code` [link](https://example.com/)"));
  try {
    assert.ok(control.container.querySelector("h1"));
    assert.equal(control.container.querySelectorAll("li").length, 2);
    assert.ok(control.container.querySelector("em"));
    assert.ok(control.container.querySelector("strong"));
    assert.equal(control.container.querySelector("code")?.textContent, "code");
    assert.equal(control.container.querySelector("a")?.getAttribute("href"), "https://example.com/");
  } finally {
    await control.unmount();
  }
});

test("a report's page keeps nothing that can navigate, submit, run or fetch", () => {
  const report = [
    '<!doctype html><html><head><base href="https://example.com/"><meta http-equiv="refresh" content="0;url=https://example.com/">',
    '<link rel="stylesheet" href="https://example.com/x.css"><script>window.hacked=1</script></head>',
    '<body onload="window.hacked=1"><h1 id="top">Report</h1><a href="https://example.com/">link</a>',
    '<img src="https://example.com/x.png" onerror="window.hacked=1">',
    '<form action="https://example.com/"><input name="q"><button formaction="https://example.com/">go</button></form>',
    '<iframe src="https://example.com/"></iframe><object data="https://example.com/x.swf"></object><embed src="https://example.com/x">',
    '<svg><a xlink:href="https://example.com/"><text>x</text></a><animate attributeName="href" values="javascript:window.hacked=1"/>',
    '<set attributeName="href" to="javascript:window.hacked=1"/></svg>',
    '<math href="javascript:window.hacked=1"><mi>m</mi></math><template><img src="https://example.com/t.png"></template>',
    "</body></html>",
  ].join("");
  const out = pageDocument(report);
  const doc = new DOMParser().parseFromString(out, "text/html");
  assert.deepEqual(liveLeftovers(doc, unsafePageUrl, PAGE_TAGS), []);
  assert.equal(doc.querySelector("h1")?.textContent, "Report", "the report's own text stays");
  const policies = [...doc.querySelectorAll("meta")].filter((meta) => meta.getAttribute("http-equiv") === "Content-Security-Policy");
  assert.equal(policies.length, 1, "exactly one policy, the panel's own");
  assert.equal(doc.head.firstElementChild, policies[0], "the policy comes first");
});

test("a report's page survives mutation-XSS payloads without live markup", () => {
  for (const payload of MARKDOWN_MUTATION) {
    const out = pageDocument(payload);
    const doc = new DOMParser().parseFromString(out, "text/html");
    assert.deepEqual(liveLeftovers(doc, unsafePageUrl, PAGE_TAGS), [], payload);
    assert.deepEqual(liveLeftovers(new DOMParser().parseFromString(doc.body.innerHTML, "text/html"), unsafePageUrl, PAGE_TAGS), [], `re-parsed: ${payload}`);
  }
});

test("a Markdown link opens on the web through Orca, and a local file through the worker", async () => {
  const calls = stubOrca();
  const view = await render(h(Markdown, null, "[web](https://example.com/a) [file](/repo/shots/after.png)"));
  const links = [...view.container.querySelectorAll("a")];
  const web = links[0]!;
  const file = links[1]!;
  await act(async () => void web.dispatchEvent(new MouseEvent("click", { bubbles: true, cancelable: true })));
  await act(async () => void file.dispatchEvent(new MouseEvent("click", { bubbles: true, cancelable: true })));
  assert.deepEqual(calls, [
    ["host", "shell.openExternal", { url: "https://example.com/a" }],
    ["request", "adapter.open-file", { path: "/repo/shots/after.png" }],
  ]);
});

test("Markdown line and range fragments open only the file and explain that line jumps are unsupported", async () => {
  const calls = stubOrca();
  const view = await render(h("div", null, h(Markdown, null, "[line](notes.md#L12) [range](notes.md#L12-L18)"), h(ToastHost)));
  const links = [...view.container.querySelectorAll("a")];
  const line = links[0]!;
  const range = links[1]!;
  await act(async () => void line.dispatchEvent(new MouseEvent("click", { bubbles: true, cancelable: true })));
  await act(async () => void range.dispatchEvent(new MouseEvent("click", { bubbles: true, cancelable: true })));
  assert.deepEqual(calls, [
    ["request", "adapter.open-file", { path: "notes.md" }],
    ["request", "adapter.open-file", { path: "notes.md" }],
  ]);
  assert.match(view.container.textContent ?? "", /can't jump to a line/i);
  assert.match(view.container.textContent ?? "", /The file opened, but Orca can't jump to a line yet/i);
});

test("Markdown paths decode encoded hashes, spaces and Unicode after splitting fragments", async () => {
  const calls = stubOrca();
  const view = await render(h(Markdown, null, "[hash](hash%23name.md#L4) [space](a%20b.md) [unicode](caf%C3%A9.md) [query](notes.md?view=raw#L9)"));
  for (const link of view.container.querySelectorAll("a")) {
    await act(async () => void link.dispatchEvent(new MouseEvent("click", { bubbles: true, cancelable: true })));
  }
  assert.deepEqual(calls, [
    ["request", "adapter.open-file", { path: "hash#name.md" }],
    ["request", "adapter.open-file", { path: "a b.md" }],
    ["request", "adapter.open-file", { path: "café.md" }],
    ["request", "adapter.open-file", { path: "notes.md" }],
  ]);
});

test("file URLs and HTML fragments identify their file without passing fragments", async () => {
  const calls = stubOrca();
  const { setPageOpener } = await import("@getpaseo/plugin/client/ui");
  const pages: PageTarget[] = [];
  setPageOpener((target) => pages.push(target));
  const view = await render(h(Markdown, null, "[file](file:///repo/notes%20%C3%A9.md#L7) [page](file:///repo/out/report.html#section)"));
  const links = [...view.container.querySelectorAll("a")];
  const file = links[0]!;
  const page = links[1]!;
  await act(async () => void file.dispatchEvent(new MouseEvent("click", { bubbles: true, cancelable: true })));
  await act(async () => void page.dispatchEvent(new MouseEvent("click", { bubbles: true, cancelable: true })));
  assert.deepEqual(calls, [["request", "adapter.open-file", { path: "/repo/notes é.md" }]]);
  assert.deepEqual(pages, ["/repo/out/report.html"]);
  setPageOpener(null);
});

test("web links keep their query and fragment, while same-document anchors stay in their Markdown container", async () => {
  const calls = stubOrca();
  const view = await render(h("div", null,
    h(Markdown, null, "[web](https://example.com/a?mode=1#part) [jump](#same-heading)\n\n## Same heading\n\n## Same heading"),
    h(Markdown, null, "[jump](#same-heading)\n\n## Same heading"),
    h(Markdown, null, "[jump](#plain)\n\n<h2>Plain</h2><h2>Plain</h2>"),
  ));
  const headings = [...view.container.querySelectorAll(".orca-md h2")];
  assert.equal(new Set(headings.slice(0, 2).map((heading) => heading.id)).size, 2);
  assert.deepEqual(headings.slice(3).map((heading) => heading.id), ["plain", "plain-1"]);
  const scrolled: Element[] = [];
  for (const heading of headings) (heading as HTMLElement).scrollIntoView = () => scrolled.push(heading);
  const jumps = [...view.container.querySelectorAll(".orca-md a")].slice(0, 2);
  const web = jumps[0]!;
  const firstJump = jumps[1]!;
  const secondJump = [...view.container.querySelectorAll(".orca-md a")][2]!;
  const thirdJump = [...view.container.querySelectorAll(".orca-md a")][3]!;
  await act(async () => void web.dispatchEvent(new MouseEvent("click", { bubbles: true, cancelable: true })));
  await act(async () => void firstJump.dispatchEvent(new MouseEvent("click", { bubbles: true, cancelable: true })));
  await act(async () => void secondJump.dispatchEvent(new MouseEvent("click", { bubbles: true, cancelable: true })));
  await act(async () => void thirdJump.dispatchEvent(new MouseEvent("click", { bubbles: true, cancelable: true })));
  assert.deepEqual(calls, [["host", "shell.openExternal", { url: "https://example.com/a?mode=1#part" }]]);
  assert.deepEqual(scrolled, [headings[0], headings[2], headings[3]]);
});

test("copyText uses the clipboard, falls back to a selected textarea, and rejects when both fail", async () => {
  const clipboard = { writeText: async () => Promise.reject(new Error("Document is not focused")) };
  Object.defineProperty(globalThis.navigator, "clipboard", { value: clipboard, configurable: true });
  let copied = true;
  (document as unknown as { execCommand: () => boolean }).execCommand = () => copied;
  await copyText("Q2 B");
  copied = false;
  await assert.rejects(copyText("Q2 B"));
});

test("a toast shows its message in the toast host", async () => {
  function Shows() {
    const toast = useToast();
    return h("button", { onClick: () => toast.show("Installed the command", { variant: "success" }) }, "go");
  }
  const view = await render(h("div", null, h(Shows), h(ToastHost)));
  await act(async () => void view.container.querySelector("button")!.dispatchEvent(new MouseEvent("click", { bubbles: true })));
  assert.match(view.container.textContent ?? "", /Installed the command/);
});

// #59: a routine toast is announced politely, a failure assertively, and the
// visible bubble is hidden from the reader so a message is heard once.
test("toasts announce routine feedback politely and failures assertively, once", async () => {
  function Shows() {
    const toast = useToast();
    return h("div", null,
      h("button", { id: "routine", onClick: () => toast.show("Copied the run recap", { variant: "success" }) }, "copy"),
      h("button", { id: "failure", onClick: () => toast.error("Copying isn't available here") }, "fail"),
    );
  }
  const view = await render(h("div", null, h(Shows), h(ToastHost)));
  // The live regions sit in a body-level layer so #43's modal isolation cannot
  // hide them; query the document, not the panel root.
  const polite = () => document.querySelector('[aria-live="polite"]')!;
  const assertive = () => document.querySelector('[aria-live="assertive"]')!;
  assert.ok(polite(), "a polite live region is always mounted");
  assert.ok(assertive(), "an assertive live region is always mounted");
  assert.equal(polite().getAttribute("role"), "status");
  assert.equal(assertive().getAttribute("role"), "alert");

  await act(async () => void view.container.querySelector<HTMLElement>("#routine")!.click());
  assert.match(polite().textContent ?? "", /Copied the run recap/);
  assert.doesNotMatch(assertive().textContent ?? "", /Copied the run recap/);
  const bubble = [...view.container.querySelectorAll('[aria-hidden="true"]')].find((node) => /Copied the run recap/.test(node.textContent ?? ""));
  assert.ok(bubble, "the visible bubble is hidden so the live region is the only announcement");

  // A routine update must not slip into the assertive region, and a failure must.
  await act(async () => void view.container.querySelector<HTMLElement>("#failure")!.click());
  assert.match(assertive().textContent ?? "", /Copying isn't available here/);
  assert.doesNotMatch(polite().textContent ?? "", /Copying isn't available here/);
});

// A poll re-renders the host with no new feedback: its live regions stay put.
test("re-rendering the toast host announces nothing new", async () => {
  const view = await render(h("div", null, h(ToastHost)));
  const before = document.querySelector('[aria-live="polite"]')!.textContent;
  await view.rerender(h("div", null, h(ToastHost)));
  assert.equal(document.querySelector('[aria-live="polite"]')!.textContent, before);
  await view.unmount();
});

// #59 fix round 1: the toast host sits in the panel root, which #43 makes inert
// and aria-hidden while a dialog is open. Its live regions must live outside
// that hidden subtree, or feedback raised inside the dialog is never announced.
test("a toast raised with a dialog open announces from outside the hidden background", async () => {
  function Shows() {
    const toast = useToast();
    return h("div", null,
      h("button", { id: "under-dialog", onClick: () => toast.show("Copied from the dialog", { variant: "success" }) }, "copy"),
      h(Modal, { title: "Story", open: true, onOpenChange: () => {}, children: h(Modal.Content, { children: h("button", { id: "dialog-action" }, "Dialog action") }) }),
      h(ToastHost),
    );
  }
  const view = await render(h(Shows));
  try {
    assert.equal(view.container.getAttribute("aria-hidden"), "true", "the panel behind the dialog is hidden");
    await act(async () => void view.container.querySelector<HTMLElement>("#under-dialog")!.click());
    const live = [...document.querySelectorAll<HTMLElement>('[aria-live="polite"]')].find((node) => /Copied from the dialog/.test(node.textContent ?? ""));
    assert.ok(live, "the toast has a live region");
    assert.equal(live.closest('[aria-hidden="true"], [inert]'), null, "the announcement is outside the hidden subtree");
    assert.equal(document.getElementById("fishbone-progress-live-regions")?.hasAttribute("aria-hidden"), false);
  } finally {
    // Close the dialog before unmounting, so #43's background restoration runs
    // on the normal path even when an assertion above failed.
    await view.rerender(h("div", null, h(ToastHost)));
    await view.unmount();
  }
});

test("a Markdown link to an HTML page opens the panel's preview instead of a tab", async () => {
  const calls = stubOrca();
  const { setPageOpener } = await import("@getpaseo/plugin/client/ui");
  const pages: PageTarget[] = [];
  setPageOpener((target) => pages.push(target));
  const view = await render(h(Markdown, null, "[report](/repo/out/report.html)"));
  await act(async () => void view.container.querySelector("a")!.dispatchEvent(new MouseEvent("click", { bubbles: true, cancelable: true })));
  assert.deepEqual(pages, ["/repo/out/report.html"]);
  assert.deepEqual(calls, []);
  setPageOpener(null);
});

// #12: a link that can't open says so instead of failing without a word.
test("a malformed or refused Markdown link shows a toast", async () => {
  (globalThis as Record<string, unknown>).orca = {
    plugin: { request: async () => ({ opened: false }) },
    // No host method is called here (links go through the worker); the fake
    // refuses any that were, instead of answering undefined (#90, #304).
    host: fakeOrcaHost({ workspaces: [], allowWorkerCalls: true }).host,
    settings: { get: async () => undefined, set: async () => {}, onDidChange: () => ({ dispose() {} }) },
    on: () => ({ dispose() {} }),
  };
  const view = await render(h("div", null, h(Markdown, null, "[bad](docs/100%.md) [gone](/elsewhere/x.md)"), h(ToastHost)));
  const links = [...view.container.querySelectorAll("a")];
  const bad = links[0]!;
  const gone = links[1]!;
  await act(async () => void bad.dispatchEvent(new MouseEvent("click", { bubbles: true, cancelable: true })));
  assert.match(view.container.textContent ?? "", /Couldn't open docs\/100%\.md/);
  await act(async () => void gone.dispatchEvent(new MouseEvent("click", { bubbles: true, cancelable: true })));
  await act(async () => new Promise((resolve) => setTimeout(resolve, 10)));
  assert.match(view.container.textContent ?? "", /Couldn't open \/elsewhere\/x\.md/);
  await view.unmount();
});

// #241: a toast floats over the panel's text, so its card is opaque even when the card colour
// is see-through. The card is the panel's surface0 with surface1 as a gradient layer on top
// (opaqueSurface, client/surfaces.ts), not a bare surface1 that lets the text behind show.
test("a toast's card is opaque: surface0 underneath, surface1 as the gradient layer", async () => {
  function Shows() {
    const toast = useToast();
    return h("button", { onClick: () => toast.show("Copied the run recap", { variant: "success" }) }, "go");
  }
  const view = await render(h("div", null, h(Shows), h(ToastHost)));
  await act(async () => void view.container.querySelector("button")!.dispatchEvent(new MouseEvent("click", { bubbles: true })));
  const message = [...view.container.querySelectorAll("*")].find((node) => node.textContent === "Copied the run recap" && node.children.length === 0);
  const card = message!.parentElement as HTMLElement;
  assert.notEqual(card.style.backgroundColor, "var(--orca-card, var(--orca-background))", "the card is not a bare surface1");
  assert.equal(card.style.backgroundColor, "var(--orca-background)", "the card's background is the opaque surface0");
  assert.match(card.style.backgroundImage, /linear-gradient\(var\(--orca-card, var\(--orca-background\)\), var\(--orca-card, var\(--orca-background\)\)\)/, "surface1 is the gradient layer over it");
  await view.unmount();
});
