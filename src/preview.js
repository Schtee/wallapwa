/*
 * Minimal, dependency-free sanitizer for rendering extracted article HTML.
 * Readability strips scripts/iframes/forms and javascript: links, but it leaves
 * inline event handlers and style attributes, so we clean those here before
 * inserting the markup with innerHTML. Exposed as `window.Preview`.
 */
(function (global) {
  "use strict";

  const REMOVE_TAGS = [
    "script",
    "noscript",
    "template",
    "iframe",
    "frame",
    "frameset",
    "object",
    "embed",
    "applet",
    "form",
    "input",
    "textarea",
    "select",
    "button",
    "link",
    "meta",
    "base",
    "style",
    "svg",
    "canvas",
  ];

  const URL_ATTRS = [
    "href",
    "src",
    "srcset",
    "poster",
    "data",
    "action",
    "formaction",
    "xlink:href",
    "cite",
    "background",
  ];

  const DANGEROUS_URL = /^\s*(javascript|vbscript|data\s*:\s*text\/html)/i;

  function sanitize(html) {
    const doc = new DOMParser().parseFromString(html, "text/html");

    for (const el of doc.querySelectorAll(REMOVE_TAGS.join(","))) {
      el.remove();
    }

    for (const el of doc.querySelectorAll("*")) {
      for (const attr of Array.from(el.attributes)) {
        const name = attr.name.toLowerCase();

        if (name.startsWith("on") || name === "style") {
          el.removeAttribute(attr.name);
          continue;
        }

        if (URL_ATTRS.includes(name) && DANGEROUS_URL.test(attr.value)) {
          el.removeAttribute(attr.name);
        }
      }
    }

    return doc.body.innerHTML;
  }

  global.Preview = { sanitize };
})(typeof window !== "undefined" ? window : globalThis);
