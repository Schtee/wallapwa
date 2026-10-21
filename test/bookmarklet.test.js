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
  for (const id of ["bm-app", "bm-app-wallabag", "bm-diag"]) {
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

/* Run the app bookmarklet and give back the URL it navigated to. */
async function runAppBookmarklet(sources, dom, which) {
  const win = dom.window;
  const navigations = captureNavigations(win);
  win.eval(sources[which || "bm-app"]);
  await new Promise((resolve) => setTimeout(resolve, 400));
  return navigations;
}

function payloadOf(url) {
  const params = new URLSearchParams(url.split("#")[0].split("?")[1] || "");
  const hash = url.split("#")[1];
  if (params.get("text")) return params.get("text");
  return new URLSearchParams(hash || "").get("text");
}

test("bookmarklets.html exposes the app and diagnostic links", async () => {
  const sources = await bookmarkletSources();
  assert.ok(sources["bm-app"].length > 50);
  assert.ok(sources["bm-diag"].length > 50);
});

test("the app bookmarklet navigates to the page with the payload attached", async () => {
  const sources = await bookmarkletSources();
  const navigations = await runAppBookmarklet(sources, makeDom());

  assert.equal(navigations.length, 1, "should have navigated once");
  assert.ok(navigations[0].startsWith("https://your-app.example/?"), "should target the app");
  assert.ok(navigations[0].includes("text="), "should carry the HTML");
});

test("the one-liner and the readable source agree on the payload", async () => {
  const sources = await bookmarkletSources();
  const navigations = await runAppBookmarklet(sources, makeDom());

  const sourceDom = makeDom();
  const sourceWin = sourceDom.window;
  const bm = loadReadableSource(sourceWin);
  const payload = bm.buildShareableHtml(sourceWin.document);

  assert.equal(
    navigations[0],
    bm.buildAppUrl(payload, bm.APP_URL, ""),
    "must match the readable source"
  );
});

test("the payload keeps shadow DOM content and drops the rest of the page", async () => {
  const sources = await bookmarkletSources();
  const navigations = await runAppBookmarklet(sources, makeDom());
  const html = payloadOf(navigations[0]);

  assert.ok(html.includes("Shadow DOM paragraph"), "shadow DOM should be inlined");
  assert.ok(html.includes("Body text that is long enough"), "the article should be there");
});

test("form values are not captured", async () => {
  const sources = await bookmarkletSources();
  const navigations = await runAppBookmarklet(sources, makeDom());
  const html = payloadOf(navigations[0]);

  assert.ok(!html.includes("typed by the user"), "typed values should not be captured");
  assert.ok(!html.includes("a note in a textarea"), "textarea values should not be captured");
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
  const navigations = await runAppBookmarklet(sources, withIntent, "bm-app-wallabag");
  assert.equal(navigations.length, 1, "should have navigated once");
  assert.ok(
    navigations[0].includes("i=wallabag"),
    "the intent should be in the URL: " + navigations[0].slice(0, 120)
  );

  const without = makeDom();
  const nav2 = await runAppBookmarklet(sources, without);
  assert.ok(!nav2[0].includes("i=wallabag"), "no intent should mean no i parameter");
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

  stubScroll(dom.window);
  return dom;
}

test("the bookmarklet strips scripts, styles, comments and handlers", async () => {
  const sources = await bookmarkletSources();
  const navigations = await runAppBookmarklet(sources, noisyDom());
  const html = payloadOf(navigations[0]);

  assert.ok(!html.includes("<script"), "scripts should be gone");
  assert.ok(!html.includes("<style"), "styles should be gone");
  assert.ok(!html.includes("a comment"), "comments should be gone");
  assert.ok(!html.includes("onclick"), "inline handlers should be gone");
  assert.ok(!/href\s*=\s*["']\s*javascript:/i.test(html), "javascript urls should be gone");
  assert.ok(html.includes("Body text with a handler"), "the text should remain");
});

test("the readable source and the one-liner strip the same things", async () => {
  const sources = await bookmarkletSources();
  const navigations = await runAppBookmarklet(sources, noisyDom());

  const sourceDom = noisyDom();
  const sourceWin = sourceDom.window;
  const bm = loadReadableSource(sourceWin);
  const expected = bm.buildShareableHtml(sourceWin.document);

  assert.equal(payloadOf(navigations[0]), expected.html, "one-liner and readable source must agree");
});

test("the app url keeps the trailing slash a directory needs", async () => {
  const dom = makeDom();
  const bm = loadReadableSource(dom.window);

  assert.equal(
    bm.normaliseAppUrl("https://wallabag.example/readability-share"),
    "https://wallabag.example/readability-share/",
    "a directory url should get its slash"
  );
  assert.equal(
    bm.normaliseAppUrl("https://wallabag.example/readability-share/"),
    "https://wallabag.example/readability-share/",
    "an url that already has a slash should be left alone"
  );
  assert.equal(
    bm.normaliseAppUrl("https://wallabag.example/app.html"),
    "https://wallabag.example/app.html",
    "a file url should not get a slash"
  );

  const sources = await bookmarkletSources();
  assert.ok(
    /var APP="https:\/\/your-app\.example\/"/.test(sources["bm-app"]),
    "the generated link should point at the app with a trailing slash"
  );
  assert.ok(
    !/var APP="https:\/\/your-app\.example"/.test(sources["bm-app"]),
    "the app url should never lose its trailing slash"
  );
});

test("the readable source can capture and navigate on its own", async () => {
  const dom = makeDom();
  const win = dom.window;
  const bm = loadReadableSource(win);
  const navigations = captureNavigations(win);

  bm.openInApp(win.document, "https://app.example/", "wallabag");
  await new Promise((resolve) => setTimeout(resolve, 400));

  assert.equal(navigations.length, 1, "should have navigated once");
  assert.ok(navigations[0].includes("i=wallabag"), "the intent should be in the URL");
  assert.ok(payloadOf(navigations[0]).includes("Shadow DOM paragraph"), "the article should be there");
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
