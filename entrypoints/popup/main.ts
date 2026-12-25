import type { BuildTarget } from "../../src/config/build-target";

function getTargetLabel(target: BuildTarget): string {
  return target === "store" ? "Store" : "Full";
}

const root = document.getElementById("app");
if (!root) {
  throw new Error("Missing DownloadAll app container");
}

const heading = document.createElement("h1");
heading.textContent = document.title;

const target = document.createElement("p");
target.textContent = `Build target: ${getTargetLabel(__BUILD_TARGET__)}`;

root.replaceChildren(heading, target);
