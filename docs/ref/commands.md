# Lệnh thường dùng

## Kiểm tra PR

Chạy từ thư mục gốc của dự án.

- `python3 -m unittest discover -s .github/scripts` — chạy bộ kiểm thử của PR gate.
- `python3 .github/scripts/pr_gate.py --dry-run <PR>` — kiểm tra thử PR theo các quy tắc của dự án, thay `<PR>` bằng số PR.
  - Với kho riêng tư, cần đặt biến môi trường `GITHUB_TOKEN` để đọc thông tin PR theo [hướng dẫn đóng góp](../../CONTRIBUTING.md).

## Tiện ích trình duyệt

Các lệnh dev, build và test cho tiện ích sẽ được bổ sung sau khi dựng khung dự án (scaffold) ở Phase 1.
