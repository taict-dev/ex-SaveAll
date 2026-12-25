import type { DownloadJob, MediaItem, MediaKind, MediaVariant, RuntimeRequest, TabStateResponse } from "../core/types";
import "./inspector.css";

type Filter = "all" | MediaKind;
const filters: readonly [Filter, string][] = [
  ["all", "All"],
  ["video", "Video"],
  ["image", "Image"],
  ["audio", "Audio"],
  ["file", "File"],
];
const batchFormats = { original: "Original", png: "PNG", jpeg: "JPG" };

function element<K extends keyof HTMLElementTagNameMap>(tag: K, className = "", text = ""): HTMLElementTagNameMap[K] {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text) node.textContent = text;
  return node;
}

function button(label: string, onClick: (control: HTMLButtonElement) => void, className = ""): HTMLButtonElement {
  const node = element("button", className, label);
  node.type = "button";
  node.addEventListener("click", () => onClick(node));
  return node;
}

function checkbox(onChange: (checked: boolean) => void): HTMLInputElement {
  const node = element("input");
  node.type = "checkbox";
  node.addEventListener("change", () => onChange(node.checked));
  return node;
}

function title(text: string): HTMLHeadingElement {
  const node = element("h3", "", text);
  node.title = text;
  node.dir = "auto";
  return node;
}

function capitalize(text: string): string {
  return text.charAt(0).toUpperCase() + text.slice(1);
}

function formatBytes(bytes: number): string {
  const units = ["B", "KB", "MB", "GB"];
  let index = 0;
  while (bytes >= 1024 && index < units.length - 1) {
    bytes /= 1024;
    index++;
  }
  return `${Number(bytes.toFixed(index ? 1 : 0))} ${units[index]}`;
}

function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

function checkResponse(response: unknown): void {
  if (response && typeof response === "object" && "error" in response && typeof response.error === "string") {
    throw new Error(response.error);
  }
}

function isTabUpdate(message: unknown, tabId: number): boolean {
  return typeof message === "object" && message !== null
    && "type" in message && message.type === "STATE_UPDATED" && "tabId" in message && message.tabId === tabId;
}

function getStreamKind({ url, mimeType }: MediaVariant): "hls" | "dash" | undefined {
  let pathname: string;
  try {
    pathname = new URL(url, document.baseURI).pathname.toLowerCase();
  } catch {
    pathname = "";
  }
  const mime = mimeType?.toLowerCase();
  if (pathname.endsWith(".m3u8") || mime?.includes("mpegurl")) return "hls";
  if (pathname.endsWith(".mpd") || mime?.includes("dash+xml")) return "dash";
  return undefined;
}

function showDetails(node: HTMLElement, variant?: MediaVariant): void {
  const width = variant?.width;
  const height = variant?.height;
  const size = variant?.sizeBytes;
  const status = size === undefined ? "unknown" : variant?.sizeStatus ?? "unknown";
  const label = status === "actual" ? "Actual" : status === "estimated" ? "Est." : "Unknown";

  node.replaceChildren();
  if (width || height) {
    node.append(element("span", "", width && height ? `${width} × ${height}` : width ? `${width}px wide` : `${height}px high`));
  }
  if (typeof size === "number" && size >= 0) node.append(element("span", "", formatBytes(size)));
  node.append(element("span", `badge ${status}`, label));
}

function mediaRow(item: MediaItem, selected: Map<string, string>, check: HTMLInputElement, start: (button: HTMLButtonElement, variant: MediaVariant) => void): HTMLElement {
  const row = element("article");
  const line = element("div", "line");
  const variants = item.variants;
  let variant = variants.find((choice) => choice.id === selected.get(item.id)) ?? variants[0];
  const name = item.title || variant?.url || capitalize(item.kind);
  check.setAttribute("aria-label", `Select ${name} for ZIP`);
  line.append(check, element("span", `badge ${item.kind}`, capitalize(item.kind)), title(name));

  const details = element("div", "details");
  showDetails(details, variant);
  row.append(line, details);
  if (variants.length > 1) {
    const select = element("select");
    select.setAttribute("aria-label", `Variant for ${name}`);
    for (const choice of variants) {
      const option = element("option", "", choice.label);
      option.value = choice.id;
      option.selected = choice === variant;
      select.append(option);
    }
    select.addEventListener("change", () => {
      selected.set(item.id, select.value);
      variant = variants[select.selectedIndex];
      showDetails(details, variant);
    });
    row.append(select);
  }
  const download = button("Download", control => {
    if (variant) start(control, variant);
  }, "download");
  download.disabled = !variant;
  row.append(download);
  return row;
}

function jobRow(job: DownloadJob, action: (button: HTMLButtonElement, type: "CANCEL_DOWNLOAD" | "RETRY_DOWNLOAD") => void) {
  const row = element("article");
  const line = element("div", "line");
  const { status, filename: name } = job;
  line.append(title(name), element("span", `badge ${status}`, capitalize(status)));
  const meter = element("div", "meter");
  const bar = element("progress");
  bar.setAttribute("aria-label", `Progress for ${name}`);
  const summary = element("span");
  meter.append(bar, summary);
  row.append(line, meter);

  const active = status === "queued" || status === "downloading";
  if (active) {
    row.append(button("Cancel", control => action(control, "CANCEL_DOWNLOAD")));
  } else if (status === "failed" || status === "interrupted" || status === "cancelled") {
    row.append(button("Retry", control => action(control, "RETRY_DOWNLOAD")));
  }
  if (job.error) row.append(element("p", "error", errorMessage(job.error)));

  function progress(current: DownloadJob): void {
    const received = current.bytesReceived;
    const total = current.totalBytes;
    let text = formatBytes(received);
    if (total > 0) {
      bar.max = total;
      bar.value = Math.min(received, total);
      text += ` / ${formatBytes(total)}`;
    } else if (active) {
      bar.removeAttribute("value");
    } else {
      bar.max = 1;
      bar.value = status === "completed" ? 1 : 0;
    }
    if (summary.textContent !== text) summary.textContent = text;
  }

  function matches(current: DownloadJob): boolean {
    return current.id === job.id && current.status === status && current.error === job.error && current.filename === name;
  }

  return { row, matches, progress };
}

export function mountInspector(root: HTMLElement, mode: "popup" | "sidepanel"): void {
  let tabId: number | undefined;
  let windowId: number | undefined;
  let queryId = 0;
  let requestId = 0;
  let filter: Filter = "all";
  let items: readonly MediaItem[] = [];
  let renderedItems = "";
  const selected = new Map<string, string>();
  const selectedMediaIds = new Set<string>();
  const visibleChecks = new Map<string, HTMLInputElement>();
  let batchPending = false;
  const counts = new Map<Filter, HTMLElement>();
  const toolbar = element("header", "toolbar");
  const pick = button("Pick", () => {
    if (tabId === undefined) return;
    void chrome.tabs.sendMessage(tabId, { type: "START_PICKER" } satisfies RuntimeRequest).catch(() => {});
    if (mode === "popup") window.close();
  }, "pick");
  pick.disabled = true;
  const refresh = button("Refresh", () => void loadActiveTab(true));
  const clear = button("Clear", control => {
    if (tabId !== undefined) void run(control, { type: "CLEAR_TAB_MEDIA", tabId });
  });
  clear.disabled = true;
  clear.title = "Clear detected media for this tab";
  toolbar.append(element("h1", "", "DownloadAll"), element("span", "badge target", __BUILD_TARGET__ === "store" ? "Store" : "Full"), pick, refresh, clear);

  const tabs = element("div", "filters");
  tabs.setAttribute("role", "group");
  tabs.setAttribute("aria-label", "Filter media");
  for (const [kind, label] of filters) {
    const tab = button(label, () => {
      if (filter === kind) return;
      filter = kind;
      renderMedia();
      media.scrollTop = 0;
    });
    const count = element("span", "count", "0");
    counts.set(kind, count);
    tab.setAttribute("aria-pressed", String(filter === kind));
    tab.append(count);
    tabs.append(tab);
  }

  const batch = element("div", "batch");
  const selectAll = checkbox(checked => {
    for (const id of visibleChecks.keys()) setSelected(id, checked);
    updateBatch();
  });
  selectAll.disabled = true;
  const allLabel = element("label");
  allLabel.append(selectAll, "Select All");
  allLabel.title = "Select or deselect visible items";
  const formatSelect = element("select");
  formatSelect.setAttribute("aria-label", "ZIP image format");
  for (const [value, label] of Object.entries(batchFormats)) {
    const option = element("option", "", label);
    option.value = value;
    formatSelect.append(option);
  }
  const batchCount = element("span", "count", "0");
  batchCount.title = "Selected across all filters";
  const downloadZip = button("Download ZIP", control => {
    if (tabId === undefined || !selectedMediaIds.size) return;
    const format = formatSelect.value as keyof typeof batchFormats;
    void run(control, {
      type: "DOWNLOAD_BATCH_ZIP",
      tabId,
      mediaIds: [...selectedMediaIds],
      convert: format === "original" ? undefined : { format },
    });
  }, "download");
  downloadZip.disabled = true;
  downloadZip.append(" ", batchCount);
  batch.append(allLabel, formatSelect, downloadZip);

  const notice = element("p", "notice");
  notice.setAttribute("role", "alert");
  notice.hidden = true;
  const media = element("section", "media");
  media.setAttribute("aria-label", "Detected media");
  const downloads = element("section", "downloads");
  downloads.setAttribute("aria-label", "Downloads");
  downloads.hidden = true;
  const jobCount = element("span", "count");
  const heading = element("h2", "", "Downloads");
  heading.append(jobCount);
  const jobs = element("div");
  const jobRows: ReturnType<typeof jobRow>[] = [];
  downloads.append(heading, jobs);
  root.classList.add("inspector", mode);
  root.replaceChildren(toolbar, tabs, batch, notice, media, downloads);

  function setSelected(id: string, checked: boolean): void {
    if (checked) selectedMediaIds.add(id);
    else selectedMediaIds.delete(id);
  }

  function updateBatch(): void {
    let checked = 0;
    for (const [id, check] of visibleChecks) {
      const included = selectedMediaIds.has(id);
      if (check.checked !== included) check.checked = included;
      if (included) checked++;
    }
    selectAll.disabled = !visibleChecks.size;
    selectAll.checked = checked > 0 && checked === visibleChecks.size;
    selectAll.indeterminate = checked > 0 && checked < visibleChecks.size;
    batchCount.textContent = String(selectedMediaIds.size);
    downloadZip.disabled = batchPending || !selectedMediaIds.size;
  }

  function renderMedia(): void {
    const id = tabId;
    for (const [kind, count] of counts) {
      const total = kind === "all" ? items.length : items.filter(item => item.kind === kind).length;
      count.textContent = String(total);
      count.parentElement?.setAttribute("aria-pressed", String(kind === filter));
    }
    clear.disabled = !items.length;
    const visible = items.filter(item => filter === "all" || item.kind === filter);
    visibleChecks.clear();
    if (!visible.length || id === undefined) {
      const empty = items.length ? "No matches for this filter." : "No media detected yet on this tab.";
      media.replaceChildren(element("p", "empty", empty));
      updateBatch();
      return;
    }
    media.replaceChildren(...visible.map(item => {
      const check = checkbox(checked => {
        setSelected(item.id, checked);
        updateBatch();
      });
      visibleChecks.set(item.id, check);
      return mediaRow(item, selected, check, (control, variant) => {
        const streamKind = getStreamKind(variant);
        void run(control, streamKind
          ? { type: "DOWNLOAD_STREAM", tabId: id, url: variant.url, streamKind, filename: item.title + ".mp4" }
          : { type: "START_DOWNLOAD", tabId: id, mediaId: item.id, variantId: variant.id });
      });
    }));
    updateBatch();
  }

  function renderDownloads(list: readonly DownloadJob[]): void {
    const current = list.filter(job => job.tabId === tabId);
    downloads.hidden = !current.length;
    jobCount.textContent = String(current.length);
    current.forEach((job, index) => {
      const previous = jobRows[index];
      if (previous?.matches(job)) {
        previous.progress(job);
        return;
      }
      const view = jobRow(job, (control, type) => {
        void run(control, { type, jobId: job.id });
      });
      view.progress(job);
      if (previous) previous.row.replaceWith(view.row);
      else jobs.append(view.row);
      jobRows[index] = view;
    });
    for (const view of jobRows.splice(current.length)) view.row.remove();
  }

  function showError(error: unknown, source: "state" | "action"): void {
    notice.textContent = errorMessage(error);
    notice.dataset.source = source;
    notice.hidden = false;
    if (!renderedItems) media.replaceChildren();
  }

  async function run(control: HTMLButtonElement, request: RuntimeRequest): Promise<void> {
    const id = tabId;
    if (control === downloadZip) batchPending = true;
    control.disabled = true;
    notice.hidden = true;
    try {
      const response: unknown = await chrome.runtime.sendMessage(request);
      if (id !== tabId) return;
      checkResponse(response);
      if (request.type === "CLEAR_TAB_MEDIA") {
        selectedMediaIds.clear();
        updateBatch();
      }
      if (id !== undefined) await loadState(id);
    } catch (error) {
      if (id === tabId) showError(error, "action");
    } finally {
      if (control === downloadZip) {
        batchPending = false;
        updateBatch();
      } else {
        control.disabled = control === clear && !items.length;
      }
    }
  }

  async function loadState(id: number): Promise<void> {
    const revision = ++requestId;
    try {
      const request: RuntimeRequest = { type: "GET_TAB_STATE", tabId: id };
      const state: TabStateResponse = await chrome.runtime.sendMessage(request);
      if (revision !== requestId || id !== tabId) return;
      checkResponse(state);
      if (!Array.isArray(state?.items)) throw new Error("Could not load this tab.");
      if (!Array.isArray(state.jobs)) throw new Error("Could not load downloads.");
      const next = JSON.stringify(state.items);
      if (next !== renderedItems) {
        items = state.items;
        if (!items.length) selected.clear();
        if (selectedMediaIds.size) {
          const ids = new Set(items.map(item => item.id));
          for (const mediaId of selectedMediaIds) {
            if (!ids.has(mediaId)) selectedMediaIds.delete(mediaId);
          }
        }
        renderMedia();
        renderedItems = next;
      }
      renderDownloads(state.jobs);
      if (notice.dataset.source === "state") notice.hidden = true;
    } catch (error) {
      if (revision === requestId && id === tabId) showError(error, "state");
    }
  }

  async function loadActiveTab(rescan = false): Promise<void> {
    const revision = ++queryId;
    notice.hidden = true;
    try {
      const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
      if (revision !== queryId) return;
      if (tabId !== tab?.id) {
        tabId = tab?.id;
        pick.disabled = tabId === undefined;
        windowId = tab?.windowId;
        selected.clear();
        selectedMediaIds.clear();
        items = [];
        renderedItems = "";
        renderMedia();
        renderDownloads([]);
      }
      if (tabId === undefined) throw new Error("No active tab available.");
      if (!renderedItems) media.replaceChildren(element("p", "empty", "Loading media…"));
      if (rescan) {
        await chrome.tabs.sendMessage(tabId, { type: "RESCAN_TAB" } satisfies RuntimeRequest).catch(() => {});
        if (revision !== queryId) return;
      }
      await loadState(tabId);
    } catch (error) {
      if (revision === queryId) showError(error, "state");
    }
  }

  chrome.runtime.onMessage.addListener((message: unknown) => {
    if (tabId !== undefined && isTabUpdate(message, tabId)) void loadState(tabId);
  });
  chrome.tabs.onActivated.addListener((active) => {
    if (windowId === undefined || active.windowId === windowId) void loadActiveTab();
  });
  void loadActiveTab(mode === "popup" && !items.length);
}
