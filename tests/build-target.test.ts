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
  "*://*.taobao.com/*",
  "*://*.tmall.com/*",
  "*://*.1688.com/*",
  "*://*.aliexpress.com/*",
  "*://*.amazon.com/*",
  "*://*.artstation.com/*",
  "*://*.deviantart.com/*",
  "*://*.pixiv.net/*",
  "*://*.unsplash.com/*",
  "*://*.pexels.com/*",
  "*://*.pixabay.com/*",
  "*://*.vk.ru/*",
  "*://*.vk.com/*",
  "*://*.kwai.com/*",
  "*://*.imgur.com/*",
  "*://*.giphy.com/*",
  "*://*.tenor.com/*",
  "*://*.rednote.com/*",
  "*://*.xiaohongshu.com/*",
  "*://*.kuaishou.com/*",
  "*://*.lemon8-app.com/*",
  "*://*.bsky.app/*",
  "*://*.tumblr.com/*",
  "*://*.vimeo.com/*",
  "*://*.dailymotion.com/*",
  "*://*.weibo.com/*",
  "*://*.flickr.com/*",
  "*://*.behance.net/*",
  "*://*.dribbble.com/*",
  "*://*.mastodon.social/*",
  "*://*.mastodon.online/*",
  "*://*.tiktok.com/*",
  "*://*.bilibili.com/*",
  "*://*.bilibili.tv/*",
  "*://*.b23.tv/*",
  "*://*.douyin.com/*",
  "*://*.instagram.com/*",
  "*://*.threads.net/*",
  "*://*.threads.com/*",
  "*://*.reddit.com/*",
  "*://v.redd.it/*",
  "*://i.redd.it/*",
  "*://*.facebook.com/*",
  "*://*.x.com/*",
  "*://*.twitter.com/*",
  "*://*.pinterest.com/*",
  "*://*.shopee.vn/*",
  "*://*.shopee.sg/*",
  "*://*.shopee.tw/*",
  "*://*.shopee.co.th/*",
  "*://*.shopee.co.id/*",
  "*://*.shopee.com.my/*",
  "*://*.shopee.ph/*",
  "*://*.shopee.com.br/*",
  "*://*.shopee.com.mx/*",
  "*://*.shopee.com.co/*",
  "*://*.shopee.cl/*",
  "*://*.lazada.vn/*",
  "*://*.lazada.sg/*",
  "*://*.lazada.co.th/*",
  "*://*.lazada.co.id/*",
  "*://*.lazada.com.my/*",
  "*://*.lazada.com.ph/*",
].sort();

const storeHosts = [
  ...storePageHosts,
  "*://*.aliexpress-media.com/*",
  "*://*.media-amazon.com/*",
  "*://*.ssl-images-amazon.com/*",
  "*://*.wixmp.com/*",
  "*://*.pximg.net/*",
  "*://*.userapi.com/*",
  "*://*.vkuser.net/*",
  "*://*.kwai.net/*",
  "*://*.xhscdn.com/*",
  "*://*.kwimgs.com/*",
  "*://*.kscdn.com/*",
  "*://*.lemon8cdn.com/*",
  "*://*.vimeocdn.com/*",
  "*://*.dmcdn.net/*",
  "*://*.sinaimg.cn/*",
  "*://*.staticflickr.com/*",
  "*://*.fbcdn.net/*",
  "*://preview.redd.it/*",
  "*://*.cdninstagram.com/*",
  "*://*.twimg.com/*",
  "*://*.pinimg.com/*",
  "*://*.susercontent.com/*",
  "*://*.shopeemobile.com/*",
  "*://*.lazcdn.com/*",
  "*://*.slatic.net/*",
  "*://*.lazada.com/*",
  "*://*.alicdn.com/*",
  "*://*.tiktokcdn.com/*",
  "*://*.tiktokcdn-us.com/*",
  "*://*.byteoversea.com/*",
  "*://*.bilivideo.com/*",
  "*://*.bilivideo.cn/*",
  "*://*.hdslb.com/*",
  "*://*.akamaized.net/*",
  "*://*.douyinvod.com/*",
  "*://*.douyinpic.com/*",
  "*://*.byteimg.com/*",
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
    permissions: ["storage", "sidePanel"],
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

  it.each(["http://*/*", "https://*/*", "*://*/*", "<all_urls>", "*://*.example.com/*", "*://*.youtube.com/*"])("rejects host access to %s", (pattern) => {
    expect(verify({ ...manifest, host_permissions: [...storeHosts, pattern] }).status).toBe(1);
  });

  it.each([
    ["empty host permissions", { host_permissions: [] }],
    ["optional store hosts", { optional_host_permissions: storeHosts }],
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
