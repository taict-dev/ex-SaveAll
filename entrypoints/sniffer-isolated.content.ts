import { bestImage } from "../src/core/generic-media";
import { defineContentScript } from "wxt/utils/define-content-script";
import type { MainHookMessage, MediaKind, RawMediaCandidate, RuntimeRequest } from "../src/core/types";

const selector = "img, video, audio, a[href]";
const downloadPath = /\.(?:pdf|zip|rar|7z|mp4|webm|mov|mp3|wav|m4a|flac|ogg|m3u8|mpd)$/i;

function resolveUrl(value: string): URL | undefined {
  if (!value.trim()) return;
  try {
    const url = new URL(value, document.baseURI);
    if (["http:", "https:", "blob:"].includes(url.protocol)) return url;
  } catch {
    // Ignore malformed URLs in page markup.
  }
}

function dimensions(width: number, height: number) {
  return width && height ? { width, height } : {};
}

function scan(element: Element, add: (candidate: Omit<RawMediaCandidate, "source">) => void) {
  if (element instanceof HTMLImageElement) {
    const image = {
      kind: "image" as const,
      ...dimensions(element.naturalWidth, element.naturalHeight),
      ...(element.alt && { title: element.alt }),
    };
    add({ ...image, url: element.currentSrc || element.getAttribute("src") || "" });
    const largest = bestImage(element);
    if (largest) add({ ...image, url: largest });
  } else if (element instanceof HTMLMediaElement) {
    if (element.mediaKeys) return;
    const video = element instanceof HTMLVideoElement;
    const kind: MediaKind = video ? "video" : "audio";
    const media = { kind, ...(video && dimensions(element.videoWidth, element.videoHeight)) };
    add({ ...media, url: element.currentSrc || element.getAttribute("src") || "" });
    const poster = video && element.getAttribute("poster");
    if (poster) add({ kind: "image", url: poster });
    for (const source of element.children) {
      if (!(source instanceof HTMLSourceElement)) continue;
      const url = source.getAttribute("src");
      if (url) add({ ...media, url, ...(source.type && { mimeType: source.type }) });
    }
  } else if (element instanceof HTMLAnchorElement) {
    if (!element.hasAttribute("download") && !downloadPath.test(element.pathname)) return;
    const url = element.getAttribute("href");
    if (url) add({ url, ...(element.type && { mimeType: element.type }) });
  }
}

export default defineContentScript({
  matches: [],
  world: "ISOLATED",
  runAt: "document_start",
  main() {
    let seen = new Set<string>();
    const pending = new Map<string, RawMediaCandidate>();
    const roots = new Set<Element>();
    let timer: number | undefined;

    function schedule() {
      timer ??= window.setTimeout(flush, 250);
    }

    function add(candidate: RawMediaCandidate) {
      const url = resolveUrl(candidate.url);
      if (!url) return;
      const mimeType = candidate.mimeType?.split(";", 1)[0]?.trim().toLowerCase() ?? "";
      const key = url.href + "\n" + mimeType + "\n" + (candidate.width ?? "") + "x" + (candidate.height ?? "");
      if (seen.has(key)) return;
      pending.set(key, { ...pending.get(key), ...candidate, url: url.href, ...(mimeType && { mimeType }) });
      schedule();
    }

    function inspect(element: Element) {
      scan(element, candidate => add({ ...candidate, source: "dom" }));
    }

    async function flush(announceDocument = false) {
      window.clearTimeout(timer);
      for (const root of roots) {
        if (root.matches(selector)) inspect(root);
        root.querySelectorAll(selector).forEach(inspect);
      }
      roots.clear();
      timer = undefined;
      if (!pending.size && !announceDocument) return true;
      const batchSeen = seen;
      const keys = Array.from(pending.keys());
      const request: RuntimeRequest = {
        type: "MEDIA_DISCOVERED",
        documentUrl: location.href,
        candidates: Array.from(pending.values()),
      };
      pending.clear();
      try {
        const response = await chrome.runtime.sendMessage(request);
        if (!response?.ok) return false;
        for (const key of keys) batchSeen.add(key);
        return true;
      } catch {
        // The extension may have reloaded while the page stayed open.
        return false;
      }
    }

    window.addEventListener("message", (event: MessageEvent<MainHookMessage | null>) => {
      const data = event.data;
      if (event.source !== window || data?.source !== "downloadall-main" || data?.type !== "MEDIA_CANDIDATE") return;
      const payload = data.payload;
      if (typeof payload?.url !== "string") return;
      const { url, mimeType, sizeBytes, sizeStatus } = payload;
      const candidate: RawMediaCandidate = { url, source: "hook" };
      if (typeof mimeType === "string") candidate.mimeType = mimeType;
      if (typeof sizeBytes === "number" && Number.isSafeInteger(sizeBytes) && sizeBytes >= 0) {
        candidate.sizeBytes = sizeBytes;
        candidate.sizeStatus = sizeStatus === "estimated" || sizeStatus === "unknown" ? sizeStatus : "actual";
      }
      add(candidate);
    });

    function collect(node: Node) {
      if (!(node instanceof Element)) return;
      if (node instanceof HTMLSourceElement && node.parentElement instanceof HTMLMediaElement) {
        roots.add(node.parentElement);
      } else {
        roots.add(node);
      }
    }

    function onMediaReady(event: Event) {
      const element = event.target;
      if (element instanceof HTMLImageElement || element instanceof HTMLMediaElement) inspect(element);
    }

    document.addEventListener("load", onMediaReady, true);
    document.addEventListener("loadedmetadata", onMediaReady, true);
    const observer = new MutationObserver((records) => {
      for (const record of records) {
        if (record.type === "attributes") collect(record.target);
        else record.addedNodes.forEach(collect);
      }
      if (roots.size) schedule();
    });

    function observeRoot(root: Element) {
      observer.observe(root, {
        childList: true,
        subtree: true,
        attributes: true,
        attributeFilter: ["src", "srcset", "poster", "href", "download", "type"],
      });
    }

    let observedRoot: Element | undefined;

    function scanDocument() {
      const root = document.documentElement;
      if (!root) return;
      if (root !== observedRoot) {
        observeRoot(root);
        observedRoot = root;
      }
      root.querySelectorAll(selector).forEach(inspect);
    }

    chrome.runtime.onMessage.addListener((request: { type?: string }, _sender, sendResponse) => {
      if (request?.type !== "RESCAN_TAB") return false;
      seen = new Set();
      roots.clear();
      pending.clear();
      scanDocument();
      void flush().then(ok => sendResponse({ ok }));
      return true;
    });

    function onReady() {
      scanDocument();
      // An empty document can replace a page at the same URL without a main-frame response.
      void flush(true);
    }

    if (document.readyState === "loading") {
      scanDocument();
      document.addEventListener("DOMContentLoaded", onReady, { once: true });
    } else onReady();
  },
});
