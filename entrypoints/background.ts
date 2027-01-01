import { batchKey, distinctFiles } from "../src/core/post-batch";
import type { PostEntry, PostInfo } from "../src/core/types";
import { defineBackground } from "wxt/utils/define-background";
import { handleFullRuntimeMessage } from "#full-adapters";
import { getRegisteredAdapters } from "../src/adapters/registry";
import { getStoreHostPermissions, getStorePageMatches } from "../src/config/build-target";
import { DownloadManager, referrerOrigin } from "../src/core/download-manager";
import { formatMediaFilename } from "../src/core/naming";
import { extractOgImage } from "../src/core/search-image-extractor";
import { rewriteToMaxRes } from "../src/core/max-res-rewriter";
import { classifyMediaKind, mergeCandidatesIntoState, parseContentLength, sanitizeFilename, stripByteRangeParams } from "../src/core/media-resolver";
import type { DownloadJob, MediaItem, MediaKind, MediaVariant, OffscreenRequest, RawMediaCandidate, RuntimeRequest, TabMediaState, TabStateResponse, ZipJobEntry } from "../src/core/types";

const tabStorageKey = "downloadall_tabs_v1";
const maxTabItems = 200;
type SavedTab = TabMediaState & { documentId?: string; previousDocumentId?: string };
type QuickDownloadRequest = Extract<RuntimeRequest, { type: "QUICK_DOWNLOAD" }>;
type QuickDownloadZipRequest = Extract<RuntimeRequest, { type: "QUICK_DOWNLOAD_ZIP" }>;
type BlobRequest = Exclude<OffscreenRequest, { type: "REVOKE_BLOB" | "LIST_BLOBS" }>;
type BlobResult = { blobUrl: string; sizeBytes: number } & (
  | { width: number; height: number; mimeType: string }
  | { entryCount: number; failedUrls: string[] }
  | { mimeType: string; width?: never; height?: never }
);

const offscreenUrl = "offscreen.html";
let creatingOffscreen: Promise<void> | undefined;

async function hasOffscreenDocument(): Promise<boolean> {
  const contexts = await chrome.runtime.getContexts({
    contextTypes: ["OFFSCREEN_DOCUMENT" as chrome.runtime.ContextType],
    documentUrls: [chrome.runtime.getURL(offscreenUrl)],
  });
  return contexts.length > 0;
}

function ensureOffscreenDocument(): Promise<void> {
  creatingOffscreen ??= (async () => {
    if (await hasOffscreenDocument()) return;
    await chrome.offscreen.createDocument({
      url: offscreenUrl,
      reasons: ["BLOBS" as chrome.offscreen.Reason],
      justification: "Convert images, build ZIP archives, and assemble media streams locally.",
    });
  })().finally(() => {
    creatingOffscreen = undefined;
  });
  return creatingOffscreen;
}

async function sendOffscreen<T extends object>(request: OffscreenRequest) {
  const response: ({ ok: true } & T) | { ok: false; error: string } | undefined = await chrome.runtime.sendMessage(request);
  if (!response?.ok) throw new Error(response?.error ?? "The offscreen document did not respond.");
  return response;
}

function blobStorageKey(jobId: string): string {
  return "downloadall_blob_" + jobId;
}

async function revokeBlob(jobId: string): Promise<void> {
  await sendOffscreen({ target: "offscreen", type: "REVOKE_BLOB", jobId });
  await chrome.storage.session.remove(blobStorageKey(jobId));
}

function reportBlobError(error: unknown): void {
  console.error("[SaveAll] Blob tracking failed", error);
}

function batchVariant(item: MediaItem, first: MediaVariant): MediaVariant {
  if (item.kind !== "image" || item.variants.length < 2) return first;
  const { url: maxResUrl } = rewriteToMaxRes(first.url);
  return item.variants.find((variant) => variant.url === maxResUrl) ?? first;
}

function emptyState(tabId: number, documentUrl = ""): TabMediaState {
  return { tabId, documentUrl, items: [] };
}

function isStreamKind(kind: MediaKind): boolean {
  return kind === "video" || kind === "audio";
}

function capTabItems(items: MediaItem[], limit: number): MediaItem[] {
  if (items.length <= limit) return items;
  const streams = items.filter((item) => isStreamKind(item.kind));
  if (streams.length >= limit) return streams.slice(streams.length - limit);

  let excess = items.length - limit;
  return items.filter((item) => {
    if (excess === 0 || isStreamKind(item.kind)) return true;
    excess--;
    return false;
  });
}

function notifyViews(tabId: number): void {
  const request: RuntimeRequest = { type: "STATE_UPDATED", tabId };
  void chrome.runtime.sendMessage(request).catch(() => {});
}

function jobResponse(job: DownloadJob | null) {
  if (job) notifyViews(job.tabId);
  return { job };
}

function downloadFilename(item: MediaItem, variant: MediaVariant): string {
  const ext = new URL(variant.url).pathname.match(/\.[a-z0-9]{1,10}$/i)?.[0] ?? "";
  return sanitizeFilename(item.title.toLowerCase().endsWith(ext.toLowerCase()) ? item.title : item.title + ext);
}

function mediaSourceUrl(url: string, kind: MediaKind) {
  return isStreamKind(kind) ? stripByteRangeParams(url) : url;
}

async function fetchProbe(url: string, init: RequestInit) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 5000);
  try {
    return await fetch(url, { ...init, signal: controller.signal });
  } catch {
    return undefined;
  } finally {
    clearTimeout(timer);
  }
}

function responseSize(response?: Response) {
  if (!response?.ok) return parseContentLength();
  const contentType = response.headers.get("Content-Type")?.trim() ?? "";
  if (/^(?:text\/|application\/(?:xhtml|json|xml\b|[\w.-]+\+json\b))/i.test(contentType)) return parseContentLength();
  const headers = ["Content-Range", "Content-Length"].map(name => ({ name, value: response.headers.get(name) ?? "" }));
  return parseContentLength(headers, response.status === 206);
}

async function probeMediaSize(rawUrl: string) {
  let url: string;
  try {
    url = stripByteRangeParams(rawUrl);
    const { protocol } = new URL(url);
    if (protocol !== "http:" && protocol !== "https:") return { ok: false, error: "Only HTTP and HTTPS URLs are supported." };
  } catch {
    return { ok: false, error: "Invalid media URL." };
  }

  const head = await fetchProbe(url, { method: "HEAD" });
  let size = responseSize(head);
  if (size.sizeStatus !== "actual") {
    const response = await fetchProbe(url, { method: "GET", headers: { Range: "bytes=0-0" } });
    size = responseSize(response);
    await response?.body?.cancel().catch(() => {});
  }
  return { ok: true, ...size };
}

export default defineBackground(() => {
  const tabs = new Map<number, TabMediaState>();
  const activeDocumentId = new Map<number, string>();
  const previousDocumentId = new Map<number, string>();
  const pendingRescan = new Set<number>();
  const adapters = getRegisteredAdapters();
  const manager = new DownloadManager();
  let saveTimer: ReturnType<typeof setTimeout> | undefined;
  let saving = Promise.resolve();

  const blobDownloads = new Map<number, string>();

  async function finishBlobDownload(downloadId: number): Promise<void> {
    const jobId = blobDownloads.get(downloadId);
    if (!jobId) return;
    blobDownloads.delete(downloadId);
    await revokeBlob(jobId);
  }

  async function trackBlobDownload(downloadId: number, jobId: string): Promise<void> {
    blobDownloads.set(downloadId, jobId);
    // A small download can finish before the download promise resolves.
    const [download] = await chrome.downloads.search({ id: downloadId });
    if (download?.state !== "in_progress") await finishBlobDownload(downloadId);
  }

  async function recoverBlobDownloads(): Promise<void> {
    if (!await hasOffscreenDocument()) return;
    const { jobIds } = await sendOffscreen<{ jobIds: string[] }>({ target: "offscreen", type: "LIST_BLOBS" });
    if (!jobIds.length) return;
    const saved = await chrome.storage.session.get(jobIds.map(blobStorageKey));
    for (const jobId of jobIds) {
      const downloadId: unknown = saved[blobStorageKey(jobId)];
      if (typeof downloadId === "number") await trackBlobDownload(downloadId, jobId).catch(reportBlobError);
      else await revokeBlob(jobId).catch(reportBlobError);
    }
  }

  const blobsReady = recoverBlobDownloads().catch(reportBlobError);
  const offscreenTabs = new Map<string, number>();

  function isPublicHttpUrl(raw: string): URL | undefined {
    let parsed: URL;
    try { parsed = new URL(raw); } catch { return undefined; }
    if (parsed.protocol !== "http:" && parsed.protocol !== "https:") return undefined;
    const host = parsed.hostname.toLowerCase().replace(/^\[|\]$/g, "");
    if (!host || host === "localhost" || host.endsWith(".local") || host.endsWith(".internal") || host === "::1" || host === "0.0.0.0") return undefined;
    if (/^(?:fe80|fc|fd)/i.test(host)) return undefined;
    const ipv4 = host.match(/^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/);
    if (ipv4) {
      const [a, b] = [Number(ipv4[1]), Number(ipv4[2])];
      if (a === 0 || a === 10 || a === 127 || (a === 169 && b === 254) || (a === 172 && b >= 16 && b <= 31) || (a === 192 && b === 168)) return undefined;
    }
    return parsed;
  }

  async function cleanupOffscreenDnrRules(): Promise<void> {
    if (!chrome.declarativeNetRequest?.getSessionRules) return;
    const existing = await chrome.declarativeNetRequest.getSessionRules();
    const staleIds = existing.filter((rule) => rule.id >= 500000 && rule.id <= 599999).map((rule) => rule.id);
    if (staleIds.length) await chrome.declarativeNetRequest.updateSessionRules({ removeRuleIds: staleIds });
  }
  void cleanupOffscreenDnrRules().catch(() => {});

  async function resolveQuickFilename(rawTitle: string, ext: string, referrer?: string, info?: PostInfo): Promise<string> {
    const cleanExt = ext.replace(/^\./, "").toLowerCase();
    const stored = await chrome.storage.local.get("saveall_naming_template").catch(() => ({} as Record<string, unknown>));
    const template = typeof stored.saveall_naming_template === "string" ? stored.saveall_naming_template.trim() : "";
    if (!template) {
      return sanitizeFilename(rawTitle.toLowerCase().endsWith("." + cleanExt) ? rawTitle : rawTitle + "." + cleanExt);
    }
    const platform = (() => {
      try {
        return referrer ? new URL(referrer).hostname.replace(/^www\./, "").split(".")[0] : "web";
      } catch {
        return "web";
      }
    })();
    const date = new Date().toISOString().slice(0, 10);
    return formatMediaFilename(template, { platform: info?.platform || platform, author: info?.author || "media", date: info?.date || date, title: rawTitle, ext: cleanExt });
  }

  async function probeOgImage(rawUrl: string) {
    const parsed = isPublicHttpUrl(rawUrl);
    if (!parsed) return { ok: false };
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 4000);
    try {
      const response = await fetch(parsed.href, { signal: controller.signal, credentials: "omit" });
      if (!response.ok) return { ok: false };
      if (response.url && !isPublicHttpUrl(response.url)) return { ok: false };
      const contentType = response.headers.get("content-type")?.toLowerCase() ?? "";
      if (!contentType.includes("text/html") && !contentType.includes("application/xhtml")) return { ok: false };
      const reader = response.body?.getReader();
      let html = "";
      if (reader) {
        const decoder = new TextDecoder();
        let total = 0;
        while (total < 100_000) {
          const { done, value } = await reader.read();
          if (done) break;
          total += value.byteLength;
          html += decoder.decode(value, { stream: true });
          if (/<\/head>/i.test(html)) break;
        }
        await reader.cancel().catch(() => {});
      } else {
        html = (await response.text()).slice(0, 100_000);
      }
      const match = extractOgImage(html, response.url || parsed.href);
      if (!match) return { ok: false };
      return { ok: true, ...match, url: rewriteToMaxRes(match.url).url };
    } catch {
      return { ok: false };
    } finally {
      clearTimeout(timer);
    }
  }

  async function downloadBlob(request: BlobRequest, filename: string) {
    await blobsReady;
    await ensureOffscreenDocument();
    const { jobId } = request;
    let downloadId: number;
    let result: BlobResult;
    try {
      result = await sendOffscreen<BlobResult>(request);
      downloadId = await chrome.downloads.download({ url: result.blobUrl, filename, conflictAction: "uniquify" });
    } catch (error) {
      await revokeBlob(jobId).catch(reportBlobError);
      throw error;
    }
    await chrome.storage.session.set({ [blobStorageKey(jobId)]: downloadId }).catch(reportBlobError);
    await trackBlobDownload(downloadId, jobId).catch(reportBlobError);
    const { blobUrl: _, ...details } = result;
    return { ...details, ok: true, jobId, downloadId };
  }

  const tabsReady = chrome.storage.session.get(tabStorageKey).then((storage) => {
    const entries: unknown = storage[tabStorageKey];
    if (!Array.isArray(entries)) return;
    for (const entry of entries) {
      if (!Array.isArray(entry)) continue;
      const [tabId, state] = entry as [number, SavedTab];
      if (!Number.isInteger(tabId) || state?.tabId !== tabId || !Array.isArray(state.items)) continue;
      tabs.set(tabId, { tabId, documentUrl: state.documentUrl, items: capTabItems(state.items, maxTabItems) });
      if (state.documentId) activeDocumentId.set(tabId, state.documentId);
      if (state.previousDocumentId) previousDocumentId.set(tabId, state.previousDocumentId);
    }
  }).catch((error: unknown) => console.error("[SaveAll] Tab restore failed", error));

  function scheduleSave(): void {
    clearTimeout(saveTimer);
    saveTimer = setTimeout(() => {
      saving = saving.then(() => {
        const entries = Array.from(tabs, ([tabId, state]) => [tabId, {
          ...state, documentId: activeDocumentId.get(tabId), previousDocumentId: previousDocumentId.get(tabId),
        }]);
        return chrome.storage.session.set({ [tabStorageKey]: entries });
      }).catch((error: unknown) => console.error("[SaveAll] Tab save failed", error));
    }, 100);
  }

  function recoverJobs(): void {
    void manager.recoverJobsOnStartup()
      .then(() => {
        for (const tabId of tabs.keys()) notifyViews(tabId);
      })
      .catch((error: unknown) => console.error("[SaveAll] Job recovery failed", error));
  }

  function updateTab(tabId: number, state: TabMediaState): void {
    tabs.set(tabId, { ...state, items: capTabItems(state.items, maxTabItems) });
    scheduleSave();
    notifyViews(tabId);
  }

  function resetDocument(tabId: number, url: string, documentId?: string): void {
    pendingRescan.delete(tabId);
    const current = activeDocumentId.get(tabId);
    if (current && current !== documentId) previousDocumentId.set(tabId, current);
    if (documentId === previousDocumentId.get(tabId)) previousDocumentId.delete(tabId);
    if (documentId) activeDocumentId.set(tabId, documentId);
    else activeDocumentId.delete(tabId);
    updateTab(tabId, emptyState(tabId, url));
  }

  function acceptDocument(tabId: number, documentId?: string): boolean {
    const current = activeDocumentId.get(tabId);
    if (current) return current === documentId;
    if (!documentId) return true;
    if (documentId === previousDocumentId.get(tabId)) return false;
    activeDocumentId.set(tabId, documentId);
    return true;
  }

  function mergeMedia(tabId: number, candidates: RawMediaCandidate[], documentUrl?: string): void {
    const current = tabs.get(tabId) ?? emptyState(tabId);
    const state = documentUrl === undefined ? current : { ...current, documentUrl };
    updateTab(tabId, mergeCandidatesIntoState(state, candidates, adapters));
  }

  async function getTabState(tabId: number): Promise<TabStateResponse> {
    await tabsReady;
    const jobs = await manager.getJobsForTab(tabId);
    const { documentUrl, items } = tabs.get(tabId) ?? emptyState(tabId);
    return { tabId, documentUrl, items, jobs };
  }

  async function startDownload(request: Extract<RuntimeRequest, { type: "START_DOWNLOAD" }>) {
    await tabsReady;
    const { tabId, mediaId, variantId } = request;
    const item = tabs.get(tabId)?.items.find((entry) => entry.id === mediaId);
    const variant = item?.variants.find((entry) => entry.id === variantId);
    if (!item || !variant) throw new Error("The selected media is no longer available.");

    const maxRes = item.kind === "image" ? rewriteToMaxRes(variant.url) : undefined;
    const url = maxRes?.rewritten ? maxRes.url : variant.url;
    const referrer = request.referrer ?? variant.referrer;
    return jobResponse(await manager.startDownload({
      tabId,
      mediaId,
      variantId,
      url,
      filename: request.filename ?? downloadFilename(item, { ...variant, url }),
      ...(referrer && { referrer }),
      ...(url === variant.url && variant.sizeBytes !== undefined && { totalBytes: variant.sizeBytes }),
    }));
  }

  async function convertAndDownloadImage(request: Extract<RuntimeRequest, { type: "CONVERT_AND_DOWNLOAD_IMAGE" }>) {
    await tabsReady;
    const item = tabs.get(request.tabId)?.items.find((entry) => entry.id === request.mediaId);
    const variant = item?.variants.find((entry) => entry.id === request.variantId);
    if (item?.kind !== "image" || !variant) throw new Error("The selected image is no longer available.");

    const filename = request.filename || downloadFilename(item, variant);
    return downloadBlob({
      target: "offscreen",
      type: "CONVERT_IMAGE",
      jobId: crypto.randomUUID(),
      url: variant.url,
      options: request.options,
    }, sanitizeFilename(filename.replace(/\.[a-z0-9]{1,10}$/i, "") + "." + request.options.format));
  }

  async function downloadBatchZip(request: Extract<RuntimeRequest, { type: "DOWNLOAD_BATCH_ZIP" }>) {
    await tabsReady;
    const items = tabs.get(request.tabId)?.items;
    const entries: ZipJobEntry[] = [];
    for (const mediaId of request.mediaIds) {
      const item = items?.find((entry) => entry.id === mediaId);
      const first = item?.variants[0];
      if (!item || !first) continue;
      const variant = batchVariant(item, first);
      entries.push({
        url: variant.url,
        filename: downloadFilename(item, variant),
        ...(item.kind === "image" && request.convert && { convert: request.convert }),
      });
    }
    if (!entries.length) throw new Error("No selected media is available.");
    return downloadBlob({
      target: "offscreen",
      type: "BUILD_ZIP",
      jobId: crypto.randomUUID(),
      entries,
    }, sanitizeFilename((request.template?.trim() || "SaveAll").replace(/\.zip$/i, "") + ".zip"));
  }

  async function downloadStream(request: Extract<RuntimeRequest, { type: "DOWNLOAD_STREAM" }>) {
    const filename = sanitizeFilename(request.filename);
    const stream = { target: "offscreen", jobId: crypto.randomUUID(), filename, ...(request.audioOnly && { audioOnly: true }) } as const;
    if (request.streamKind === "hls") {
      return downloadBlob({ ...stream, type: "DOWNLOAD_HLS_STREAM", playlistUrl: request.url }, filename);
    }
    return downloadBlob({ ...stream, type: "DOWNLOAD_DASH_STREAM", manifestUrl: request.url }, filename);
  }

  async function quickDownload(request: QuickDownloadRequest, tabId: number) {
    const sourceUrl = mediaSourceUrl(request.url, request.kind);
    const pathname = new URL(sourceUrl).pathname;
    const title = request.title?.trim() || pathname.split("/").pop() || request.kind;
    const manifest = pathname.match(/\.(m3u8|mpd)$/i)?.[1]?.toLowerCase();
    if (manifest) {
      const stream = {
        type: "DOWNLOAD_STREAM",
        tabId,
        streamKind: manifest === "m3u8" ? "hls" : "dash",
        url: sourceUrl,
        filename: title.replace(/\.(?:m3u8|mpd|mp4)$/i, "") + ".mp4",
      } as const;
      return downloadStream(stream);
    }

    const url = request.kind === "image" && !request.exact ? rewriteToMaxRes(sourceUrl).url : sourceUrl;
    const dataExt = url.match(/^data:image\/(jpeg|jpg|png|webp|gif|avif|bmp);base64,/i)?.[1]?.toLowerCase();
    const fallback = dataExt ? "." + (dataExt === "jpeg" ? "jpg" : dataExt) : request.kind === "image" ? ".jpg" : request.kind === "audio" ? ".mp3" : ".mp4";
    const ext = new URL(url).pathname.match(/\.[a-z0-9]{1,10}$/i)?.[0] ?? fallback;
    const filename = await resolveQuickFilename(title, ext, request.referrer, request.info);
    return manager.startDownload({
      tabId,
      mediaId: "quick-" + crypto.randomUUID(),
      variantId: "direct",
      useFolders: true,
      url,
      filename,
      ...(request.referrer !== undefined && { referrer: request.referrer }),
    });
  }

  let nextOffscreenRuleId = 500000;

  async function withReferrerRules<T>(urls: string[], referrer: string | undefined, run: () => Promise<T>): Promise<T> {
    const origin = referrerOrigin(referrer);
    if (!origin || !chrome.declarativeNetRequest?.updateSessionRules) return run();

    const domains = [...new Set(urls.flatMap((raw) => {
      try { return [new URL(raw).hostname]; } catch { return []; }
    }))];
    if (!domains.length) return run();

    const ruleId = nextOffscreenRuleId++;
    if (nextOffscreenRuleId > 599999) nextOffscreenRuleId = 500000;
    const rule: chrome.declarativeNetRequest.Rule = {
      id: ruleId,
      priority: 10,
      action: {
        type: "modifyHeaders" as chrome.declarativeNetRequest.RuleActionType,
        requestHeaders: [
          { header: "referer", operation: "set" as chrome.declarativeNetRequest.HeaderOperation, value: origin + "/" },
          { header: "origin", operation: "set" as chrome.declarativeNetRequest.HeaderOperation, value: origin },
        ],
      },
      condition: {
        initiatorDomains: [chrome.runtime.id],
        requestDomains: domains,
        resourceTypes: ["xmlhttprequest"] as chrome.declarativeNetRequest.ResourceType[],
      },
    };
    await chrome.declarativeNetRequest.updateSessionRules({ removeRuleIds: [ruleId], addRules: [rule] });
    try {
      return await run();
    } finally {
      await chrome.declarativeNetRequest.updateSessionRules({ removeRuleIds: [ruleId] }).catch(() => {});
    }
  }

  async function quickDownloadMux(request: Extract<RuntimeRequest, { type: "QUICK_DOWNLOAD_MUX" }>, tabId: number) {
    const videoUrl = mediaSourceUrl(request.videoUrl, "video");
    const audioUrl = mediaSourceUrl(request.audioUrl, "audio");
    const title = request.title?.trim() || "video";
    const filename = await resolveQuickFilename(title, ".mp4", request.referrer, request.info);
    const jobId = crypto.randomUUID();
    if (tabId >= 0) offscreenTabs.set(jobId, tabId);
    try {
      return await withReferrerRules([videoUrl, audioUrl], request.referrer, () => downloadBlob({
        target: "offscreen",
        type: "MUX_VIDEO_AUDIO",
        jobId,
        videoUrl,
        audioUrl,
        filename,
      }, filename));
    } finally {
      offscreenTabs.delete(jobId);
    }
  }

  async function quickDownloadAudio(request: Extract<RuntimeRequest, { type: "QUICK_DOWNLOAD_AUDIO" }>, tabId: number) {
    const videoUrl = mediaSourceUrl(request.videoUrl, "video");
    const title = (request.title?.trim() || "audio").replace(/\.[a-z0-9]{1,6}$/i, "") + "_audio";
    const filename = await resolveQuickFilename(title, ".m4a", request.referrer, request.info);
    const jobId = crypto.randomUUID();
    if (tabId >= 0) offscreenTabs.set(jobId, tabId);
    try {
      return await withReferrerRules([videoUrl], request.referrer, () => downloadBlob({
        target: "offscreen",
        type: "EXTRACT_AUDIO",
        jobId,
        videoUrl,
        filename,
      }, filename));
    } finally {
      offscreenTabs.delete(jobId);
    }
  }

  async function quickConvertImage(request: Extract<RuntimeRequest, { type: "QUICK_CONVERT_IMAGE" }>) {
    const url = rewriteToMaxRes(request.url).url;
    const ext = request.format === "jpeg" ? "jpg" : "png";
    const title = (request.title?.trim() || "image").replace(/\.[a-z0-9]{1,6}$/i, "");
    const filename = await resolveQuickFilename(title, ext, request.referrer, request.info);
    return withReferrerRules([url], request.referrer, () => downloadBlob({
      target: "offscreen",
      type: "CONVERT_IMAGE",
      jobId: crypto.randomUUID(),
      url,
      options: { format: request.format, quality: 0.92 },
    }, filename));
  }

  async function quickDownloadZip(request: QuickDownloadZipRequest) {
    const entries: ZipJobEntry[] = request.entries.map(({ url, filename, kind }) => ({
      url: kind === "image" && !request.exact ? rewriteToMaxRes(url).url : mediaSourceUrl(url, kind),
      filename,
      ...(kind === "image" && request.convert && { convert: request.convert }),
    }));
    if (request.info) {
      for (const entry of entries) {
        const ext = entry.filename.match(/\.[a-z0-9]{1,10}$/i)?.[0] ?? ".bin";
        entry.filename = await resolveQuickFilename(entry.filename, ext, undefined, request.info);
      }
    }
    const filename = request.info
      ? await resolveQuickFilename("downloadall-picked", "zip", undefined, request.info)
      : "SaveAll-batch.zip";
    const result = await downloadBlob({
      target: "offscreen", type: "BUILD_ZIP", jobId: crypto.randomUUID(), entries,
    }, filename);
    const failed = "failedUrls" in result ? result.failedUrls : [];
    return { ...result, failedUrls: failed, message: failed.length
      ? "ZIP started. " + failed.length + " files failed."
      : "ZIP started with " + entries.length + " files." };
  }

  let pending = Promise.resolve();
  async function updateQueue(request: Extract<RuntimeRequest, { type: "QUEUE_POST" | "SAVE_QUEUE" | "CLEAR_QUEUE" }>) {
    const storage = chrome.storage.session;
    const stored = (await storage.get(batchKey))[batchKey];
    const queue: PostEntry[] = Array.isArray(stored) ? stored : [];
    if (request.type === "CLEAR_QUEUE") {
      await storage.remove(batchKey);
      return { ok: true, message: "Queue cleared." };
    }
    if (request.type === "QUEUE_POST") {
      const added = distinctFiles([...queue, ...request.entries]).slice(queue.length);
      if (!added.length) return { ok: true, message: "Already queued." };
      if (queue.length + added.length > 100) throw new Error("Save the current queue first. Limit: 100 files.");
      for (const entry of added) {
        if (!isPublicHttpUrl(entry.url)) throw new Error("Unsupported media address.");
        const ext = entry.filename.match(/\.[a-z0-9]{1,10}$/i)?.[0] ?? ".bin";
        entry.filename = await resolveQuickFilename(entry.filename, ext, undefined, request.info);
      }
      await storage.set({ [batchKey]: queue.concat(added) });
      return { ok: true, message: added.length + " added. Open SaveAll to download the queue." };
    }
    if (!queue.length) throw new Error("Queue is empty.");
    const result = await quickDownloadZip({ type: "QUICK_DOWNLOAD_ZIP", entries: queue });
    const failed = new Set(result.failedUrls);
    await storage.set({ [batchKey]: queue.filter(entry => failed.has(entry.kind === "image"
      ? rewriteToMaxRes(entry.url).url : mediaSourceUrl(entry.url, entry.kind))) });
    return result;
  }

  chrome.runtime.onInstalled.addListener(() => {
    chrome.contextMenus.removeAll(() => {
      chrome.contextMenus.create({
        id: "saveall-direct", title: "SaveAll · Download", contexts: ["image", "video", "audio"],
        documentUrlPatterns: __BUILD_TARGET__ === "store" ? getStorePageMatches() : ["http://*/*", "https://*/*"],
        targetUrlPatterns: ["http://*/*", "https://*/*"],
      });
    });
  });

  chrome.contextMenus.onClicked.addListener((item, tab) => {
    if (item.menuItemId !== "saveall-direct" || !item.srcUrl || !isPublicHttpUrl(item.srcUrl)) return;
    const kind = item.mediaType;
    if (kind !== "audio" && kind !== "video" && kind !== "image") return;
    void quickDownload({ type: "QUICK_DOWNLOAD", kind, url: item.srcUrl, referrer: item.pageUrl }, tab?.id ?? -1)
      .catch(error => console.warn("SaveAll download failed", error.message));
  });

  console.info("[SaveAll] Service worker initialized", __BUILD_TARGET__);
  recoverJobs();

  chrome.runtime.onStartup.addListener(() => {
    console.info("[SaveAll] Browser startup", __BUILD_TARGET__);
    recoverJobs();
  });

  chrome.runtime.onInstalled.addListener(({ reason }) => {
    console.info("[SaveAll] Installation event", reason, __BUILD_TARGET__);
  });

  function forgetTab(tabId: number): void {
    activeDocumentId.delete(tabId);
    previousDocumentId.delete(tabId);
    pendingRescan.delete(tabId);
    if (tabs.delete(tabId)) scheduleSave();
  }

  chrome.tabs.onUpdated.addListener((tabId, changeInfo, tab) => {
    if (changeInfo.url === undefined && !changeInfo.status) return;
    void tabsReady.then(() => {
      const current = tabs.get(tabId);
      const currentUrl = current?.documentUrl;
      const url = changeInfo.url ?? tab.url;
      if (!url) {
        if (__BUILD_TARGET__ === "store" && changeInfo.status === "complete") forgetTab(tabId);
        return;
      }
      // A second loading event can belong to the same document.
      if (url === currentUrl) return;
      // A DOM rescan cannot rediscover a player's network requests after an anchor jump.
      const items = current && currentUrl?.split("#", 1)[0] === url.split("#", 1)[0]
        ? current.items.filter(item => item.source !== "dom" && isStreamKind(item.kind)).map(item => ({ ...item, documentUrl: url }))
        : [];
      updateTab(tabId, { tabId, documentUrl: url, items });
      if (currentUrl) {
        pendingRescan.add(tabId);
        void chrome.tabs.sendMessage(tabId, { type: "RESCAN_TAB" } satisfies RuntimeRequest, { frameId: 0 }).catch(() => {});
      }
    });
  });

  chrome.tabs.onRemoved.addListener((tabId) => {
    void tabsReady.then(() => forgetTab(tabId));
  });

  chrome.webRequest.onHeadersReceived.addListener(
    ({ tabId, url, type, initiator, responseHeaders, documentId, statusCode }) => {
      if (tabId < 0 || statusCode >= 300) return undefined;
      void tabsReady.then(() => {
        if (type === "main_frame") {
          // Navigation requests can omit documentId, including on a same-URL reload.
          resetDocument(tabId, url, documentId);
        }

        const contentType = responseHeaders?.find((entry) => entry.name.toLowerCase() === "content-type")?.value;
        const mimeType = contentType?.split(";", 1)[0]?.trim().toLowerCase();
        const kind = classifyMediaKind(url, mimeType);
        if (kind === null) return;
        if (type !== "main_frame") {
          if (isStreamKind(kind)) {
            if (documentId && documentId === previousDocumentId.get(tabId)) return;
          } else if (!acceptDocument(tabId, documentId)) return;
        }
        const mediaUrl = mediaSourceUrl(url, kind);
        const candidate: RawMediaCandidate = {
          url: mediaUrl,
          source: "webRequest",
          ...(mimeType && { mimeType }),
          ...parseContentLength(responseHeaders, statusCode === 206 || mediaUrl !== url),
          ...(initiator && { referrer: initiator }),
        };
        mergeMedia(tabId, [candidate], type === "main_frame" ? url : undefined);
      });
      return undefined;
    },
    { urls: __BUILD_TARGET__ === "store" ? getStoreHostPermissions() : ["http://*/*", "https://*/*"] },
    ["responseHeaders"],
  );

  chrome.downloads.onChanged.addListener((delta) => {
    if (delta.state?.current === "complete" || delta.state?.current === "interrupted" || delta.error?.current) {
      void finishBlobDownload(delta.id).catch(reportBlobError);
    }
    void manager.handleDownloadDelta(delta)
      .then(jobResponse)
      .catch((error: unknown) => console.error("[SaveAll] Download update failed", error));
  });

  chrome.runtime.onMessage.addListener((request: RuntimeRequest | QuickDownloadRequest | QuickDownloadZipRequest, sender, sendResponse) => {
    function respond(result: Promise<unknown>): true {
      void result.then(sendResponse, (error: unknown) => {
        sendResponse({ error: error instanceof Error ? error.message : String(error) });
      });
      return true;
    }

    switch (request.type) {
      case "MEDIA_DISCOVERED": {
        const tabId = sender.tab?.id;
        if (tabId === undefined || tabId < 0) return false;
        return respond(tabsReady.then(() => {
          const url = tabs.get(tabId)?.documentUrl;
          if (url && url !== request.documentUrl) return { ok: false };
          if (sender.frameId === 0 && sender.documentLifecycle === "active"
            && sender.tab?.url === request.documentUrl && sender.documentId) {
            const current = activeDocumentId.get(tabId);
            // Only a rescan after a route change can restore the previous document from cache.
            const rescan = pendingRescan.delete(tabId);
            if (sender.documentId !== current && (rescan || (current && sender.documentId !== previousDocumentId.get(tabId)))) {
              resetDocument(tabId, request.documentUrl, sender.documentId);
            }
          }
          const missingIdOnEmptyTab = !sender.documentId && !tabs.get(tabId)?.items.length;
          if (!missingIdOnEmptyTab && !acceptDocument(tabId, sender.documentId)) return { ok: false };
          mergeMedia(tabId, request.candidates, request.documentUrl);
          return { ok: true };
        }));
      }
      case "GET_TAB_STATE": {
        const tabId = request.tabId >= 0 ? request.tabId : (sender.tab?.id ?? -1);
        return respond(getTabState(tabId));
      }
      case "PROBE_MEDIA_SIZE":
        return respond(probeMediaSize(request.url));
      case "PROBE_OG_IMAGE":
        return respond(probeOgImage(request.pageUrl));
      case "CLEAR_TAB_MEDIA":
        return respond(tabsReady.then(() => {
          updateTab(request.tabId, emptyState(request.tabId, tabs.get(request.tabId)?.documentUrl));
          return { ok: true };
        }));
      case "START_DOWNLOAD":
        return respond(startDownload(request));
      case "CONVERT_AND_DOWNLOAD_IMAGE":
        return respond(convertAndDownloadImage(request));
      case "DOWNLOAD_BATCH_ZIP":
        return respond(downloadBatchZip(request));
      case "DOWNLOAD_STREAM":
        return respond(downloadStream(request));
      case "QUICK_DOWNLOAD": {
        const tabId = sender.tab?.id ?? -1;
        return respond(quickDownload(request, tabId).then((job) => {
          if (tabId >= 0) notifyViews(tabId);
          return { ok: true, job };
        }));
      }
      case "OFFSCREEN_PROGRESS": {
        const targetTabId = offscreenTabs.get(request.jobId);
        if (targetTabId !== undefined) {
          void chrome.tabs.sendMessage(targetTabId, {
            type: "DOWNLOAD_PROGRESS",
            jobId: request.jobId,
            stage: request.stage,
            percent: request.percent,
          } satisfies RuntimeRequest).catch(() => {});
        }
        return false;
      }
      case "QUICK_DOWNLOAD_MUX":
        return respond(quickDownloadMux(request, sender.tab?.id ?? -1));
      case "QUICK_DOWNLOAD_AUDIO":
        return respond(quickDownloadAudio(request, sender.tab?.id ?? -1));
      case "QUICK_CONVERT_IMAGE":
        return respond(quickConvertImage(request));
      case "QUEUE_POST":
      case "SAVE_QUEUE":
      case "CLEAR_QUEUE": {
        if (request.type !== "QUEUE_POST" && !sender.url?.startsWith(chrome.runtime.getURL(""))) return false;
        const task = pending.then(() => updateQueue(request));
        pending = task.then(() => {}, () => {});
        return respond(task);
      }
      case "QUICK_DOWNLOAD_ZIP":
        return respond(quickDownloadZip(request));
      case "CANCEL_DOWNLOAD":
        return respond(manager.cancelDownload(request.jobId).then(jobResponse));
      case "RETRY_DOWNLOAD":
        return respond(manager.retryDownload(request.jobId).then(jobResponse));
      default:
        if (__BUILD_TARGET__ === "full" && handleFullRuntimeMessage(request, sendResponse)) return true;
        return false;
    }
  });
});
