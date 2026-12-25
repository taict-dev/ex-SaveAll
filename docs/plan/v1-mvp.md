# Kế hoạch MVP Media Grabber v1

**Mục tiêu v1 là tải được tệp trực tiếp, ảnh gốc, bộ media và luồng HLS/DASH từ cùng một giao diện, với hai gói phát hành tách biệt.**
[Định vị sản phẩm](../biz/positioning.md) xác định phạm vi MVP và [kiến trúc Manifest V3](../arch/overview.md) phân công xử lý giữa các ngữ cảnh.

## Giai đoạn 1 · Khởi tạo dự án

- [ ] Khởi tạo TypeScript với WXT/Vite và khai báo các điểm vào cho worker, content script ở `ISOLATED` và `MAIN`, Offscreen Document, Popup và Side Panel.
- [ ] Chỉ chấp nhận `BUILD_TARGET=store` hoặc `BUILD_TARGET=full`, dùng cùng giá trị để tạo manifest và định nghĩa hằng lúc biên dịch cho Vite.
- [ ] Tách thư mục đầu ra theo từng bản và kiểm tra cả hai gói có thể nạp vào Chrome ở chế độ nhà phát triển.
- [ ] Cấu hình Vitest với dữ liệu mẫu cục bộ và viết kiểm thử cho hai giá trị hợp lệ cùng trường hợp cấu hình sai.

## Giai đoạn 2 · Phát hiện, xem và tải trực tiếp

- [ ] Kết hợp quét DOM, `chrome.webRequest` và hook `fetch`, XHR, MSE để phát hiện cả media được nạp sau khi trang mở.
- [ ] Xây dựng Resolver và Adapter Registry với Generic, gộp mục trùng theo tab và tài liệu, giữ các biến thể và xóa danh sách cũ khi điều hướng.
- [ ] Dùng chung danh sách Video, Ảnh, Âm thanh và Tệp giữa Popup và Side Panel, hiển thị độ phân giải gốc và phân biệt dung lượng thực, ước tính hoặc chưa rõ.
- [ ] Tích hợp `chrome.downloads`, giới hạn quy tắc header `declarativeNetRequest` theo đích tải và xác nhận quy tắc được gỡ sau khi hoàn tất, lỗi hoặc hủy.
- [ ] Kiểm tra hai tab mở cùng lúc vẫn có danh sách độc lập và tiến độ tải còn đúng khi đóng rồi mở lại Popup.

## Giai đoạn 3 · Ảnh gốc, chuyển đổi và ZIP

- [ ] Viết bộ quy tắc Max-Res cho X, Pinterest, Reddit, Instagram, Facebook và Shopee, kèm mẫu URL trả lỗi hoặc ảnh nhỏ hơn để kiểm tra việc giữ lại nguồn cũ.
- [ ] Chuyển WebP/AVIF sang PNG/JPG trong Offscreen Document bằng `OffscreenCanvas` và kiểm tra tỷ lệ ảnh với từng bộ kích thước tùy chỉnh.
- [ ] Áp dụng mẫu `{platform}/{author}/{date}_{title}`, xử lý trường trống, ký tự cấm, phần mở rộng và tên trùng.
- [ ] Gom các mục đã chọn hoặc toàn bộ carousel thành ZIP bằng một lần bấm và đối chiếu số lượng, thứ tự cùng tên tệp sau giải nén.

## Giai đoạn 4 · HLS, DASH và ghép MP4

- [ ] Phân tích HLS `.m3u8` và DASH `.mpd` để liệt kê độ phân giải, track âm thanh và thứ tự phân đoạn cho từng lựa chọn.
- [ ] Tải phân đoạn theo lựa chọn, giải mã HLS AES-128 bằng WebCrypto và báo lỗi khi không đọc được khóa.
- [ ] Kiểm tra trình tải dừng và báo rõ lý do khi gặp luồng được bảo vệ bản quyền hoặc không hỗ trợ giải mã, không triển khai mã vượt cơ chế bảo vệ.
- [ ] Tích hợp `mux.js`, `mp4box.js` và `ffmpeg.wasm` trong Offscreen Document để ghép MP4 hoặc tách riêng âm thanh mà không mã hóa lại.
- [ ] Đối chiếu codec, thời lượng và đồng bộ hình tiếng với dữ liệu mẫu HLS rõ, HLS AES-128 và DASH có track âm thanh riêng.

## Giai đoạn 5 · Adapter theo nền tảng

- [ ] Đăng ký TikTok, Instagram, Facebook, X và Pinterest cho cả hai bản, giữ Generic cho các nguồn còn lại.
- [ ] Giới hạn việc nhập adapter, khai báo quyền và đóng gói chuỗi cùng tài nguyên YouTube trong nhánh `BUILD_TARGET=full`.
- [ ] Dùng dữ liệu mẫu từng nền tảng để kiểm tra URL gốc, biến thể, tác giả, thứ tự carousel và kết quả khi thiếu thông tin.

## Giai đoạn 6 · Xác minh và phát hành

- [ ] Bật GitHub Branch Protection cho `main` và yêu cầu cả `PR Gate` lẫn `CI` đều đạt trước khi hợp nhất PR.
- [ ] Chạy kiểm tra kiểu, Vitest và build cả hai bản trên CI, sau đó thử tải trực tiếp, chuyển ảnh, tải ZIP, ghép video và tách âm thanh trên Chrome và Microsoft Edge.
- [ ] Xác nhận thời gian từ lúc mở trình kiểm tra media (Inspector) đến khi danh sách sẵn sàng tương tác dưới 500 ms.
- [ ] Đo mức sử dụng bộ nhớ khi tải và ghép luồng lớn, xác nhận bộ nhớ ở trong giới hạn đã đặt và không tăng theo toàn bộ độ dài luồng.
- [ ] Công bố chính sách quyền riêng tư (Privacy Policy) và khai báo với Chrome Web Store rằng tiện ích chỉ xử lý và lưu dữ liệu người dùng cục bộ.
- [ ] Rà soát từng quyền của bản `store`, chỉ giữ quyền tối thiểu cho từng tính năng và xác nhận Generic chỉ xin quyền theo từng tên miền khi người dùng yêu cầu.
- [ ] Chặn phát hành nếu gói `store` sau giải nén còn mã, quyền, tên miền hoặc chuỗi YouTube trong manifest, JavaScript, bản dịch hay tài nguyên.
- [ ] Đóng gói riêng ZIP cho Chrome Web Store với `manifest.json` tại thư mục gốc.
- [ ] Thiết lập kho GitHub công khai riêng để phát hành ZIP của bản `full` qua GitHub Releases.
- [ ] Tạo workflow GitHub Actions chạy khi gắn thẻ phiên bản, kiểm tra adapter YouTube trong bản `full` và chỉ đính kèm ZIP của bản này vào bản phát hành trên kho công khai khi mọi kiểm tra đạt.
