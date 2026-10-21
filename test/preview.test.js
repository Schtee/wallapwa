"use strict";

const test = require("node:test");
const assert = require("node:assert");
const fs = require("node:fs");
const path = require("node:path");
const { JSDOM } = require("jsdom");

const ROOT = path.join(__dirname, "..");

function loadPreview() {
  const dom = new JSDOM("<!doctype html><html><body></body></html>", {
    runScripts: "outside-only",
    url: "https://readshare.example/",
  });
  dom.window.eval(fs.readFileSync(path.join(ROOT, "src/preview.js"), "utf8"));
  return dom.window.Preview;
}

test("strips scripts and event handlers", () => {
  const Preview = loadPreview();
  const out = Preview.sanitize(
    "<p>Hello</p><script>alert(1)</script><img src='x.png' onerror='alert(2)'>" +
      "<a href='https://example.com' onclick='steal()'>ok</a>"
  );

  assert.ok(!out.toLowerCase().includes("<script"));
  assert.ok(!out.includes("onerror"));
  assert.ok(!out.includes("onclick"));
  assert.ok(out.includes("Hello"));
  assert.ok(out.includes("https://example.com"));
});

test("neutralizes javascript: links and strips active elements", () => {
  const Preview = loadPreview();
  const out = Preview.sanitize(
    "<a href=\"javascript:alert(1)\">bad</a><iframe src='https://evil.example'></iframe>" +
      "<object data='x'></object><embed src='x'><form action='x'><input name='a'></form>"
  );

  assert.ok(!out.toLowerCase().includes("<iframe"));
  assert.ok(!out.toLowerCase().includes("<object"));
  assert.ok(!out.toLowerCase().includes("<embed"));
  assert.ok(!out.toLowerCase().includes("<form"));
  assert.ok(!out.toLowerCase().includes("javascript:"));
  assert.ok(out.includes("bad"), "anchor text should be kept");
});

test("removes inline style attributes but keeps the element", () => {
  const Preview = loadPreview();
  const out = Preview.sanitize("<p style='color:red'>styled</p>");
  assert.ok(!out.includes("style="));
  assert.ok(out.includes("styled"));
});

test("leaves ordinary article markup intact", () => {
  const Preview = loadPreview();
  const out = Preview.sanitize(
    "<div id='readability-page-1'><h2>Title</h2><p>Body <em>text</em>.</p>" +
      "<img src='https://example.com/a.png' alt='a'></div>"
  );
  assert.ok(out.includes("<h2>Title</h2>"));
  assert.ok(out.includes("<em>text</em>"));
  assert.ok(out.includes("https://example.com/a.png"));
});
