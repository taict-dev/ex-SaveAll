# Changelog

Tệp này dùng định dạng Keep a Changelog và đánh số phiên bản theo SemVer. Stamp tài liệu lấy phiên bản **đã phát hành** gần nhất từ tệp này (không dùng `[Unreleased]`); nếu dự án không có hệ thống phiên bản, dùng mã commit rút gọn (short commit hash) theo `docs.A4`.

## [Unreleased]

### Added

- Khởi tạo dự án TypeScript với WXT/Vite, dùng `BUILD_TARGET=store|full` để tạo hai gói riêng.
- Thêm Vitest để kiểm thử cấu hình build và `verify-store-bundle.mjs` để kiểm tra nội dung gói `store`.
- Thêm quy trình CI trên GitHub Actions để chạy kiểm thử và build cả hai bản.
