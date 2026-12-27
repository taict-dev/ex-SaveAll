# SaveAll Privacy Policy

## Tóm tắt tiếng Việt

SaveAll xử lý toàn bộ dữ liệu ngay trong trình duyệt, không dùng máy chủ bên ngoài để xử lý hay lưu trữ dữ liệu.
Tiện ích không thu thập số liệu sử dụng, không theo dõi người dùng, không đặt cookie theo dõi và không hiển thị quảng cáo.
Khi bạn chuyển trang hoặc đóng tab, SaveAll xóa danh sách media của trang đó.
Hàng đợi ZIP giữ URL và tên tệp trong phiên cho tới khi tải, xóa hoặc khởi động lại trình duyệt. Mẫu tên tệp được lưu cục bộ qua các phiên.
Thông tin về các lượt tải có thể còn trong bộ nhớ cho đến khi bạn khởi động lại trình duyệt.
SaveAll không bán hoặc chuyển dữ liệu đã lưu cho bên thứ ba.

## English (canonical version)

Last updated December 27, 2026

This policy covers **SaveAll** as distributed through Microsoft Edge Add-ons and the Chrome Web Store.

### Local processing

SaveAll processes 100% of your data locally in your browser and uses no external servers for processing or storage.
It collects no telemetry, runs no analytics, sets no tracking cookies and shows no ads.
SaveAll never sells or transfers your locally stored data to third parties.

To retrieve media, your browser connects directly to the source site or its content delivery network.
As with a normal download, the source can see your IP address and the requested URL, and may receive the referring page URL and cookies your browser allows for that site.

### What stays in memory

SaveAll keeps its temporary records only in browser memory, including the in-memory session store (`chrome.storage.session`).

- **Media list.** SaveAll uses page and media URLs, titles, formats, dimensions and file sizes to show you what you can download in each tab.
- **Active download jobs.** SaveAll keeps the source URL, filename, progress and status so you can track downloads even after closing the popup.

The optional ZIP queue keeps selected URLs and filenames across tabs until you clear the queue, start the ZIP download successfully or restart the browser. Failed entries remain available for retry. Filenames can include the public author and post date. Your filename template stays in local extension storage across restarts.

Navigating to a new page or closing a tab clears that tab’s media list.
Downloads can continue after you leave a page, so SaveAll keeps active jobs and up to 100 recent completed, failed or canceled jobs for the session.
Restarting your browser clears all of these temporary records.
Studio reads the local files you select for conversion. Gallery checks browser download history to show recent SaveAll downloads and flag repeated URLs. Your language preference is stored locally. You can delete saved files and clear your browser’s download history separately.

### Store permissions and site access

The Store build requests the minimum permissions needed to detect, display and download media.
The Store build runs on TikTok, Bilibili, Douyin, Instagram, Threads, Reddit, Facebook, X, Pinterest, Shopee, Lazada, Xiaohongshu (Rednote), Kuaishou, Lemon8, Bluesky, Tumblr, Vimeo, Dailymotion, Weibo, Flickr, Behance, Dribbble and two Mastodon servers (mastodon.social and mastodon.online). Additional experimental sites include Taobao, Tmall, 1688, AliExpress, Amazon.com, ArtStation, DeviantArt, Pixiv, Unsplash, Pexels, Pixabay, VK (vk.com and vk.ru), Kwai, Imgur, Giphy and Tenor. Host permissions also cover media delivery domains. The generated manifest lists each origin.

- `activeTab` gives SaveAll temporary access to the current tab when you invoke the extension.
- `webRequest` detects media requests on supported sites as pages load.
- `storage` keeps tab and download records in session memory.
- `sidePanel` displays detected media alongside the page.
- `contextMenus` adds a right-click action for direct media on supported sites.
- `downloads` saves the files you select and checks their status in the browser’s download list.
- `declarativeNetRequest` sets a temporary referrer header when a download requires it.
- `offscreen` lets the browser process images, archives and media streams locally.

The Store build does not request `<all_urls>`, support YouTube or bypass digital rights management (DRM).
You can stop media detection by disabling SaveAll in your browser’s extension settings.

### Updates and contact

We will post any changes to this policy on this page and update the date above.
For privacy questions, use the support page linked from the SaveAll listing in Microsoft Edge Add-ons or the Chrome Web Store.
