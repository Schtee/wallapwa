"use strict";

const test = require("node:test");
const assert = require("node:assert");
const fs = require("node:fs");
const path = require("node:path");
const { JSDOM } = require("jsdom");

const ROOT = path.join(__dirname, "..");

function fixture(name) {
  return fs.readFileSync(path.join(__dirname, "fixtures", name), "utf8");
}

/* Scripts are inlined so the page can run from an https origin, which is
   what gives it a real localStorage (a file:// origin is opaque). */
function loadIndex(url, beforeParse) {
  const html = fs
    .readFileSync(path.join(ROOT, "index.html"), "utf8")
    .replace(/<script src="([^"]+)"><\/script>/g, (match, src) => {
      return "<script>" + fs.readFileSync(path.join(ROOT, src), "utf8") + "</script>";
    });
  return new JSDOM(html, { runScripts: "dangerously", url: url, beforeParse: beforeParse });
}

function settings(overrides) {
  return JSON.stringify(
    Object.assign(
      {
        baseUrl: "https://wb.example",
        clientId: "c",
        clientSecret: "s",
        username: "u",
        password: "p",
      },
      overrides || {}
    )
  );
}

function indexUrl(params, hash) {
  const url = new URL("https://page.example/index.html");
  for (const [key, value] of Object.entries(params || {})) {
    url.searchParams.set(key, value);
  }
  if (hash) url.hash = hash;
  return url.href;
}

test("renders the extracted article for a ?text= payload", async () => {
  const dom = await loadIndex(indexUrl({ text: fixture("article.html") }));
  await new Promise((resolve) => setTimeout(resolve, 50));

  const { document } = dom.window;
  assert.equal(document.getElementById("preview").hidden, false, "preview should be visible");
  assert.equal(document.getElementById("actions").hidden, false, "actions should be visible");
  assert.match(document.getElementById("preview-title").textContent, /Boring Code/);
  assert.ok(
    document.getElementById("preview-content").innerHTML.includes("Boring code wins"),
    "preview body should contain the article text"
  );

  dom.window.close();
});

test("extracts a payload that does not look like an article", async () => {
  const dom = await loadIndex(indexUrl({ text: fixture("garbage.html") }));
  await new Promise((resolve) => setTimeout(resolve, 50));

  const { document } = dom.window;
  assert.equal(document.getElementById("preview").hidden, false, "preview should be visible");
  assert.match(document.getElementById("preview-title").textContent, /Nothing here/);
  assert.ok(
    document.getElementById("preview-content").innerHTML.includes("We use cookies."),
    "preview body should contain the page text"
  );

  dom.window.close();
});

test("shows the empty state when opened without a payload", async () => {
  const dom = await loadIndex(indexUrl());
  await new Promise((resolve) => setTimeout(resolve, 50));

  const { document } = dom.window;
  assert.equal(document.getElementById("empty").hidden, false, "empty state should show");
  assert.equal(document.getElementById("preview").hidden, true);
  assert.equal(document.getElementById("settings").hidden, true, "settings should stay closed");

  dom.window.close();
});

test("reads the payload from the URL fragment when it is not in the query", async () => {
  const dom = await loadIndex(
    indexUrl({ url: "https://source.example/post" }, "text=" + encodeURIComponent(fixture("article.html")))
  );
  await new Promise((resolve) => setTimeout(resolve, 50));

  const { document } = dom.window;
  assert.equal(document.getElementById("preview").hidden, false, "preview should be visible");
  assert.match(document.getElementById("preview-title").textContent, /Boring Code/);
  assert.match(
    document.getElementById("preview-source").textContent,
    /source\.example/,
    "the source URL should be shown"
  );

  dom.window.close();
});

test("explains itself when it was opened through the fallback path", async () => {
  const dom = await loadIndex(
    indexUrl({ text: fixture("article.html"), fallback: "1" }),
    (window) => {
      window.localStorage.setItem(
        "readability-share.wallabag.settings",
        settings({ autoSave: false })
      );
    }
  );
  await new Promise((resolve) => setTimeout(resolve, 50));

  const { document } = dom.window;
  assert.match(document.getElementById("status").textContent, /share sheet was not available/i);

  dom.window.close();
});

test("asks for wallabag details instead of auto-saving when there are none", async () => {
  const dom = await loadIndex(indexUrl({ text: fixture("article.html") }));
  await new Promise((resolve) => setTimeout(resolve, 50));

  const { document } = dom.window;
  assert.equal(document.getElementById("settings").hidden, false, "settings should open");
  assert.match(document.getElementById("status").textContent, /wallabag details first/i);

  dom.window.close();
});

test("auto-saves and heads back to the original page without any further taps", async () => {
  const source = "https://source.example/post";
  const posts = [];

  const dom = await loadIndex(
    indexUrl({ text: fixture("article.html"), url: source }),
    (window) => {
      window.localStorage.setItem(
        "readability-share.wallabag.settings",
        settings({ autoSave: true })
      );
      window.fetch = async (url, options) => {
        if (String(url).includes("/oauth/v2/token")) {
          return {
            ok: true,
            status: 200,
            json: async () => ({ access_token: "t", expires_in: 3600 }),
          };
        }
        posts.push(JSON.parse(options.body));
        return { ok: true, status: 200, json: async () => ({ id: 5 }) };
      };
    }
  );
  await new Promise((resolve) => setTimeout(resolve, 100));

  assert.equal(posts.length, 1, "the article should have been posted exactly once");
  assert.equal(posts[0].url, source, "the original URL should be recorded");
  assert.ok(posts[0].content.includes("Boring code wins"), "the cleaned article should be sent");

  const status = dom.window.document.getElementById("status");
  assert.match(status.textContent, /returning to the page/i);

  dom.window.close();
});

test("i=wallabag saves even when auto-save is switched off", async () => {
  const posts = [];

  const dom = await loadIndex(
    indexUrl({ text: fixture("article.html"), i: "wallabag" }),
    (window) => {
      window.localStorage.setItem(
        "readability-share.wallabag.settings",
        settings({ autoSave: false })
      );
      window.fetch = async (url, options) => {
        if (String(url).includes("/oauth/v2/token")) {
          return {
            ok: true,
            status: 200,
            json: async () => ({ access_token: "t", expires_in: 3600 }),
          };
        }
        posts.push(JSON.parse(options.body));
        return { ok: true, status: 200, json: async () => ({ id: 5 }) };
      };
    }
  );
  await new Promise((resolve) => setTimeout(resolve, 100));

  assert.equal(posts.length, 1, "an explicit intent should save regardless of the setting");
  assert.match(
    dom.window.document.getElementById("status").textContent,
    /returning to the page/i
  );

  dom.window.close();
});

test("without an intent, auto-save off means nothing is saved", async () => {
  const posts = [];

  const dom = await loadIndex(
    indexUrl({ text: fixture("article.html") }),
    (window) => {
      window.localStorage.setItem(
        "readability-share.wallabag.settings",
        settings({ autoSave: false })
      );
      window.fetch = async (url, options) => {
        if (String(url).includes("/oauth/v2/token")) {
          return {
            ok: true,
            status: 200,
            json: async () => ({ access_token: "t", expires_in: 3600 }),
          };
        }
        posts.push(JSON.parse(options.body));
        return { ok: true, status: 200, json: async () => ({ id: 5 }) };
      };
    }
  );
  await new Promise((resolve) => setTimeout(resolve, 100));

  assert.equal(posts.length, 0, "the current behaviour should be kept when no intent is given");
  assert.equal(
    dom.window.document.getElementById("actions").hidden,
    false,
    "the action bar should be available"
  );

  dom.window.close();
});

test("a second attempt at the same article still saves", async () => {
  const posts = [];
  const source = "https://source.example/post";

  const save = async () => {
    const dom = await loadIndex(
      indexUrl({ text: fixture("article.html"), url: source, i: "wallabag" }),
      (window) => {
        window.localStorage.setItem(
          "readability-share.wallabag.settings",
          settings({ autoSave: true })
        );
        window.fetch = async (url, options) => {
          if (String(url).includes("/oauth/v2/token")) {
            return {
              ok: true,
              status: 200,
              json: async () => ({ access_token: "t", expires_in: 3600 }),
            };
          }
          posts.push(JSON.parse(options.body));
          return { ok: true, status: 200, json: async () => ({ id: 5 }) };
        };
      }
    );
    await new Promise((resolve) => setTimeout(resolve, 100));
    dom.window.close();
  };

  await save();
  await save();

  assert.equal(posts.length, 2, "the same article should be saved again, not skipped");
});

test("turning the return off leaves the result on screen with a link", async () => {
  const posts = [];

  const dom = await loadIndex(
    indexUrl({ text: fixture("article.html"), i: "wallabag" }),
    (window) => {
      window.localStorage.setItem(
        "readability-share.wallabag.settings",
        settings({ autoSave: true, returnToPage: false })
      );
      window.fetch = async (url, options) => {
        if (String(url).includes("/oauth/v2/token")) {
          return {
            ok: true,
            status: 200,
            json: async () => ({ access_token: "t", expires_in: 3600 }),
          };
        }
        posts.push(JSON.parse(options.body));
        return { ok: true, status: 200, json: async () => ({ id: 9 }) };
      };
    }
  );
  await new Promise((resolve) => setTimeout(resolve, 100));

  const status = dom.window.document.getElementById("status");
  assert.match(status.textContent, /Saved to wallabag/);
  assert.doesNotMatch(status.textContent, /returning to the page/);

  const link = status.querySelector("a");
  assert.ok(link, "there should be a link to the entry");
  assert.equal(link.getAttribute("href"), "https://wb.example/view/9");

  dom.window.close();
});

test("i=wallabag asks for settings once, then completes the save", async () => {
  const posts = [];

  const dom = await loadIndex(
    indexUrl({ text: fixture("article.html"), i: "wallabag" }),
    (window) => {
      window.fetch = async (url, options) => {
        if (String(url).includes("/oauth/v2/token")) {
          return {
            ok: true,
            status: 200,
            json: async () => ({ access_token: "t", expires_in: 3600 }),
          };
        }
        posts.push(JSON.parse(options.body));
        return { ok: true, status: 200, json: async () => ({ id: 5 }) };
      };
    }
  );
  await new Promise((resolve) => setTimeout(resolve, 50));

  const { document } = dom.window;
  assert.equal(document.getElementById("settings").hidden, false, "settings should open");
  assert.equal(posts.length, 0, "nothing should be saved before the settings exist");

  document.getElementById("wb-base").value = "https://wb.example";
  document.getElementById("wb-client-id").value = "c";
  document.getElementById("wb-client-secret").value = "s";
  document.getElementById("wb-username").value = "u";
  document.getElementById("wb-password").value = "p";
  document.getElementById("save-settings").dispatchEvent(
    new dom.window.MouseEvent("click", { bubbles: true })
  );
  await new Promise((resolve) => setTimeout(resolve, 100));

  assert.equal(posts.length, 1, "the pending intent should complete once the settings are saved");

  dom.window.close();
});

test("the settings panel opens and stores credentials in localStorage", async () => {
  const dom = await loadIndex(indexUrl());
  await new Promise((resolve) => setTimeout(resolve, 50));

  const { document } = dom.window;

  document.getElementById("open-settings").dispatchEvent(
    new dom.window.MouseEvent("click", { bubbles: true })
  );
  assert.equal(document.getElementById("settings").hidden, false, "settings should open");

  document.getElementById("wb-base").value = "https://wallabag.example";
  document.getElementById("wb-client-id").value = "client-id";
  document.getElementById("wb-client-secret").value = "client-secret";
  document.getElementById("wb-username").value = "reader";
  document.getElementById("wb-password").value = "hunter2";
  document.getElementById("wb-tags").value = "read, later";

  document.getElementById("save-settings").dispatchEvent(
    new dom.window.MouseEvent("click", { bubbles: true })
  );

  assert.equal(document.getElementById("settings").hidden, true, "settings should close");
  const stored = JSON.parse(dom.window.localStorage.getItem("readability-share.wallabag.settings"));
  assert.equal(stored.baseUrl, "https://wallabag.example");
  assert.equal(stored.clientId, "client-id");
  assert.equal(stored.username, "reader");
  assert.equal(stored.password, "hunter2");

  dom.window.close();
});

test("saving to wallabag without settings asks for them first", async () => {
  const dom = await loadIndex(indexUrl({ text: fixture("article.html") }));
  await new Promise((resolve) => setTimeout(resolve, 50));

  const { document } = dom.window;

  document.getElementById("save-wallabag").dispatchEvent(
    new dom.window.MouseEvent("click", { bubbles: true })
  );

  assert.equal(document.getElementById("settings").hidden, false, "settings should open");
  assert.match(document.getElementById("status").textContent, /wallabag details first/i);

  dom.window.close();
});

test("the action bar lives in the floating dock and hides itself when idle", async () => {
  const dom = await loadIndex(indexUrl());
  await new Promise((resolve) => setTimeout(resolve, 50));

  const { document } = dom.window;
  const dock = document.getElementById("dock");
  const actions = document.getElementById("actions");

  assert.ok(dock.contains(actions), "the buttons should float inside the dock");
  assert.ok(dock.classList.contains("is-empty"), "the dock should hide when there is nothing to do");
  assert.equal(actions.hidden, true);

  dom.window.close();
});

test("the dock appears once there is an article to act on", async () => {
  const dom = await loadIndex(indexUrl({ text: fixture("article.html") }));
  await new Promise((resolve) => setTimeout(resolve, 50));

  const { document } = dom.window;
  const dock = document.getElementById("dock");
  const actions = document.getElementById("actions");

  assert.equal(dock.classList.contains("is-empty"), false, "the dock should be visible");
  assert.equal(actions.hidden, false, "the buttons should be available");

  const labels = Array.from(actions.querySelectorAll("button")).map((b) => b.textContent.trim());
  assert.deepEqual(labels, ["Save", "Share", "Copy", "Reset"]);
  assert.equal(
    actions.querySelectorAll("button").length,
    4,
    "all four actions should share one row"
  );

  dom.window.close();
});

test("saving to wallabag reports success with a link to the entry", async () => {
  const dom = await loadIndex(indexUrl({ text: fixture("article.html") }));
  await new Promise((resolve) => setTimeout(resolve, 50));

  const { window } = dom;
  window.localStorage.setItem(
    "readability-share.wallabag.settings",
    JSON.stringify({
      baseUrl: "https://wb.example",
      clientId: "c",
      clientSecret: "s",
      username: "u",
      password: "p",
    })
  );

  window.fetch = async (url) => {
    if (String(url).includes("/oauth/v2/token")) {
      return { ok: true, status: 200, json: async () => ({ access_token: "t", expires_in: 3600 }) };
    }
    return { ok: true, status: 200, json: async () => ({ id: 77 }) };
  };

  window.document
    .getElementById("save-wallabag")
    .dispatchEvent(new window.MouseEvent("click", { bubbles: true }));
  await new Promise((resolve) => setTimeout(resolve, 50));

  const status = window.document.getElementById("status");
  assert.match(status.textContent, /Saved to wallabag/);

  const link = status.querySelector("a");
  assert.ok(link, "the status should link to the new entry");
  assert.equal(link.getAttribute("href"), "https://wb.example/view/77");

  dom.window.close();
});
