## Chạy nhanh
- Cài: `<lệnh cài đặt>`
- Dev: `<lệnh chạy dev>`
- Test: `<lệnh chạy test>`

## Context cho agent
- Ranh giới bất biến: GUARDRAILS.md
- Mục lục đầy đủ: `docs/index.md`
- Xương sống nghiệp vụ: `docs/biz/`
- Kiến trúc: `docs/arch/overview.md`
- Tính năng: `docs/feat/`
- Tra cứu lệnh/dữ kiện: `docs/ref/`

## Quy ước
- Tuân theo `akirule` (`RULE-docs.md`: `docs.A1–A6`, `docs.B1–B2`).
- Stamp phiên bản đọc bản đã phát hành gần nhất từ `CHANGELOG.md`; nếu dự án không có hệ thống phiên bản thì dùng mã commit rút gọn (short commit hash) theo `docs.A4`.
- PR theo `CONTRIBUTING.md`, tuân thủ `GUARDRAILS.md` và tự kiểm tra bằng `python3 .github/scripts/pr_gate.py --dry-run <số-PR>` trước khi rời Draft.
