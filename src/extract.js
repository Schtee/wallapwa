/*
 * Thin wrapper around @mozilla/readability (vendored in /vendor).
 * Exposed as `window.Extract`.
 */
(function (global) {
  "use strict";

  const READERABLE_DEFAULTS = { minScore: 20, minContentLength: 140 };
  const FALLBACK_BASE_URI = "https://shared.invalid/";

  /* Readability drops anything hidden, so a "show more" wrapper would take
     the article with it. Only reveal things that hold a decent amount of
     text, so banners and modals stay hidden. */
  const REVEAL_MIN_TEXT = 500;

  function isHiddenForReadability(el) {
    if (el.style && el.style.display === "none") return true;
    if (el.style && el.style.visibility === "hidden") return true;
    if (el.hasAttribute("hidden")) return true;
    if (el.getAttribute("aria-hidden") === "true") {
      const cls = el.className;
      const isFallbackImage =
        cls && typeof cls.includes === "function" && cls.includes("fallback-image");
      if (!isFallbackImage) return true;
    }
    return false;
  }

  function revealHiddenContent(doc, minText) {
    if (!doc.body) return;
    const threshold = typeof minText === "number" ? minText : REVEAL_MIN_TEXT;
    const elements = doc.body.querySelectorAll("*");

    for (const el of elements) {
      if (!isHiddenForReadability(el)) continue;
      if ((el.textContent || "").trim().length < threshold) continue;

      el.removeAttribute("hidden");
      el.removeAttribute("aria-hidden");
      if (el.style) {
        el.style.removeProperty("display");
        el.style.removeProperty("visibility");
      }
    }
  }

  /* Collapsed sections are in the DOM already, but opening them means the
     saved article reads as expanded. */
  function expandDetails(doc) {
    for (const details of doc.querySelectorAll("details")) {
      details.setAttribute("open", "");
    }
  }

  /* Inline event handlers and javascript: urls have no business in a saved
     article, and the bookmarklet already strips them. Doing it here as well
     covers pages that were pasted in by hand. */
  const DANGEROUS_URL_ATTRS = ["href", "src", "action", "xlink:href", "formaction"];

  function stripDangerous(doc) {
    for (const el of doc.querySelectorAll("*")) {
      for (const attr of Array.from(el.attributes)) {
        const name = attr.name.toLowerCase();
        if (name.startsWith("on")) {
          el.removeAttribute(attr.name);
        } else if (
          DANGEROUS_URL_ATTRS.includes(name) &&
          /^\s*javascript:/i.test(attr.value)
        ) {
          el.removeAttribute(attr.name);
        }
      }
    }
  }

  function prepareDocument(doc, options) {
    options = options || {};
    expandDetails(doc);
    revealHiddenContent(doc, options.revealMinText);
    stripDangerous(doc);
    return doc;
  }

  function setBaseUri(doc, sourceUrl) {
    const uri = sourceUrl || FALLBACK_BASE_URI;

    // Readability resolves relative URLs against document.baseURI, which for a
    // DOMParser document is the app's own origin. Override it so extracted
    // links point at the source (or a neutral placeholder) instead.
    try {
      Object.defineProperty(doc, "baseURI", { value: uri, configurable: true });
    } catch (err) {
      // Some engines disallow overriding; the <base> element below still helps.
    }

    let base = doc.querySelector("base");
    if (!base) {
      base = doc.createElement("base");
      doc.head.insertBefore(base, doc.head.firstChild);
    }
    base.href = uri;
  }

  function parseDocument(htmlString, sourceUrl) {
    const doc = new DOMParser().parseFromString(htmlString, "text/html");
    setBaseUri(doc, sourceUrl);
    return doc;
  }

  function extract(htmlString, options) {
    options = options || {};

    if (typeof htmlString !== "string" || !htmlString.trim()) {
      const err = new Error("No HTML input was provided.");
      err.code = "NO_INPUT";
      throw err;
    }

    const doc = parseDocument(htmlString, options.sourceUrl);
    prepareDocument(doc, options.prepare);

    const readerableOptions = Object.assign({}, READERABLE_DEFAULTS, options.readerable);
    if (!global.isProbablyReaderable(doc, readerableOptions)) {
      const err = new Error("This page does not look like a readable article.");
      err.code = "NOT_READERABLE";
      throw err;
    }

    const article = new global.Readability(doc, options.readabilityOptions).parse();
    if (!article || !article.content) {
      const err = new Error("Readability could not extract any article content.");
      err.code = "EXTRACTION_FAILED";
      throw err;
    }

    return article;
  }

  global.Extract = { extract, parseDocument, setBaseUri, prepareDocument, revealHiddenContent };
})(typeof window !== "undefined" ? window : globalThis);
