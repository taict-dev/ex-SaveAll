# SaveAll Privacy Policy

## Tóm tắt tiếng Việt

Chính sách này áp dụng cho bản SaveAll trên Chrome Web Store và Microsoft Edge Add-ons. SaveAll xử lý media trên máy bạn. Trên các trang HTTPS được hỗ trợ, tiện ích tự đọc URL, tiêu đề, nội dung trang và phản hồi mạng để tìm media cho từng tab. SaveAll có thể dùng tên hiển thị hoặc tên tài khoản của tác giả, ngày đăng và chú thích bài viết để nhận diện nội dung và đặt tên tệp.
Pick dùng vị trí con trỏ, lần nhấp và phím tắt để bạn chọn media. SaveAll không ghi nhật ký phím bấm hay chuyển động con trỏ.
Trình duyệt kết nối trực tiếp với trang nguồn và máy chủ phân phối để xem trước, kiểm tra và tải tệp. Những nơi này thấy địa chỉ IP và URL được yêu cầu, có thể nhận địa chỉ trang giới thiệu và cookie do trình duyệt cho phép. SaveAll không đọc giá trị cookie hay xác định vị trí của bạn.
Tiện ích không thu thập số liệu sử dụng, không theo dõi người dùng, không đặt cookie theo dõi và không hiển thị quảng cáo.
Khi bạn chuyển trang hoặc đóng tab, SaveAll xóa danh sách cũ của tab. Nếu Gallery đang mở, hãy bấm Refresh để cập nhật hoặc đóng Gallery để bỏ bản xem trước cũ.
Hàng đợi ZIP giữ URL và tên tệp trong phiên cho tới khi tải thành công, xóa hoặc khởi động lại trình duyệt. Mẫu tên tệp và lựa chọn ngôn ngữ được lưu cục bộ qua các phiên.
Khi bạn lưu từ Gallery hoặc xem Downloads, SaveAll đọc tối đa 500 lượt tải gần đây của trình duyệt, kể cả lượt tải từ nguồn khác, rồi lọc lấy tối đa 100 lượt của tiện ích để hiển thị và cảnh báo trùng. Khi khởi động lại, tiện ích chỉ tra cứu theo mã lượt tải đang theo dõi. Bạn có thể xóa lịch sử trong trình duyệt và xóa tệp đã lưu trên máy. Studio chỉ mở tệp cục bộ bạn chọn.
Thông tin về lượt tải được giữ trong bộ nhớ phiên. Khi ghép video hoặc âm thanh, SaveAll có thể lưu nội dung vào tệp tạm trong vùng lưu trữ riêng của tiện ích trên máy bạn.
SaveAll xóa tệp tạm khi tải xong, gặp lỗi hoặc bị hủy. Nếu trình duyệt dừng đột ngột, SaveAll dọn tệp còn sót vào lần tiếp theo tính năng ghi luồng khởi động.
SaveAll tuân thủ yêu cầu Limited Use của Chrome Web Store. Tiện ích không bán dữ liệu, không dùng hay chuyển dữ liệu cho mục đích ngoài việc giúp bạn chọn, xử lý và lưu media, kể cả quảng cáo, đánh giá tín dụng hay cho vay.

## English (canonical version)

Last updated January 1, 2027

This policy covers **SaveAll** as distributed through Microsoft Edge Add-ons and the Chrome Web Store.

### Local processing

SaveAll detects, converts and assembles media in your browser. It does not upload files, browsing records or download history to a SaveAll server.
It collects no telemetry, runs no analytics, sets no tracking cookies and shows no ads.
SaveAll uses data only to help you find, select, process and save media on your device. We do not sell user data or use or transfer it for unrelated purposes, advertising, credit decisions or lending.
SaveAll’s use and transfer of user data, including information received from Google APIs, complies with the Chrome Web Store User Data Policy, including the Limited Use requirements.

When a supported page loads, SaveAll automatically checks page elements, media links and network responses for downloadable media. It may use an author’s display name or username, post date and social media captions to identify media, show titles and suggest filenames.
Pick uses your pointer location, clicks and keyboard shortcuts to select media on the page. SaveAll does not keep a log of your keystrokes or pointer movements.

To look up media, check file sizes, load previews and download files, your browser connects directly to the source site or its content delivery network.
These hosts see your IP address and the requested URL, which may include temporary access parameters. They may also receive a referrer and cookies your browser allows for that site. When SaveAll sets a referrer or origin header, it uses only the source site’s origin, without the page path, query or fragment. SaveAll does not read cookie values, collect passwords, look up your IP address or determine your location.

### What stays on your device

SaveAll keeps job metadata in browser memory, including the in-memory session store (`chrome.storage.session`).

- **Media list.** SaveAll uses page and media URLs, titles, formats, dimensions and file sizes to show you what you can download in each tab.
- **Active download jobs.** SaveAll keeps the media URL, source origin when needed, download ID, filename, progress and status so you can track downloads even after closing the popup. When its background worker restarts, it looks up tracked downloads by ID to recover progress.

The optional ZIP queue keeps up to 100 selected URLs and filenames across tabs until you clear the queue, start the ZIP download successfully or restart the browser. Failed entries remain available for retry. Your filename template stays in local extension storage across restarts.

Navigating to a new page or closing a tab clears the old media list for that tab. An open Gallery can still display its previous selection until you refresh or close it.
Downloads can continue after you leave a page, so SaveAll keeps active jobs and up to 100 recent completed, failed or canceled jobs for the session.
Restarting your browser clears all of these temporary records.

When assembling audio or video streams, SaveAll may write media to a temporary file in the extension’s private storage on your device (the origin private file system, or OPFS). SaveAll deletes the temporary file when the download completes, fails or is canceled. If the browser stops unexpectedly, SaveAll clears leftover files the next time it initializes stream storage.

When you save from Gallery or view Downloads, SaveAll queries up to 500 recent browser download records, including downloads from other sources. It filters them locally to show up to 100 recent SaveAll downloads and warn about duplicate URLs. SaveAll does not request access to the browser’s browsing history API.
Studio reads the local files you select for conversion. Your language preference is stored locally. You can change your preferences in SaveAll, remove the extension to clear its local settings, and delete saved files and browser download history separately.

### Store permissions and site access

The Store build requests access at installation to a fixed list of HTTPS sites and media hosts. Page scripts run only on supported sites. Additional network permissions cover media delivery hosts.
The Store build runs on TikTok, Bilibili, Douyin, Instagram, Threads, Reddit, Facebook, X, Pinterest, Shopee, Lazada, Xiaohongshu (Rednote), Kuaishou, Lemon8, Bluesky, Tumblr, Vimeo, Dailymotion, Weibo, Flickr, Behance, Dribbble and two Mastodon servers (mastodon.social and mastodon.online). Additional experimental sites include Taobao, Tmall, 1688, AliExpress, Amazon.com, ArtStation, DeviantArt, Pixiv, Unsplash, Pexels, Pixabay, VK (vk.com and vk.ru), Kwai, Imgur, Giphy and Tenor. Host permissions also cover media delivery domains. The generated manifest lists each origin.

- `webRequest` detects media requests on supported sites as pages load.
- `storage` keeps tab, queue and download records in session memory and saves language and filename preferences locally.
- `sidePanel` provides access to Pick, Gallery, Downloads and Studio alongside the page.
- `contextMenus` adds a right-click action for direct media on supported sites.
- `downloads` saves your selections, checks their status and reads recent download records for history and duplicate warnings.
- `declarativeNetRequestWithHostAccess` limits temporary Referer and Origin rules to requests from SaveAll on hosts the browser allows. These rules help retrieve selected media for saving or conversion.
- `offscreen` lets the browser process images, archives and media streams locally.

The Store build does not request `<all_urls>`, support YouTube or bypass digital rights management (DRM).
You can stop media detection by disabling SaveAll in your browser’s extension settings.

### Updates and contact

We will post any changes to this policy on this page and update the date above.
For privacy questions, use the developer contact shown on the SaveAll listing in Microsoft Edge Add-ons or the Chrome Web Store. Please leave out private URLs, account details and media files.
