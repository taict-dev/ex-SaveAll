# Kiến trúc Media Grabber v1

> updated 2027-01-01 · v0.5.0

**Trong Manifest V3, Background Service Worker điều phối việc phát hiện, xử lý và tải media theo từng tab.**
Popup và Side Panel mở Pick hoặc Studio. Offscreen Document xử lý ảnh và luồng để tác vụ tiếp tục khi người dùng đóng giao diện.

## Phân công giữa các ngữ cảnh

| Ngữ cảnh | Trách nhiệm |
| --- | --- |
| Content Script · `ISOLATED` | Quét DOM và các phần tử mới, đọc `currentSrc`, `srcset` cùng kích thước gốc, kiểm tra dữ liệu từ `MAIN` rồi chuyển về worker. |
| Content Script · `MAIN` | Gắn hook vào `fetch`, `XMLHttpRequest` và Media Source Extensions (MSE) để nhận diện playlist, phân đoạn và loại dữ liệu khi trình phát dùng URL `blob:`. |
| Background Service Worker | Quan sát `chrome.webRequest`, hợp nhất kết quả theo tab và tài liệu, gọi adapter, quản lý tác vụ và theo dõi `chrome.downloads`. |
| Offscreen Document | Dùng `OffscreenCanvas` để đổi ảnh, `mux.js` để chuyển MPEG-TS sang fMP4 và [bộ ghép MP4](../../src/core/fmp4-muxer.ts) viết bằng TypeScript để ghép hoặc tách track. |
| Popup / Side Panel | Dùng chung [giao diện](../../src/ui/inspector.ts) để bật Pick, mở Studio, đặt mẫu tên tệp và quản lý hàng đợi ZIP. |
| Studio | [Gallery và Downloads](../../entrypoints/studio/main.ts) hiển thị các tệp trực tiếp theo tab và lịch sử tải. [Công cụ chuyển đổi](../../entrypoints/studio/tools.ts) đọc tệp người dùng chọn trên máy. |

## Luồng từ trang đến tệp

```mermaid
flowchart TD
    S["Sniffer<br/>DOM · webRequest · hook fetch/XHR/MSE"]
    R["Resolver / Adapter Registry<br/>Chọn adapter, gộp nguồn và giữ các biến thể"]
    P["Processor<br/>Viết lại URL ảnh Max-Res · Chuyển đổi bằng OffscreenCanvas<br/>Tải phân đoạn HLS/DASH · Giải mã AES-128 bằng WebCrypto · Remux"]
    D["Downloader<br/>Gắn header bằng declarativeNetRequest<br/>Gom lô thành ZIP · Lưu bằng chrome.downloads"]
    S --> R --> P --> D
```

1. **Sniffer** gửi các nguồn phát hiện được về worker, nơi mỗi lần điều hướng sang tài liệu mới sẽ tạo danh sách riêng cho tab.
   Khi URL đổi, worker yêu cầu khung chính quét lại. Nếu chỉ phần sau dấu # thay đổi, worker giữ các luồng phát hiện qua mạng. Sự kiện `loading` lặp lại không làm mất danh sách. Khung chính báo mã tài liệu mới ngay cả khi không có media, để worker xóa dữ liệu cũ khi tải lại cùng URL.
2. **Resolver** chọn adapter theo tên miền, dùng Generic khi không có adapter phù hợp và giữ riêng từng độ phân giải hoặc track âm thanh của cùng một nội dung.
3. **Processor** chuyển thẳng URL nếu có thể tải nguyên tệp, viết lại URL khi cần ảnh gốc và giao việc xử lý dữ liệu nhị phân cho Offscreen Document qua `chrome.runtime`.
4. **Downloader** giới hạn quy tắc header tạm theo đích và yêu cầu do tiện ích khởi tạo. Khi đặt Referer hoặc Origin, tiện ích chỉ dùng nguồn gốc của trang, bỏ đường dẫn và tham số. Tiện ích gỡ quy tắc khi tác vụ kết thúc, lỗi hoặc bị hủy.

Với HLS và DASH, [trình tải](../../src/core/stream-downloader.ts) lấy từng nhóm phân đoạn và chuyển chúng theo thứ tự phát. Offscreen Document dùng WebCrypto cho HLS `METHOD=AES-128` và giữ một bộ chuyển MPEG-TS cho cả playlist. Khi hình và tiếng nằm trong hai luồng fMP4, bộ ghép tạo một phần khởi tạo chung, gán mã riêng cho từng track và xen kẽ các phân đoạn mà không mã hóa lại.

[Trình ghi luồng](../../entrypoints/offscreen/stream-file.ts) ghi dần kết quả vào tệp tạm trong vùng lưu trữ riêng của tiện ích (OPFS). Sau khi tải xong, gặp lỗi hoặc bị hủy, tiện ích thu hồi URL Blob và xóa tệp tạm. Nếu trình duyệt dừng đột ngột, lần khởi tạo tiếp theo của trình ghi sẽ dọn các tệp còn sót.

Với tác vụ tải theo lô, Offscreen Document tạo ZIP và giữ URL Blob còn hiệu lực cho đến khi worker báo kết thúc tải.

## Khôi phục tác vụ khi Service Worker khởi động lại

Manifest V3 có thể dừng Service Worker sau 30 giây không hoạt động.
Mỗi khi tác vụ chuyển trạng thái, worker lưu mã tác vụ, tiến độ, mã lượt tải và ID các quy tắc `declarativeNetRequest` vào `chrome.storage.session`.
Offscreen Document quản lý các URL Blob theo mã tác vụ để có thể thu hồi chúng ngay cả khi worker đã khởi động lại.

1. Khi khởi động, worker gọi `chrome.downloads.search()` theo mã từng lượt tải đang theo dõi và đối chiếu các tác vụ trong Offscreen Document. Riêng khi lưu từ Gallery hoặc mở Downloads, Studio lọc tối đa 500 lượt tải gần nhất của trình duyệt để lấy tối đa 100 lượt của tiện ích.
2. Worker đánh dấu tác vụ bị gián đoạn nếu không còn tiến trình xử lý hoặc lượt tải tương ứng và cho phép người dùng thử lại.
3. Khi khởi động, worker đối chiếu `chrome.declarativeNetRequest.getSessionRules()` và danh sách URL Blob với các tác vụ còn chạy để gỡ quy tắc mồ côi và yêu cầu Offscreen Document thu hồi URL Blob mồ côi.
4. Khi tác vụ hoàn tất, bị hủy hoặc gặp lỗi, worker gỡ quy tắc phiên của tác vụ, yêu cầu Offscreen Document gọi `URL.revokeObjectURL()` cho từng URL Blob liên quan rồi xóa trạng thái đã lưu.

## Hai bản phát hành từ cùng mã nguồn

**WXT dùng `BUILD_TARGET` khi tạo manifest và truyền giá trị cố định cho Vite qua `define` để loại mã chết ngay lúc biên dịch.**

| Cấu hình | Phạm vi gói phát hành |
| --- | --- |
| `BUILD_TARGET=store` | Gói Chrome Web Store không chứa mã, quyền truy cập dành riêng cho YouTube hoặc chuỗi liên quan đến YouTube. |
| `BUILD_TARGET=full` | Gói GitHub Release bổ sung adapter YouTube, quyền theo tên miền và chuỗi giao diện tương ứng. |

Đặt lệnh nhập adapter YouTube bên trong nhánh `full` để Vite loại cả nhánh và các phụ thuộc riêng khỏi bản `store`.
WXT chỉ đưa quyền, bản dịch và tài nguyên riêng vào gói `full` vì bước loại mã chết không xử lý tệp tĩnh sao chép nguyên trạng.

### Phạm vi quyền của bản `store`

- **Trang và nguồn media.** [Cấu hình bản Store](../../src/config/build-target.ts) tách các trang chạy content script khỏi các miền phân phối chỉ dùng cho yêu cầu mạng. Cả hai nhóm nằm trong `host_permissions` để worker nhận diện media khi trang tải. [Bộ kiểm tra gói](../../scripts/verify-store-bundle.mjs) kiểm tra riêng hai phạm vi này.
- **Tab hiện tại.** Bản Store đọc URL trong phạm vi miền đã cấp, không yêu cầu `activeTab`. Khi trang mới tải xong mà tiện ích không đọc được URL, worker xóa danh sách của tab. Gallery yêu cầu làm mới nếu trang nguồn đổi hoặc không còn truy cập được.
- **Quyền mạng.** Bản Store dùng `declarativeNetRequestWithHostAccess` cho quy tắc tạm trong phạm vi được cấp. [Hồ sơ cửa hàng](../ref/store-submission.md) giải thích từng quyền trong [manifest](../../wxt.config.ts).
- **Generic** dùng chung danh sách đã cấp sẵn. Cơ chế xin quyền từng miền trong [kế hoạch MVP](../plan/v1-mvp.md) chưa được triển khai.

Danh sách cho phép loại trừ toàn bộ tên miền YouTube ngay khi tạo gói, kể cả trong phạm vi chạy content script.
Manifest của bản `store` không dùng `<all_urls>` hay mẫu bao trùm mọi tên miền, và gói không chứa chuỗi YouTube kể cả dưới dạng danh sách chặn.

[Định vị sản phẩm](../biz/positioning.md) xác định phạm vi tính năng, còn [chiến lược phân phối](../research/product-distribution-strategy.md) giải thích việc tách hai kênh phát hành.
