# Chat trên Vercel

Vercel Functions đã hỗ trợ WebSocket ở trạng thái GA. AgriSmart có thể triển khai trên Vercel; WebSocket không phải lý do bắt buộc phải chuyển nền tảng.

## Trạng thái hiện tại của AgriSmart

- Tin nhắn, trạng thái đã đọc và thông báo được lưu trong MySQL.
- Trạng thái online và đang nhập hiện được lưu trong hai bảng MySQL mới, nên các API instance cùng đọc được; không còn phụ thuộc vào `Map` trong bộ nhớ tiến trình.
- Giao diện chat hiện vẫn đồng bộ tin nhắn bằng polling. Mã WebSocket và pub/sub liên instance chưa được bật.

Chạy `npm run migrate` trong thư mục `backend` trước khi triển khai bản cập nhật để tạo `buyer_seller_chat_presence` và `buyer_seller_chat_typing_presence`.

## Khi bật WebSocket

Mỗi kết nối WebSocket nằm trên một Function instance trong thời gian kết nối. Vì vậy, instance giữ socket cục bộ, còn dữ liệu tin nhắn vẫn lấy từ MySQL; cần Redis dùng chung làm pub/sub để chuyển sự kiện đến instance đang giữ socket của người nhận. Dùng Redis qua Vercel Marketplace và cấu hình thông tin kết nối trong Environment Variables. Redis chỉ điều phối sự kiện/presence; MySQL vẫn là nguồn dữ liệu bền vững cho tin nhắn.

Trước khi chuyển giao diện khỏi polling, cần thêm route WebSocket cho deployment backend, xác thực người dùng và quyền thành viên hội thoại khi bắt tay, phát sự kiện sau khi transaction lưu tin nhắn thành công, và giữ polling làm phương án reconnect/fallback. Không đưa JWT dài hạn vào URL WebSocket; dùng cookie bảo mật hoặc ticket có thời hạn ngắn.

Tài liệu: [Vercel WebSocket GA](https://vercel.com/changelog/websocket-support-is-now-generally-available), [mẫu presence liên instance với Redis](https://vercel.com/kb/guide/real-time-presence-hono-react), [Redis trên Vercel](https://vercel.com/docs/redis).
