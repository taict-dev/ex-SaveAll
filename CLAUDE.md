## Chạy nhanh
- Cài: `<chưa scaffold — dự kiến npm install>`
- Dev: `<chưa scaffold — dự kiến npm run dev>`
- Test: `python3 -m unittest discover -s .github/scripts` (PR gate; test extension bổ sung sau khi scaffold)

## Context cho agent
- Ranh giới bất biến: GUARDRAILS.md
- Mục lục đầy đủ: `docs/index.md`
- Xương sống nghiệp vụ: `docs/biz/`
- Kiến trúc: `docs/arch/overview.md`
- Tính năng: `docs/feat/`
- Tra cứu lệnh/dữ kiện: `docs/ref/`

## Quy ước
- Dự án có hai đích biên dịch `BUILD_TARGET=store` và `BUILD_TARGET=full`, trong đó bản `store` không được chứa logic YouTube, logic vượt DRM hoặc logic giải mã nội dung được DRM bảo vệ.
- Tuân theo `akirule` (`RULE-docs.md`: `docs.A1–A6`, `docs.B1–B2`).
- PR theo `CONTRIBUTING.md`, tuân thủ `GUARDRAILS.md` và tự kiểm tra bằng `python3 .github/scripts/pr_gate.py --dry-run <số-PR>` trước khi rời Draft.
