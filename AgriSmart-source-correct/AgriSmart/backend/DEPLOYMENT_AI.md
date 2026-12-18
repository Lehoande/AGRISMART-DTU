# AI và gợi ý sản phẩm trên Vercel

Website không cần triển khai `ai-service` FastAPI riêng. Hai chức năng trước đây gọi Python — xếp hạng gợi ý và rà soát dữ liệu sản phẩm — đã được chuyển vào backend Express tại `src/services/productRecommendations.js` và `src/services/productAnalysis.js`. Các route `/api/recommendations`, `/api/ai/health` và `/api/ai/analyze-product` chạy trực tiếp trong Node.js Function.

Gợi ý/rà soát theo luật vẫn hoạt động khi chưa có khóa mô hình sinh. Các chức năng tạo bản nháp và hội thoại dùng Gemini nếu backend được cấu hình `GEMINI_API_KEY`; khóa chỉ đặt phía server, không đưa vào frontend. Có thể đặt `GEMINI_MODEL` để chọn model. Nếu Gemini chưa cấu hình hoặc gặp lỗi, việc gợi ý/rà soát theo luật vẫn dùng được.

Thư mục `ai-service/` vẫn được giữ cho thử nghiệm FastAPI độc lập. Backend hiện không gọi `AI_SERVICE_URL`, do đó Vercel chỉ cần triển khai frontend và backend Node.js, không cần thêm dịch vụ Python. Có thể kiểm tra tình trạng qua `GET /api/ai/health`: `available` biểu thị bộ quy tắc nội bộ, `geminiConfigured` biểu thị riêng khả năng dùng Gemini.
