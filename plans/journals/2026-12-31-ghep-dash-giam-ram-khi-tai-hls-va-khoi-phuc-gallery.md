---
title: "Ghép DASH, giảm RAM khi tải HLS và khôi phục Gallery"
date: 2026-12-31
summary: Kiểm tra các bản sửa trên Chrome và Edge trước khi nộp cửa hàng.
---

# Ghép DASH, giảm RAM khi tải HLS và khôi phục Gallery

## Kết quả

DASH có một phần khởi tạo MP4 và hai track riêng. Giữ chỉ mục thời gian của phân đoạn giúp âm thanh giải mã khớp với nguồn. HLS chuyển từng nhóm đoạn sang tệp tạm trong vùng lưu trữ riêng của tiện ích.

## Điều hướng

Trên trang thật, trình duyệt có thể báo đang tải lần thứ hai trong cùng tài liệu mà URL không đổi. Worker giữ danh sách trong trường hợp này và yêu cầu quét lại khi URL đổi.

## Kiểm chứng

[Báo cáo trước khi nộp cửa hàng](../reports/261231-2346-stream-gallery-fixes.md) ghi kết quả kiểm thử, thời gian và bộ nhớ. Bản Store và Full đã đóng gói cục bộ. Chưa nộp lên cửa hàng.

> Historical work record — not durable authority. Prefer docs/specs/ADRs for current decisions.
