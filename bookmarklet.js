/*
 * Source + generated one-liners for the Readability Share bookmarklets.
 *
 * bookmarklets.html renders the draggable links from sources(), and
 * test/bookmarklet.test.js runs those one-liners and the functions below side
 * by side, asserting they produce identical payloads. They cannot drift.
 *
 * The app is a plain static page, so the primary bookmarklet just navigates to
 * it with the rendered DOM attached. A navigation needs no user activation, no
 * permission policy and no visible tab, and is not subject to CORS, so it is
 * the reliable path. The second bookmarklet opens the native share sheet
 * instead, for handing the HTML to some other app; that one does need a real
 * user gesture, which is why it injects a button rather than sharing directly.
 */
(function (global) {
  "use strict";

  /* Point this at wherever the page is hosted. */
  const APP_URL = "https://your-app.example/";

  const BUTTON_ID = "__readabilityShareBtn";

  /* Scroll through the page so that lazy images and infinite scroll have a
     chance to load, then put the reader back where they were. */
  const SCROLL_HOPS = 20;
  const SCROLL_DELAY = 40;
  const SCROLL_SETTLE = 60;

  /* Encoded characters of payload we are willing to put in the query string.
     8000 keeps the whole request line under nginx's default 8k
     large_client_header_buffers and Node's 16k maxHeaderSize. */
  const MAX_QUERY_PAYLOAD = 8000;

  /* Shadow DOM is not part of outerHTML, so inline it as ordinary elements. */
  function inlineShadow(orig, clone) {
    if (!orig || orig.nodeType !== 1 || !clone) return;

    if (orig.shadowRoot) {
      while (clone.firstChild) clone.removeChild(clone.firstChild);
      const kids = orig.shadowRoot.childNodes;
      for (let i = 0; i < kids.length; i++) {
        const src = kids[i];
        const dst = src.cloneNode(true);
        clone.appendChild(dst);
        inlineShadow(src, dst);
      }
      return;
    }

    const oc = orig.children;
    const cc = clone.children;
    for (let i = 0; i < oc.length && i < cc.length; i++) {
      inlineShadow(oc[i], cc[i]);
    }
  }

  function stripNoise(clone) {
    for (const el of clone.querySelectorAll("script, style")) {
      el.remove();
    }

    const walker = clone.ownerDocument.createTreeWalker(clone, 128 /* NodeFilter.SHOW_COMMENT */);
    const comments = [];
    while (walker.nextNode()) comments.push(walker.currentNode);
    for (const comment of comments) comment.remove();

    for (const el of clone.querySelectorAll("*")) {
      for (const attr of Array.from(el.attributes)) {
        const name = attr.name.toLowerCase();
        if (name.startsWith("on")) {
          el.removeAttribute(attr.name);
        } else if (
          (name === "href" || name === "src" || name === "action" || name === "xlink:href") &&
          /^\s*javascript:/i.test(attr.value)
        ) {
          el.removeAttribute(attr.name);
        }
      }
    }
  }

  function scrollThrough(doc, done) {
    const D = doc || document;
    const win = D.defaultView || global;
    const startX = win.scrollX;
    const startY = win.scrollY;
    const step = Math.max(200, win.innerHeight || 600);
    let hops = 0;

    function hop() {
      const scroller = D.scrollingElement || D.documentElement;
      const height = scroller ? scroller.scrollHeight : 0;
      const y = win.scrollY;

      if (hops++ < SCROLL_HOPS && y + (win.innerHeight || 0) < height) {
        win.scrollTo(startX, y + step);
        setTimeout(hop, SCROLL_DELAY);
        return;
      }

      win.scrollTo(startX, startY);
      setTimeout(done, SCROLL_SETTLE);
    }

    hop();
  }

  function buildShareableHtml(doc) {
    const D = doc || document;
    const clone = D.documentElement.cloneNode(true);

    /* Never ship our own button as part of the shared article. */
    const injected = clone.querySelector('[id="' + BUTTON_ID + '"]');
    if (injected) injected.remove();

    inlineShadow(D.documentElement, clone);
    stripNoise(clone);

    let doctype = "";
    try {
      if (D.doctype) doctype = new XMLSerializer().serializeToString(D.doctype) + "\n";
    } catch (err) {
      doctype = D.doctype ? "<!DOCTYPE html>\n" : "";
    }

    const url = D.location.href;
    return { html: doctype + clone.outerHTML, title: D.title || url, url: url };
  }

  function buildAppUrl(payload, appUrl, intent, fallback) {
    const base = appUrl || APP_URL;
    const encoded = encodeURIComponent(payload.html);
    const u = encodeURIComponent(payload.url);
    const t = encodeURIComponent(payload.title);
    const i = intent ? "&i=" + encodeURIComponent(intent) : "";
    const flag = fallback ? "&fallback=1" : "";

    /* Past the threshold the payload moves into the fragment, which never
       reaches the server and so dodges request-line length limits. */
    if (encoded.length > MAX_QUERY_PAYLOAD) {
      return base + "?url=" + u + "&title=" + t + i + flag + "#text=" + encoded;
    }
    return base + "?text=" + encoded + "&url=" + u + "&title=" + t + i + flag;
  }

  /* Navigating is the reliable way to hand the page over: no activation, no
     permission policy, no visible-tab requirement, no CORS. */
  function navigateTo(doc, url) {
    const D = doc || document;
    const link = D.createElement("a");
    link.href = url;
    link.style.display = "none";
    (D.body || D.documentElement).appendChild(link);
    link.click();
    link.remove();
  }

  function openInApp(doc, appUrl, intent) {
    const D = doc || document;
    scrollThrough(D, function () {
      const payload = buildShareableHtml(D);
      navigateTo(D, buildAppUrl(payload, appUrl, intent));
    });
  }

  /* ------------------------------------------------------------------ */
  /* Generated one-liners. __APP__ is replaced with the app URL.       */
  /* ------------------------------------------------------------------ */

  const COLLECT =
    "function I(O,C){if(!O||O.nodeType!==1||!C)return;if(O.shadowRoot){while(C.firstChild)C.removeChild(C.firstChild);var K=O.shadowRoot.childNodes;for(var N=0;N<K.length;N++){var S1=K[N],D1=S1.cloneNode(true);C.appendChild(D1);I(S1,D1)}return}var A=O.children,B=C.children;for(var M=0;M<A.length&&M<B.length;M++)I(A[M],B[M])}" +
    'function U(){var CL=D.documentElement.cloneNode(true),RB=CL.querySelector("#__readabilityShareBtn");if(RB)RB.remove();' +
    'I(D.documentElement,CL);' +
    'var sc=CL.querySelectorAll("script,style");for(var s=0;s<sc.length;s++)sc[s].remove();' +
    "var w=CL.ownerDocument.createTreeWalker(CL,128),cm=[],nn;while(nn=w.nextNode())cm.push(nn);" +
    "for(var c2=0;c2<cm.length;c2++)cm[c2].remove();" +
    'var al=CL.querySelectorAll("*");' +
    "for(var e=0;e<al.length;e++){var at=al[e].attributes;for(var m=at.length-1;m>=0;m--){var nm=at[m].name.toLowerCase();" +
    'if(nm.indexOf("on")===0||((nm==="href"||nm==="src"||nm==="action"||nm==="xlink:href")&&/^\\s*javascript:/i.test(at[m].value))){al[e].removeAttribute(at[m].name)}}}' +
    'var DT="";try{if(D.doctype){DT=new XMLSerializer().serializeToString(D.doctype)+"\\n"}}catch(e){DT=D.doctype?"<!DOCTYPE html>\\n":""}return DT+CL.outerHTML}' +
    "function Y(cb){var w=window,sx=w.scrollX,sy=w.scrollY,st=Math.max(200,w.innerHeight||600),n=0;" +
    "function hp(){var h=D.documentElement.scrollHeight,y=w.scrollY;" +
    "if(n++<20&&y+(w.innerHeight||0)<h){w.scrollTo(sx,y+st);setTimeout(hp,40);return}" +
    "w.scrollTo(sx,sy);setTimeout(cb,60)}hp()}";

  const APP_BODY =
    "(function(){var APP=__APP__,IN=__INTENT__,D=document;" +
    COLLECT +
    "Y(function(){" +
    'var h=U(),u=D.location.href,t=D.title||u,e=encodeURIComponent(h),QI=IN?"&i="+encodeURIComponent(IN):"";' +
    'var r=APP+(e.length>8000?"?url="+encodeURIComponent(u)+"&title="+encodeURIComponent(t)+QI+"#text="+e:"?text="+e+"&url="+encodeURIComponent(u)+"&title="+encodeURIComponent(t)+QI);' +
    'var a=D.createElement("a");a.href=r;a.style.display="none";(D.body||D.documentElement).appendChild(a);a.click();a.remove()})})();';

  const DIAG_BODY =
    '(function(){var o=[];o.push("secureContext: "+window.isSecureContext);' +
    'o.push("navigator.share: "+(typeof navigator.share));' +
    'o.push("canShare: "+(navigator.canShare?String(navigator.canShare({text:"x"})):"n/a"));' +
    'o.push("transient activation: "+(navigator.userActivation?String(navigator.userActivation.isActive):"n/a"));' +
    'o.push("sticky activation: "+(navigator.userActivation?String(navigator.userActivation.hasBeenActive):"n/a"));' +
    'o.push("visibility: "+document.visibilityState);' +
    'o.push("in iframe: "+(window.top!==window));' +
    'var p=document.permissionsPolicy;if(p&&p.allowedFeatures)o.push("web-share allowed: "+(p.allowedFeatures().indexOf("web-share")>-1));' +
    'if(navigator.share){navigator.share({title:document.title,text:"probe"}).then(function(){o.push("share: RESOLVED")})' +
    '.catch(function(e){o.push("share REJECTED: "+e.name+" - "+e.message)})}' +
    'else{o.push("navigator.share is undefined (insecure context?)")}' +
    'setTimeout(function(){alert(o.join("\\n"))},1500)})();';

  /* The app is a directory of static files, so its URL needs a trailing
     slash. Without one the query string lands on the wrong path and the
     request 404s, or worse, hits the wallabag homepage instead. */
  function normaliseAppUrl(url) {
    const raw = String(url || APP_URL).trim();
    if (!raw) return APP_URL;

    const path = raw.replace(/^https?:\/\/[^/]+/i, "");
    if (path && !path.endsWith("/") && !/\.[a-z0-9]+$/i.test(path)) {
      return raw + "/";
    }
    return raw;
  }

  function sources(appUrl, intent) {
    const app = JSON.stringify(normaliseAppUrl(appUrl));
    const target = JSON.stringify(intent || "");
    return {
      app:
        "javascript:" +
        APP_BODY.split("__INTENT__").join(target).split("__APP__").join(app),
      diag: "javascript:" + DIAG_BODY,
    };
  }

  global.ReadabilityShareBookmarks = {
    APP_URL,
    BUTTON_ID,
    MAX_QUERY_PAYLOAD,
    normaliseAppUrl,
    buildShareableHtml,
    buildAppUrl,
    navigateTo,
    openInApp,
    sources,
  };
})(typeof window !== "undefined" ? window : globalThis);
