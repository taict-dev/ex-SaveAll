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

function mediaRow(item: MediaItem, selected: Map<string, string>, start: (button: HTMLButtonElement, variant: MediaVariant) => void): HTMLElement {
  const row = element("article");
  const line = element("div", "line");
  const variants = item.variants;
  let variant = variants.find((choice) => choice.id === selected.get(item.id)) ?? variants[0];
  const name = item.title || variant?.url || capitalize(item.kind);
  line.append(element("span", `badge ${item.kind}`, capitalize(item.kind)), title(name));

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
  const counts = new Map<Filter, HTMLElement>();
  const toolbar = element("header", "toolbar");
  const refresh = button("Refresh", () => void loadActiveTab());
  const clear = button("Clear", control => {
    if (tabId !== undefined) void run(control, { type: "CLEAR_TAB_MEDIA", tabId });
  });
  clear.disabled = true;
  clear.title = "Clear detected media for this tab";
  toolbar.append(element("h1", "", "DownloadAll"), element("span", "badge target", __BUILD_TARGET__ === "store" ? "Store" : "Full"), refresh, clear);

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
  root.replaceChildren(toolbar, tabs, notice, media, downloads);

  function renderMedia(): void {
    const id = tabId;
    for (const [kind, count] of counts) {
      const total = kind === "all" ? items.length : items.filter(item => item.kind === kind).length;
      count.textContent = String(total);
      count.parentElement?.setAttribute("aria-pressed", String(kind === filter));
    }
    clear.disabled = !items.length;
    const visible = items.filter(item => filter === "all" || item.kind === filter);
    if (!visible.length || id === undefined) {
      const empty = items.length ? "No matches for this filter." : "No media detected yet on this tab.";
      media.replaceChildren(element("p", "empty", empty));
      return;
    }
    media.replaceChildren(...visible.map(item => mediaRow(item, selected, (control, variant) => {
      void run(control, { type: "START_DOWNLOAD", tabId: id, mediaId: item.id, variantId: variant.id });
    })));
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
    control.disabled = true;
    notice.hidden = true;
    try {
      const response: unknown = await chrome.runtime.sendMessage(request);
      if (id !== tabId) return;
      checkResponse(response);
      if (id !== undefined) await loadState(id);
    } catch (error) {
      if (id === tabId) showError(error, "action");
    } finally {
      control.disabled = control === clear && !items.length;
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
        renderMedia();
        renderedItems = next;
      }
      renderDownloads(state.jobs);
      if (notice.dataset.source === "state") notice.hidden = true;
    } catch (error) {
      if (revision === requestId && id === tabId) showError(error, "state");
    }
  }

  async function loadActiveTab(): Promise<void> {
    const revision = ++queryId;
    notice.hidden = true;
    try {
      const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
      if (revision !== queryId) return;
      if (tabId !== tab?.id) {
        tabId = tab?.id;
        windowId = tab?.windowId;
        selected.clear();
        items = [];
        renderedItems = "";
        renderMedia();
        renderDownloads([]);
      }
      if (tabId === undefined) throw new Error("No active tab available.");
      if (!renderedItems) media.replaceChildren(element("p", "empty", "Loading media…"));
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
  void loadActiveTab();
}
