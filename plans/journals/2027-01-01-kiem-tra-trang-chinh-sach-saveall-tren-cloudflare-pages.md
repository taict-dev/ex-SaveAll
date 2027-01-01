---
title: Kiểm tra trang chính sách SaveAll trên Cloudflare Pages
date: 2027-01-01
summary: Ngăn Cloudflare chèn mã đo lường trên trang chính sách và giữ nguyên thống kê trang chủ.
---

# Kiểm tra trang chính sách SaveAll trên Cloudflare Pages

## Kết quả

Chrome và Edge nhận đủ 46 đoạn của chính sách trên tên miền công khai. Trang chủ vẫn tải Web Analytics.

## Nguyên nhân

Cloudflare chèn mã đo lường khi trình duyệt mở trang dù nội dung tải bằng Node khớp với HTML trên máy. Quy tắc riêng cho trang chính sách giữ nguyên nội dung trả về.

## Kiểm chứng

[Báo cáo kiểm thử](../reports/261231-2346-stream-gallery-fixes.md) ghi kết quả trước và sau triển khai. Phần khai báo dữ liệu và nộp lên hai cửa hàng vẫn còn mở.

> Historical work record — not durable authority. Prefer docs/specs/ADRs for current decisions.
