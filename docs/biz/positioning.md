# Định vị sản phẩm

> updated 2026-12-25 · 3e81c77

## Chúng ta là gì

**All-in-One Creator Media Grabber** là định vị của tiện ích giúp người sáng tạo tìm, chuyển định dạng và tải media ngay trong tab đang mở.
Tên chính thức của tiện ích là **DownloadAll**.
Toàn bộ tính năng cốt lõi miễn phí 100% vĩnh viễn.

## Khách hàng mục tiêu

- **Nhà sáng tạo nội dung** cần lấy ảnh có độ phân giải cao nhất và chuyển sang định dạng dùng được ngay.
- **Biên tập viên video** cần lưu luồng HLS/DASH không có DRM thành tệp để dựng video.
- **Người quản lý mạng xã hội** cần tải trọn bộ ảnh trong bài đăng dạng carousel, giữ đúng thứ tự và tên tệp dễ phân biệt.

## USP và cách kiểm chứng

| Tính năng cốt lõi | Điều kiện đạt trên nguồn được hỗ trợ |
| --- | --- |
| Một bảng kiểm tra media cho từng tab | Mở hai tab có nội dung khác nhau, bảng chỉ liệt kê ảnh, video và âm thanh của tab đang chọn. |
| Ảnh Max-Res và chuyển định dạng tại chỗ | Với ảnh có nhiều kích thước đã biết, tiện ích tự viết lại URL để lấy bản lớn nhất và chuyển WebP hoặc AVIF sang PNG hoặc JPG ngay trong trình duyệt, giữ nguyên kích thước điểm ảnh. |
| Đóng gói lại luồng HLS/DASH | Với luồng mẫu không có DRM, trình duyệt ghép các đoạn thành tệp phát được, giữ đồng bộ hình và tiếng mà không mã hóa lại, không quảng cáo và không cần công cụ web bên ngoài. |
| Tải hàng loạt thành ZIP bằng một lần bấm | Khi tải nhiều mục hoặc cả carousel, tiện ích tự đặt tên từng tệp theo mẫu `{index}_{name}`, đánh số theo thứ tự nguồn và đệm số 0 ở đầu để giữ đúng thứ tự khi sắp xếp theo tên sau khi giải nén. |

## Mô hình doanh thu

Mọi tính năng cốt lõi trên cả hai bản đều miễn phí 100%, không yêu cầu trả tiền để mở khóa.
Chỉ triển khai đóng góp tự nguyện, tài trợ hoặc dịch vụ bổ sung tách riêng khi có quyết định cụ thể sau này.

## Quyết định nền

- **`store`** phát hành trên Chrome Web Store và Microsoft Edge Add-ons, loại toàn bộ mã, chuỗi và quyền truy cập máy chủ liên quan đến YouTube ngay khi biên dịch.
- **Tuân thủ yêu cầu cửa hàng** — Bản `store` chỉ xử lý media trên thiết bị, không thu thập dữ liệu đo lường (telemetry), tôn trọng bản quyền và không vượt DRM.
- **`full`** hỗ trợ thêm YouTube và vẫn cấm vượt DRM.
- **Phân phối công khai** — Vì kho phát triển là kho riêng tư, tệp ZIP của bản `full` sẽ được phát hành qua GitHub Releases trong một kho công khai riêng dành cho các bản phát hành.

[Hồ sơ quyết định phân phối](../research/product-distribution-strategy.md) ghi lại căn cứ chọn hai bản và phạm vi phiên bản đầu.
