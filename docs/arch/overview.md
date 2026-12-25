# Kiến trúc Media Grabber v1

> updated 2026-12-25 · 1c9cead

**Trong Manifest V3, Background Service Worker điều phối việc phát hiện, xử lý và tải media theo từng tab.**
Popup và Side Panel dùng chung danh sách media, còn Offscreen Document xử lý ảnh và luồng để tác vụ tiếp tục khi người dùng đóng giao diện.

## Phân công giữa các ngữ cảnh

| Ngữ cảnh | Trách nhiệm |
| --- | --- |
| Content Script · `ISOLATED` | Quét DOM và các phần tử mới, đọc `currentSrc`, `srcset` cùng kích thước gốc, kiểm tra dữ liệu từ `MAIN` rồi chuyển về worker. |
| Content Script · `MAIN` | Gắn hook vào `fetch`, `XMLHttpRequest` và Media Source Extensions (MSE) để nhận diện playlist, phân đoạn và loại dữ liệu khi trình phát dùng URL `blob:`. |
| Background Service Worker | Quan sát `chrome.webRequest`, hợp nhất kết quả theo tab và tài liệu, gọi adapter, quản lý tác vụ và theo dõi `chrome.downloads`. |
| Offscreen Document | Dùng `OffscreenCanvas` để đổi ảnh, `mux.js` để chuyển MPEG-TS sang fMP4, `mp4box.js` để đóng gói MP4 và `ffmpeg.wasm` cho trường hợp cần ghép hoặc tách track bằng chế độ sao chép. |
| Popup / Side Panel | Hiển thị cùng một bộ lọc và danh sách biến thể, gửi lựa chọn tải về worker và đồng bộ lại tiến độ khi mở lại. |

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
2. **Resolver** chọn adapter theo tên miền, dùng Generic khi không có adapter phù hợp và giữ riêng từng độ phân giải hoặc track âm thanh của cùng một nội dung.
3. **Processor** chuyển thẳng URL nếu có thể tải nguyên tệp, viết lại URL khi cần ảnh gốc và giao việc xử lý dữ liệu nhị phân cho Offscreen Document qua `chrome.runtime`.
4. **Downloader** cài quy tắc `declarativeNetRequest` trước yêu cầu cần header, giới hạn theo đích tải và gỡ quy tắc khi tác vụ kết thúc, lỗi hoặc bị hủy.

Với HLS/DASH, Offscreen Document tải phân đoạn theo biến thể đã chọn, dùng WebCrypto cho HLS `METHOD=AES-128` rồi ghép track tương thích vào MP4 mà không mã hóa lại.
Với tác vụ tải theo lô, Offscreen Document tạo ZIP và giữ URL Blob còn hiệu lực cho đến khi worker báo kết thúc tải.

## Khôi phục tác vụ khi Service Worker khởi động lại

Manifest V3 có thể dừng Service Worker sau 30 giây không hoạt động.
Mỗi khi tác vụ chuyển trạng thái, worker lưu mã tác vụ, tiến độ, mã lượt tải và ID các quy tắc `declarativeNetRequest` vào `chrome.storage.session`.
Offscreen Document quản lý các URL Blob theo mã tác vụ để có thể thu hồi chúng ngay cả khi worker đã khởi động lại.

1. Mỗi lần khởi động, worker đối chiếu trạng thái đã lưu với `chrome.downloads.search()` và các tác vụ trong Offscreen Document để tiếp tục theo dõi những tác vụ còn chạy.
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

- **Manifest** chỉ khai báo `host_permissions` cho các tên miền cụ thể mà năm adapter TikTok, Instagram, Facebook, X và Pinterest cần truy cập.
- **Tab hiện tại** dùng `activeTab` sau thao tác của người dùng và chỉ chạy trình quét khi tên miền thuộc danh sách cho phép của bản `store`.
- **Generic** chỉ khai báo từng tên miền được hỗ trợ trong `optional_host_permissions` và gọi `chrome.permissions.request()` cho đúng tên miền khi người dùng chọn quét trang đó.
- **Khi người dùng từ chối**, tiện ích bỏ qua nguồn cần quyền, giải thích lý do và cho phép tiếp tục với các nguồn đã được cấp quyền.

Danh sách cho phép loại trừ toàn bộ tên miền YouTube ngay khi tạo gói, kể cả trong phạm vi chạy content script.
Manifest của bản `store` không dùng `<all_urls>` hay mẫu bao trùm mọi tên miền, và gói không chứa chuỗi YouTube kể cả dưới dạng danh sách chặn.

[Định vị sản phẩm](../biz/positioning.md) xác định phạm vi tính năng, còn [chiến lược phân phối](../research/product-distribution-strategy.md) giải thích việc tách hai kênh phát hành.
