# AgriSmart Mobile

Hai app Android và iOS dùng chung mã nguồn và API AgriSmart.

| App | Mã Android/iOS | Lệnh chạy Expo Go |
| --- | --- | --- |
| AgriSmart Người mua | vn.agrismart.buyer | npm.cmd run start:buyer |
| AgriSmart Seller | vn.agrismart.seller | npm.cmd run start:seller |

## Chạy thử

1. Chạy backend AgriSmart và MySQL.
2. Sao chép .env.example thành .env.local rồi điền địa chỉ IPv4 của máy chạy backend.
3. Chạy npm.cmd ci trong thư mục mobile.
4. Chạy mỗi app trong một terminal riêng. Người mua dùng cổng 8081 và Seller dùng cổng 8082.
5. Kết nối điện thoại cùng mạng Wi-Fi và quét mã QR tương ứng bằng Expo Go SDK 58.

## Đóng gói

Cấu hình Expo chọn tên, mã ứng dụng và giao diện từ EXPO_PUBLIC_APP_VARIANT. Đặt biến này thành buyer hoặc seller khi đóng gói từng app. Giữ EXPO_PUBLIC_API_URL trỏ tới API HTTPS của môi trường triển khai. Expo Go chỉ dùng để chạy thử. Bản cài độc lập cần quy trình build và ký tương ứng cho Android hoặc iOS.


## Thông báo đẩy

Liên kết hai biến thể với hai dự án EAS tương ứng qua `EXPO_BUYER_PROJECT_ID` và `EXPO_SELLER_PROJECT_ID`. Cấu hình APNs cho iOS và FCM cho Android trên từng dự án, rồi tạo bản cài riêng. Đặt `EXPO_PUSH_ENABLED=1` trên backend sau khi đã cấu hình thông tin gửi. Nếu bật bảo mật nâng cao cho Expo Push Service, đặt thêm `EXPO_ACCESS_TOKEN` trên backend.

Trên app Người mua, vào Tài khoản → Thiết lập tài khoản → Cài đặt thông báo → Bật thông báo đẩy. Trên Seller, dùng biểu tượng chuông sau khi đăng nhập. App yêu cầu quyền của hệ điều hành khi người dùng bật chức năng trên thiết bị.
