import { localize, translate } from "../../src/ui/languages";
import "../../src/ui/inspector.css";
import "./style.css";
import { directVariants, matchesFilter } from "../../src/core/gallery";
import { distinctFiles } from "../../src/core/post-batch";
import { sanitizeFilename } from "../../src/core/media-resolver";
import type {
  TabStateResponse,
  RuntimeRequest,
  PostEntry,
} from "../../src/core/types";
import { localTools } from "./tools";

const tabId = Number(new URLSearchParams(location.search).get("tab"));
const app = document.querySelector("main")!;
app.innerHTML = `
<header><strong>SaveAll</strong><nav><button>Gallery</button><button>Downloads</button><button>Studio</button></nav><select id="lang" aria-label="Language"></select></header>
<p id="note" role="status"></p>
<section>
<div class="filters">
<button id="reload">Refresh</button>
<select id="kind" aria-label="Media"><option value="">All media</option><option value="image">Image</option><option value="video">Video</option><option value="audio">Audio</option></select>
<input id="width" type="number" min="0" placeholder="Min width (px)">
<input id="size" type="number" step="0.1" min="0" placeholder="Min size (MB)">
<input id="format" placeholder="Format (jpg, mp4)">
<button id="probe">Check sizes</button>
</div><div class="actions"><button id="all">Select visible</button><button id="save">Download</button><button id="zip">ZIP</button><output></output></div>
<div class="grid"></div></section>
<section hidden><h2>Download history</h2><div id="jobs"></div></section>
<section hidden id="tools"></section>`;
const el = <T extends HTMLElement = HTMLElement>(selector: string) =>
  app.querySelector<T>(selector)!;
const note = el("#note");
const input = (key: string) => el<HTMLInputElement>("#" + key);
const call = async (request: RuntimeRequest) => {
  const result = await chrome.runtime.sendMessage(request);
  if (result?.error || result?.job?.error)
    throw Error(result.error || result.job.error);
  return result;
};
function run(fn: () => Promise<void>) {
  return async () => {
    note.textContent = "";
    try {
      await fn();
    } catch (e) {
      note.textContent = String(e);
    }
  };
}
const tabs = [...app.querySelectorAll<HTMLButtonElement>("nav button")];
tabs.forEach((button, index) =>
  button.addEventListener("click", () => {
    tabs.forEach((b, i) => b.setAttribute("aria-pressed", String(index === i)));
    app.querySelectorAll("section").forEach((s, i) => (s.hidden = i !== index));
    note.textContent = "";
    if (index === 1) void run(historyList)();
  }),
);
tabs[0].click();
let sourceUrl = "";
let items: TabStateResponse["items"] = [];
const choices = new Map<string, string>();
const selected = new Map<string, PostEntry>();
const grid = el(".grid");
function updateCount() {
  el("output").textContent = String(selected.size);
  input("save").disabled = input("zip").disabled = !selected.size;
}
function render() {
  grid.replaceChildren();
  const visible = new Set<string>();
  for (const item of items) {
    if (input("kind").value && item.kind !== input("kind").value) continue;
    const variants = directVariants(item).filter((v) =>
      matchesFilter(
        v,
        +input("width").value,
        +input("size").value,
        input("format").value.trim().toLowerCase(),
      ),
    );
    const best = variants[0];
    if (!best || visible.has(best.url)) continue;
    visible.add(best.url);
    const card = document.createElement("article");
    const check = document.createElement("input");
    check.type = "checkbox";
    check.setAttribute("aria-label", item.title);
    const preview = document.createElement(
      item.kind === "image" ? "img" : item.kind === "video" ? "video" : "audio",
    );
    const loadPreview = document.createElement("button");
    loadPreview.textContent = translate("Load preview");
    loadPreview.hidden = true;
    loadPreview.onclick = () => {
      preview.src = variants[options.selectedIndex].url;
      preview.hidden = false;
      loadPreview.hidden = true;
    };
    if (preview instanceof HTMLImageElement) {
      preview.loading = "lazy";
      preview.referrerPolicy = "no-referrer";
    } else {
      preview.controls = true;
      preview.preload = "none";
    }
    const options = document.createElement("select");
    options.setAttribute("aria-label", "Quality");
    for (const v of variants)
      options.add(
        new Option(
          [
            v === best ? "★" : "",
            v.label,
            v.sizeBytes ? (v.sizeBytes / 1048576).toFixed(2) + " MB" : "",
          ].join(" "),
          v.id,
        ),
      );
    const saved = choices.get(item.id);
    if (variants.some((v) => v.id === saved)) options.value = saved!;
    if (saved && selected.has(item.id) && !variants.some((v) => v.id === saved))
      continue;
    check.checked = selected.has(item.id);
    const title = document.createElement("p");
    title.textContent = item.title;
    function sync() {
      const v = variants[options.selectedIndex];
      const url = v.url;
      choices.set(item.id, v.id);
      if (preview.src !== url) {
        const defer = preview instanceof HTMLImageElement && !(v.width && v.height);
        preview.hidden = defer;
        loadPreview.hidden = !defer;
        if (defer) preview.removeAttribute("src");
        else preview.src = url;
      }
      const ext =
        new URL(url).pathname.match(/\.[a-z0-9]{2,5}$/i)?.[0] ||
        (item.kind === "image"
          ? ".jpg"
          : item.kind === "audio"
            ? ".mp3"
            : ".mp4");
      if (check.checked)
        selected.set(item.id, {
          url,
          kind: item.kind,
          filename: sanitizeFilename(
            item.title.toLowerCase().endsWith(ext.toLowerCase())
              ? item.title
              : item.title + ext,
          ),
        });
      else selected.delete(item.id);
      updateCount();
    }
    check.onchange = options.onchange = sync;
    if (preview instanceof HTMLImageElement)
      preview.onclick = () => check.click();
    sync();
    card.append(preview, loadPreview, check, title, options);
    grid.append(card);
  }
  updateCount();
  if (!grid.childElementCount)
    grid.textContent = translate("No matching direct media");
}
input("reload").onclick = run(async () => {
  const state: TabStateResponse = await call({ type: "GET_TAB_STATE", tabId });
  const valid = new Set(state.items.map((item) => item.id));
  for (const id of selected.keys()) if (!valid.has(id)) selected.delete(id);
  sourceUrl = state.documentUrl;
  items = state.items
    .filter((item) => item.kind !== "file")
    .map((item) => ({ ...item, variants: directVariants(item) }));
  render();
});
for (const filter of app.querySelectorAll(".filters input,.filters select"))
  filter.addEventListener("input", render);
input("all").onclick = () => {
  const checks = [...grid.querySelectorAll("input")];
  const value = checks.some((c) => !c.checked);
  checks.forEach((c) => {
    if (c.checked !== value) c.click();
  });
};
input("probe").onclick = run(async () => {
  input("probe").disabled = true;
  try {
    const list = items.flatMap(directVariants).filter((v) => !v.sizeBytes);
    await Promise.all(
      Array.from({ length: 4 }, async () => {
        let v;
        while ((v = list.pop()))
          v.sizeBytes = (await call({ type: "PROBE_MEDIA_SIZE", url: v.url }))
            ?.sizeBytes;
      }),
    );
    render();
  } finally {
    input("probe").disabled = false;
  }
});
async function records() {
  const downloads = await chrome.downloads.search({
    orderBy: ["-startTime"],
    limit: 500,
  });
  return downloads
    .filter((d) => d.byExtensionId === chrome.runtime.id)
    .slice(0, 100);
}
async function save(zip: boolean) {
  const entries = distinctFiles([...selected.values()]);
  const previous = await records();
  if (
    entries.some((e) =>
      previous.some((d) => d.state === "complete" && d.url === e.url),
    ) &&
    !confirm(translate("Previously downloaded. Continue?"))
  )
    return;
  const tab = await chrome.tabs.get(tabId);
  if (sourceUrl && tab.url !== sourceUrl)
    throw Error("Source page changed. Refresh the gallery.");
  if (zip) await call({ type: "QUICK_DOWNLOAD_ZIP", exact: true, entries });
  else
    for (const entry of entries)
      await call({
        type: "QUICK_DOWNLOAD",
        exact: true,
        url: entry.url,
        title: entry.filename,
        kind: entry.kind,
        referrer: tab.url,
      });
  tabs[1].click();
}
input("save").onclick = run(() => save(false));
input("zip").onclick = run(() => save(true));
async function historyList() {
  const jobs = el("#jobs");
  const downloads = await records();
  const stored = (await chrome.storage.session.get("downloadall_jobs_v1"))
    .downloadall_jobs_v1;
  const managed: TabStateResponse["jobs"] = Array.isArray(stored) ? stored : [];
  jobs.replaceChildren();
  for (const d of downloads) {
    const row = document.createElement("div");
    const name = document.createElement("span");
    name.textContent = d.filename.split(/[\\/]/).pop() || d.state;
    const progress = document.createElement("progress");
    if (d.totalBytes > 0) {
      progress.max = d.totalBytes;
      progress.value = d.bytesReceived;
    } else if (d.state === "complete") progress.value = 1;
    row.append(name, progress, d.paused ? "Paused" : d.state);
    function action(text: string, fn: () => Promise<unknown>) {
      const b = document.createElement("button");
      b.textContent = translate(text);
      b.onclick = run(async () => {
        await fn();
        await historyList();
      });
      row.append(b);
    }
    if (d.state === "in_progress" && !d.paused)
      action("Pause", () => chrome.downloads.pause(d.id));
    if (d.canResume) action("Resume", () => chrome.downloads.resume(d.id));
    if (d.state === "in_progress")
      action("Cancel", () => chrome.downloads.cancel(d.id));
    const job = managed.find((j) => j.downloadId === d.id);
    if (d.state === "interrupted" && !d.canResume && job)
      action("Retry", () => call({ type: "RETRY_DOWNLOAD", jobId: job.id }));
    if (d.state === "complete" && d.exists)
      action("Show", async () => chrome.downloads.show(d.id));
    jobs.append(row);
  }
  if (!downloads.length) jobs.textContent = translate("No downloads yet");
}
setInterval(() => {
  if (
    !el("#jobs").parentElement!.hidden &&
    !el("#jobs").matches(":hover,:focus-within")
  )
    void historyList();
}, 1500);
localTools(el("#tools"), note);
void localize(app, el<HTMLSelectElement>("#lang")).then(() =>
  input("reload").click(),
);
