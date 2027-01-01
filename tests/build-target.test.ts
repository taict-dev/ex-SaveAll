import { spawnSync } from "node:child_process";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, it, expect } from "vitest";
import { getRegisteredAdapters } from "../src/adapters/registry";
import {
  getContentScriptMatches,
  getOutputDirName,
  getStoreHostPermissions,
  getStorePageMatches,
  resolveBuildTarget,
} from "../src/config/build-target";

const storePageHosts = [
  "https://*.taobao.com/*",
  "https://*.tmall.com/*",
  "https://*.1688.com/*",
  "https://*.aliexpress.com/*",
  "https://amazon.com/*",
  "https://www.amazon.com/*",
  "https://*.artstation.com/*",
  "https://*.deviantart.com/*",
  "https://*.pixiv.net/*",
  "https://*.unsplash.com/*",
  "https://*.pexels.com/*",
  "https://*.pixabay.com/*",
  "https://*.vk.ru/*",
  "https://*.vk.com/*",
  "https://*.kwai.com/*",
  "https://*.imgur.com/*",
  "https://*.giphy.com/*",
  "https://*.tenor.com/*",
  "https://*.rednote.com/*",
  "https://*.xiaohongshu.com/*",
  "https://*.kuaishou.com/*",
  "https://*.lemon8-app.com/*",
  "https://*.bsky.app/*",
  "https://*.tumblr.com/*",
  "https://*.vimeo.com/*",
  "https://*.dailymotion.com/*",
  "https://*.weibo.com/*",
  "https://*.flickr.com/*",
  "https://*.behance.net/*",
  "https://*.dribbble.com/*",
  "https://mastodon.social/*",
  "https://mastodon.online/*",
  "https://*.tiktok.com/*",
  "https://*.bilibili.com/*",
  "https://*.bilibili.tv/*",
  "https://b23.tv/*",
  "https://*.douyin.com/*",
  "https://*.instagram.com/*",
  "https://*.threads.net/*",
  "https://*.threads.com/*",
  "https://*.reddit.com/*",
  "https://v.redd.it/*",
  "https://i.redd.it/*",
  "https://*.facebook.com/*",
  "https://*.x.com/*",
  "https://*.twitter.com/*",
  "https://*.pinterest.com/*",
  "https://*.shopee.vn/*",
  "https://*.shopee.sg/*",
  "https://*.shopee.tw/*",
  "https://*.shopee.co.th/*",
  "https://*.shopee.co.id/*",
  "https://*.shopee.com.my/*",
  "https://*.shopee.ph/*",
  "https://*.shopee.com.br/*",
  "https://*.shopee.com.mx/*",
  "https://*.shopee.com.co/*",
  "https://*.shopee.cl/*",
  "https://*.lazada.vn/*",
  "https://*.lazada.sg/*",
  "https://*.lazada.co.th/*",
  "https://*.lazada.co.id/*",
  "https://*.lazada.com.my/*",
  "https://*.lazada.com.ph/*",
].sort();

const storeHosts = [
  ...storePageHosts,
  "https://*.aliexpress-media.com/*",
  "https://*.media-amazon.com/*",
  "https://*.ssl-images-amazon.com/*",
  "https://*.wixmp.com/*",
  "https://*.pximg.net/*",
  "https://*.userapi.com/*",
  "https://*.vkuser.net/*",
  "https://*.kwai.net/*",
  "https://*.xhscdn.com/*",
  "https://*.kwimgs.com/*",
  "https://*.kscdn.com/*",
  "https://*.lemon8cdn.com/*",
  "https://*.vimeocdn.com/*",
  "https://*.dmcdn.net/*",
  "https://*.sinaimg.cn/*",
  "https://*.staticflickr.com/*",
  "https://*.fbcdn.net/*",
  "https://preview.redd.it/*",
  "https://*.cdninstagram.com/*",
  "https://*.twimg.com/*",
  "https://*.pinimg.com/*",
  "https://*.susercontent.com/*",
  "https://*.shopeemobile.com/*",
  "https://*.lazcdn.com/*",
  "https://*.slatic.net/*",
  "https://*.lazada.com/*",
  "https://*.alicdn.com/*",
  "https://*.tiktokcdn.com/*",
  "https://*.tiktokcdn-us.com/*",
  "https://*.byteoversea.com/*",
  "https://*.bilivideo.com/*",
  "https://*.bilivideo.cn/*",
  "https://*.hdslb.com/*",
  "https://upos-bstar1-mirrorakam.akamaized.net/*",
  "https://upos-hz-mirrorakam.akamaized.net/*",
  "https://*.douyinvod.com/*",
  "https://*.douyinpic.com/*",
  "https://*.byteimg.com/*",
].sort();

describe("resolveBuildTarget", () => {
  it("accepts the two build targets", () => {
    expect(resolveBuildTarget("store")).toBe("store");
    expect(resolveBuildTarget("full")).toBe("full");
  });

  it.each([undefined, "", "invalid", "STORE", "Full"])("rejects %j", (value) => {
    expect(() => resolveBuildTarget(value)).toThrow();
  });
});

describe("getOutputDirName", () => {
  it("uses separate MV3 output directories", () => {
    expect(getOutputDirName("store")).toBe("store-mv3");
    expect(getOutputDirName("full")).toBe("full-mv3");
  });
});

describe("store access", () => {
  it("requests exactly the approved page and media hosts", () => {
    expect([...getStoreHostPermissions()].sort()).toStrictEqual(storeHosts);
  });

  it("matches content scripts only to the approved page hosts", () => {
    expect([...getStorePageMatches()].sort()).toStrictEqual(storePageHosts);
    expect([...getContentScriptMatches("store")].sort()).toStrictEqual(storePageHosts);
  });
});

describe("verify-store-bundle", () => {
  const isolated = { world: "ISOLATED", matches: storePageHosts, js: ["isolated.js"] };
  const main = { world: "MAIN", matches: storePageHosts, js: ["main.js"] };
  const manifest = {
    name: "Store",
    manifest_version: 3,
    permissions: ["contextMenus", "storage", "downloads", "declarativeNetRequestWithHostAccess", "offscreen", "sidePanel", "webRequest"],
    host_permissions: storeHosts,
    side_panel: { default_path: "panel.html" },
    content_scripts: [isolated, main],
  };
  let directory: string;

  beforeEach(() => {
    directory = mkdtempSync(join(tmpdir(), "store-bundle-"));
    for (const file of ["panel.html", "popup.html", "offscreen.html", "isolated.js", "main.js"]) {
      writeFileSync(join(directory, file), "");
    }
  });

  afterEach(() => {
    rmSync(directory, { recursive: true, force: true });
  });

  function verify(bundleManifest: object = manifest) {
    writeFileSync(join(directory, "manifest.json"), JSON.stringify(bundleManifest));
    const result = spawnSync(process.execPath, ["scripts/verify-store-bundle.mjs", directory], { encoding: "utf8" });
    if (result.error) throw result.error;
    return result;
  }

  it("accepts a minimal store bundle", () => {
    const { status, stderr } = verify();
    expect(status, stderr).toBe(0);
  });

  it("accepts an implicit ISOLATED world and a resource pattern matching a bundled file", () => {
    mkdirSync(join(directory, "assets"));
    writeFileSync(join(directory, "assets", "logo.png"), "");
    const { status, stderr } = verify({
      ...manifest,
      optional_host_permissions: [],
      content_scripts: [{ matches: storePageHosts, js: isolated.js }, main],
      web_accessible_resources: [{ resources: ["assets/*.png"], matches: storePageHosts }],
    });
    expect(status, stderr).toBe(0);
  });

  it.each(["http://*/*", "https://*/*", "*://*/*", "<all_urls>", "*://*.example.com/*", "*://*.youtube.com/*", "*://*.tiktok.com/*", "https://*.akamaized.net/*", "https://*.amazon.com/*"])("rejects host access to %s", (pattern) => {
    expect(verify({ ...manifest, host_permissions: [...storeHosts, pattern] }).status).toBe(1);
  });

  it.each([
    ["empty host permissions", { host_permissions: [] }],
    ["optional store hosts", { optional_host_permissions: storeHosts }],
    ["temporary access on arbitrary tabs", { permissions: [...manifest.permissions, "activeTab"] }],
    ["unrestricted network rules", { permissions: [...manifest.permissions, "declarativeNetRequest"] }],
    ["browsing history", { permissions: [...manifest.permissions, "history"] }],
    ["optional tab access", { optional_permissions: ["tabs"] }],
    ["a new optional API", { optional_permissions: ["storage"] }],
    ["wildcard resource access", { web_accessible_resources: [{ resources: ["main.js"], matches: ["<all_urls>"] }] }],
    ["wildcard permissions", { permissions: ["<all_urls>"] }],
    ["optional domain permissions", { optional_permissions: ["https://example.com/*"] }],
    ["blank name", { name: "  " }],
    ["manifest version 2", { manifest_version: 2 }],
    ["missing MAIN script", { content_scripts: [isolated] }],
    ["missing ISOLATED script", { content_scripts: [main] }],
    ["empty script matches", { content_scripts: [isolated, { ...main, matches: [] }] }],
    ["CDN script matches", { content_scripts: [isolated, { ...main, matches: storeHosts }] }],
    ["wildcard script matches", { content_scripts: [{ ...isolated, matches: ["*://*/*"] }, main] }],
    ["missing excluded file", { content_scripts: [{ ...isolated, exclude: ["missing.js"] }, main] }],
    ["missing resource", { web_accessible_resources: [{ resources: ["missing.png"], matches: storePageHosts }] }],
    ["unmatched resource pattern", { web_accessible_resources: [{ resources: ["assets/*.png"], matches: storePageHosts }] }],
  ] as const)("rejects %s", (_, overrides) => {
    expect(verify({ ...manifest, ...overrides }).status).toBe(1);
  });

  it("rejects an empty manifest", () => {
    expect(verify({}).status).toBe(1);
  });

  it.each(["panel.html", "popup.html", "offscreen.html", "isolated.js", "main.js"])("requires %s", (file) => {
    rmSync(join(directory, file));
    expect(verify().status).toBe(1);
  });

  it("rejects a forbidden directory name", () => {
    mkdirSync(join(directory, "YTIMG"));
    expect(verify().status).toBe(1);
  });

  it.each([
    ["youtube-logo.png", ""],
    ["main.js", "window.ytInitialPlayerResponse"],
    ["content.js", "saveall-player-request"],
    ["content.js", "signatureCipher"],
    ["asset.bin", Buffer.from("\x00YouTube")],
    ["main.js", "console.log(process.env.BUILD_TARGET)"],
  ] as const)("rejects forbidden names or bytes in %s", (file, data) => {
    writeFileSync(join(directory, file), data);
    expect(verify().status).toBe(1);
  });
});

describe("getRegisteredAdapters", () => {
  it.each(["store", "full"] as const)("registers the generic adapter for %s", (target) => {
    expect(getRegisteredAdapters(target).map(({ id }) => id)).toContain("generic");
  });
});
