(function () {
  "use strict";

  const els = {
    dock: document.getElementById("dock"),
    status: document.getElementById("status"),
    preview: document.getElementById("preview"),
    previewTitle: document.getElementById("preview-title"),
    previewByline: document.getElementById("preview-byline"),
    previewSource: document.getElementById("preview-source"),
    previewContent: document.getElementById("preview-content"),
    actions: document.getElementById("actions"),
    empty: document.getElementById("empty"),
    settings: document.getElementById("settings"),
    paste: document.getElementById("paste"),
    saveWallabag: document.getElementById("save-wallabag"),
    share: document.getElementById("share"),
    copy: document.getElementById("copy"),
    reset: document.getElementById("reset"),
    openSettings: document.getElementById("open-settings"),
    saveSettings: document.getElementById("save-settings"),
    cancelSettings: document.getElementById("cancel-settings"),
    forgetSettings: document.getElementById("forget-settings"),
    extractPasted: document.getElementById("extract-pasted"),
    fields: {
      baseUrl: document.getElementById("wb-base"),
      clientId: document.getElementById("wb-client-id"),
      clientSecret: document.getElementById("wb-client-secret"),
      username: document.getElementById("wb-username"),
      password: document.getElementById("wb-password"),
      tags: document.getElementById("wb-tags"),
      autoSave: document.getElementById("wb-auto"),
      returnToPage: document.getElementById("wb-return"),
    },
  };

  const state = {
    article: null,
    rawHtml: null,
    sourceUrl: null,
    returnUrl: null,
    title: null,
    intent: null,
    awaitingSetup: false,
  };

  const AUTO_KEY = "readability-share.autosaved";
  const RETURN_DELAY = 1200;
  const INTENT_WALLABAG = "wallabag";

  function updateDock() {
    const empty = !els.status.textContent && els.actions.hidden;
    els.dock.classList.toggle("is-empty", empty);
  }

  function setStatus(message, kind) {
    els.status.textContent = message;
    els.status.dataset.kind = kind || "info";
    updateDock();
  }

  function setStatusWithLink(message, linkText, href) {
    els.status.textContent = "";
    els.status.dataset.kind = "ok";
    els.status.append(document.createTextNode(message + " "));
    const link = document.createElement("a");
    link.href = href;
    link.target = "_blank";
    link.rel = "noopener";
    link.textContent = linkText;
    els.status.append(link);
    updateDock();
  }

  function showEmpty() {
    els.preview.hidden = true;
    els.actions.hidden = true;
    els.empty.hidden = false;
    setStatus("", "info");
  }

  function showError(message) {
    els.preview.hidden = true;
    els.actions.hidden = true;
    els.empty.hidden = false;
    setStatus(message, "error");
  }

  function showResult(article, rawHtml) {
    state.article = article;
    state.rawHtml = rawHtml;

    els.empty.hidden = true;
    els.preview.hidden = false;
    els.actions.hidden = false;

    els.previewTitle.textContent = article.title || state.title || "Untitled";
    els.previewByline.textContent = article.byline || "";
    els.previewSource.textContent = state.sourceUrl || "";
    els.previewContent.innerHTML = Preview.sanitize(article.content);

    setStatus(article.length ? "Extracted " + article.length + " characters." : "Extracted.", "ok");
  }

  function readShareParams() {
    const params = new URLSearchParams(location.search);
    let text = params.get("text");

    /* Large payloads travel in the fragment, which never hits the server. */
    if (!text && location.hash) {
      text = new URLSearchParams(location.hash.replace(/^#/, "")).get("text");
    }

    return {
      text: text,
      url: params.get("url"),
      title: params.get("title"),
      fallback: params.get("fallback") === "1",
      intent: params.get("i"),
    };
  }

  function extract(html, sourceUrl) {
    const article = Extract.extract(html, { sourceUrl: sourceUrl || undefined });
    state.sourceUrl = sourceUrl || state.sourceUrl || location.href;
    state.returnUrl = sourceUrl || state.returnUrl || null;
    showResult(article, html);
  }

  /* ------------------------------------------------------------------ */
  /* Settings                                                            */
  /* ------------------------------------------------------------------ */

  function fillSettingsForm() {
    const settings = Wallabag.loadSettings() || {};
    els.fields.baseUrl.value = settings.baseUrl || "";
    els.fields.clientId.value = settings.clientId || "";
    els.fields.clientSecret.value = settings.clientSecret || "";
    els.fields.username.value = settings.username || "";
    els.fields.password.value = settings.password || "";
    els.fields.tags.value = settings.tags || "";
    els.fields.autoSave.checked = settings.autoSave !== false;
    els.fields.returnToPage.checked = settings.returnToPage !== false;
  }

  function openSettings(message) {
    fillSettingsForm();
    els.settings.hidden = false;
    if (message) setStatus(message, "info");
    els.fields.baseUrl.focus();
  }

  function closeSettings() {
    els.settings.hidden = true;
  }

  function readSettingsForm() {
    return {
      baseUrl: els.fields.baseUrl.value.trim(),
      clientId: els.fields.clientId.value.trim(),
      clientSecret: els.fields.clientSecret.value.trim(),
      username: els.fields.username.value.trim(),
      password: els.fields.password.value,
      tags: els.fields.tags.value.trim(),
      autoSave: els.fields.autoSave.checked,
      returnToPage: els.fields.returnToPage.checked,
    };
  }

  function handleSaveSettings() {
    const settings = readSettingsForm();
    if (!settings.baseUrl || !settings.clientId || !settings.username) {
      setStatus("Instance URL, client ID and username are required.", "error");
      return;
    }
    Wallabag.saveSettings(settings);
    closeSettings();
    setStatus("Settings saved.", "ok");

    /* Finishing a setup that was blocking the requested intent. */
    if (state.awaitingSetup) {
      state.awaitingSetup = false;
      applyIntent();
    }
  }

  function handleForgetSettings() {
    Wallabag.clearSettings();
    fillSettingsForm();
    setStatus("Settings forgotten.", "ok");
  }

  /* ------------------------------------------------------------------ */
  /* Actions                                                             */
  /* ------------------------------------------------------------------ */

  /* Go back to the page we came from. history.back() keeps the scroll
     position, so it is preferred when the previous entry really is the
     source page; otherwise fall back to an explicit replace. */
  function returnToSource() {
    const target = state.returnUrl;
    if (!target) return;

    let samePlace = false;
    try {
      samePlace = document.referrer && new URL(document.referrer).origin === new URL(target).origin;
    } catch (err) {
      samePlace = false;
    }

    if (samePlace && history.length > 1) {
      history.back();
    } else {
      location.replace(target);
    }
  }

  function scheduleReturn(entry, settings) {
    const link =
      entry && entry.id != null
        ? Wallabag.baseUrl(settings) + "/view/" + entry.id
        : null;

    if (settings.returnToPage === false) {
      if (link) setStatusWithLink("Saved to wallabag.", "Open it", link);
      else setStatus("Saved to wallabag.", "ok");
      return;
    }

    if (link) {
      setStatusWithLink("Saved to wallabag - returning to the page.", "Open it", link);
    } else {
      setStatus("Saved to wallabag - returning to the page.", "ok");
    }
    setTimeout(returnToSource, RETURN_DELAY);
  }

  /* Runs once per source page per tab, so a reload does not re-post. A fresh
     visit must always post, though, or the second attempt at the same
     article would silently do nothing. */
  function alreadyHandled() {
    try {
      return sessionStorage.getItem(AUTO_KEY) === (state.returnUrl || "");
    } catch (err) {
      return false;
    }
  }

  function wasReloaded() {
    try {
      const nav = performance.getEntriesByType("navigation")[0];
      return !!nav && nav.type === "reload";
    } catch (err) {
      return false;
    }
  }

  function markHandled() {
    try {
      sessionStorage.setItem(AUTO_KEY, state.returnUrl || "");
    } catch (err) {
      /* ignore */
    }
  }

  /* An explicit intent in the URL always wins. Otherwise the saved
     preference decides, and defaulting to wallabag when there are no
     settings at all lets the one-time setup complete the action. */
  function desiredIntent() {
    if (state.intent === INTENT_WALLABAG) return INTENT_WALLABAG;
    const settings = Wallabag.loadSettings();
    if (settings && settings.autoSave === false) return "manual";
    return INTENT_WALLABAG;
  }

  async function applyIntent() {
    if (desiredIntent() !== INTENT_WALLABAG) return;
    if (wasReloaded() && alreadyHandled()) return;
    await saveToWallabag({ auto: true });
  }

  async function saveToWallabag(options) {
    const auto = Boolean(options && options.auto);
    if (!state.article) return;

    const settings = Wallabag.loadSettings();
    if (!settings) {
      state.awaitingSetup = true;
      openSettings("Add your wallabag details first.");
      return;
    }

    setStatus("Saving to wallabag…", "info");
    els.saveWallabag.disabled = true;

    try {
      const entry = await Wallabag.saveEntry(settings, {
        url: state.sourceUrl,
        title: state.article.title || state.title || "Untitled",
        content: state.article.content,
        tags: settings.tags
          ? String(settings.tags)
              .split(",")
              .map((tag) => tag.trim())
              .filter(Boolean)
          : [],
      });

      if (auto) {
        markHandled();
        scheduleReturn(entry, settings);
        return;
      }

      if (entry && entry.id != null) {
        setStatusWithLink(
          "Saved to wallabag.",
          "Open it",
          Wallabag.baseUrl(settings) + "/view/" + entry.id
        );
      } else {
        setStatus("Saved to wallabag.", "ok");
      }
    } catch (err) {
      setStatus("Could not save to wallabag: " + (err && err.message ? err.message : err), "error");
    } finally {
      els.saveWallabag.disabled = false;
    }
  }

  async function shareArticle() {
    const article = state.article;
    if (!article) return;

    if (typeof navigator.share !== "function") {
      setStatus("Web Share is not available here. Use Copy HTML instead.", "error");
      return;
    }

    const data = {
      title: article.title || state.title || "Article",
      text: article.content,
    };

    try {
      if (navigator.canShare && !navigator.canShare(data)) {
        throw new Error("this target cannot share this content");
      }
      await navigator.share(data);
      setStatus("Shared.", "ok");
    } catch (err) {
      if (err && err.name === "AbortError") return;
      setStatus("Sharing failed: " + (err && err.message ? err.message : "unknown error"), "error");
    }
  }

  async function copyArticle() {
    const html = state.article ? state.article.content : state.rawHtml;
    if (!html) return;

    try {
      await navigator.clipboard.writeText(html);
      setStatus("Copied HTML to clipboard.", "ok");
    } catch (err) {
      setStatus("Copy failed. Select the preview and copy it manually.", "error");
    }
  }

  function handleExtractPasted() {
    const html = els.paste.value.trim();
    if (!html) {
      setStatus("Paste some HTML first.", "error");
      return;
    }
    try {
      extract(html, null);
    } catch (err) {
      showError(err.message || "Extraction failed.");
    }
  }

  function init() {
    const params = readShareParams();
    state.intent = params.intent;
    if (params.title) state.title = params.title;

    if (!params.text) {
      showEmpty();
      return;
    }

    try {
      extract(params.text, params.url);
    } catch (err) {
      showError(err.message || "Extraction failed.");
      return;
    }

    if (!Wallabag.loadSettings()) {
      state.awaitingSetup = true;
      openSettings("Add your wallabag details first.");
      return;
    }

    if (params.fallback) {
      setStatus("Opened directly - the share sheet was not available.", "info");
    }
    applyIntent();
  }

  els.saveWallabag.addEventListener("click", function () {
    saveToWallabag();
  });
  els.share.addEventListener("click", shareArticle);
  els.copy.addEventListener("click", copyArticle);
  els.extractPasted.addEventListener("click", handleExtractPasted);
  els.openSettings.addEventListener("click", () => openSettings());
  els.saveSettings.addEventListener("click", handleSaveSettings);
  els.cancelSettings.addEventListener("click", closeSettings);
  els.forgetSettings.addEventListener("click", handleForgetSettings);
  els.reset.addEventListener("click", () => {
    state.article = null;
    state.rawHtml = null;
    els.paste.value = "";
    showEmpty();
  });

  init();
})();
