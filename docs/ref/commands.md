# Lệnh thường dùng

## Kiểm tra PR

Chạy từ thư mục gốc của dự án.

- `python3 -m unittest discover -s .github/scripts` — chạy bộ kiểm thử của PR gate.
- `python3 .github/scripts/pr_gate.py --dry-run <PR>` — kiểm tra thử PR theo các quy tắc của dự án, thay `<PR>` bằng số PR.
  - Với kho riêng tư, cần đặt biến môi trường `GITHUB_TOKEN` để đọc thông tin PR theo [hướng dẫn đóng góp](../../CONTRIBUTING.md).

## Tiện ích trình duyệt

Chạy từ thư mục gốc của dự án.

- `npm ci` — cài đúng các phiên bản đã ghi trong `package-lock.json`, giống như trên CI.
- `npm install` — cài các gói phụ thuộc và cập nhật `package-lock.json` nếu cần.
- `npm run dev` — chạy bản `store` ở chế độ phát triển.
- `npm run dev:full` — chạy bản `full` ở chế độ phát triển.
- `npm run build:store` — biên dịch bản `store`.
- `npm run build:full` — biên dịch bản `full`.
- `npm run package:store` — kiểm tra bản `store` đã biên dịch và tạo `dist/downloadall-store-v<version>.zip` để gửi lên Chrome Web Store và Microsoft Edge Add-ons.
- `npm run package:full` — đóng gói bản `full` đã biên dịch thành `dist/downloadall-full-v<version>.zip` để phát hành trên GitHub Releases.
- `npm run typecheck` — kiểm tra kiểu dữ liệu.
- `npm test` — chạy bộ kiểm thử của tiện ích.
- `npm run verify:store` — kiểm tra bản `store` sau khi biên dịch.

## Trang chính sách trên Cloudflare Pages

Từ thư mục gốc, dùng `npx wrangler pages project list` để đối chiếu dự án trong [cấu hình Pages](../../site/wrangler.toml) với tên miền của [trang chính sách](https://saveall.taict.dev/privacy/). Nếu thiếu quyền ghi Pages, chủ tài khoản đăng nhập lại bằng `npx wrangler login` và duyệt quyền trong trình duyệt.

- Dùng `npx wrangler pages deployment list --project-name=saveall --environment=production` để xác định bản đang chạy và lưu mã bản trước để có thể khôi phục.
- Khi được phép cập nhật trang công khai, chạy `npx wrangler pages deploy ./site --project-name=saveall --branch=main`. Lệnh này đưa toàn bộ [trang tĩnh](../../site/) lên môi trường chính thức.
- Mở trang chính sách trong trình duyệt và kiểm tra phần Network. [Quy tắc riêng cho trang chính sách](../../site/_headers) ngăn Cloudflare [tự chèn mã đo lường](https://developers.cloudflare.com/web-analytics/faq/). Trang chủ vẫn tải `beacon.min.js`. Chỉ kiểm tra mã HTTP có thể bỏ sót lỗi này.
