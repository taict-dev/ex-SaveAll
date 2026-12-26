import { isRedditHost } from "../src/core/reddit-extractor";
import { redditResponse, rememberReddit, resolveReddit } from "../src/core/reddit-sniffer";
import { isThreadsHost } from "../src/core/threads-extractor";
import { cachePlayback, observesPlayback, resolvePlaybackPick } from "../src/adapters/bilibili-douyin-main";
import { isBilibiliHost, isDouyinHost } from "../src/core/bilibili-douyin-extractor";
import { installFullPlayer } from "#full-adapters";
import { isTikTokHost } from "../src/core/tiktok-extractor";
import { cacheTikTokResponse, resolveTikTokPick } from "../src/adapters/tiktok-main";
import { isInstagramHost } from "../src/core/ig-extractor";
import { rememberInstagram, resolveInstagram } from "../src/core/ig-sniffer";
import { defineContentScript } from "wxt/utils/define-content-script";
import { extractFacebookMediaForVideo, extractFacebookMediaFromText, hasFacebookMediaMarker, isFacebookHost, type FacebookExtractedMedia } from "../src/core/fb-extractor";
import { indexPinterestMedia, isPinterestHost, type PinterestMedia } from "../src/core/pinterest-extractor";
import { classifyMediaKind, parseContentLength } from "../src/core/media-resolver";
import type { MainHookMessage } from "../src/core/types";
import { isXHost } from "../src/core/x-extractor";
import { isXGraphql, rememberXResponse, resolveXVideo } from "../src/core/x-sniffer";

const installed = Symbol.for("downloadall.mainHookInstalled");
const maxFacebookTextLength = 5_000_000;
const emittedFacebookUrls = new Set<string>();
const recentFacebookGraphql: string[] = [];
let nextGraphqlSlot = 0;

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

function emitFacebookMedia(text: string, responseUrl?: string) {
  if (text.length > maxFacebookTextLength) return;
  if (responseUrl?.includes("/graphql") && text.length <= 2_000_000 && hasFacebookMediaMarker(text)) {
    recentFacebookGraphql[nextGraphqlSlot] = text;
    nextGraphqlSlot = (nextGraphqlSlot + 1) % 15;
  }
  for (const entry of extractFacebookMediaFromText(text)) {
    if (emittedFacebookUrls.has(entry.url)) continue;
    if (!emit({ url: entry.url, mimeType: entry.mimeType })) continue;
    if (emittedFacebookUrls.size >= 256) emittedFacebookUrls.delete(emittedFacebookUrls.values().next().value!);
    emittedFacebookUrls.add(entry.url);
  }
}

function* facebookScriptTexts() {
  for (const script of document.querySelectorAll("script")) {
    const text = script.textContent;
    if (!text || text.length > maxFacebookTextLength || !hasFacebookMediaMarker(text)) continue;
    yield text;
  }
}

function scanFacebookScripts() {
  for (const text of facebookScriptTexts()) emitFacebookMedia(text);
}

const skipFiberKeys = new Set(["children", "_owner", "return", "sibling", "child", "alternate", "stateNode", "ref", "parentNode", "window", "document"]);
const hdFields = new Set(["hdSrc", "hdSrcNoRatelimit", "browser_native_hd_url", "playable_url_quality_hd", "hd_src_no_ratelimit", "hd_src"]);
const sdFields = new Set(["sdSrc", "sdSrcNoRatelimit", "browser_native_sd_url", "playable_url", "sd_src_no_ratelimit", "sd_src"]);
const dashFields = new Set(["manifest", "dash_manifest", "dash_manifest_xml_string", "playable_url_dash"]);
const playerMediaFields = [...hdFields, ...sdFields, ...dashFields];
const videoIdFields = ["videoFBID", "video_id", "videoID", "videoId", "video_fbid", "story_id", "storyID", "storyId"];

function ownValue(object: unknown, key: string): unknown {
  if (object && typeof object === "object") return Object.getOwnPropertyDescriptor(object, key)?.value;
}

function numericId(object: object, ...keys: string[]) {
  for (const key of keys) {
    const value = ownValue(object, key);
    if ((typeof value === "string" || typeof value === "number") && /^\d{10,}$/.test(String(value))) return String(value);
  }
}

function mp4Label(object: object, key: string) {
  if (hdFields.has(key)) return "HD MP4";
  if (sdFields.has(key)) return "SD MP4";
  if (key !== "progressive_url") return;
  const quality = ownValue(ownValue(object, "metadata"), "quality") ?? ownValue(object, "quality");
  const tier = typeof quality === "string" ? quality.toUpperCase() : "";
  return tier === "HD" ? "HD MP4" : tier === "SD" ? "SD MP4" : "MP4";
}

function findFacebookVideoFiber(video: HTMLVideoElement) {
  const root = document.querySelector('[id^="mount_"]') || document.body;
  if (!root) return;
  const keys = Object.getOwnPropertyNames(root);
  const key = keys.find((key) => key.startsWith("__reactContainer$")) ?? keys.find((key) => key.startsWith("__reactFiber$"));
  if (!key) return;

  const queue: object[] = [];
  const seen = new WeakSet<object>();
  function enqueue(fiber: unknown) {
    if (queue.length >= 40_000 || !fiber || typeof fiber !== "object" || seen.has(fiber)) return;
    seen.add(fiber);
    queue.push(fiber);
  }

  enqueue(ownValue(root, key));
  for (const fiber of queue) {
    if (ownValue(fiber, "stateNode") === video) return fiber;
    enqueue(ownValue(fiber, "child"));
    enqueue(ownValue(fiber, "sibling"));
  }
}

function facebookFiberMedia(video: HTMLVideoElement, hintVideoId: string | undefined, media: Map<string, FacebookExtractedMedia>) {
  const visited = new WeakSet<object>();
  let remaining = 400;
  let videoId: string | undefined;
  let fallbackId: string | undefined;

  function readField(value: object, key: string, field: unknown) {
    if (typeof field !== "string" || !field) return;
    const isUrl = /^https?:\/\//i.test(field);
    if (dashFields.has(key)) {
      const isXml = field.startsWith("<?xml") || field.includes("<MPD");
      if (!isXml && !isUrl) return;
      const manifest = isXml ? { dash_manifest: field } : { playable_url_dash: field };
      for (const entry of extractFacebookMediaFromText(JSON.stringify(manifest))) media.set(entry.url, entry);
    } else if (isUrl) {
      const label = mp4Label(value, key);
      if (label) media.set(field, { url: field, kind: "video", mimeType: "video/mp4", label, quality: label === "HD MP4" ? "HD" : "SD" });
    }
  }

  function readPlayerData(value: unknown) {
    if (!value || typeof value !== "object") return;
    videoId ??= numericId(value, ...videoIdFields);
    fallbackId ??= numericId(value, "id");
    for (const key of playerMediaFields) readField(value, key, ownValue(value, key));
  }

  function readPlayer(fiber: unknown) {
    for (const props of [ownValue(fiber, "memoizedProps"), ownValue(fiber, "pendingProps"), fiber]) {
      const implementations = ownValue(props, "implementations");
      const metadata = ownValue(props, "coreVideoPlayerMetaData");
      if (!metadata && !Array.isArray(implementations)) continue;
      readPlayerData(metadata);
      if (Array.isArray(implementations)) {
        for (const implementation of implementations) readPlayerData(ownValue(implementation, "data"));
      }
      readPlayerData(props);
      if (media.size) return;
    }
  }

  function walk(value: unknown, depth: number, inList = false) {
    if (!value || typeof value !== "object" || depth > 6 || !remaining || visited.has(value) || value instanceof Node || value === window) return;
    visited.add(value);
    remaining--;
    const explicitId = numericId(value, ...videoIdFields);
    const id = explicitId ?? numericId(value, "id");
    // Only a player outside a collection can establish the identity of the picked video.
    if (!inList) videoId ??= explicitId;
    const knownId = videoId ?? hintVideoId ?? fallbackId;
    if (inList) {
      if (id ? id !== knownId : !ownValue(value, "progressive_url")) return;
    } else if (id && knownId && id !== knownId) return;
    fallbackId ??= id;

    const isList = Array.isArray(value);
    for (const key of Object.keys(value)) {
      if (isList && !remaining) break;
      if (skipFiberKeys.has(key)) continue;
      const field = ownValue(value, key);
      if (typeof field === "object") walk(field, depth + 1, isList);
      else readField(value, key, field);
    }
  }

  let level = Object.getOwnPropertyNames(video)
    .filter((key) => /^__react(?:Fiber|InternalInstance|Props)\$/.test(key))
    .map((key) => ownValue(video, key));
  if (!level.length) {
    const fiber = findFacebookVideoFiber(video);
    if (fiber) level.push(fiber);
  }
  const maxLevels = location.pathname.startsWith("/stories/") ? 50 : 40;
  for (let i = 0; i < maxLevels && level.length; i++) {
    for (const fiber of level) observe(() => readPlayer(fiber));
    if (media.size) break;
    for (const fiber of level) observe(() => walk(fiber, 0));
    if (media.size) break;
    level = level.map((fiber) => ownValue(fiber, "return")).filter(Boolean);
  }
  return videoId ?? hintVideoId ?? fallbackId;
}

function resolveFacebookVideo(event: MessageEvent) {
  const { data } = event;
  if (event.source !== window || data?.source !== "downloadall-picker" || data?.type !== "RESOLVE_FB_VIDEO" || typeof data.requestId !== "string") return;
  const { requestId } = data;
  const posterToken = typeof data.posterToken === "string" ? data.posterToken : undefined;
  let videoId = typeof data.videoId === "string" ? data.videoId : undefined;
  const media = new Map<string, FacebookExtractedMedia>();
  observe(() => {
    const video = document.querySelector<HTMLVideoElement>(`video[data-downloadall-pick="${CSS.escape(requestId)}"]`);
    if (!video) return;
    videoId = facebookFiberMedia(video, videoId, media);
    if (media.size || (!videoId && !posterToken)) return;
    for (const texts of [facebookScriptTexts(), recentFacebookGraphql]) {
      for (const text of texts) {
        for (const entry of extractFacebookMediaForVideo(text, { videoId, posterToken })) media.set(entry.url, entry);
      }
    }
  });
  window.postMessage({ source: "downloadall-main", type: "RESOLVE_FB_VIDEO_RESULT", requestId, videoId, media: [...media.values()] }, "*");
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

const pinterestPins = new Map<string, PinterestMedia>();

function resolvePinterestPin(event: MessageEvent) {
  const data = event.data;
  if (event.source !== window || data?.source !== "downloadall-picker" || data.type !== "RESOLVE_PIN") return;
  const { id, requestId } = data;
  if (typeof id !== "string" || !/^\d+$/.test(id) || typeof requestId !== "string") return;
  const media = pinterestPins.get(id);
  window.postMessage({ source: "downloadall-main", type: "RESOLVE_PIN_RESULT", requestId, media }, location.origin);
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
          if (redditResponse(url)) return response.clone().text().then(rememberReddit);
          if (isXGraphql(url)) return response.clone().text().then(rememberXResponse);
          if (!/json|text|javascript/i.test(contentType ?? "") && !url.includes("/api/graphql")) return;
          if (observesPlayback(url)) return response.clone().text().then(text => cachePlayback(url, text));
          if (isTikTokHost(location.hostname) && url.includes("/api/")) return response.clone().text().then(cacheTikTokResponse);
          if ((isInstagramHost(location.hostname) || isThreadsHost(location.hostname)) && /\/(?:api|graphql)\b/.test(url)) return response.clone().text().then(rememberInstagram);
          if (isPinterestHost(location.href) && isPinterestHost(url) && (/json/i.test(contentType ?? "") || /graphql|\/resource\//i.test(url))) {
            return response.clone().text().then((text) => indexPinterestMedia(text, pinterestPins));
          }
          if (!isFacebookHost(url) && !isFacebookHost(location.href)) return;
          return response.clone().text().then((text) => emitFacebookMedia(text, url));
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
        if (observesPlayback(this.responseURL) && ["", "text", "json"].includes(this.responseType)) {
          cachePlayback(this.responseURL, this.response);
          return;
        }
        if (isTikTokHost(location.hostname) && this.responseURL.includes("/api/")) {
          if (["", "text", "json"].includes(this.responseType)) cacheTikTokResponse(this.response);
          return;
        }
        if ((isInstagramHost(location.hostname) || isThreadsHost(location.hostname)) && /\/(?:api|graphql)\b/.test(this.responseURL || urls.get(this) || "")) {
          if (this.responseType === "json") rememberInstagram(this.response);
          else if (!this.responseType || this.responseType === "text") rememberInstagram(this.responseText);
          return;
        }
        if (redditResponse(this.responseURL || urls.get(this) || "")) {
          if (this.responseType === "json") rememberReddit(this.response);
          else if (!this.responseType || this.responseType === "text") rememberReddit(this.responseText);
          return;
        }
        if (isXGraphql(this.responseURL || urls.get(this) || "")) {
          if (this.responseType === "json") rememberXResponse(this.response);
          else if (!this.responseType || this.responseType === "text") rememberXResponse(this.responseText);
          return;
        }
        if (isPinterestHost(location.href) && isPinterestHost(this.responseURL)) {
          if (this.responseType === "json") indexPinterestMedia(this.response, pinterestPins);
          else if (!this.responseType || this.responseType === "text") indexPinterestMedia(this.responseText, pinterestPins);
          return;
        }
        if (this.responseType !== "" && this.responseType !== "text") return;
        if (isFacebookHost(this.responseURL) || isFacebookHost(location.href)) emitFacebookMedia(this.responseText, this.responseURL || urls.get(this));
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
    if (__BUILD_TARGET__ === "full") observe(installFullPlayer);
    if (isBilibiliHost(location.hostname) || isDouyinHost(location.hostname)) window.addEventListener("saveall-playback-pick", event => observe(() => resolvePlaybackPick(event)), true);
    if (isTikTokHost(location.hostname)) window.addEventListener("saveall-tiktok-pick", event => observe(() => resolveTikTokPick(event)), true);
    observe(hookFetch);
    observe(hookXhr);
    observe(hookMediaSource);
    observe(() => {
      if ((isInstagramHost(location.hostname) || isThreadsHost(location.hostname))) window.addEventListener("message", resolveInstagram);
      if (isRedditHost(location.hostname)) window.addEventListener("message", resolveReddit);
      if (isXHost(location.hostname)) window.addEventListener("message", resolveXVideo);
      if (isPinterestHost(location.href)) window.addEventListener("message", resolvePinterestPin);
      if (!isFacebookHost(location.href)) return;
      window.addEventListener("message", resolveFacebookVideo);
      if (document.readyState === "loading") {
        document.addEventListener("DOMContentLoaded", () => observe(scanFacebookScripts), { once: true });
      } else {
        scanFacebookScripts();
      }
    });
  },
});
