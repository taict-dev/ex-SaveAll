# Changelog

Tệp này dùng định dạng Keep a Changelog và đánh số phiên bản theo SemVer. Stamp tài liệu lấy phiên bản **đã phát hành** gần nhất từ tệp này (không dùng `[Unreleased]`); nếu dự án không có hệ thống phiên bản, dùng mã commit rút gọn (short commit hash) theo `docs.A4`.

## [Unreleased]

### Added

- Công bố [chính sách quyền riêng tư của bản Store](https://saveall.taict.dev/privacy/) bằng tiếng Việt và tiếng Anh.

### Changed

- Bản Store chỉ xin quyền trên các miền HTTPS đã liệt kê, bỏ `activeTab` và dùng `declarativeNetRequestWithHostAccess` để giới hạn quy tắc sửa header.
- Khi khởi động lại, tiện ích chỉ tra cứu các lượt tải đang theo dõi theo mã. Gallery chờ người dùng yêu cầu xem trước ảnh chưa rõ kích thước.

### Fixed

- Ngăn Cloudflare chèn mã Web Analytics vào trang chính sách, giữ nguyên thống kê trang chủ.
- Ghép đúng hình và tiếng khi tải DASH có hai track riêng.
- Giảm lượng RAM khi ghép HLS bằng cách ghi từng nhóm phân đoạn vào tệp tạm trên máy.
- Giữ danh sách Gallery khi trang báo đang tải lần nữa và quét lại khi URL trong cùng tài liệu thay đổi.
- Xóa dữ liệu cũ khi nạp lại cùng URL, giữ luồng khi chỉ đổi phần sau dấu # và loại ảnh theo dõi đã nhận diện khỏi Gallery.
- Tiếp tục ghép HLS khi một đoạn MPEG-TS chỉ có bảng thông tin mà chưa có mẫu âm thanh hoặc hình ảnh.

## [0.5.0] - 2026-12-27

### Added

- Gallery chọn nhiều tệp, lọc kích thước, định dạng, chất lượng, lịch sử tải và menu chuột phải.
- Thử nghiệm 16 website mới, nâng danh sách lên 40 nền tảng.
- Studio chuyển ảnh và video, xuất GIF và khung hình, thư mục theo tác giả và ngày. Thêm lựa chọn năm ngôn ngữ.

## [0.2.0] - 2026-12-27

### Fixed

- Bản Store bật Pick khi Xiaohongshu chuyển hướng sang rednote.com.

### Added

- Thử nghiệm 12 nền tảng theo các mốc 0.2–0.4, hàng đợi ZIP nhiều bài, lọc URL trùng, tên tệp theo tác giả và ngày đăng, tìm website theo bản Store hoặc Full.

## [0.1.0] - 2026-12-27

### Added

- Thêm biểu tượng SaveAll và ảnh chụp giao diện Store. Bản Full và bộ cài companion có trên GitHub Releases của ex-SaveAll.

- Pick trên Instagram chọn đúng ảnh hoặc video trong bài đăng, carousel, Reels và Stories, đồng thời ghép tiếng khi video dùng DASH tách luồng.

- Khởi tạo dự án TypeScript với WXT/Vite, dùng `BUILD_TARGET=store|full` để tạo hai gói riêng.
- Thêm Vitest để kiểm thử cấu hình build và `verify-store-bundle.mjs` để kiểm tra nội dung gói `store`.
- Thêm quy trình CI trên GitHub Actions để chạy kiểm thử và build cả hai bản.
- Added a per-tab media sniffer, a shared inspector for the popup and side panel, and a direct downloader.
- Added max-resolution image selection, filename templates, ZIP export and image conversion with `OffscreenCanvas`.
- Added HLS and DASH downloads, AES-128 decryption for non-DRM HLS streams and MPEG-TS to MP4 remuxing for HLS.
- Added five shared adapters for TikTok, Instagram, Facebook, X and Pinterest, with the YouTube adapter isolated to the `full` build.
- Added `package:store` and `package:full` scripts to create separate ZIP archives.
- Added a tag-triggered GitHub Actions release workflow that saves the `store` ZIP for manual submission and publishes the `full` ZIP to GitHub Releases.
- Renamed extension branding to **SaveAll** and added double-tap `Ctrl` shortcut to open the element picker.
- Added the [SaveAll Privacy Policy](docs/ref/privacy-policy.md) for the Chrome Web Store and Microsoft Edge Add-ons.
