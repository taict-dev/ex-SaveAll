import { defineBackground } from "wxt/utils/define-background";

export default defineBackground(() => {
  console.info("[DownloadAll] Service worker initialized", __BUILD_TARGET__);

  chrome.runtime.onStartup.addListener(() => {
    console.info("[DownloadAll] Browser startup", __BUILD_TARGET__);
  });

  chrome.runtime.onInstalled.addListener(({ reason }) => {
    console.info("[DownloadAll] Installation event", reason, __BUILD_TARGET__);
  });
});
