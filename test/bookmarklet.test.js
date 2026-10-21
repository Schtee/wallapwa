"use strict";

const test = require("node:test");
const assert = require("node:assert");
const fs = require("node:fs");
const path = require("node:path");
const { JSDOM } = require("jsdom");

const ROOT = path.join(__dirname, "..");

const FIXTURE = `<!DOCTYPE html>
<html lang="en">
<head><title>Rendered Page</title></head>
<body>
  <h1>Headline</h1>
  <p>Body text that is long enough to be treated as an article by the readability
  algorithm once it reaches the extractor, with several sentences of ordinary prose
  so the score clears the minimum threshold comfortably.</p>
  <form>
    <input id="q" type="text" value="">
    <input id="agree" type="checkbox">
    <select id="pick"><option value="a">A</option><option value="b">B</option></select>
    <textarea id="note"></textarea>
  </form>
  <div id="host"></div>
  <script>
    document.getElementById("q").value = "typed by the user";
    document.getElementById("agree").checked = true;
    document.getElementById("pick").selectedIndex = 1;
    document.getElementById("note").value = "a note in a textarea";
    var host = document.getElementById("host");
    var sr = host.attachShadow({ mode: "open" });
    sr.innerHTML = "<p>Shadow DOM paragraph.</p>";
  </script>
</body>
</html>`;

function makeDom() {
  const dom = new JSDOM(FIXTURE, { runScripts: "dangerously", url: "https://source.example/post" });
  stubScroll(dom.window);
  return dom;
}

function loadBookmarkletsPage() {
  return JSDOM.fromFile(path.join(ROOT, "bookmarklets.html"), {
    runScripts: "dangerously",
    resources: "usable",
  });
}

async function bookmarkletSources() {
  const dom = await loadBookmarkletsPage();
  await new Promise((resolve) => setTimeout(resolve, 50));

  const out = {};
  for (const id of ["bm-app", "bm-app-wallabag", "bm-share", "bm-diag"]) {
    const link = dom.window.document.getElementById(id);
    assert.ok(link, id + " link should exist in bookmarklets.html");
    const href = link.getAttribute("href");
    assert.ok(href.startsWith("javascript:"), id + " should be a javascript: URL");
    assert.ok(!href.includes("\n"), id + " must be a single line to work as a bookmark");
    assert.ok(!href.includes("'"), id + " must not contain single quotes");
    out[id] = href.slice("javascript:".length);
  }
  dom.window.close();
  return out;
}

function captureNavigations(win) {
  const navigations = [];
  win.HTMLAnchorElement.prototype.click = function () {
    navigations.push(this.href);
  };
  return navigations;
}

/* jsdom has no layout, so give the page a height and record the scrolls. */
function stubScroll(win, height) {
  const positions = [];
  let y = 0;

  Object.defineProperty(win, "scrollX", { get: () => 0, configurable: true });
  Object.defineProperty(win, "scrollY", { get: () => y, configurable: true });
  Object.defineProperty(win.document.documentElement, "scrollHeight", {
    get: () => height || 0,
    configurable: true,
  });
  win.scrollTo = (x, top) => {
    y = typeof top === "number" ? top : 0;
    positions.push(y);
  };
  return positions;
}

function loadReadableSource(win) {
  win.eval(fs.readFileSync(path.join(ROOT, "bookmarklet.js"), "utf8"));
  return win.ReadabilityShareBookmarks;
}

test("bookmarklets.html exposes three draggable javascript: links", async () => {
  const sources = await bookmarkletSources();
  for (const id of Object.keys(sources)) {
    assert.ok(sources[id].length > 50, id + " should contain real code");
  }
});

test("the injected bookmarklet shares exactly what the readable source builds", async () => {
  const sources = await bookmarkletSources();

  const oneLinerDom = makeDom();
  const win = oneLinerDom.window;
  let shared = null;
  win.navigator.share = (data) => {
    shared = data;
    return Promise.resolve();
  };

  win.eval(sources["bm-share"]);

  const button = win.document.getElementById("__readabilityShareBtn");
  assert.ok(button, "the bookmarklet should inject a button");
  assert.equal(button.tagName, "BUTTON");

  button.dispatchEvent(new win.MouseEvent("click", { bubbles: true }));
  await new Promise((resolve) => setTimeout(resolve, 250));
  assert.ok(shared, "clicking the button should call navigator.share");

  const sourceDom = makeDom();
  const sourceWin = sourceDom.window;
  const bm = loadReadableSource(sourceWin);
  const expected = bm.buildShareableHtml(sourceWin.document);

  assert.equal(shared.text, expected.html, "one-liner and readable source must agree");
  assert.equal(shared.url, expected.url);
  assert.equal(shared.title, expected.title);
});

test("the shared payload captures rendered state, not just markup", async () => {
  const sources = await bookmarkletSources();
  const dom = makeDom();
  const win = dom.window;
  let shared = null;
  win.navigator.share = (data) => {
    shared = data;
    return Promise.resolve();
  };

  win.eval(sources["bm-share"]);
  win.document
    .getElementById("__readabilityShareBtn")
    .dispatchEvent(new win.MouseEvent("click", { bubbles: true }));
  await new Promise((resolve) => setTimeout(resolve, 250));

  const text = shared.text;
  assert.ok(text.startsWith("<!DOCTYPE html>"), "doctype preserved");
  assert.ok(text.includes('value="typed by the user"'), "typed input value captured");
  assert.ok(text.includes('type="checkbox" checked'), "checked box captured");
  assert.ok(/<option value="b" selected/.test(text), "selected option captured");
  assert.ok(text.includes("a note in a textarea"), "textarea value captured");
  assert.ok(text.includes("Shadow DOM paragraph"), "shadow DOM inlined");
  assert.ok(text.includes("<h1>Headline</h1>"), "article markup preserved");
  assert.ok(!text.includes("__readabilityShareBtn"), "our own button must not be shared");
});

test("running the bookmarklet twice does not duplicate the button", async () => {
  const sources = await bookmarkletSources();
  const dom = makeDom();
  const win = dom.window;
  win.navigator.share = () => Promise.resolve();

  win.eval(sources["bm-share"]);
  win.eval(sources["bm-share"]);

  assert.equal(win.document.querySelectorAll("#__readabilityShareBtn").length, 1);
});

test("a refused share falls back to navigating straight into the app", async () => {
  const sources = await bookmarkletSources();

  const dom = makeDom();
  const win = dom.window;
  const navigations = captureNavigations(win);
  win.navigator.share = () => Promise.reject(Object.assign(new Error("Permission denied"), { name: "NotAllowedError" }));

  win.eval(sources["bm-share"]);
  win.document
    .getElementById("__readabilityShareBtn")
    .dispatchEvent(new win.MouseEvent("click", { bubbles: true }));
  await new Promise((resolve) => setTimeout(resolve, 250));

  assert.equal(navigations.length, 1, "should have navigated to the app");

  const sourceDom = makeDom();
  const sourceWin = sourceDom.window;
  const bm = loadReadableSource(sourceWin);
  const payload = bm.buildShareableHtml(sourceWin.document);
  const expected = bm.buildAppUrl(payload, bm.APP_URL, "", true);

  assert.equal(navigations[0], expected, "fallback URL must match the readable source");
  assert.ok(navigations[0].includes("fallback=1"), "fallback should be flagged");
  assert.ok(navigations[0].includes("text="), "fallback should carry the HTML");
});

test("a cancelled share does not navigate away", async () => {
  const sources = await bookmarkletSources();
  const dom = makeDom();
  const win = dom.window;
  const navigations = captureNavigations(win);
  win.navigator.share = () => Promise.reject(Object.assign(new Error("cancelled"), { name: "AbortError" }));

  win.eval(sources["bm-share"]);
  win.document
    .getElementById("__readabilityShareBtn")
    .dispatchEvent(new win.MouseEvent("click", { bubbles: true }));
  await new Promise((resolve) => setTimeout(resolve, 250));

  assert.equal(navigations.length, 0, "AbortError is a cancellation, not a failure");
});

test("small payloads ride in the query string and large ones in the fragment", () => {
  const dom = makeDom();
  const win = dom.window;
  const bm = loadReadableSource(win);
  const payload = bm.buildShareableHtml(win.document);

  const small = bm.buildAppUrl(payload, "https://app.example/", "");
  assert.ok(small.startsWith("https://app.example/?text="));
  assert.ok(!small.includes("#"));

  payload.html = "x".repeat(200000);
  const large = bm.buildAppUrl(payload, "https://app.example/", "");
  assert.ok(large.includes("#text="), "large payloads should use the fragment");
  assert.ok(large.includes("url="), "the page URL should still be sent");
});

test("the query-string threshold stays inside what servers accept", () => {
  const dom = makeDom();
  const win = dom.window;
  const bm = loadReadableSource(win);

  /* nginx rejects request lines over 8k with 414, Node over 16k with 431.
     A query string longer than this would never reach the app. */
  assert.ok(
    bm.MAX_QUERY_PAYLOAD <= 8000,
    "payloads above 8k must go in the fragment, not the query string"
  );
});

test("the app bookmarklet navigates to the page with the payload attached", async () => {
  const sources = await bookmarkletSources();

  const dom = makeDom();
  const win = dom.window;
  const navigations = captureNavigations(win);

  win.eval(sources["bm-app"]);
  await new Promise((resolve) => setTimeout(resolve, 250));

  assert.equal(navigations.length, 1, "should have navigated once");
  assert.ok(navigations[0].startsWith("https://your-app.example/?"), "should target the app");
  assert.ok(navigations[0].includes("text="), "should carry the HTML");

  const sourceDom = makeDom();
  const sourceWin = sourceDom.window;
  const bm = loadReadableSource(sourceWin);
  const payload = bm.buildShareableHtml(sourceWin.document);
  assert.equal(navigations[0], bm.buildAppUrl(payload, bm.APP_URL, ""), "must match the readable source");
});

test("the deep-link bookmarklet targets the app with the HTML in the query string", async () => {
  const src = (await bookmarkletSources())["bm-app"];
  assert.ok(src.includes("your-app.example"), "should point at the app origin");
  assert.ok(src.includes("?text="), "should send the HTML as a text param");
  assert.ok(src.includes("encodeURIComponent"), "must URL-encode the payload");
});

test("the diagnostic bookmarklet reports activation, visibility and policy state", async () => {
  const src = (await bookmarkletSources())["bm-diag"];
  assert.ok(src.includes("isSecureContext"), "should report secure context");
  assert.ok(src.includes("userActivation"), "should report user activation");
  assert.ok(src.includes("visibilityState"), "should report tab visibility");
  assert.ok(src.includes("permissionsPolicy"), "should report the web-share policy");
  assert.ok(src.includes("navigator.share"), "should probe the share API");
});

test("the intent is carried in the URL when one is given", async () => {
  const sources = await bookmarkletSources();

  const withIntent = makeDom();
  const win = withIntent.window;
  const navigations = captureNavigations(win);
  win.eval(sources["bm-app-wallabag"]);
  await new Promise((resolve) => setTimeout(resolve, 250));
  assert.equal(navigations.length, 1, "should have navigated once");
  assert.ok(
    navigations[0].includes("i=wallabag"),
    "the intent should be in the URL: " + navigations[0].slice(0, 120)
  );

  const without = makeDom();
  const win2 = without.window;
  const nav2 = captureNavigations(win2);
  win2.eval(sources["bm-app"]);
  await new Promise((resolve) => setTimeout(resolve, 250));
  assert.ok(!nav2[0].includes("i=wallabag"), "no intent should mean no i parameter");

  const win3 = makeDom().window;
  const bm = loadReadableSource(win3);
  assert.ok(
    bm.buildAppUrl(bm.buildShareableHtml(win3.document), "https://app.example/", "wallabag").includes(
      "i=wallabag"
    ),
    "the readable source should agree"
  );
});

/* A page with everything we want to keep out of the payload. */
function noisyDom() {
  const dom = new JSDOM(
    `<!doctype html><html><head><title>Noisy</title>
       <style>.a{color:red}</style>
       <script>var tracker = 1;</script>
     </head><body>
       <article>
         <p onclick="track()">Body text with a handler.</p>
         <p><a href="javascript:alert(1)">bad link</a></p>
         <!-- a comment -->
         <iframe></iframe>
       </article>
     </body></html>`,
    { url: "https://source.example/noisy", runScripts: "dangerously" }
  );

  /* jsdom does not implement srcdoc, so fill the frame in directly. */
  const frame = dom.window.document.querySelector("iframe");
  frame.contentDocument.body.innerHTML = "<p>content inside a frame</p>";

  stubScroll(dom.window);
  return dom;
}

test("the bookmarklet strips scripts, styles, comments and handlers", async () => {
  const sources = await bookmarkletSources();
  const dom = noisyDom();
  const win = dom.window;

  let captured = null;
  win.navigator.share = (data) => {
    captured = data;
    return Promise.resolve();
  };
  win.eval(sources["bm-share"]);
  win.document
    .getElementById("__readabilityShareBtn")
    .dispatchEvent(new win.MouseEvent("click", { bubbles: true }));
  await new Promise((resolve) => setTimeout(resolve, 250));

  const html = captured.text;
  assert.ok(!html.includes("<script"), "scripts should be gone");
  assert.ok(!html.includes("<style"), "styles should be gone");
  assert.ok(!html.includes("a comment"), "comments should be gone");
  assert.ok(!html.includes("onclick"), "inline handlers should be gone");
  assert.ok(!/href\s*=\s*["']\s*javascript:/i.test(html), "javascript urls should be gone");
  assert.ok(html.includes("Body text with a handler"), "the text should remain");
});

test("the bookmarklet inlines same-origin frame content", async () => {
  const sources = await bookmarkletSources();
  const dom = noisyDom();
  const win = dom.window;

  let captured = null;
  win.navigator.share = (data) => {
    captured = data;
    return Promise.resolve();
  };
  win.eval(sources["bm-share"]);
  win.document
    .getElementById("__readabilityShareBtn")
    .dispatchEvent(new win.MouseEvent("click", { bubbles: true }));
  await new Promise((resolve) => setTimeout(resolve, 250));

  assert.ok(
    captured.text.includes("content inside a frame"),
    "frame content should have been inlined: " + captured.text.slice(0, 300)
  );
  assert.ok(!captured.text.includes("<iframe"), "the frame element itself should be gone");
});

test("the readable source and the one-liner strip the same things", async () => {
  const sources = await bookmarkletSources();

  const oneLinerDom = noisyDom();
  const win = oneLinerDom.window;
  let captured = null;
  win.navigator.share = (data) => {
    captured = data;
    return Promise.resolve();
  };
  win.eval(sources["bm-share"]);
  win.document
    .getElementById("__readabilityShareBtn")
    .dispatchEvent(new win.MouseEvent("click", { bubbles: true }));
  await new Promise((resolve) => setTimeout(resolve, 250));

  const sourceDom = noisyDom();
  const sourceWin = sourceDom.window;
  const bm = loadReadableSource(sourceWin);
  const expected = bm.buildShareableHtml(sourceWin.document);

  assert.equal(captured.text, expected.html, "one-liner and readable source must agree");
});

test("the bookmarklet scrolls down and puts the reader back where they were", async () => {
  const sources = await bookmarkletSources();

  const dom = makeDom();
  const win = dom.window;
  const navigations = captureNavigations(win);
  const positions = stubScroll(win, 4000);

  win.eval(sources["bm-app"]);
  await new Promise((resolve) => setTimeout(resolve, 400));

  assert.ok(navigations.length === 1, "should have navigated once");
  assert.ok(positions.length > 1, "the page should have been scrolled: " + positions.join(","));
  assert.ok(
    Math.max(...positions) > 0,
    "the page should have been scrolled down: " + positions.join(",")
  );
  assert.equal(
    positions[positions.length - 1],
    0,
    "the reader should be put back at the top: " + positions.join(",")
  );
});
