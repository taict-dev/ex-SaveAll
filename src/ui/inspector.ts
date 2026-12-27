import { localize } from "./languages";
import { batchKey } from "../core/post-batch";
import type { RuntimeRequest } from "../core/types";
import "./inspector.css";

const SITE_URL = "https://saveall.taict.dev";
const NAMING_KEY = "saveall_naming_template";
const NAMING_PRESETS: readonly [string, string][] = [
  ["", "Default (title only)"],
  ["{platform}/{author}/{date}/{title}", "Smart folder · Site / Author / Date"],
  ["{platform}_{author}_{date}_{title}", "Platform · Author · Date · Title"],
  ["{platform}_{date}_{title}", "{platform}_{date}_{title}"],
  ["{platform}/{date}_{title}", "{platform}/{date}_{title}"],
  ["{date}_{title}", "{date}_{title}"],
];

function element<K extends keyof HTMLElementTagNameMap>(tag: K, className = "", text = ""): HTMLElementTagNameMap[K] {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text) node.textContent = text;
  return node;
}

function button(label: string, onClick: () => void, className = ""): HTMLButtonElement {
  const node = element("button", className, label);
  node.type = "button";
  node.addEventListener("click", onClick);
  return node;
}

function isRestrictedUrl(url?: string): boolean {
  if (!url) return true;
  return /^(?:chrome|edge|brave|about|chrome-extension|view-source):/i.test(url);
}

export function mountInspector(root: HTMLElement, mode: "popup" | "sidepanel"): void {
  let tabId: number | undefined;
  let tabUrl: string | undefined;
  let windowId: number | undefined;
  let queryId = 0;

  const header = element("header", "toolbar");
  const brand = element("div", "brand");
  const targetBadge = element("span", "badge target", __BUILD_TARGET__ === "store" ? "Store" : "Full");
  brand.append(element("h1", "", "SaveAll"), targetBadge);
  header.append(brand);

  const hero = element("section", "launcher");
  const hint = element("p", "lead", "Select any photo or video directly on the page.");
  const pick = button("Pick media", () => {
    void startPicker();
  }, "pick");
  pick.disabled = true;

  const shortcutCard = element("div", "shortcut-card");
  const keys = element("div", "keys");
  keys.append(element("kbd", "", "Ctrl"), element("span", "plus", "×2"));
  const shortcutText = element("div", "shortcut-text");
  shortcutText.append(
    element("strong", "", "Quick shortcut"),
    element("span", "", "Tap Ctrl twice anywhere to toggle Pick mode."),
  );
  shortcutCard.append(keys, shortcutText);

  const namingRow = element("label", "naming-row");
  const namingSelect = element("select", "naming-select");
  namingSelect.setAttribute("aria-label", "Filename format");
  for (const [value, label] of NAMING_PRESETS) {
    const option = element("option", "", label);
    option.value = value;
    namingSelect.append(option);
  }
  void chrome.storage.local.get(NAMING_KEY).then((data) => {
    const saved = data[NAMING_KEY];
    if (typeof saved === "string") namingSelect.value = saved;
  }).catch(() => {});
  namingSelect.addEventListener("change", () => {
    void chrome.storage.local.set({ [NAMING_KEY]: namingSelect.value }).catch(() => {});
  });
  namingRow.append(element("span", "naming-label", "File name"), namingSelect);

  const notice = element("p", "notice");
  notice.setAttribute("role", "alert");
  notice.hidden = true;

  const queue = element("div", "queue");
  const save = button("Download queue", () => void runQueue("SAVE_QUEUE"), "pick");
  const clear = button("Clear", () => void runQueue("CLEAR_QUEUE"), "queue-clear");
  queue.append(save, clear);
  queue.hidden = true;
  function updateCount(value: unknown) {
    const count = Array.isArray(value) ? value.length : 0;
    queue.hidden = !count;
    save.textContent = "Download ZIP (" + count + ")";
  }
  async function runQueue(type: "SAVE_QUEUE" | "CLEAR_QUEUE") {
    save.disabled = clear.disabled = true;
    try {
      const response = await chrome.runtime.sendMessage({ type } satisfies RuntimeRequest);
      showNotice(response.error || response.message);
    } catch {
      showNotice("Could not update the queue. Reopen SaveAll.");
    } finally {
      save.disabled = clear.disabled = false;
    }
  }
  void chrome.storage.session.get(batchKey).then(data => updateCount(data[batchKey]));
  chrome.storage.session.onChanged.addListener(changes => {
    if (changes[batchKey]) updateCount(changes[batchKey].newValue);
  });
  const studio = button("Gallery · Downloads · Studio", () => {
    void chrome.tabs.create({ url: chrome.runtime.getURL("studio.html") + "?tab=" + tabId });
  }, "pick");
  hero.append(hint, pick, studio, queue, shortcutCard, namingRow, notice);

  const footer = element("footer", "footer");
  const guide = element("a", "site-link", "saveall.taict.dev");
  guide.href = SITE_URL;
  guide.target = "_blank";
  guide.rel = "noreferrer noopener";
  footer.append(element("span", "meta", "100% local · Free"), guide);

  root.classList.add("inspector", mode);
  root.replaceChildren(header, hero, footer);
  const locale = element("select", "naming-select");
  locale.setAttribute("aria-label", "Language");
  header.append(locale);
  void localize(root, locale);

  function showNotice(message: string): void {
    notice.textContent = message;
    notice.hidden = false;
  }

  async function startPicker(): Promise<void> {
    if (tabId === undefined) return;
    if (isRestrictedUrl(tabUrl)) {
      showNotice("Open a regular website tab to use Pick mode.");
      return;
    }
    notice.hidden = true;
    try {
      await chrome.tabs.sendMessage(tabId, { type: "START_PICKER" } satisfies RuntimeRequest);
      if (mode === "popup") window.close();
    } catch {
      showNotice("Reload this page once, then try Pick again.");
    }
  }

  async function loadActiveTab(): Promise<void> {
    const revision = ++queryId;
    notice.hidden = true;
    try {
      const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
      if (revision !== queryId) return;
      tabId = tab?.id;
      tabUrl = tab?.url;
      windowId = tab?.windowId;
      pick.disabled = tabId === undefined;
      if (tabId === undefined) {
        showNotice("No active tab available.");
      } else if (isRestrictedUrl(tabUrl)) {
        showNotice("Switch to a social or media tab to pick files.");
      }
    } catch (error) {
      if (revision === queryId) showNotice(error instanceof Error ? error.message : String(error));
    }
  }

  chrome.tabs.onActivated.addListener((active) => {
    if (windowId === undefined || active.windowId === windowId) void loadActiveTab();
  });
  void loadActiveTab();
}
