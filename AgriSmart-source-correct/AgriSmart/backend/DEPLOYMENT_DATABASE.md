# MySQL trên Vercel

Backend vẫn dùng MySQL hiện tại qua `mysql2/promise`; database cần có địa chỉ public/private-network mà Vercel Function truy cập được. Không dùng `localhost` trong cấu hình Vercel.

## Biến môi trường

Đặt trong Vercel Project Settings → Environment Variables cho mọi môi trường cần chạy:

```text
DB_HOST=<host MySQL của nhà cung cấp>
DB_PORT=3306
DB_USER=<database user>
DB_PASSWORD=<database password>
DB_NAME=agrismart
DB_SSL=1
DB_SSL_CA=<PEM CA nếu nhà cung cấp yêu cầu CA riêng>
DB_POOL_LIMIT=3
DB_POOL_MAX_IDLE=1
DB_POOL_IDLE_TIMEOUT_MS=5000
DB_POOL_QUEUE_LIMIT=50
DB_CONNECT_TIMEOUT_MS=10000
```

`DB_SSL_CA` chỉ cần thiết nếu MySQL provider cấp CA riêng; nếu không, TLS vẫn xác thực chứng chỉ theo trust store của Node.js. Backend từ chối khởi động trên Vercel nếu thiếu host/user/password/database, host là localhost, hoặc TLS bị tắt. Không đặt `rejectUnauthorized=false` và không đưa thông tin kết nối vào frontend.

## Quản lý pool

Pool được tạo một lần ở cấp module, giữ lại để các request trong cùng instance tái sử dụng. Trên Vercel, backend gắn pool với `attachDatabasePool` từ `@vercel/functions` để các kết nối nhàn rỗi được đóng trước khi Fluid Compute tạm ngưng instance. Mặc định mỗi instance tối đa 3 kết nối, giữ tối đa 1 kết nối rảnh và đóng kết nối rảnh sau 5 giây; có thể điều chỉnh bằng các biến trên.

Mỗi instance vẫn có pool riêng. Hãy chọn `DB_POOL_LIMIT` theo giới hạn của nhà cung cấp và số instance đồng thời dự kiến: `số instance × DB_POOL_LIMIT` phải nằm trong ngân sách kết nối MySQL, kể cả kết nối từ worker, migration và công cụ quản trị. Nếu nhà cung cấp có pooler/proxy MySQL, dùng endpoint pooler cho `DB_HOST` khi phù hợp. Kiểm tra mức sử dụng kết nối khi tăng traffic; `attachDatabasePool` không thay thế việc giới hạn tổng số kết nối ở database.

## Chạy ngoài Vercel

Khi không có `VERCEL=1`, local giữ mặc định `localhost:3306`, TLS tắt và giới hạn pool 10 để tương thích cấu hình phát triển hiện tại. Có thể đặt `DB_SSL=1` cùng `DB_SSL_CA` nếu máy dev cũng kết nối database TLS.

Các lệnh `npm run migrate` và `npm run storage:migrate` dùng cùng cấu hình host, thông tin đăng nhập và TLS. Chạy chúng từ môi trường quản trị tin cậy có quyền tới database; không chạy migration tự động trong mỗi Function khởi động.
