# Guardrails — Ranh giới bất biến

Quy tắc bất biến cho cả người và agent. Nếu quy tắc ở đây xung đột với thói quen hoặc đề xuất khác, tệp này thắng.

## Bắt buộc giữ nguyên (Must match)

| Phạm vi | Điều phải giữ nguyên | Cách kiểm chứng |
| --- | --- | --- |
| Hành vi và UX | `<thao tác và kết quả người dùng nhận được>` | `<kịch bản kiểm tra>` |
| Contract và dữ liệu | `<đầu vào, đầu ra và định dạng dữ liệu>` | `<ca kiểm thử tương thích>` |

## Được phép khác biệt (May differ)

- Hiệu năng — `<phần được tối ưu và ngưỡng cần đạt>`.
- Cấu trúc nội bộ — `<mô-đun được phép tổ chức lại>`.
- Công cụ dev — `<công cụ có thể thay thế>`.

## Tuyệt đối cấm (Never)

- Không dùng dữ liệu production thật trong test hay log.
- Không tạo nút, menu hay màn hình không hoạt động cho tính năng ngoài phạm vi.
- Không tự ý bỏ qua cổng PR (ngoại lệ duy nhất do maintainer gắn nhãn `gate: skip`).
- `<điều cấm riêng của dự án>`.
