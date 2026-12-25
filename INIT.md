# Khởi tạo dự án

1. Thay `<tên-dự-án>` trong `docs/index.md` và điền 3 lệnh thực tế (`Cài`, `Dev`, `Test`) vào `CLAUDE.md` (`AGENTS.md` trỏ symlink sang `CLAUDE.md` nên tự đồng bộ).
2. Nếu dự án có chiều sản phẩm/kinh doanh, điền `docs/biz/positioning.md`; nếu không, xóa `docs/biz/` và bỏ mục `biz/` khỏi `CLAUDE.md` và `docs/index.md`.
3. Xóa các dòng mẫu trong mục `[Unreleased]` và toàn bộ mục `[0.1.0]` trong `CHANGELOG.md` để không lấy nhầm phiên bản của template. Khi chưa có bản phát hành (hoặc dự án không có hệ thống phiên bản), dùng short commit hash sau commit đầu tiên để ghi stamp (`docs.A4`).
4. Điền `GUARDRAILS.md` để nêu rõ những gì phải giữ nguyên, được phép thay đổi và tuyệt đối cấm. Thay các tệp mẫu (`docs/feat/example-feature.md`, `docs/ref/fact-example.md`) bằng tài liệu thật, điền lệnh đã chạy thử vào `docs/ref/commands.md` và kiến trúc thực tế vào `docs/arch/overview.md`, rồi cập nhật `docs/index.md`.
5. Bật Branch Protection cho `main`, yêu cầu cả `PR Gate` và CI test của dự án đều xanh trước khi merge. Nếu cần, chỉnh `MAX_OPEN_PRS` (giới hạn PR mở) và `REQUIRE_ACCEPTED_ISSUE` (yêu cầu issue đã được chấp nhận cho `feat`) trong `.github/workflows/pr-gate.yml`. Khi cần, tạo nhãn `status: accepted` cho issue `feat` đã được duyệt và `gate: skip` để bỏ qua cổng PR (chỉ maintainer được gắn nhãn này). Chạy `python3 -m unittest discover -s .github/scripts` để kiểm tra cổng PR.
6. Xóa chính tệp `INIT.md` này sau khi khởi tạo xong.
