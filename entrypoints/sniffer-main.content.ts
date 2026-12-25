import { defineContentScript } from "wxt/utils/define-content-script";
import { extractFacebookMediaFromText, isFacebookHost } from "../src/core/fb-extractor";
import { classifyMediaKind, parseContentLength } from "../src/core/media-resolver";
import type { MainHookMessage } from "../src/core/types";

const installed = Symbol.for("downloadall.mainHookInstalled");
const maxFacebookTextLength = 5_000_000;
const emittedFacebookUrls = new Set<string>();

function observe(action: () => void) {
  try {
    action();
  } catch {
    // A page can replace or freeze individual browser APIs.
  }
}

function emit(payload: MainHookMessage["payload"]) {
  if (!payload.url) return false;
  const url = new URL(payload.url, document.baseURI);
  if (!["http:", "https:", "blob:"].includes(url.protocol)) return false;
  if (!classifyMediaKind(url.href, payload.mimeType)) return false;

  const message: MainHookMessage = {
    source: "downloadall-main",
    type: "MEDIA_CANDIDATE",
    payload: { ...payload, url: url.href },
  };
  window.postMessage(message, "*");
  return true;
}

function emitFacebookMedia(text: string) {
  if (text.length > maxFacebookTextLength) return;
  for (const entry of extractFacebookMediaFromText(text)) {
    if (emittedFacebookUrls.has(entry.url)) continue;
    if (!emit({ url: entry.url, mimeType: entry.mimeType })) continue;
    if (emittedFacebookUrls.size >= 256) emittedFacebookUrls.delete(emittedFacebookUrls.values().next().value!);
    emittedFacebookUrls.add(entry.url);
  }
}

function scanFacebookScripts() {
  for (const script of document.querySelectorAll("script")) {
    const text = script.textContent;
    if (!text || text.length > maxFacebookTextLength || !/playable_url|browser_native_|hd_src|sd_src|dash_manifest/.test(text)) continue;
    emitFacebookMedia(text);
  }
}

function inspectResponse(url: string, contentType: string | null, contentLength: string | null, request?: RequestInfo | URL) {
  const mimeType = contentType?.split(";", 1)[0]?.trim().toLowerCase();
  const payload: MainHookMessage["payload"] = {
    url,
    ...(mimeType && { mimeType }),
    ...parseContentLength(contentLength === null ? [] : [{ name: "content-length", value: contentLength }]),
  };
  if (emit(payload)) return true;
  if (!request) return false;
  const requestedUrl = typeof request === "string" ? request : "url" in request ? request.url : request.href;
  return requestedUrl !== url && emit({ ...payload, url: requestedUrl });
}

function hookFetch() {
  const original = window.fetch;
  if (typeof original !== "function") return;
  window.fetch = function (this: unknown, ...args: Parameters<typeof original>) {
    const pending = original.apply(this, args);
    observe(() => {
      void pending
        .then((response) => {
          const { url, headers } = response;
          const contentType = headers.get("content-type");
          inspectResponse(url, contentType, headers.get("content-length"), args[0]);
          if (!/json|text|javascript/i.test(contentType ?? "") && !url.includes("/api/graphql")) return;
          if (!isFacebookHost(url) && !isFacebookHost(location.href)) return;
          return response.clone().text().then(emitFacebookMedia);
        })
        .catch(() => {});
    });
    return pending;
  };
}

function hookXhr() {
  const urls = new WeakMap<XMLHttpRequest, string>();
  const prototype = XMLHttpRequest.prototype;
  const { open, send } = prototype;

  function inspect(this: XMLHttpRequest, event: Event) {
    if (event.type !== "load" && this.readyState !== XMLHttpRequest.HEADERS_RECEIVED) return;
    if (event.type === "load") {
      observe(() => {
        if (this.responseType !== "" && this.responseType !== "text") return;
        if (isFacebookHost(this.responseURL) || isFacebookHost(location.href)) emitFacebookMedia(this.responseText);
      });
    }
    const url = urls.get(this);
    if (url === undefined) return;
    observe(() => {
      const type = this.getResponseHeader("content-type");
      const length = this.getResponseHeader("content-length");
      const emitted = inspectResponse(this.responseURL, type, length, url);
      if (emitted || event.type === "load") urls.delete(this);
    });
  }

  prototype.open = function (this: XMLHttpRequest, _method: string, url: string | URL) {
    Reflect.apply(open, this, arguments);
    observe(() => urls.set(this, String(url)));
  };
  prototype.send = function (this: XMLHttpRequest, ...args: Parameters<typeof send>) {
    observe(() => {
      this.addEventListener("readystatechange", inspect);
      this.addEventListener("load", inspect);
    });
    return send.apply(this, args);
  };
}

function hookMediaSource() {
  if (typeof MediaSource === "undefined") return;
  const original = MediaSource.prototype.addSourceBuffer;
  if (typeof original !== "function") return;
  MediaSource.prototype.addSourceBuffer = function (this: MediaSource, mimeType: string) {
    const buffer = original.call(this, mimeType);
    observe(() => {
      for (const media of document.querySelectorAll<HTMLMediaElement>("video, audio")) {
        const url = media.currentSrc || media.src;
        if (url.startsWith("blob:")) {
          inspectResponse(url, mimeType, null);
          return;
        }
      }
      if (location.protocol === "blob:" || classifyMediaKind(location.pathname)) {
        inspectResponse(location.href, mimeType, null);
      }
    });
    return buffer;
  };
}

export default defineContentScript({
  matches: [],
  world: "MAIN",
  runAt: "document_start",
  main() {
    if (Reflect.has(window, installed)) return;
    if (!Reflect.defineProperty(window, installed, { value: true })) return;
    observe(hookFetch);
    observe(hookXhr);
    observe(hookMediaSource);
    observe(() => {
      if (!isFacebookHost(location.href)) return;
      if (document.readyState === "loading") {
        document.addEventListener("DOMContentLoaded", () => observe(scanFacebookScripts), { once: true });
      } else {
        scanFacebookScripts();
      }
    });
  },
});
