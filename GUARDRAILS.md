# Guardrails — Ranh giới bất biến

ex-downloadAll có hai bản phát hành dùng chung giao diện kiểm tra media trong tab nhưng tách mã ngay khi biên dịch.

## Bắt buộc giữ nguyên (Must match)

| Phạm vi | Điều phải giữ nguyên | Cách kiểm chứng |
| --- | --- | --- |
| Tách bản khi biên dịch | `store` dành cho Chrome Web Store và Microsoft Edge Add-ons phải loại hoàn toàn mã, chuỗi ký tự và quyền truy cập máy chủ liên quan đến YouTube. | Kiểm tra cây phụ thuộc, mọi tệp trong gói `store` đã giải nén và các quyền host bắt buộc lẫn tùy chọn trong manifest. |
| Kênh phân phối | Chỉ bản `full` trên GitHub Releases được chứa mã hỗ trợ YouTube. | Đối chiếu từng gói với đích biên dịch và kênh phát hành. |
| Trải nghiệm kiểm tra media | Cả hai bản dùng một bảng chung cho ảnh, video và âm thanh trong tab hiện tại, với cùng cách chọn và tải trên các nguồn cùng hỗ trợ. | Mở cùng trang mẫu trên hai bản, đối chiếu danh sách media, thao tác chọn và tệp tải về. |

## Được phép khác biệt (May differ)

- Có thể thay framework hoặc công cụ đóng gói như WXT và Vite nếu vẫn tách được hai bản khi biên dịch.
- Mỗi adapter có thể dùng cách riêng để nhận diện media và lấy thông tin từ nguồn.
- Màu sắc, kiểu chữ và bố cục có thể thay đổi miễn là giữ nguyên luồng chọn và tải.
- Cả hai bản đều được phép hiển thị thông báo chung như “Luồng đã mã hóa” hoặc “Luồng không được hỗ trợ”.

## Tuyệt đối cấm (Never)

- Không đưa logic YouTube vào `store` rồi ẩn bằng cờ bật tắt lúc chạy.
- Không đặt liên kết đến kho GitHub của bản `full` trong trang giới thiệu trên cửa hàng hoặc giao diện bản `store`.
- Không đưa logic vượt DRM hoặc giải mã nội dung được DRM bảo vệ vào bất kỳ bản nào.
- Không dùng dữ liệu người dùng thật từ môi trường vận hành trong kiểm thử hoặc nhật ký.
- Không tạo nút, menu hay màn hình không hoạt động cho tính năng ngoài phạm vi.
- Không tự ý bỏ qua cổng PR (ngoại lệ duy nhất do maintainer gắn nhãn `gate: skip`).
