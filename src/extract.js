/*
 * Thin wrapper around @mozilla/readability (vendored in /vendor).
 * Exposed as `window.Extract`.
 */
(function (global) {
  "use strict";

  const READERABLE_DEFAULTS = { minScore: 20, minContentLength: 140 };
  const FALLBACK_BASE_URI = "https://shared.invalid/";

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

  global.Extract = { extract, parseDocument, setBaseUri };
})(typeof window !== "undefined" ? window : globalThis);
