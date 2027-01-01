# Hồ sơ SaveAll cho Chrome Web Store và Microsoft Edge Add-ons

**Chỉ tải gói Store do [lệnh đóng gói](commands.md) tạo lên hai cửa hàng.** Tải biểu tượng và ảnh chụp riêng.

Điền [https://saveall.taict.dev/privacy/](https://saveall.taict.dev/privacy/) vào trường Privacy Policy của cả hai cửa hàng. Đối chiếu phiên bản và mã SHA-256 của ZIP Store với [biên bản kiểm thử](../../plans/reports/261231-2346-stream-gallery-fixes.md) trước khi tải lên.

Chỉ gửi khi trang công khai khớp [chính sách của bản Store](privacy-policy.md) trên Chrome và Edge. Kiểm tra cả hai ngôn ngữ, bảy quyền API, giới hạn lịch sử tải, tệp tạm OPFS và cam kết Limited Use. Nếu trang còn ghi quyền cũ hoặc tải mã đo lường, [kiểm tra bản triển khai trên Cloudflare Pages](commands.md#trang-chính-sách-trên-cloudflare-pages) trước khi nộp.

Tên **SaveAll** và mô tả ngắn lấy từ [manifest](../../wxt.config.ts). Chọn tiếng Anh làm ngôn ngữ chính cho gói hiện tại. Có thể dùng bản tiếng Việt ở nơi trang quản trị cho phép bản địa hóa. Đề xuất nhóm **Tools** trên Chrome và **Productivity** trên Edge nếu có trong danh sách. Dùng địa chỉ liên hệ đã xác minh của nhà phát hành. Chrome có sẵn Support hub. Có thể để trống liên kết hỗ trợ riêng.

## Store description

SaveAll helps you save media you have permission to keep. On supported HTTPS pages, it automatically checks page elements, URLs and media requests to build a list for each tab. It can use author names, post dates and captions to identify files and suggest names. You choose what to download.

Press Ctrl twice or click Pick media, then select a photo or video on the page. Use Gallery to filter direct files by type, width, size or format. Select individual items or save a group in a ZIP. When you save from Gallery or view Downloads, SaveAll checks up to 500 recent browser downloads locally to show up to 100 of its own downloads and warn about duplicate URLs.

SaveAll can combine compatible HLS and DASH streams, including separate audio and video tracks. Studio lets you convert local images, export MP4 or M4A, make a GIF or save a frame. Available formats depend on the source and browser. Some sites require sign-in. Protected streams are unsupported.

Media processing happens on your device. Your browser contacts source sites and their delivery networks for media and previews. Stream assembly may use temporary disk space. SaveAll has no ads or tracking and requires no SaveAll account.

## Mô tả tiếng Việt

SaveAll giúp bạn lưu ảnh, video và âm thanh mà bạn có quyền sử dụng. Trên các trang HTTPS được hỗ trợ, tiện ích tự kiểm tra nội dung trang, URL và yêu cầu tải media để lập danh sách riêng cho từng tab. Tiện ích có thể dùng tên tác giả, ngày đăng và chú thích bài viết để nhận diện nội dung và gợi ý tên tệp. Bạn chọn tệp cần lưu.

Nhấn Ctrl hai lần hoặc bấm Pick media rồi chọn ảnh hay video trên trang. Trong Gallery, lọc tệp trực tiếp theo loại, chiều rộng, dung lượng hoặc định dạng. Lưu từng mục hoặc gom nhiều mục vào một tệp ZIP. Khi bạn lưu từ Gallery hoặc xem Downloads, SaveAll lọc trên máy tối đa 500 lượt tải gần đây của trình duyệt để hiển thị tối đa 100 lượt của tiện ích và cảnh báo trùng URL.

SaveAll có thể ghép các luồng HLS và DASH tương thích, kể cả khi hình và tiếng nằm ở hai luồng riêng. Dùng Studio để chuyển ảnh trên máy, xuất MP4 hoặc M4A, tạo GIF hoặc lưu một khung hình. Định dạng xuất phụ thuộc vào nguồn và trình duyệt. Một số trang cần đăng nhập. Tiện ích không hỗ trợ luồng có DRM.

SaveAll xử lý tệp ngay trên máy bạn. Trình duyệt kết nối với trang nguồn và mạng phân phối để lấy media và ảnh xem trước. Ghép luồng có thể cần dung lượng đĩa tạm. Tiện ích miễn phí, không quảng cáo, không theo dõi và không yêu cầu tài khoản SaveAll.

## Hình ảnh và từ khóa

| Tài nguyên | Nội dung |
| --- | --- |
| [Biểu tượng](../../public/icons/128.png) | SaveAll · PNG 128×128 |
| [Ảnh 1](../../store/screenshots/01-pick.png) | Pick an image on the page |
| [Ảnh 2](../../store/screenshots/02-save.png) | Save the selected file or convert it to PNG or JPG |
| [Ảnh 3](../../store/screenshots/03-gallery.png) | Filter images in Gallery and save a selection as a ZIP |
| [Ảnh 4](../../store/screenshots/04-studio.png) | Convert a local image to WebP in Studio |

Từ khóa Edge đề xuất gồm `media downloader`, `image saver`, `video download`, `audio`, `ZIP`, `image converter` và `gallery`.

## Single purpose

Save media selected by the user from supported pages or local files in a usable format on their device.

## Permission justifications

| Field | Text for the dashboard |
| --- | --- |
| `contextMenus` | Offer a right-click download action for an image, video or audio element on a supported page. |
| `storage` | Keep per-tab media, the ZIP queue and download status for the session. Save language and filename settings locally between sessions. |
| `downloads` | Save selected files, manage progress, pause, resume, cancel or retry downloads. Recover tracked downloads by ID. Filter recent browser downloads locally for SaveAll history and duplicate warnings. |
| `declarativeNetRequestWithHostAccess` | Apply temporary rules only to SaveAll requests on permitted hosts. Use the source origin for Referer on the selected download URL and for Referer and Origin when fetching media for conversion, merging or audio extraction. Remove rules after use. |
| `offscreen` | Use browser media and file APIs to convert images, build ZIPs and assemble streams locally after the popup closes. |
| `sidePanel` | Keep Pick, the ZIP queue and the Gallery and Studio launcher accessible alongside the source page. |
| `webRequest` | Inspect response URLs and headers on approved hosts to detect media, content types and sizes as pages load. |
| Host permissions | Detect media automatically as supported HTTPS pages load, including later changes. Page scripts run on 64 URL patterns. Another 38 HTTPS patterns cover media hosts for response metadata, previews, size checks, files and stream segments. These additional hosts receive no page scripts. |
| Remote code | No. The package includes the JavaScript, workers and WebAssembly used for local processing. Remote pages, manifests and media are inputs to the extension. |

## Data usage

Trong **Privacy practices** của Chrome và **Privacy** của Edge, chọn theo tên nhóm trong bảng. Thứ tự trên biểu mẫu có thể khác. Bảng này áp dụng cho gói Store 0.5.1 và bao gồm cả dữ liệu xử lý trên thiết bị.

| Data usage | Chrome | Edge | Reason |
| --- | --- | --- | --- |
| Personally identifiable information | Có | Có | Author display names or usernames can identify media and form part of a filename. |
| Personal communications | Có | Có | Social media posts can supply captions, dates and titles for selected media. SaveAll uses these locally. |
| Web history | Có | Có | Supported page URLs, titles, media URLs and referrers associate media with a tab. Recent download records support history and duplicate checks. SaveAll does not request the browsing history API. |
| User activity | Có | Có | SaveAll observes media requests. Pick uses pointer position, clicks and shortcuts without logging mouse movements or keystrokes. |
| Website content | Có | Có | SaveAll checks page elements, links, images, video, audio and response metadata for detection, preview and saving. Studio processes files the user chooses locally. |
| Health information | Không | Không | SaveAll does not extract health records or health metrics. |
| Financial and payment information | Không | Không | SaveAll does not read payment forms, process transactions or collect financial records. |
| Authentication information | Không | Không | SaveAll does not read passwords or cookie values. Browsers may attach site cookies. Media URLs can include temporary access parameters. |
| Location | Không | Không | SaveAll does not obtain the user's IP address, request geolocation or infer location. Source sites and delivery hosts see the IP address of connections they receive. |

Các lựa chọn dựa trên [cách Pick nhận diện tác giả](../../entrypoints/picker.content.ts), [cách đọc chú thích](../../src/core/ig-extractor.ts), [phát hiện media theo tab](../../entrypoints/background.ts) và [lịch sử trong Studio](../../entrypoints/studio/main.ts). Nếu biểu mẫu thay đổi định nghĩa, đối chiếu lại với [chính sách](privacy-policy.md) trước khi xác nhận.

### Certifications

Sau khi chủ tài khoản duyệt, xác nhận cả ba cam kết trên từng cửa hàng.

1. SaveAll does not sell user data. It does not transfer user data to third parties outside the store's permitted uses.
2. SaveAll uses and transfers data only to help users find, select, process and save media on their devices. It does not use this data for advertising.
3. SaveAll does not use or transfer data to assess creditworthiness or for lending.

### Retention and sharing

- **Network.** The browser contacts the source site and its media hosts for lookups, size checks, previews and files. When SaveAll sets a Referer or Origin header, it uses only the source origin. SaveAll does not upload media, browsing records or download history to its developer. It runs no analytics.
- **Session.** A new page or a closed tab clears the old media list. Refresh or close an open Gallery to discard old previews. The ZIP queue holds up to 100 selections until cleared, successfully started or the browser restarts. Failed entries remain for retry. The session holds active jobs and up to 100 finished, failed or canceled jobs. Restarting the browser clears session records.
- **History.** Saving from Gallery or viewing Downloads queries up to 500 recent browser downloads, including other sources. SaveAll filters these locally by extension ID and uses up to 100 matches. On worker restart, it looks up tracked downloads by ID only.
- **Device.** Language and filename settings persist locally. Removing the extension clears its settings. Users control saved files and browser download history separately. Temporary stream files in private browser storage are deleted on completion, failure or cancellation. After an unexpected shutdown they are cleared when stream storage is next initialized.

## Notes for reviewers

1. No SaveAll account is needed. Open a public photo page such as `https://www.flickr.com/photos/nasacommons/`. Choose media you have permission to save.
2. Press Ctrl twice and click an image. Check the preview and choose Download or JPG. Press Esc to exit.
3. From the extension popup, open Gallery · Downloads · Studio. Filter by Image, select two direct files and choose ZIP. Check both files in the archive. Open Downloads to inspect recent activity.
4. In Studio, choose a local PNG, select WebP and click Export. The browser saves the converted image locally.
5. Some sites limit anonymous access. Only direct files appear in Gallery. Stream support depends on the page, container and codecs.

## Hướng dẫn của hai cửa hàng

- Chrome quy định [thông tin và hình ảnh](https://developer.chrome.com/docs/webstore/cws-dashboard-listing/), [khai báo quyền](https://developer.chrome.com/docs/webstore/cws-dashboard-privacy/) và [công bố cách xử lý dữ liệu cục bộ](https://developer.chrome.com/docs/webstore/program-policies/user-data-faq/).
- Microsoft mô tả các trường trong [hướng dẫn nộp tiện ích Edge](https://learn.microsoft.com/en-us/microsoft-edge/extensions/publish/publish-extension#step-6-enter-privacy-information) và yêu cầu về [dữ liệu cá nhân và quyền truy cập](https://learn.microsoft.com/en-us/legal/microsoft-edge/extensions/developer-policies#15-personal-information).
