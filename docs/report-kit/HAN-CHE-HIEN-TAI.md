# Hạn chế hiện tại (để báo cáo trung thực)

## Chưa có trong hệ thống
- **Cổng thanh toán trực tuyến.** Tiền được thu ngoài hệ thống, KTV ghi lại, admin đối soát. Không có giao dịch sandbox để demo.
- **Báo cáo doanh thu hay thống kê theo thời gian.** Tổng quan của admin chỉ có vài số đếm.
- **Quét mã vạch / mã QR phụ tùng.** Phụ tùng được chọn từ danh sách.
- **Lịch trực `on_call`.** "Người trực" hiện tạm hiểu là điều phối hoặc admin đang trong ca; nếu không có ai thì báo admin. Nguồn: `backend/src/core.ts` (`alertRecipients`).
- **Thông báo đẩy cho app KTV.** App hỏi lại máy chủ mỗi vài giây, nên khi app đóng sẽ không biết có việc mới.
- **Thông báo cho khách khi không có KTV trong ca.** Chỉ phía nhân viên được báo (theo quyết định của nhóm).
- **Quản lý danh mục, giá và chi nhánh qua giao diện.** Các thông tin này khai báo trong code (`backend/src/catalog.ts`).
- **App khách trên Android.** App khách chỉ có bản iOS (SwiftUI).

## Có code nhưng chưa kiểm thử với dịch vụ hoặc thiết bị thật
- **Sign in with Apple:** cần tài khoản Apple Developer; nhóm chưa có.
- **Thông báo đẩy APNs cho app khách:** cần Apple Developer và khoá `.p8`.
- **Web Push cho console:** đã kiểm tra phần ký và mã hoá; chưa gửi tới trình duyệt thật. Trên iPhone phải thêm trang ra Màn hình chính, và có thể còn cần file manifest (chưa chắc).
- **Gửi vị trí khi app KTV chạy nền:** cần bản build EAS; Expo Go không hỗ trợ.
- **Trợ lý AI trên môi trường demo:** cần đặt `GEMINI_API_KEY` cho máy chủ demo.

## Dữ liệu tạm
- **Chi nhánh:** địa chỉ và toạ độ đặt gần trung tâm quận, có thể lệch khoảng 3 km (`catalog.ts`).
- **Giá:** gói "chẩn đoán" đang dùng số giữ chỗ (`catalog.ts`).
- **Hotline trực:** `0877641933` là số tạm. Giờ hành chính (`BUSINESS_HOURS`) chưa chốt (`src/dutyConfig.ts`).
- **Mức báo sắp hết hàng:** dùng chung cho mọi phụ tùng (`backend/public/console.html`).

## Giới hạn kỹ thuật
- **ETA và quãng đường:** tính theo đường chim bay × 1,3, không tính giao thông.
- **Realtime, bộ quét cảnh báo và giới hạn đăng nhập:** chạy trong một tiến trình, chỉ đúng khi có một máy chủ.
- **Hạ tầng demo miễn phí:**
  - Northflank gói free: tài nguyên nhỏ, giới hạn số service và addon. Mình chưa kiểm chứng giới hạn cụ thể.
  - Render (dự phòng): máy chủ ngủ sau khoảng 15 phút không có truy cập. Khi ngủ, cảnh báo và chuyển cấp không chạy; Postgres gói free có thời hạn.
- **Ảnh:** lưu trong Postgres, phù hợp khi số lượng ít.
- **Giả lập giờ:** chỉ đổi giờ của máy chủ; giờ hiển thị trên thiết bị vẫn là giờ thật. Một số cột `created_at` do CSDL tự điền theo giờ thật.

## Môi trường demo
- **Đăng nhập:** demo bật `ALLOW_DEV_LOGIN`. Ai có URL cũng vào được với mọi vai trò, nên **chỉ chứa dữ liệu giả**.
- **App khách:** cần máy Mac có Xcode; trên iPhone thật thì bản cài hết hạn sau 7 ngày. Mình chưa kiểm chứng việc ký bằng tài khoản Apple miễn phí.
- **App KTV:** chạy qua Expo Go. Mình chưa kiểm chứng Expo Go hiện hành có hỗ trợ SDK 58.
- **Kiểm thử:** chưa chạy toàn bộ kịch bản demo trên thiết bị thật (xem BAN-GIAO.md, mục kiểm tra cuối).
- **Sơ đồ Mermaid:** cú pháp các sơ đồ trong `KIEN-TRUC.md` chưa được render thử. Nếu GitHub báo lỗi, dán từng khối vào mermaid.live để sửa.
