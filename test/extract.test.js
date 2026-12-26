"use strict";

const test = require("node:test");
const assert = require("node:assert");
const fs = require("node:fs");
const path = require("node:path");
const { JSDOM } = require("jsdom");

const ROOT = path.join(__dirname, "..");

function loadAppGlobals() {
  const dom = new JSDOM("<!doctype html><html><body></body></html>", {
    runScripts: "outside-only",
    url: "https://readshare.example/",
  });
  const { window } = dom;

  for (const file of ["vendor/Readability.js", "src/extract.js"]) {
    window.eval(fs.readFileSync(path.join(ROOT, file), "utf8"));
  }
  return window;
}

function fixture(name) {
  return fs.readFileSync(path.join(__dirname, "fixtures", name), "utf8");
}

test("extracts title, byline and article body from a cluttered page", () => {
  const window = loadAppGlobals();
  const article = window.Extract.extract(fixture("article.html"), {});

  assert.equal(article.title, "The Quiet Power of Boring Code");
  assert.ok(article.byline, "expected a byline");
  assert.ok(article.content.includes("Boring code wins"), "expected article body HTML");
  assert.ok(article.content.startsWith("<div") || article.content.includes("<p>"));
  assert.ok(article.length > 200, "expected a substantial text length");
});

test("strips scripts, ads and comments from the output", () => {
  const window = loadAppGlobals();
  const article = window.Extract.extract(fixture("article.html"), {});

  assert.ok(!article.content.includes("trackUser"), "script body must be gone");
  assert.ok(!article.content.includes("Buy our stuff"), "sidebar ad must be gone");
  assert.ok(!article.content.includes("24 Comments"), "comments must be gone");
  assert.ok(!article.content.toLowerCase().includes("<script"), "no script tags");
});

test("resolves relative links against the provided source URL", () => {
  const window = loadAppGlobals();
  const html =
    "<article><p>Hello there, this is a real article body with enough words to be " +
    "considered readable by the algorithm. Please read <a href='/more'>more</a> about it " +
    "and then continue on with the rest of the paragraph so it clears the minimum length.</p>" +
    "<p>Second paragraph keeps the content comfortably above the threshold and adds " +
    "plenty of ordinary prose that the extractor will keep intact.</p></article>";
  const article = window.Extract.extract(html, {
    sourceUrl: "https://example.com/posts/first",
  });

  assert.ok(
    article.content.includes("https://example.com/more"),
    "relative link should be absolutized against the source URL"
  );
});

test("extracts pages that do not look like articles", () => {
  const window = loadAppGlobals();
  const article = window.Extract.extract(fixture("garbage.html"), {});

  assert.equal(article.title, "Nothing here");
  assert.ok(article.content.includes("We use cookies."));
});

test("throws NO_INPUT for empty or non-string input", () => {
  const window = loadAppGlobals();
  assert.throws(() => window.Extract.extract("", {}), (err) => err.code === "NO_INPUT");
  assert.throws(() => window.Extract.extract(null, {}), (err) => err.code === "NO_INPUT");
});

test("keeps content that is hidden behind a collapsed wrapper", () => {
  const window = loadAppGlobals();
  const article = window.Extract.extract(fixture("collapsible.html"), {});

  assert.ok(
    article.content.includes("The real body of the article"),
    "the hidden article body should have been revealed and kept"
  );
});

test("leaves short hidden elements alone so banners stay out", () => {
  const window = loadAppGlobals();
  const article = window.Extract.extract(fixture("collapsible.html"), {});

  assert.ok(
    !article.content.includes("Accept cookies"),
    "a short hidden banner should not be pulled in"
  );
});

test("marks collapsed sections as open", () => {
  const window = loadAppGlobals();
  const article = window.Extract.extract(fixture("collapsible.html"), {});

  assert.ok(article.content.includes("<details"), "the details element should survive");
  assert.ok(
    /<details[^>]*\bopen\b/.test(article.content),
    "the details element should be open: " + article.content.slice(0, 200)
  );
});

test("the reveal threshold can be tuned", () => {
  const window = loadAppGlobals();
  const article = window.Extract.extract(fixture("collapsible.html"), {
    prepare: { revealMinText: 100000 },
  });

  assert.ok(
    !article.content.includes("The real body of the article"),
    "a high threshold should leave the hidden body hidden"
  );
});

test("inline handlers and javascript urls never reach the saved article", () => {
  const window = loadAppGlobals();
  const article = window.Extract.extract(fixture("collapsible.html"), {});

  assert.ok(!article.content.includes("onclick"), "inline handlers should be gone");
  assert.ok(
    !/href\s*=\s*["']\s*javascript:/i.test(article.content),
    "javascript urls should be gone"
  );
  assert.ok(article.content.includes("A link with a javascript url"), "the text should remain");
});
