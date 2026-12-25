import { mountInspector } from "../../src/ui/inspector";

const root = document.getElementById("app");
if (!root) {
  throw new Error("Missing DownloadAll app container");
}

mountInspector(root, "sidepanel");
