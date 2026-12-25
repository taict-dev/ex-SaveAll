# Chiến lược sản phẩm và phân phối ex-downloadAll
Status: amended 2026-12-25

**Giữ miễn phí 100% tính năng cốt lõi vĩnh viễn, dùng chung một bảng kiểm tra media và tách hai bản `store` và `full` ngay khi biên dịch.**

## 1. Thời điểm bắt đầu

2026-12-25

## 2. Mục đích ban đầu

Xác định người dùng chính, công việc cần giải quyết trong v1 và cách phân phối tiện ích khi phạm vi nguồn hỗ trợ khác nhau giữa các kênh.

## 3. Chiến lược

- Lấy quy trình từ lúc tìm media trong tab đến lúc có tệp dùng được làm tiêu chí chọn tính năng v1.
- Dùng cùng tiêu chí đầu ra cho hai bản trên các nguồn chung và kiểm tra riêng nội dung gói của từng kênh.
- Ưu tiên tăng trưởng tự nhiên trên Chrome Web Store và niềm tin của người dùng trước doanh thu.

## 4. Checklist

- [x] Xác định ba nhóm người dùng và công việc chính của từng nhóm.
- [x] Đặt tiêu chí kiểm chứng cho bảng media, ảnh Max-Res, đóng gói luồng và ZIP.
- [x] Chốt phạm vi tính năng cốt lõi miễn phí trên cả hai bản.
- [x] Phân định kênh phát hành, mã và quyền truy cập cho hai bản.

## 5. Kết quả

Định vị **All-in-One Creator Media Grabber** phục vụ nhà sáng tạo nội dung, biên tập viên video và người quản lý mạng xã hội.
Tên tiện ích chưa chốt.

| Bản | Kênh phân phối | Phạm vi |
| --- | --- | --- |
| `store` | Chrome Web Store và Microsoft Edge Add-ons | Loại toàn bộ mã, chuỗi và quyền truy cập máy chủ liên quan đến YouTube ngay khi biên dịch. |
| `full` | GitHub Releases trong kho phát hành công khai riêng | Có thể hỗ trợ thêm YouTube, dùng chung bảng media và các tính năng cốt lõi. |

Cả hai bản đều cấm vượt DRM hoặc giải mã nội dung được DRM bảo vệ.

### Kiểm chứng

Các mục đã đánh dấu ghi nhận quyết định sản phẩm.
Các bước dưới đây là tiêu chí nghiệm thu, chưa có kết quả chạy thử hoặc phê duyệt từ cửa hàng trong hồ sơ này.

1. Mở hai tab có media khác nhau và đối chiếu danh sách của từng tab trên cả hai bản.
2. Với ảnh WebP và AVIF có nhiều độ phân giải, kiểm tra URL sau khi tự động viết lại và kích thước ảnh PNG/JPG sau khi chuyển ngay trong trình duyệt.
3. Với mẫu HLS và DASH không có DRM, kiểm tra tệp sau khi đóng gói lại trong trình duyệt phát đồng bộ hình và tiếng, không có quảng cáo và không dùng công cụ web bên ngoài.
4. Tải một nhóm tệp và một carousel bằng một lần bấm cho mỗi lượt, giải nén ZIP rồi kiểm tra đủ tệp, đúng mẫu `{index}_{name}` và đúng thứ tự nguồn khi sắp xếp theo tên.
5. Kiểm tra gói `store` đã giải nén cùng manifest và xác nhận cả trang giới thiệu lẫn giao diện `store` đều không dẫn đến kho GitHub của `full`.

### Liên kết và ghi chú đối chiếu

- [Ranh giới phát hành](../../GUARDRAILS.md) quy định nội dung cấm trong gói và cách đối chiếu trải nghiệm giữa hai bản.
- [Tiêu chí sản phẩm](../biz/positioning.md#usp-và-cách-kiểm-chứng) mô tả đầu ra cần đạt cho từng tính năng cốt lõi.
- Tăng trưởng tự nhiên và niềm tin là mục tiêu cần đánh giá sau phát hành.

## 6. Quyết định

### Hành động

- [Định vị sản phẩm](../biz/positioning.md) ghi cam kết miễn phí, đối tượng sử dụng và tiêu chí kiểm chứng.
- [Tổng quan kiến trúc](../arch/overview.md) cần mô tả cách tách mã, tài nguyên và manifest theo đích biên dịch.
- [Kế hoạch MVP v1](../plan/v1-mvp.md) cần xác định các nguồn ưu tiên và kịch bản nghiệm thu cho hai bản.

### Phương án đã loại

| Phương án | Lý do |
| --- | --- |
| Bán gói Pro trong v1 | Thu phí tính năng cốt lõi trái với cam kết miễn phí và mục tiêu tạo niềm tin ngay từ lần dùng đầu. |
| Ẩn YouTube bằng cờ lúc chạy | Tắt giao diện vẫn để lại mã và chuỗi bị cấm trong gói `store`. |
| Hỗ trợ 20 adapter ngay trong v1 | Mỗi nguồn cần mẫu và công sức bảo trì riêng, làm phân tán nguồn lực dành cho bốn tính năng cốt lõi. |

### Hướng xem xét sau này

Phát hành trên Firefox AMO, cung cấp Companion tùy chọn và nhận đóng góp tự nguyện (Donate) đều là phương án chưa chốt và chưa có lịch triển khai.

### Tham chiếu chéo

- [Mô hình doanh thu](../biz/positioning.md#mô-hình-doanh-thu) ghi cam kết miễn phí toàn bộ tính năng cốt lõi.
- [Các điều cấm](../../GUARDRAILS.md#tuyệt-đối-cấm-never) áp dụng khi duyệt thay đổi và phát hành.

## Amendments

- 2026-12-25 · § 5: Tên chính thức của tiện ích đã chốt là **DownloadAll**.
- 2026-12-26 · § 5: Đổi tên chính thức của tiện ích thành **SaveAll**.
