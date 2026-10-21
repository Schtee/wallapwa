"use strict";

const test = require("node:test");
const assert = require("node:assert");
const fs = require("node:fs");
const path = require("node:path");
const { JSDOM } = require("jsdom");

const ROOT = path.join(__dirname, "..");

const SETTINGS = {
  baseUrl: "https://wallabag.example",
  clientId: "client-id",
  clientSecret: "client-secret",
  username: "reader",
  password: "hunter2",
};

function makeEnv(responder) {
  const dom = new JSDOM("<!doctype html><html><body></body></html>", {
    url: "https://page.example/",
    runScripts: "outside-only",
  });
  const win = dom.window;
  const calls = [];

  win.fetch = async (url, options) => {
    calls.push({ url, options });
    return responder(url, options, calls.length);
  };

  win.eval(fs.readFileSync(path.join(ROOT, "src/wallabag.js"), "utf8"));
  return { win, calls, Wallabag: win.Wallabag };
}

function jsonResponse(body, status) {
  return {
    ok: status === undefined || (status >= 200 && status < 300),
    status: status || 200,
    json: async () => body,
    text: async () => JSON.stringify(body),
  };
}

test("saves an entry with the cleaned article as content", async () => {
  const { win, calls, Wallabag } = makeEnv(async (url) => {
    if (url.includes("/oauth/v2/token")) {
      return jsonResponse({ access_token: "token-abc", expires_in: 3600, refresh_token: "refresh-abc" });
    }
    return jsonResponse({ id: 42, url: "https://source.example/post" });
  });

  const entry = await Wallabag.saveEntry(SETTINGS, {
    url: "https://source.example/post",
    title: "The Quiet Power of Boring Code",
    content: "<div><p>Body</p></div>",
  });

  assert.equal(entry.id, 42);

  const tokenCall = calls[0];
  assert.equal(tokenCall.url, "https://wallabag.example/oauth/v2/token");
  assert.equal(tokenCall.options.method, "POST");
  assert.equal(
    tokenCall.options.headers["Content-Type"],
    "application/x-www-form-urlencoded",
    "the token request should be a simple request with no preflight"
  );
  const tokenBody = new URLSearchParams(tokenCall.options.body);
  assert.equal(tokenBody.get("grant_type"), "password");
  assert.equal(tokenBody.get("client_id"), "client-id");
  assert.equal(tokenBody.get("username"), "reader");

  const saveCall = calls[1];
  assert.equal(saveCall.url, "https://wallabag.example/api/entries");
  assert.equal(saveCall.options.headers.Authorization, "Bearer token-abc");
  assert.equal(saveCall.options.headers["Content-Type"], "application/json");

  const payload = JSON.parse(saveCall.options.body);
  assert.equal(payload.url, "https://source.example/post");
  assert.equal(payload.title, "The Quiet Power of Boring Code");
  assert.equal(payload.content, "<div><p>Body</p></div>");
  assert.ok(!("tags" in payload), "no tags should be sent when there are none");

  win.close();
});

test("sends tags only when there are some", async () => {
  const { win, calls, Wallabag } = makeEnv(async (url) => {
    if (url.includes("/oauth/v2/token")) {
      return jsonResponse({ access_token: "token-abc", expires_in: 3600 });
    }
    return jsonResponse({ id: 1 });
  });

  await Wallabag.saveEntry(SETTINGS, {
    url: "https://source.example/post",
    title: "T",
    content: "<p>x</p>",
    tags: ["read", "later"],
  });

  const payload = JSON.parse(calls[1].options.body);
  assert.deepEqual(payload.tags, ["read", "later"]);

  win.close();
});

test("reuses a cached token instead of asking for another one", async () => {
  const { win, calls, Wallabag } = makeEnv(async (url) => {
    if (url.includes("/oauth/v2/token")) {
      return jsonResponse({ access_token: "token-abc", expires_in: 3600 });
    }
    return jsonResponse({ id: 1 });
  });

  await Wallabag.saveEntry(SETTINGS, { url: "https://a.example", title: "a", content: "<p>a</p>" });
  await Wallabag.saveEntry(SETTINGS, { url: "https://b.example", title: "b", content: "<p>b</p>" });

  const tokenCalls = calls.filter((c) => c.url.includes("/oauth/v2/token"));
  assert.equal(tokenCalls.length, 1, "the second save should reuse the cached token");
  assert.equal(calls.length, 3, "token + two saves");

  win.close();
});

test("refreshes an expired token with the refresh token", async () => {
  const { win, calls, Wallabag } = makeEnv(async (url, options) => {
    if (url.includes("/oauth/v2/token")) {
      const body = new URLSearchParams(options.body);
      if (body.get("grant_type") === "refresh_token") {
        return jsonResponse({ access_token: "token-new", expires_in: 3600 });
      }
      return jsonResponse({ access_token: "token-old", expires_in: 3600, refresh_token: "refresh-abc" });
    }
    return jsonResponse({ id: 1 });
  });

  await Wallabag.saveEntry(SETTINGS, { url: "https://a.example", title: "a", content: "<p>a</p>" });

  /* Pretend the cached token expired an hour ago. */
  const stored = JSON.parse(win.localStorage.getItem("readability-share.wallabag.token"));
  stored.expiresAt = Date.now() - 3600 * 1000;
  win.localStorage.setItem("readability-share.wallabag.token", JSON.stringify(stored));

  await Wallabag.saveEntry(SETTINGS, { url: "https://b.example", title: "b", content: "<p>b</p>" });

  const refreshCall = calls.find(
    (c) => c.url.includes("/oauth/v2/token") && String(c.options.body).includes("refresh_token")
  );
  assert.ok(refreshCall, "expected a refresh_token grant");
  const saveCall = calls[calls.length - 1];
  assert.equal(saveCall.options.headers.Authorization, "Bearer token-new");

  win.close();
});

test("surfaces a wallabag error", async () => {
  const { win, Wallabag } = makeEnv(async (url) => {
    if (url.includes("/oauth/v2/token")) {
      return jsonResponse({ access_token: "token-abc", expires_in: 3600 });
    }
    return jsonResponse({ error: "nope" }, 403);
  });

  await assert.rejects(
    () => Wallabag.saveEntry(SETTINGS, { url: "https://a.example", title: "a", content: "<p>a</p>" }),
    /403/
  );

  win.close();
});

test("settings round-trip through localStorage", async () => {
  const { win, Wallabag } = makeEnv(async () => jsonResponse({}));

  assert.equal(Wallabag.loadSettings(), null, "no settings yet");

  Wallabag.saveSettings(SETTINGS);
  const loaded = Wallabag.loadSettings();
  assert.equal(loaded.baseUrl, "https://wallabag.example");
  assert.equal(loaded.clientId, "client-id");

  Wallabag.clearSettings();
  assert.equal(Wallabag.loadSettings(), null, "settings should be gone");

  win.close();
});
