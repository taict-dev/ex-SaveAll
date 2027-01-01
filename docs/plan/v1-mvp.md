# Kế hoạch MVP Media Grabber v1

**Mục tiêu v1 là tải được tệp trực tiếp, ảnh gốc, bộ media và luồng HLS/DASH từ cùng một giao diện, với hai gói phát hành tách biệt.**
[Định vị sản phẩm](../biz/positioning.md) xác định phạm vi MVP và [kiến trúc Manifest V3](../arch/overview.md) phân công xử lý giữa các ngữ cảnh.

**Đối chiếu ngày 01/01/2027 · MVP v1 đang được xác minh. Bản Full công khai mới nhất là [SaveAll v0.5.0](https://github.com/taict-dev/ex-SaveAll/releases/tag/v0.5.0).**
Đã đạt **20/31 tiêu chí**. Trong 11 mục còn mở có cả những tính năng mới đạt một phần hoặc khác với thiết kế ban đầu. [Báo cáo v0.5.0](../../plans/reports/261231-2021-qa-saveall-v050.md) ghi kết quả trên 40 nền tảng và bằng chứng phát hành. Đợt nộp bản Store 0.5.1 chỉ dành cho Chrome Web Store.

**Đã đóng gói Store và Full 0.5.1 tại máy.** Trên Chrome và Edge, DASH giữ đủ tiếng, HLS dùng ít RAM hơn khi ghép và Gallery giữ danh sách khi trang báo tải lại trong cùng tài liệu. [Báo cáo kiểm thử](../../plans/reports/261231-2346-stream-gallery-fixes.md) phân biệt phép đo trên bản sửa với các lượt kiểm tra trực tiếp gói Store 0.5.1.

## Giai đoạn 1 · Khởi tạo dự án

- [x] Khởi tạo TypeScript với WXT/Vite và khai báo các điểm vào cho worker, content script ở `ISOLATED` và `MAIN`, Offscreen Document, Popup và Side Panel.
- [x] Chỉ chấp nhận `BUILD_TARGET=store` hoặc `BUILD_TARGET=full`, dùng cùng giá trị để tạo manifest và định nghĩa hằng lúc biên dịch cho Vite.
- [x] Tách thư mục đầu ra theo từng bản và kiểm tra cả hai gói có thể nạp vào Chrome ở chế độ nhà phát triển.
- [x] Cấu hình Vitest với dữ liệu mẫu cục bộ và viết kiểm thử cho hai giá trị hợp lệ cùng trường hợp cấu hình sai.

## Giai đoạn 2 · Phát hiện, xem và tải trực tiếp

- [x] Kết hợp quét DOM, `chrome.webRequest` và hook `fetch`, XHR, MSE để phát hiện cả media được nạp sau khi trang mở.
- [x] Xây dựng Resolver và Adapter Registry với Generic, gộp mục trùng theo tab và tài liệu, giữ các biến thể và xóa danh sách cũ khi điều hướng.
- [ ] Dùng chung danh sách Video, Ảnh, Âm thanh và Tệp giữa Popup và Side Panel, hiển thị độ phân giải gốc và phân biệt dung lượng thực, ước tính hoặc chưa rõ.
- [x] Tích hợp `chrome.downloads`, giới hạn quy tắc header `declarativeNetRequest` theo đích tải và xác nhận quy tắc được gỡ sau khi hoàn tất, lỗi hoặc hủy.
- [ ] Kiểm tra hai tab mở cùng lúc vẫn có danh sách độc lập và tiến độ tải còn đúng khi đóng rồi mở lại Popup.

[Kiểm thử Resolver và điều hướng](../../tests/phase2-core.test.ts) bao phủ việc gộp mục trùng, tách dữ liệu theo tab và loại kết quả đến muộn. [Worker](../../entrypoints/background.ts) yêu cầu quét lại khi URL thay đổi, giữ danh sách khi nhận thêm trạng thái tải trên cùng trang và xóa danh sách khi nạp tài liệu mới. Bản Store hiển thị Gallery trong cả 24 lượt trên 12 trang công khai.

[Popup và Side Panel](../../src/ui/inspector.ts) mở Pick hoặc Studio. Danh sách và tiến độ nằm trong [Gallery và Downloads](../../entrypoints/studio/main.ts). Chưa xác nhận việc khôi phục tiến độ trong Popup theo thiết kế ban đầu.

## Giai đoạn 3 · Ảnh gốc, chuyển đổi và ZIP

- [ ] Viết bộ quy tắc Max-Res cho X, Pinterest, Reddit, Instagram, Facebook và Shopee, kèm mẫu URL trả lỗi hoặc ảnh nhỏ hơn để kiểm tra việc giữ lại nguồn cũ.
- [x] Chuyển WebP/AVIF sang PNG/JPG trong Offscreen Document bằng `OffscreenCanvas` và kiểm tra tỷ lệ ảnh với từng bộ kích thước tùy chỉnh.
- [ ] Áp dụng mẫu `{platform}/{author}/{date}_{title}`, xử lý trường trống, ký tự cấm, phần mở rộng và tên trùng.
- [x] Gom các mục đã chọn hoặc toàn bộ carousel thành ZIP bằng một lần bấm và đối chiếu số lượng, thứ tự cùng tên tệp sau giải nén.

Đã đối chiếu ZIP cho các mục chọn trong Gallery. [Kiểm thử đơn vị](../../tests/phase3-core.test.ts) bao phủ sáu quy tắc ảnh, chọn nguồn dự phòng, mẫu tên và tên trùng. [Pick](../../entrypoints/picker.content.ts) chưa gọi `selectImageFallback`. Mẫu thư mục thông minh hiện tách ngày thành một thư mục riêng.

## Giai đoạn 4 · HLS, DASH và ghép MP4

- [x] Phân tích HLS `.m3u8` và DASH `.mpd` để liệt kê độ phân giải, track âm thanh và thứ tự phân đoạn cho từng lựa chọn.
- [x] Tải phân đoạn theo lựa chọn, giải mã HLS AES-128 bằng WebCrypto và báo lỗi khi không đọc được khóa.
- [x] Kiểm tra trình tải dừng và báo rõ lý do khi gặp luồng được bảo vệ bản quyền hoặc không hỗ trợ giải mã, không triển khai mã vượt cơ chế bảo vệ.
- [ ] Tích hợp `mux.js`, `mp4box.js` và `ffmpeg.wasm` trong Offscreen Document để ghép MP4 hoặc tách riêng âm thanh mà không mã hóa lại.
- [x] Đối chiếu codec, thời lượng và đồng bộ hình tiếng với dữ liệu mẫu HLS rõ, HLS AES-128 và DASH có track âm thanh riêng.

[Offscreen](../../entrypoints/offscreen/main.ts) tự chọn biến thể chất lượng cao nhất theo mặc định. [Bộ chuyển MPEG-TS](../../src/core/remuxer.ts) dùng `mux.js`, còn [bộ ghép và tách MP4](../../src/core/fmp4-muxer.ts) dùng TypeScript. Hai mẫu HLS 8 giây cho kết quả giống hệt nhau. Các mẫu DASH 8 và 360 giây giữ đủ H.264 và AAC, cùng bắt đầu ở giây 0 và đúng thời lượng. Dữ liệu âm thanh sau giải mã khớp nguồn.

## Giai đoạn 5 · Adapter theo nền tảng

- [x] Đăng ký TikTok, Instagram, Facebook, X và Pinterest cho cả hai bản, giữ Generic cho các nguồn còn lại.
- [x] Giới hạn việc nhập adapter, khai báo quyền và đóng gói chuỗi cùng tài nguyên YouTube trong nhánh `BUILD_TARGET=full`.
- [ ] Dùng dữ liệu mẫu từng nền tảng để kiểm tra URL gốc, biến thể, tác giả, thứ tự carousel và kết quả khi thiếu thông tin.

Đã thử cả 40 nền tảng trong [danh mục](../../site/app.js). Tải và kiểm tra được ít nhất một tệp trên 27 nền tảng, trong đó có 10/16 nền tảng mới. Đã xác nhận ảnh trên 25 nền tảng và MP4 trên Kwai, Tenor. Chưa xác nhận đầy đủ các biến thể, tác giả và thứ tự carousel trên từng nền tảng. [Bộ kiểm thử nền tảng thử nghiệm](../../tests/roadmap.test.ts) chủ yếu kiểm tra định tuyến, mã bài đăng và phạm vi tên miền.

## Giai đoạn 6 · Xác minh và phát hành

- [x] Bật GitHub Branch Protection cho `main` và yêu cầu cả `PR Gate` lẫn `CI` đều đạt trước khi hợp nhất PR.
- [x] Chạy kiểm tra kiểu, Vitest và build cả hai bản trên CI, sau đó thử tải trực tiếp, chuyển ảnh, tải ZIP, ghép video và tách âm thanh trên Chrome và Microsoft Edge.
- [ ] Xác nhận thời gian từ lúc mở trình kiểm tra media (Inspector) đến khi danh sách sẵn sàng tương tác dưới 500 ms.
- [ ] Đo mức sử dụng bộ nhớ khi tải và ghép luồng lớn, xác nhận bộ nhớ ở trong giới hạn đã đặt và không tăng theo toàn bộ độ dài luồng.
- [x] Hoàn tất khai báo với Chrome Web Store về việc xử lý và lưu dữ liệu người dùng trên thiết bị theo [chính sách quyền riêng tư đã công bố](https://saveall.taict.dev/privacy/).
- [ ] Rà soát từng quyền của bản `store`, chỉ giữ quyền tối thiểu cho từng tính năng và xác nhận Generic chỉ xin quyền theo từng tên miền khi người dùng yêu cầu.
- [x] Chặn phát hành nếu gói `store` sau giải nén còn mã, quyền, tên miền hoặc chuỗi YouTube trong manifest, JavaScript, bản dịch hay tài nguyên.
- [x] Đóng gói riêng ZIP cho Chrome Web Store với `manifest.json` tại thư mục gốc.
- [ ] Thiết lập kho GitHub công khai riêng để phát hành ZIP của bản `full` qua GitHub Releases.
- [ ] Tạo workflow GitHub Actions chạy khi gắn thẻ phiên bản, kiểm tra adapter YouTube trong bản `full` và chỉ đính kèm ZIP của bản này vào bản phát hành trên kho công khai khi mọi kiểm tra đạt.

**Các tiêu chí còn mở**

- **Hiệu năng.** Khi có 200 mục, một lần mở Gallery trên Edge mất 570 ms ở bản đã phát hành. Trên bản sửa, trung vị mức tăng bộ nhớ riêng khi ghép HLS 6 phút là 121,2 MiB trên Chrome và 143,7 MiB trên Edge. Chưa có ngân sách RAM để đánh giá tiêu chí này trên mọi luồng.
- **Quyền và cửa hàng.** Đã lưu [khai báo dữ liệu](../ref/store-submission.md) trong hồ sơ Chrome và kiểm tra lại cả 50 đoạn của [chính sách song ngữ](../ref/privacy-policy.md) trên trang công khai. Bản Store đã giảm từ tám xuống bảy quyền API. [Cấu hình Store](../../src/config/build-target.ts) vẫn cấp sẵn quyền theo danh sách miền HTTPS. Generic chưa có cơ chế xin quyền từng miền khi người dùng yêu cầu. Theo dõi trạng thái nộp riêng trong [biên bản kiểm thử](../../plans/reports/261231-2346-stream-gallery-fixes.md).
- **Phát hành.** [Workflow theo thẻ](../../.github/workflows/release.yml) kiểm tra và đóng gói hai bản. ZIP Store được lưu để nộp thủ công. Bản Full và companion phát hành trên chính kho công khai này. Chưa có bước riêng xác minh adapter trong gói Full đã build.
