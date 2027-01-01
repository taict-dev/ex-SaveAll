# Kiểm thử bản sửa DASH, HLS và Gallery ngày 31/12/2026

**Cả ba lỗi đã qua kiểm tra trên Chrome 161 và Edge 159 trên Windows.** Các phép đo ban đầu dùng bản build cục bộ từ `6e7f2c5` cùng các thay đổi chưa phát hành. [Bản đã phát hành](261231-2021-qa-saveall-v050.md) vẫn có lỗi. Lần kiểm tra mới nhất nằm ở [phần gói nộp Chrome](#gói-nộp-chrome-ngày-01012027).

## Hình và tiếng

- **DASH.** Mẫu 8 giây ban đầu chỉ có hình và báo 31,25 giây. [Bộ ghép](../../src/core/fmp4-muxer.ts) tạo một phần khởi tạo MP4, gán mã riêng cho hình và tiếng, giữ chỉ mục thời gian `sidx` và đánh số lại các đoạn. Bỏ chỉ mục làm mẫu thử dư 1.024 mẫu âm thanh. Sau sửa, cả hai trình duyệt cho H.264 và AAC cùng bắt đầu ở giây 0, cùng dài 8 hoặc 360 giây. FFmpeg giải mã phần tiếng thành PCM giống từng byte với nguồn DASH tương ứng.
- **HLS.** Mẫu rõ và AES-128 dài 8 giây cho cùng tệp trên hai trình duyệt. Mỗi tệp có hình và tiếng từ giây 0 đến giây 8. Trên Chrome đã thử thêm HLS có hai playlist fMP4, DASH chỉ lấy tiếng và DASH dùng hai tệp MP4 hoàn chỉnh.
- **Tính toàn vẹn.** Đã dùng FFprobe đọc 31 tệp trước và sau sửa. Đối chiếu SHA-256 và giải mã toàn bộ 11 nội dung khác nhau bằng FFmpeg. Hai trình duyệt đều báo lỗi khi thiếu khóa, thiếu phân đoạn, sai định dạng hoặc gặp HLS SAMPLE-AES và DASH được bảo vệ. Thử chạy đồng thời hai lượt tải và hủy một lượt khác qua trình duyệt. Không còn tệp tạm hoặc URL Blob sau khi kết thúc. Lượt hủy đầu tiên lọc nhầm theo mã tiện ích nên tải xong. Thử lại trong hồ sơ riêng cho kết quả `USER_CANCELED` trên cả hai trình duyệt.

## Bộ nhớ khi ghép HLS

Đo bản Full trước và sau sửa bằng Playwright, hồ sơ mới, cùng video 720p H.264 24 khung/giây khoảng 12 Mbit/s và AAC 48 kHz. Máy chủ cục bộ gửi 556.309.615 byte cho mẫu 6 phút, mỗi đoạn TS dài 2 giây. Sau khi khởi động Offscreen bằng một lượt chuyển ảnh, đo từ yêu cầu tải đến lúc trình duyệt báo hoàn tất. Lấy mẫu tổng `PrivateMemorySize64` của các tiến trình trình duyệt theo danh sách PID cập nhật qua CDP, tiếp tục khoảng 210 ms sau khi lưu. Bỏ 5 mẫu không đọc đủ PID trong 20 lượt đo HLS. Mức tăng bằng đỉnh quan sát trừ mức ngay trước yêu cầu.

| Trình duyệt | Video | Trước (MiB) | Sau (MiB) | Thời gian trước và sau (giây) |
| --- | --- | ---: | ---: | --- |
| Chrome | 24 giây | 261,9 | 92,4 | 1,57 và 1,73 |
| Chrome | 96 giây | 1.310,9 | 119,1 | 4,65 và 5,35 |
| Chrome | 360 giây | 3.682,7 | 121,2 | 19,44 và 24,45 |
| Edge | 24 giây | 233,0 | 97,7 | 1,57 và 1,82 |
| Edge | 96 giây | 1.274,1 | 120,5 | 4,78 và 6,09 |
| Edge | 360 giây | 4.812,3 | 143,7 | 20,28 và 25,23 |

Mẫu 24 và 96 giây đo một lượt mỗi bên. Mẫu 360 giây lấy trung vị ba lượt mỗi bên. Khoảng dưới đây là ước lượng bootstrap 95% cho chênh lệch trung vị, liệt kê đủ 729 tổ hợp lấy mẫu lại độc lập. Ba lượt là mẫu nhỏ, tất cả lượt trước sửa chạy trước các lượt sau sửa. Không dùng số đo này làm bảo đảm về hiệu năng trên Internet.

- **Bộ nhớ giảm.** Trên Chrome, mức tăng nằm trong khoảng 3.680,9–3.692,3 MiB trước sửa và 112,9–125,7 MiB sau sửa. Mức giảm trung vị là 3.561,5 MiB (3.555,2–3.579,4). Trên Edge, các khoảng lần lượt là 4.789,2–4.834,3 và 128,6–146,2 MiB. Mức giảm trung vị là 4.668,6 MiB (4.643,0–4.705,7).
- **Thời gian tăng.** Trên Chrome, ba lượt mất 18,38–19,70 giây trước sửa và 24,11–24,72 giây sau sửa. Mức tăng trung vị là 5,02 giây (4,41–6,34). Trên Edge, các khoảng lần lượt là 19,80–20,61 và 25,16–26,05 giây. Mức tăng trung vị là 4,95 giây (4,56–6,26).

[Trình tải](../../src/core/stream-downloader.ts) lấy tối đa 4 đoạn mỗi nhóm theo mặc định cho từng track. [Trình ghi](../../entrypoints/offscreen/stream-file.ts) đợi ghi xong mỗi phần vào vùng lưu trữ riêng của trình duyệt. Đổi lại, máy cần dung lượng tạm cho tệp đầu ra. RAM vẫn phụ thuộc kích thước từng đoạn và số lượt tải đồng thời. Chưa có giới hạn RAM được duyệt cho [MVP](../../docs/plan/v1-mvp.md).

## Gallery và đóng gói

[Worker](../../entrypoints/background.ts) giữ danh sách khi nhận thêm trạng thái tải trên cùng URL. Trước khi xử lý trường hợp này, 11/12 trang thử lại vẫn trống trên mỗi trình duyệt dù kiểm tra đổi URL cục bộ đã đạt. Trên 1688 và Imgur, lần báo tải thứ hai có cùng mã tài liệu và không có phản hồi điều hướng mới.

Sau sửa, bản Store hiện ít nhất một thẻ trước khi yêu cầu quét thủ công và nhận quét lại trong 24/24 lượt trên 1688, Kwai, Imgur, Giphy, Xiaohongshu, Lemon8, Bluesky, Flickr, Facebook, Threads, Pinterest và Lazada. Đây là kiểm tra danh sách với hồ sơ không đăng nhập. Trên bản Full, 20/20 lượt cục bộ đạt, gồm `pushState`, `replaceState`, đổi phần sau dấu #, nạp lại, đổi trang và quay lại.

Kiểm tra kiểu, 327 kiểm thử Vitest, 22 kiểm thử Python, build và đóng gói cả hai bản đều đạt. Vite cảnh báo có gói mã lớn hơn 500 kB. Mỗi ZIP chứa 34 tệp khớp bản build, giữ nguyên quyền. Mã Offscreen giống nhau ở cả hai bản. Gói Store sau giải nén qua bộ kiểm tra.

## Kiểm tra lại gói 0.5.1 ngày 01/01/2027

**Hai ZIP cục bộ khớp với bản build tại `83f0f54`. Chưa nộp lên cửa hàng.** So với hai ZIP 0.5.0 đã sửa tại máy, chỉ `manifest.json` thay đổi số phiên bản và mô tả của bản Store. Số đo RAM ở trên vẫn thuộc lần đo bản Full đã sửa.

- **Kiểm tra mã nguồn.** `npm run typecheck`, `npm test -- --maxWorkers=1` (327 kiểm thử), `python -m unittest discover -s .github/scripts` (22 kiểm thử) và `npm run verify:store` đều trả mã 0. Hai bộ kiểm thử không bỏ qua trường hợp nào. Windows dùng Python 3.12.10 bản độc lập. Cả hai gói có cùng tệp JavaScript của MediaBunny lớn hơn 500 kB.
- **Gói Store trên Chrome và Edge.** Đã đối chiếu tiếng của DASH 8 giây với nguồn sau giải mã. HLS 24 giây có đủ hình và tiếng. Gallery có mục trước khi quét lại trong cả 8 lượt trên Imgur, Giphy, Bluesky và Flickr. Mỗi ZIP ảnh chứa đúng 5 ảnh đã chọn, khớp từng byte với tệp tải riêng và bản gốc.
- **Quyền truy cập.** Mẫu URL của cả 39 nền tảng Store đều khớp danh sách chạy content script. Gói có 8 quyền API, 63 mẫu miền chạy script và 37 mẫu chỉ dùng cho mạng. Khi mở 25 trang trên Chrome, 20 trang có phần tử Pick và trình duyệt nhận phản hồi từ 15 trong 37 mẫu miền mạng. Chưa đủ dữ liệu để kết luận mọi quyền đều cần thiết.
- **Thử lại trên Edge.** Pick và lệnh quét lại phản hồi trên trang chủ Amazon, VK sau khi chuyển sang `vk.ru`, Kuaishou và Weibo. VK có 0 mục trước khi quét lại. X vẫn lỗi điều hướng. Các lượt kiểm tra quyền này không xác nhận tải tệp thành công.
- **Hồ sơ.** Đã kiểm tra [bốn ảnh chụp](../../docs/ref/store-submission.md) 1280×800 và đối chiếu trang chính sách tại máy với đủ 46 đoạn nội dung ở hai chiều rộng 360 và 1280 px trên cả hai trình duyệt. Trước khi đăng chính sách, URL công khai trả HTTP 200 với nội dung trang chủ.

## Chính sách trên Cloudflare Pages ngày 01/01/2027

**[Trang chính sách](https://saveall.taict.dev/privacy/) hiển thị đủ nội dung và không tải Web Analytics trên Chrome và Edge.** Bản đang chạy là `b15ecb12`. Bản trước `0ccb514f` có thể dùng để khôi phục nhưng sẽ chèn lại mã đo lường.

- S0 PASS · Wrangler chỉ cập nhật [quy tắc header](../../site/_headers). Cả năm tệp còn lại đã có trên Pages.
- S1 PASS · Dự án Pages `saveall` dùng nhánh chính thức `main`. GitHub vẫn phát hành bản Full 0.5.0. Hai gói 0.5.1 ở máy.
- S2 PASS · Kiểm tra cú pháp JavaScript, định dạng tệp và `git diff --check` đều trả mã 0.
- S3 N/A · Kết quả tìm thay đổi cấu trúc dữ liệu là `empty`. Trang tĩnh chỉ đổi header HTTP, không có dữ liệu cần chuyển.
- S4 PASS · [Nhật ký thay đổi](../../CHANGELOG.md) ghi việc công bố chính sách ở mục chưa phát hành của tiện ích. Kiểm tra định dạng trả mã 0.
- S5 PASS · [Kế hoạch MVP](../../docs/plan/v1-mvp.md) giữ mở phần khai báo dữ liệu. [Hồ sơ nộp duyệt](../../docs/ref/store-submission.md) ghi đúng URL công khai.
- S6 PASS · Trang tĩnh không cần biên dịch. Wrangler nhận hai quy tắc hợp lệ. Bốn lượt kiểm tra cục bộ đạt. Mã tiện ích và cấu hình build không đổi từ lần kiểm tra gói tại `83f0f54`.
- S7 FIXED · Trên bản trước, `verify-site.cjs` trả mã 1 do có một script. Trên bản mới, cùng phép thử trả mã 0 với 4/4 lượt trên Chromium và Edge, không bỏ qua lượt nào. Kiểm tra lại bằng Chrome và Edge sau ba phút cũng đạt 4/4 lượt. Tiêu đề, 46 đoạn [nội dung gốc](../../docs/ref/privacy-policy.md), phần OPFS và liên kết hai ngôn ngữ đều đúng ở 360 và 1280 px.
- S8 N/A · Cập nhật trang chính sách không đổi phiên bản tiện ích và không gửi gói lên cửa hàng.

Điểm dễ bỏ sót nhất là Cloudflare chỉ chèn script vào một số phản hồi. Khi tải bằng Node, nội dung đã khớp từng byte ngay cả trước khi sửa. Trên Chrome và Edge, đã kiểm tra HTML và yêu cầu mạng cho `/privacy/`, `/privacy`, `/privacy/index.html` và `/privacy/?lang=vi`. Không có yêu cầu ra miền khác hoặc tới `/cdn-cgi/rum` từ các trang này. Trang chủ vẫn tải `beacon.min.js`. Phép thử chỉ bao phủ điểm truy cập mạng của máy kiểm tra. Nếu lỗi tái diễn ở nơi khác, đối chiếu header và nội dung theo [hướng dẫn kiểm tra Pages](../../docs/ref/commands.md#trang-chính-sách-trên-cloudflare-pages).

Chrome và Edge tải lại trang mới với đủ 46 đoạn và không có script. Yêu cầu kiểm tra lại bằng ETag của bản mới trả HTTP 304 và giữ `no-transform`. Chưa tái hiện được trường hợp trình duyệt đã lưu trang có script trước khi cập nhật. Địa chỉ Pages của bản trước không trả ETag.

## Gói nộp Chrome ngày 01/01/2027

**Chrome Web Store đã nhận bản nháp SaveAll 0.5.1, mã `deginnadakddplmgjikifdjadiidhmla`.** Khi kiểm tra lúc 14:48 (UTC+7), trang quản trị yêu cầu thêm và xác minh email liên hệ của nhà phát hành trước khi gửi. Đợt này chỉ nộp Chrome.

| Gói | Số byte | SHA-256 |
| --- | ---: | --- |
| `downloadall-store-v0.5.1.zip` | 8.106.614 | `a5f042f3c5ef13730c619483f496698f3804639e5f404fd93bde4d5b26663512` |
| `downloadall-full-v0.5.1.zip` | 8.108.536 | `86a9a012b2f8691dbcaa368bd94eaf27b4ff35a5f44a8f6d3441680c7d40dbc5` |

- S0 PASS · Phân biệt mã và kiểm thử, trang chính sách, ảnh cửa hàng, tài liệu và báo cáo. Thư mục thử đã được dọn. Bản bàn giao nội bộ nằm ngoài phạm vi push.
- S1 PASS · `gh release list` cho thấy Full v0.5.0 là bản công khai mới nhất. Phiên bản trong manifest và trên trang Gói của Chrome đều là 0.5.1.
- S2 PASS · Kiểm tra cú pháp JavaScript, định dạng và `git diff --check` đạt. Không thấy tệp thừa trong ZIP. Thư mục giải nén dùng lại còn 14 tệp cũ nên đã thử lại trong thư mục sạch với đúng 34 tệp tạo ra cùng SHA-256.
- S3 N/A · Kết quả tìm thay đổi cấu trúc dữ liệu từ v0.5.0 là `empty`. Không đổi cấu trúc lưu trữ. Việc tra cứu lại theo mã áp dụng cho lượt tải đang chạy.
- S4 PASS · [Nhật ký thay đổi](../../CHANGELOG.md) giữ bản sửa ở mục chưa phát hành. Trang chính sách đã lên bản `31fee9dc`, có thể khôi phục bằng bản `b15ecb12`.
- S5 PASS · [Kế hoạch MVP](../../docs/plan/v1-mvp.md) ghi 20/31 tiêu chí. [Kiến trúc](../../docs/arch/overview.md) và [hồ sơ](../../docs/ref/store-submission.md) đã đối chiếu với bảy quyền API, 64 mẫu HTTPS chạy script và 38 mẫu bổ sung chỉ dùng mạng.
- S6 PASS · Kiểm tra kiểu, 343 kiểm thử Vitest, 22 kiểm thử Python, build và đóng gói cả hai bản đều đạt. Không bỏ qua ca nào. Vite cảnh báo có gói mã lớn hơn 500 kB. Mỗi ZIP khớp 34 tệp của bản build. Đã đối chiếu lại mã ZIP Store ngay trước khi tải lên.
- S7 PASS · Sáu bài thử trên bộ 34 tệp đều trả mã 0 trên Chrome 159 và Edge 159. Đã xác nhận tải lại cùng URL, đổi phần sau dấu #, hoãn xem trước ảnh, khôi phục tải và dọn quy tắc. DASH 8 giây và HLS 24 giây có H.264 và AAC. HLS tiếp tục khi một đoạn chỉ chứa bảng thông tin, từ chối playlist không có mẫu phát. Không còn tiến trình thử hay máy chủ lắng nghe trên cổng 39351.
- S8 PASS · Giữ số 0.5.1 đã đóng gói. Không gắn thẻ hay tạo GitHub Release.

Điểm dễ bỏ sót là danh sách miền trong manifest và yêu cầu do Gallery tự gửi. Trên Shopee, cả hai trình duyệt thấy ba nguồn theo dõi trên trang gốc nhưng Gallery không liệt kê hoặc gọi lại các nguồn đó. Trên Flickr, mỗi trình duyệt nhận 27 ảnh trước khi quét lại. Hai tệp tải thử khớp từng byte với nguồn tương ứng. Chưa xác nhận tải video Shopee. Hai máy chủ Akamai đã qua thử cục bộ nhưng một yêu cầu Bilibili công khai bị từ chối với HTTP 403.

Sau hơn ba phút, bốn lượt kiểm tra [trang chính sách công khai](https://saveall.taict.dev/privacy/) ở 360 và 1280 px trên Chrome và Edge đều khớp 50 đoạn song ngữ, đúng bảy quyền, giới hạn lịch sử, OPFS, Limited Use và liên kết ngôn ngữ. Không phát sinh yêu cầu đo lường trên trang chính sách. Sau khi lưu, hồ sơ Chrome giữ đủ mô tả, biểu tượng, bốn ảnh, hướng dẫn thử, 10 trường quyền riêng tư và 12 lựa chọn. Việc lưu bản nháp chưa xác nhận Google đã nhận xét duyệt.
