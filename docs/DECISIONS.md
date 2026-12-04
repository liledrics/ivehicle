# Quyết định

- 2026-12-01 · Ca trực: `users.on_duty_since` + lịch sử `duty_shifts`; giữ `rescue_vehicles.technician_id` với nghĩa "người lái trong ca", vì ràng buộc unique sẵn có chặn hai thợ cùng một xe.
- 2026-12-01 · Migration 011 xoá mọi gán xe cố định cũ; mọi người bắt đầu ở trạng thái hết ca (chủ dự án duyệt).
- 2026-12-01 · Chống gán trùng bằng `select … for update` trên dòng thợ trong giao dịch gán; chưa thêm unique index "một việc mở mỗi thợ" vì dữ liệu dev cũ có thể vi phạm làm migration hỏng.
- 2026-12-01 · Kênh cảnh báo nhân viên: Web Push (thư viện `web-push`, khoá VAPID) cho console; APNs vẫn chỉ cho app khách.
- 2026-12-01 · Chuyển cấp chạy 24/7. Hẹn giờ dùng lại kiểu `setInterval` 30 giây như `expireOffers` (chưa có cron/queue); chạy một tiến trình.
- 2026-12-01 · "Người trực" tạm là điều phối/admin đang trong ca, không có ai thì admin, cho tới khi có bảng `on_call` (giai đoạn E).
- 2026-12-01 · "Không có thợ trong ca" chỉ báo phía nhân viên (console + push, kèm hotline tạm 0877641933); app khách không đổi.
- 2026-12-01 · Phụ phí ngoài giờ giữ nguyên khung 22:00–06:00 ở `catalog.ts`; giờ hành chính (`BUSINESS_HOURS`) chưa chốt nên chưa đổi cách tính phí.
- 2026-12-01 · Chốt: chuyển lên admin sau 10 phút chưa xử lý; vị trí xe cũ hơn 15 phút (hoặc chưa có) bị đánh dấu "vị trí không cập nhật".
- App KTV bản web: Expo web export do backend phục vụ ở /ktv (cùng địa chỉ API, không cần CORS hay hosting riêng); bản đồ web dùng OpenStreetMap nhúng vì react-native-maps không chạy trên web.
