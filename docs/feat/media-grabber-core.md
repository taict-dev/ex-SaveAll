# Tính năng cốt lõi của Media Grabber v1

> updated 2026-12-27 · 0.2.0

**Người dùng chọn media ngay trong tab đang mở, xem chất lượng và dung lượng trước khi tải một tệp hoặc cả bộ thành ZIP.**
[Định vị sản phẩm](../biz/positioning.md) xác định phạm vi tính năng của v1.

## 1. Kiểm tra media trong tab

Popup và Side Panel hiển thị cùng danh sách theo bốn nhóm **Video**, **Ảnh**, **Âm thanh** và **Tệp**.
Mỗi nội dung xuất hiện một lần, với các lựa chọn chất lượng và định dạng ngay trên cùng mục.
Mặc định, tiện ích tự chọn biến thể phát được có độ phân giải cao nhất.
Nếu mức chất lượng đặt trước không có, tiện ích chuyển sang biến thể phát được kế tiếp trong danh sách xếp theo độ phân giải giảm dần.
Người dùng có thể tự chọn biến thể khác hoặc tùy chỉnh kích thước ảnh trước khi tải.

- **Độ phân giải** lấy từ kích thước gốc của ảnh, khung hình video hoặc thông tin từng biến thể trong manifest, độc lập với kích thước hiển thị trên trang.
- **Dung lượng** lấy từ số byte của toàn bộ tệp qua `Content-Length` của phản hồi đầy đủ hoặc tổng trong `Content-Range` khi máy chủ chỉ trả một phần.
- **Dữ liệu chưa có** hiển thị “Chưa rõ” khi chưa xác định được giá trị, còn dung lượng ước tính theo bitrate và thời lượng có nhãn “Ước tính”.

## 2. Lấy ảnh độ phân giải cao nhất và đổi định dạng

Khi người dùng chọn ảnh gốc, Max-Res Image Rewriter thử URL theo nền tảng và giữ nguồn ban đầu nếu bản mới không truy cập được hoặc có độ phân giải thấp hơn.
Reddit và Shopee dùng quy tắc viết lại URL của Generic Max-Res, còn năm adapter riêng dùng chung cho cả hai bản v1 là TikTok, Instagram, Facebook, X và Pinterest.
Các quy tắc trong bảng dưới đây cần kiểm chứng thực tế khi triển khai trên từng nền tảng.

| Nguồn | Cách tìm ảnh gốc |
| --- | --- |
| X | Yêu cầu biến thể `:orig` hoặc đặt `name=orig` theo cấu trúc URL. |
| Pinterest | Thay thư mục kích thước bằng `/originals/`. |
| Reddit | Lấy liên kết ảnh gốc trên `i.redd.it` từ dữ liệu bài đăng. |
| Instagram, Facebook, Shopee | Bỏ thành phần thu nhỏ đã nhận diện trong đường dẫn hoặc tham số URL và giữ nguyên tham số xác thực. |

Trình chuyển đổi dùng `OffscreenCanvas` ngay trong trình duyệt để xuất ảnh WebP hoặc AVIF sang PNG hoặc JPG.
Người dùng có thể giữ kích thước gốc hoặc lưu bộ kích thước tùy chỉnh theo chiều rộng và chiều cao tối đa để đổi cỡ nhiều ảnh mà vẫn giữ tỷ lệ.

## 3. Tải video HLS và DASH

Trình tải đọc playlist HLS (`.m3u8`) và manifest DASH (`.mpd`), liệt kê từng độ phân giải cùng các track âm thanh có thể chọn.

- **Video MP4** ghép các phân đoạn theo thứ tự phát và giữ nguyên dữ liệu âm thanh, hình ảnh nếu codec tương thích với MP4.
- **Chỉ âm thanh** tải riêng track âm thanh nếu có hoặc tách track từ luồng ghép sẵn mà không mã hóa lại.
- **HLS AES-128** dùng WebCrypto để giải mã phân đoạn khi phiên phát có quyền đọc khóa do playlist chỉ định.
- **Giới hạn** hiển thị lý do khi thiếu khóa, gặp luồng được bảo vệ bản quyền hoặc không hỗ trợ giải mã, hay khi codec không tương thích với định dạng đầu ra.

## 4. Tải theo lô và đặt tên

Một lần bấm **Tải ZIP** sẽ gom các mục đã chọn hoặc toàn bộ ảnh và video trong bài đăng dạng carousel theo thứ tự hiển thị.
Mẫu `{platform}/{author}/{date}_{title}` tạo thư mục theo nền tảng và tác giả, sau đó đặt tên tệp theo ngày và tiêu đề.
Trình tải làm sạch từng giá trị và thêm phần mở rộng theo định dạng xuất.
Mọi tệp trong ZIP luôn có tên `{index}_{name}`, kể cả khi tên không trùng nhau.
Trình tải đánh số từ 1 theo thứ tự trên trang và đệm số 0 ở đầu cho các chỉ số dài bằng nhau để thứ tự theo tên sau khi giải nén khớp với thứ tự trên trang.

## 5. Nền tảng hỗ trợ

| Adapter | `BUILD_TARGET=store` | `BUILD_TARGET=full` |
| --- | --- | --- |
| Generic, TikTok, Instagram, Facebook, X, Pinterest | Có | Có |
| YouTube | Loại khỏi gói | Có |

Generic nhận diện media từ DOM và lưu lượng mạng, còn adapter từng nền tảng bổ sung liên kết gốc, thứ tự carousel và thông tin tác giả khi có.
[Kiến trúc v1](../arch/overview.md) mô tả cách tách adapter và quyền truy cập giữa hai bản phát hành.

## Tải theo bài đăng (thử nghiệm)

| Mốc | Nền tảng |
| --- | --- |
| 0.2.0 | Xiaohongshu (Rednote), Kuaishou, Lemon8, Bluesky, Tumblr |
| 0.3.0 | Vimeo, Dailymotion, Weibo, Flickr |
| 0.4.0 | Behance, Dribbble, Mastodon (mastodon.social và mastodon.online) |

Trong chế độ Pick, chọn một ảnh hoặc video. SaveAll tìm bài gần nhất theo phần tử article hoặc vùng bài đăng riêng của website. Khi nhận diện được bài, SaveAll gom các tệp trực tiếp đã hiển thị trong bài và bỏ qua bài lồng, ảnh đại diện có đánh dấu và luồng phát thích ứng. Nếu không tìm thấy vùng bài, SaveAll dùng vùng đã chọn. Đại diện từng website và cách nhận diện URL được khai báo trong src/adapters/social.ts.

- **Download All (ZIP)** xuất từ hai tệp trở lên. Số bên cạnh nút là số tệp nhận diện được.
- **Queue post** thêm các tệp vào hàng đợi chung giữa các tab, tối đa 100 tệp mỗi phiên. Mở popup để tải ZIP hoặc xóa hàng đợi. Tệp chưa lấy được vẫn ở trong hàng đợi nếu quá trình tạo ZIP thất bại một phần.
- **Chống trùng** so sánh URL bỏ phần sau dấu #, giữ nguyên query. Hai URL khác nhau có thể trỏ tới cùng nội dung. Không lưu lịch sử chống trùng sau phiên.
- **File name** có tùy chọn nền tảng, tác giả, ngày đăng và tiêu đề. Thiếu tác giả thì dùng media, thiếu ngày đăng thì dùng ngày tải theo UTC.

Các mốc trên dùng nguồn trực tiếp từ trang. Nội dung chưa tải vào DOM, luồng blob, trình phát nhúng khác nguồn và nội dung được bảo vệ có thể không có tệp để lưu. Chỉ tải nội dung bạn có quyền lưu.

## Gallery và Studio (0.5.0)

Từ popup, mở Gallery để xem tối đa 200 mục của tab nguồn. Ngôi sao đánh dấu biến thể có kích thước hình lớn nhất đã phát hiện, sau đó ưu tiên dung lượng. Dùng Check sizes để đo các tệp chưa rõ dung lượng. Đổi bộ lọc vẫn giữ các mục đã chọn, kể cả mục đang ẩn. Downloads hiển thị tối đa 100 lượt của tiện ích trong 500 lượt gần đây nhất của trình duyệt. Chức năng tiếp tục phụ thuộc nguồn và trình duyệt. Cảnh báo trùng so sánh URL khi tải qua Gallery.

Studio xử lý tệp cục bộ. Hỗ trợ xuất PNG, JPEG, WebP, AVIF, MP4 và M4A tùy codec của trình duyệt. Với video, chọn mốc bắt đầu để lưu ảnh hoặc chọn thêm mốc kết thúc để tạo GIF tối đa 10 giây, 10 khung/giây, cạnh dài tối đa 640 px. Giữ tab mở tới khi hoàn tất. Mẫu Smart folder áp dụng cho tải nhanh theo nền tảng, tác giả và ngày khi có thông tin.

Các miền bổ sung dùng nguồn trực tiếp và bộ chọn vùng bài thử nghiệm. Amazon chỉ áp dụng cho amazon.com trong bản Store. Giao diện chính hỗ trợ tiếng Việt, Anh, Trung, Nhật và Hàn. Một số thông báo kỹ thuật và giao diện Pick trong trang còn dùng tiếng Anh.
