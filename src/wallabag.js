/*
 * Minimal wallabag API client.
 *
 * wallabag enables CORS on ^/api/ and ^/oauth/ (allow_origin: ['*'],
 * allow_headers: ['Authorization','content-type']), so this works from a page
 * on any origin. Authentication is OAuth2 only in current wallabag: there is
 * no more X-Auth-Token or "API password", just the password grant against a
 * client you create at /developer/client/create.
 */
(function (global) {
  "use strict";

  const SETTINGS_KEY = "readability-share.wallabag.settings";
  const TOKEN_KEY = "readability-share.wallabag.token";
  const TOKEN_MARGIN_SECONDS = 60;

  function readJson(key) {
    try {
      const raw = global.localStorage.getItem(key);
      return raw ? JSON.parse(raw) : null;
    } catch (err) {
      return null;
    }
  }

  function writeJson(key, value) {
    try {
      global.localStorage.setItem(key, JSON.stringify(value));
    } catch (err) {
      /* Private mode or a full quota; the session still works. */
    }
  }

  function baseUrl(settings) {
    return String(settings.baseUrl || "").replace(/\/+$/, "");
  }

  function loadSettings() {
    const settings = readJson(SETTINGS_KEY);
    if (!settings || !settings.baseUrl || !settings.clientId) return null;
    return settings;
  }

  function saveSettings(settings) {
    writeJson(SETTINGS_KEY, settings);
  }

  function clearSettings() {
    try {
      global.localStorage.removeItem(SETTINGS_KEY);
      global.localStorage.removeItem(TOKEN_KEY);
    } catch (err) {
      /* ignore */
    }
  }

  function readToken() {
    const token = readJson(TOKEN_KEY);
    if (!token || !token.accessToken || !token.expiresAt) return null;
    return token;
  }

  function storeToken(data) {
    const token = {
      accessToken: data.access_token,
      refreshToken: data.refresh_token || null,
      expiresAt: Date.now() + (Number(data.expires_in) || 3600) * 1000,
    };
    writeJson(TOKEN_KEY, token);
    return token.accessToken;
  }

  async function requestToken(settings, params) {
    const response = await fetch(baseUrl(settings) + "/oauth/v2/token", {
      method: "POST",
      headers: { "Content-Type": "application/x-www-form-urlencoded" },
      body: new URLSearchParams(params),
    });

    if (!response.ok) {
      let detail = "";
      try {
        detail = (await response.text()).slice(0, 200);
      } catch (err) {
        /* ignore */
      }
      throw new Error("token request failed with status " + response.status + " " + detail);
    }
    return response.json();
  }

  async function getToken(settings) {
    const cached = readToken();
    if (cached && cached.expiresAt - Date.now() > TOKEN_MARGIN_SECONDS * 1000) {
      return cached.accessToken;
    }

    if (cached && cached.refreshToken) {
      try {
        const data = await requestToken(settings, {
          grant_type: "refresh_token",
          refresh_token: cached.refreshToken,
          client_id: settings.clientId,
          client_secret: settings.clientSecret,
        });
        return storeToken(data);
      } catch (err) {
        /* Fall through to the password grant. */
      }
    }

    const data = await requestToken(settings, {
      grant_type: "password",
      client_id: settings.clientId,
      client_secret: settings.clientSecret,
      username: settings.username,
      password: settings.password,
    });
    return storeToken(data);
  }

  async function saveEntry(settings, entry) {
    const token = await getToken(settings);

    const payload = {
      url: entry.url,
      title: entry.title,
      content: entry.content,
    };
    if (entry.tags && entry.tags.length) payload.tags = entry.tags;
    if (entry.starred) payload.starred = 1;
    if (entry.archived) payload.archive = 1;

    const response = await fetch(baseUrl(settings) + "/api/entries", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: "Bearer " + token,
      },
      body: JSON.stringify(payload),
    });

    if (!response.ok) {
      let detail = "";
      try {
        detail = (await response.text()).slice(0, 300);
      } catch (err) {
        /* ignore */
      }
      throw new Error("wallabag returned " + response.status + " " + detail);
    }
    return response.json();
  }

  global.Wallabag = {
    loadSettings,
    saveSettings,
    clearSettings,
    getToken,
    saveEntry,
    baseUrl,
  };
})(typeof window !== "undefined" ? window : globalThis);
