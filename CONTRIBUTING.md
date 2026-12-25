# Đóng góp & Quy trình Agent-First

Mọi PR đều phải qua cùng một cổng kiểm tra, dù người hay agent viết mã.

## Trước khi bắt đầu

- Đọc `GUARDRAILS.md` để nắm các ranh giới bất biến và `docs/arch/overview.md` để hiểu kiến trúc dự án.
- Với `feat`, mở issue, liên kết issue trong PR và chờ nhãn `status: accepted` trước khi chuyển PR sang Ready for Review.

## Yêu cầu trước khi PR rời Draft (Ready for Review)

Đặt tiêu đề theo mẫu `type(scope): message`, mô tả thay đổi từ góc nhìn người dùng, không dùng emoji.

| Mục trong PR | Nội dung cần điền |
| --- | --- |
| `## Summary` | Tóm tắt thay đổi và ghi `Closes #123` nếu có issue liên kết. |
| `## Problem` | Nếu không liên kết issue, viết ít nhất 80 ký tự nêu vấn đề, khi nào xảy ra và hành vi mong muốn. |
| `## Tests` | **Đã chạy** — ghi từng lệnh build/test/lint và kết quả `PASS` tương ứng. **Chưa chạy được** — ghi rõ phần chưa kiểm tra. |
| `## Review` | Ít nhất 2 vòng review độc lập sạch context. Mỗi vòng ghi 1 dòng nêu phiên hoặc công cụ đã dùng. Mỗi phát hiện ghi 1 dòng nêu cách đã sửa hoặc lý do từ chối. |
| `## Safety` | Đánh dấu đủ 3 ô sau khi kiểm tra dữ liệu và secret, đối chiếu `docs/arch/`, cập nhật `docs/` nếu đổi hành vi và xác nhận PR cũng như commit không có model-credit trailer. |

Mỗi vòng review dùng một phiên mới, chỉ nhận yêu cầu gốc, diff, danh sách tệp thay đổi và log kiểm chứng.

- **Vòng 1** — Đối chiếu yêu cầu, logic, trường hợp biên và kết quả test.
- **Vòng 2** — Rà soát kiến trúc, bảo mật và nguy cơ hồi quy. Ưu tiên dùng họ model khác với vòng 1.
- **Tự sửa tối đa 3 vòng** — Với lỗi HIGH/MEDIUM trong phạm vi PR, sửa rồi kiểm chứng và review lại. Chuyển cho người duyệt nếu gặp lỗi CRITICAL, cần đổi kiến trúc hoặc contract, hoặc vẫn còn lỗi sau 3 vòng.

Trước khi chuyển sang Ready for Review, tự kiểm tra tại máy bằng `python3 .github/scripts/pr_gate.py --dry-run <số-PR>` (Python 3.10+). Khi làm việc trên fork, có thể thay `<số-PR>` bằng URL đầy đủ của PR hoặc thêm `--repo owner/name`. Với repo riêng tư, cần đặt biến môi trường `GITHUB_TOKEN`.

## Cơ chế cổng PR tự động (PR Gate & Stale PRs)

Workflow `.github/workflows/pr-gate.yml` dùng sự kiện `pull_request_target` để chạy `python3 -I .github/scripts/pr_gate.py` trên nhánh mặc định (`default_branch`), không checkout mã của PR.

- **Ngoại lệ** — Cổng chỉ tự động bỏ qua PR do bot tạo hoặc PR được maintainer gắn nhãn `gate: skip`.
- **Qua cổng** — PR nhận nhãn `status: needs review`.
- **Trượt cổng** — PR nhận nhãn `status: needs info`, có bình luận liệt kê các mục còn thiếu và được chuyển về Draft. Nếu quá 14 ngày không cập nhật, `.github/workflows/stale-prs.yml` tự đóng PR. Có thể mở lại bất cứ lúc nào.

### Phạm vi kiểm tra tự động

- **Tiêu đề và số PR mở** — Kiểm tra định dạng tiêu đề và giới hạn `MAX_OPEN_PRS`, tính cả Draft và loại trừ PR do bot tạo.
- **Nội dung PR và commit** — Chặn model-credit trailer trong nội dung PR và thông điệp commit.
- **Secret** — Quét các dòng thêm vào để tìm mẫu secret có độ tin cậy cao. Nếu thiếu patch hoặc vượt ngưỡng API, cổng chặn PR.
- **Kế hoạch tạm** — Chặn tệp trong `openspec/`, `.specify/` và `.kiro/`.
- **Mẫu PR và issue** — Kiểm tra các mục bắt buộc trong mẫu PR. Với `feat`, cổng còn yêu cầu issue liên kết có nhãn `status: accepted`.

### Phần cần tự kiểm tra

- **Dữ liệu production thật** — Cổng không tự nhận diện dữ liệu này. Tác giả xác nhận ở mục `## Safety` và người review kiểm tra độc lập. Chỉ dùng dữ liệu tổng hợp hoặc dữ liệu demo/test.
- **Tag** — Không ghi model-credit trailer trong tag.
