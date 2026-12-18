# Lưu tệp riêng tư khi triển khai

AgriSmart dùng S3-compatible object storage cho ảnh sản phẩm, ảnh đánh giá, tệp chat/khiếu nại và video sản phẩm. AWS S3 và Cloudflare R2 đều dùng được. Bucket phải để **private**; ứng dụng không lưu URL công khai hay bật ACL công khai. Tệp riêng tư được đọc qua các API hiện có, sau khi backend áp dụng quyền truy cập.

## Cấu hình môi trường

Trên Vercel, đặt các biến sau trong Environment Variables cho Production và Preview tương ứng:

```text
AGRISMART_STORAGE_DRIVER=s3
AGRISMART_STORAGE_BUCKET=<bucket-name>
AGRISMART_STORAGE_REGION=<provider-region-or-auto>
AGRISMART_STORAGE_ACCESS_KEY_ID=<restricted-access-key>
AGRISMART_STORAGE_SECRET_ACCESS_KEY=<restricted-secret>
AGRISMART_STORAGE_ENDPOINT=<S3-compatible-endpoint-or-empty-for-AWS>
AGRISMART_STORAGE_FORCE_PATH_STYLE=false
```

Với Cloudflare R2, dùng endpoint dạng `https://<account-id>.r2.cloudflarestorage.com`, region `auto`, và access key được cấp riêng cho bucket. Với AWS S3, bỏ trống endpoint và dùng region của bucket. Không đưa access key vào mã nguồn, frontend, log hay Git. Cấp quyền tối thiểu `s3:GetObject`, `s3:PutObject` và `s3:DeleteObject` trên bucket/prefix ứng dụng cần dùng (`HeadObject` sử dụng quyền đọc object); không cấp public access. Backend cần Node.js 20 trở lên.

Ở máy phát triển không chạy trên Vercel, có thể để `AGRISMART_STORAGE_DRIVER=local`; dữ liệu nằm dưới `backend/storage/private` và `backend/uploads/product-videos` (hoặc đường dẫn riêng qua `AGRISMART_PRIVATE_FILES_DIR` và `AGRISMART_PRODUCT_VIDEO_DIR`). Khi phát hiện Vercel, backend từ chối lưu tệp nếu chưa cấu hình S3, thay vì báo lưu thành công vào ổ đĩa tạm.

## Chuyển dữ liệu đang nằm trên máy chủ

Chạy một lần trên máy còn giữ thư mục tệp cũ, có kết nối tới đúng database hiện tại và bucket đích:

1. Sao lưu database và thư mục `backend/storage/private`, `backend/uploads/product-videos` theo quy trình vận hành của nhóm.
2. Áp dụng các migration database hiện có bằng `npm run migrate`.
3. Đặt cấu hình S3 ở môi trường chạy lệnh, cùng thông tin kết nối database hiện tại.
4. Chạy `npm run storage:migrate` từ thư mục `backend`.
5. Xem số lượng `privateCopied`, `videosCopied`, `privateMissing`, `videosMissing` trong kết quả. Lệnh thoát mã `2` nếu phát hiện tệp được database tham chiếu nhưng không tìm thấy bản gốc.
6. Kiểm tra ảnh/tệp/video qua các API của ứng dụng rồi mới bật cấu hình S3 cho phiên bản Vercel.

> Lệnh chỉ sao chép và kiểm tra các object đã có; không xóa tệp trên máy cũ. Nếu kết quả báo thiếu tệp, giữ máy chủ cũ và xử lý bản sao lưu trước khi ngừng dịch vụ đó. Các video đã lưu trong bảng `product_videos` tiếp tục đọc từ database và không cần chuyển.

## Tải tệp trực tiếp trên Vercel

Video, ảnh sản phẩm, tệp chat, bằng chứng khiếu nại và hồ sơ ATTP dùng URL PUT ký hạn 5 phút để web và app tải trực tiếp vào bucket riêng tư. Backend ràng buộc phiên tải với người dùng, mục đích và bản ghi liên quan; khi xác nhận sẽ kiểm tra MIME, kích thước và chữ ký nội dung trước khi lưu vào vùng chính hoặc database. JSON gửi lên API chỉ chứa metadata nhỏ, không chứa Base64. Môi trường local không dùng S3 vẫn giữ luồng Base64 cũ để tương thích.

Cấu hình CORS của bucket để cho phép `PUT` với header `Content-Type` từ domain frontend AgriSmart (và `localhost` khi phát triển), nếu không trình duyệt sẽ chặn tải trực tiếp. Nên thêm lifecycle rule tự xóa các prefix `private/pending/` và `product-videos/pending/` sau một ngày để dọn những lần tải bị bỏ dở.

Ví dụ chính sách CORS cho bucket (thay các origin bằng domain thật của web):

```json
[
  {
    "AllowedOrigins": ["https://your-agrismart-domain.example", "https://your-agrismart-preview.example", "http://localhost:3000"],
    "AllowedMethods": ["PUT"],
    "AllowedHeaders": ["Content-Type"],
    "ExposeHeaders": ["ETag"],
    "MaxAgeSeconds": 3600
  }
]
```

Ảnh sản phẩm và tệp chat/khiếu nại được phục vụ qua các API có kiểm tra quyền; bucket không bật public access. API video chỉ phát video của sản phẩm đang được công khai hợp lệ.
