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

  /* Live form state (typed text, checked boxes, selected options) is not in
     the markup, so copy it onto the clone. */
  function syncFormState(doc, clone) {
    const orig = doc.querySelectorAll("input,textarea,select");
    const copy = clone.querySelectorAll("input,textarea,select");

    for (let i = 0; i < orig.length && i < copy.length; i++) {
      const o = orig[i];
      const c = copy[i];

      if (o.tagName === "TEXTAREA") {
        c.textContent = o.value;
      } else if (o.tagName === "SELECT") {
        for (let j = 0; j < c.options.length; j++) {
          if (o.options[j] && o.options[j].selected) {
            c.options[j].setAttribute("selected", "selected");
          } else {
            c.options[j].removeAttribute("selected");
          }
        }
      } else if (o.type === "checkbox" || o.type === "radio") {
        if (o.checked) c.setAttribute("checked", "checked");
        else c.removeAttribute("checked");
      } else {
        c.setAttribute("value", o.value);
      }
    }
  }

  function buildShareableHtml(doc) {
    const D = doc || document;
    const clone = D.documentElement.cloneNode(true);

    /* Never ship our own button as part of the shared article. */
    const injected = clone.querySelector('[id="' + BUTTON_ID + '"]');
    if (injected) injected.remove();

    syncFormState(D, clone);
    inlineShadow(D.documentElement, clone);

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
    const payload = buildShareableHtml(doc);
    navigateTo(doc, buildAppUrl(payload, appUrl, intent));
    return payload;
  }

  /* Opens the native share sheet. Needs a real user gesture, so the caller
     must be a click handler. */
  function injectShareButton(doc, appUrl, intent) {
    const D = doc || document;
    const existing = D.getElementById(BUTTON_ID);
    if (existing) return existing;

    const win = D.defaultView || global;
    const button = D.createElement("button");
    button.id = BUTTON_ID;
    button.type = "button";
    button.textContent = "Share clean HTML";
    button.style.cssText =
      "position:fixed;z-index:2147483647;right:8px;bottom:8px;padding:10px 14px;" +
      "font:600 14px system-ui;border:0;border-radius:999px;background:#232946;" +
      "color:#fff;box-shadow:0 4px 16px rgba(0,0,0,.3);cursor:pointer";

    button.addEventListener("click", function () {
      const payload = buildShareableHtml(D);

      if (!win.navigator || !win.navigator.share) {
        navigateTo(D, buildAppUrl(payload, appUrl, intent, true));
        return;
      }

      win.navigator
        .share({ title: payload.title, text: payload.html, url: payload.url })
        .catch(function (err) {
          /* AbortError means the user closed the sheet, not a failure. */
          if (err && err.name === "AbortError") return;
          navigateTo(D, buildAppUrl(payload, appUrl, intent, true));
        });
    });

    (D.body || D.documentElement).appendChild(button);
    return button;
  }

  /* ------------------------------------------------------------------ */
  /* Generated one-liners. __APP__ is replaced with the app URL.       */
  /* ------------------------------------------------------------------ */

  const COLLECT =
    "function I(O,C){if(!O||O.nodeType!==1||!C)return;if(O.shadowRoot){while(C.firstChild)C.removeChild(C.firstChild);var K=O.shadowRoot.childNodes;for(var N=0;N<K.length;N++){var S1=K[N],D1=S1.cloneNode(true);C.appendChild(D1);I(S1,D1)}return}var A=O.children,B=C.children;for(var M=0;M<A.length&&M<B.length;M++)I(A[M],B[M])}" +
    'function U(){var CL=D.documentElement.cloneNode(true),RB=CL.querySelector("#__readabilityShareBtn");if(RB)RB.remove();' +
    'var OF=D.querySelectorAll("input,textarea,select"),CF=CL.querySelectorAll("input,textarea,select");' +
    "for(var i=0;i<OF.length&&i<CF.length;i++){var a=OF[i],c=CF[i];" +
    'if(a.tagName==="TEXTAREA"){c.textContent=a.value}' +
    'else if(a.tagName==="SELECT"){for(var j=0;j<c.options.length;j++){if(a.options[j]&&a.options[j].selected){c.options[j].setAttribute("selected","selected")}else{c.options[j].removeAttribute("selected")}}}' +
    'else if(a.type==="checkbox"||a.type==="radio"){if(a.checked){c.setAttribute("checked","checked")}else{c.removeAttribute("checked")}}' +
    'else{c.setAttribute("value",a.value)}}I(D.documentElement,CL);' +
    'var DT="";try{if(D.doctype){DT=new XMLSerializer().serializeToString(D.doctype)+"\\n"}}catch(e){DT=D.doctype?"<!DOCTYPE html>\\n":""}return DT+CL.outerHTML}';

  const APP_BODY =
    "(function(){var APP=__APP__,IN=__INTENT__,D=document;" +
    COLLECT +
    'var h=U(),u=D.location.href,t=D.title||u,e=encodeURIComponent(h),QI=IN?"&i="+encodeURIComponent(IN):"";' +
    'var r=APP+(e.length>8000?"?url="+encodeURIComponent(u)+"&title="+encodeURIComponent(t)+QI+"#text="+e:"?text="+e+"&url="+encodeURIComponent(u)+"&title="+encodeURIComponent(t)+QI);' +
    'var a=D.createElement("a");a.href=r;a.style.display="none";(D.body||D.documentElement).appendChild(a);a.click();a.remove()})();';

  const SHARE_BODY =
    "(function(){var APP=__APP__,IN=__INTENT__,D=document;" +
    COLLECT +
    'function G(){var h=U(),u=D.location.href,t=D.title||u,e=encodeURIComponent(h),QI=IN?"&i="+encodeURIComponent(IN):"";' +
    'var r=APP+(e.length>8000?"?url="+encodeURIComponent(u)+"&title="+encodeURIComponent(t)+QI+"&fallback=1#text="+e:"?text="+e+"&url="+encodeURIComponent(u)+"&title="+encodeURIComponent(t)+QI+"&fallback=1");' +
    'var a=D.createElement("a");a.href=r;a.style.display="none";(D.body||D.documentElement).appendChild(a);a.click();a.remove()}' +
    'if(D.getElementById("__readabilityShareBtn"))return;' +
    'var b=D.createElement("button");b.id="__readabilityShareBtn";b.type="button";b.textContent="Share clean HTML";' +
    'b.style.cssText="position:fixed;z-index:2147483647;right:8px;bottom:8px;padding:10px 14px;font:600 14px system-ui;border:0;border-radius:999px;background:#232946;color:#fff;box-shadow:0 4px 16px rgba(0,0,0,.3);cursor:pointer";' +
    'b.addEventListener("click",function(){var h=U(),u=D.location.href;if(!navigator.share){G();return}' +
    'navigator.share({title:D.title||u,text:h,url:u}).catch(function(e){if(e&&e.name==="AbortError")return;G()})});' +
    "(D.body||D.documentElement).appendChild(b)})();";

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

  function sources(appUrl, intent) {
    const app = JSON.stringify(appUrl || APP_URL);
    const target = JSON.stringify(intent || "");
    return {
      app:
        "javascript:" +
        APP_BODY.split("__INTENT__").join(target).split("__APP__").join(app),
      share:
        "javascript:" +
        SHARE_BODY.split("__INTENT__").join(target).split("__APP__").join(app),
      diag: "javascript:" + DIAG_BODY,
    };
  }

  global.ReadabilityShareBookmarks = {
    APP_URL,
    BUTTON_ID,
    MAX_QUERY_PAYLOAD,
    buildShareableHtml,
    buildAppUrl,
    navigateTo,
    openInApp,
    injectShareButton,
    sources,
  };
})(typeof window !== "undefined" ? window : globalThis);
