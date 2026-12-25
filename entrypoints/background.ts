import { defineBackground } from "wxt/utils/define-background";
import { getRegisteredAdapters } from "../src/adapters/registry";
import { getContentScriptMatches } from "../src/config/build-target";
import { DownloadManager } from "../src/core/download-manager";
import { classifyMediaKind, mergeCandidatesIntoState, parseContentLength, sanitizeFilename } from "../src/core/media-resolver";
import type { DownloadJob, MediaItem, MediaVariant, RawMediaCandidate, RuntimeRequest, TabMediaState, TabStateResponse } from "../src/core/types";

const tabStorageKey = "downloadall_tabs_v1";
const maxTabItems = 200;
type SavedTab = TabMediaState & { documentId?: string; previousDocumentId?: string };

function emptyState(tabId: number, documentUrl = ""): TabMediaState {
  return { tabId, documentUrl, items: [] };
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

export default defineBackground(() => {
  const tabs = new Map<number, TabMediaState>();
  const activeDocumentId = new Map<number, string>();
  const previousDocumentId = new Map<number, string>();
  const pendingMainFrame = new Set<number>();
  const adapters = getRegisteredAdapters();
  const manager = new DownloadManager();
  let saveTimer: ReturnType<typeof setTimeout> | undefined;
  let saving = Promise.resolve();

  const tabsReady = chrome.storage.session.get(tabStorageKey).then((storage) => {
    const entries: unknown = storage[tabStorageKey];
    if (!Array.isArray(entries)) return;
    for (const entry of entries) {
      if (!Array.isArray(entry)) continue;
      const [tabId, state] = entry as [number, SavedTab];
      if (!Number.isInteger(tabId) || state?.tabId !== tabId || !Array.isArray(state.items)) continue;
      tabs.set(tabId, { tabId, documentUrl: state.documentUrl, items: state.items.slice(-maxTabItems) });
      if (state.documentId) activeDocumentId.set(tabId, state.documentId);
      if (state.previousDocumentId) previousDocumentId.set(tabId, state.previousDocumentId);
    }
  }).catch((error: unknown) => console.error("[DownloadAll] Tab restore failed", error));

  function scheduleSave(): void {
    clearTimeout(saveTimer);
    saveTimer = setTimeout(() => {
      saving = saving.then(() => {
        const entries = Array.from(tabs, ([tabId, state]) => [tabId, {
          ...state, documentId: activeDocumentId.get(tabId), previousDocumentId: previousDocumentId.get(tabId),
        }]);
        return chrome.storage.session.set({ [tabStorageKey]: entries });
      }).catch((error: unknown) => console.error("[DownloadAll] Tab save failed", error));
    }, 100);
  }

  function recoverJobs(): void {
    void manager.recoverJobsOnStartup()
      .then(() => {
        for (const tabId of tabs.keys()) notifyViews(tabId);
      })
      .catch((error: unknown) => console.error("[DownloadAll] Job recovery failed", error));
  }

  function updateTab(tabId: number, state: TabMediaState): void {
    tabs.set(tabId, state.items.length > maxTabItems ? { ...state, items: state.items.slice(-maxTabItems) } : state);
    scheduleSave();
    notifyViews(tabId);
  }

  function resetDocument(tabId: number, url: string, documentId?: string): void {
    const current = activeDocumentId.get(tabId);
    if (documentId) {
      activeDocumentId.set(tabId, documentId);
      previousDocumentId.delete(tabId);
    } else if (current) {
      previousDocumentId.set(tabId, current);
      activeDocumentId.delete(tabId);
    }
    updateTab(tabId, emptyState(tabId, url));
  }

  function acceptDocument(tabId: number, documentId?: string): boolean {
    const current = activeDocumentId.get(tabId);
    if (current) return current === documentId;
    if (!documentId) return true;
    if (documentId === previousDocumentId.get(tabId)) return false;
    activeDocumentId.set(tabId, documentId);
    previousDocumentId.delete(tabId);
    return true;
  }

  function mergeMedia(tabId: number, candidates: RawMediaCandidate[], documentUrl?: string): void {
    pendingMainFrame.delete(tabId);
    const current = tabs.get(tabId);
    const state = current && (documentUrl === undefined || current.documentUrl === documentUrl)
      ? current
      : emptyState(tabId, documentUrl);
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

    const referrer = request.referrer ?? variant.referrer;
    return jobResponse(await manager.startDownload({
      tabId,
      mediaId,
      variantId,
      url: variant.url,
      filename: request.filename ?? downloadFilename(item, variant),
      ...(referrer && { referrer }),
      ...(variant.sizeBytes !== undefined && { totalBytes: variant.sizeBytes }),
    }));
  }

  console.info("[DownloadAll] Service worker initialized", __BUILD_TARGET__);
  recoverJobs();

  chrome.runtime.onStartup.addListener(() => {
    console.info("[DownloadAll] Browser startup", __BUILD_TARGET__);
    recoverJobs();
  });

  chrome.runtime.onInstalled.addListener(({ reason }) => {
    console.info("[DownloadAll] Installation event", reason, __BUILD_TARGET__);
  });

  chrome.tabs.onUpdated.addListener((tabId, changeInfo) => {
    if (changeInfo.url === undefined && !changeInfo.status) return;
    void tabsReady.then(() => {
      if (changeInfo.status === "complete") pendingMainFrame.delete(tabId);
      const url = tabs.get(tabId)?.documentUrl ?? "";
      if (changeInfo.status === "loading" || (changeInfo.url !== undefined && changeInfo.url !== url)) {
        // Main-frame headers can arrive before the matching loading event.
        const hasNewDocument = pendingMainFrame.delete(tabId) && (changeInfo.url ?? url) === url;
        resetDocument(tabId, changeInfo.url ?? url, hasNewDocument ? activeDocumentId.get(tabId) : undefined);
      }
    });
  });

  chrome.tabs.onRemoved.addListener((tabId) => {
    void tabsReady.then(() => {
      activeDocumentId.delete(tabId);
      previousDocumentId.delete(tabId);
      pendingMainFrame.delete(tabId);
      if (tabs.delete(tabId)) scheduleSave();
    });
  });

  chrome.webRequest.onHeadersReceived.addListener(
    ({ tabId, url, type, initiator, responseHeaders, documentId, statusCode }) => {
      if (tabId < 0 || statusCode >= 400) return undefined;
      void tabsReady.then(() => {
        if (type === "main_frame") {
          if (documentId !== activeDocumentId.get(tabId) || url !== tabs.get(tabId)?.documentUrl) {
            resetDocument(tabId, url, documentId);
          }
          if (documentId) pendingMainFrame.add(tabId);
        }

        const contentType = responseHeaders?.find((entry) => entry.name.toLowerCase() === "content-type")?.value;
        const mimeType = contentType?.split(";", 1)[0]?.trim().toLowerCase();
        if (classifyMediaKind(url, mimeType) === null) return;
        if (type !== "main_frame" && !acceptDocument(tabId, documentId)) return;
        const candidate: RawMediaCandidate = {
          url,
          source: "webRequest",
          ...(mimeType && { mimeType }),
          ...parseContentLength(responseHeaders),
          ...(initiator && { referrer: initiator }),
        };
        mergeMedia(tabId, [candidate], type === "main_frame" ? url : undefined);
      });
      return undefined;
    },
    { urls: getContentScriptMatches(__BUILD_TARGET__) },
    ["responseHeaders"],
  );

  chrome.downloads.onChanged.addListener((delta) => {
    void manager.handleDownloadDelta(delta)
      .then(jobResponse)
      .catch((error: unknown) => console.error("[DownloadAll] Download update failed", error));
  });

  chrome.runtime.onMessage.addListener((request: RuntimeRequest, sender, sendResponse) => {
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
          if (acceptDocument(tabId, sender.documentId)) mergeMedia(tabId, request.candidates, request.documentUrl);
          return { ok: true };
        }));
      }
      case "GET_TAB_STATE":
        return respond(getTabState(request.tabId));
      case "CLEAR_TAB_MEDIA":
        return respond(tabsReady.then(() => {
          updateTab(request.tabId, emptyState(request.tabId, tabs.get(request.tabId)?.documentUrl));
          return { ok: true };
        }));
      case "START_DOWNLOAD":
        return respond(startDownload(request));
      case "CANCEL_DOWNLOAD":
        return respond(manager.cancelDownload(request.jobId).then(jobResponse));
      case "RETRY_DOWNLOAD":
        return respond(manager.retryDownload(request.jobId).then(jobResponse));
      default:
        return false;
    }
  });
});
