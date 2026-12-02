# Danh mục tính năng (theo code hiện có)

Trạng thái:
- **Đã chạy**: có trong code và có test tự động, hoặc đã chạy thử trên máy dev hay trình mô phỏng.
- **Chưa hoàn thiện**: có một phần.
- **Chưa kiểm thử**: có code nhưng chưa chạy với thiết bị hoặc dịch vụ thật.

Đường dẫn tính từ repo `ivehicle` (`iVehicle/`, `backend/`) và repo `ivehicle-backend` (`apps/technician/`).

## App khách hàng (iOS, SwiftUI)

| Màn hình / tính năng | Mô tả | Trạng thái | Code |
|---|---|---|---|
| Đăng nhập | Sign in with Apple; bản Debug có thêm đăng nhập bằng email (dev); có chế độ demo offline | Đã chạy (email dev). Sign in with Apple chưa kiểm thử (chưa có Apple Developer) | `iVehicle/Features/RootView.swift`, `iVehicle/App/AppStore.swift` |
| Trang chủ | Xe chính, nhắc bảo dưỡng, cứu hộ đang chạy | Đã chạy | `Features/Home/HomeView.swift` |
| Xe của tôi | Thêm/sửa xe, đọc chữ từ ảnh giấy đăng ký (Vision), cập nhật ODO | Đã chạy (đọc chữ cần ảnh thật) | `Features/Vehicle/VehicleViews.swift` |
| Sổ bảo dưỡng | Lịch sử, thêm bản ghi, nhắc theo ngày/km | Đã chạy | `Features/Maintenance/MaintenanceView.swift`, `Core/Notifications/ReminderScheduler.swift` |
| Báo giá sửa chữa, chi phí | Xem đề xuất của gara, đồng ý/từ chối; sổ chi phí | Đã chạy | `Features/Repair/RepairView.swift` |
| Đặt lịch | Chọn gói, chi nhánh, giờ; xem/huỷ lịch | Đã chạy | `Features/Booking/` |
| Gọi cứu hộ | Chọn sự cố, vị trí, xem giá ước tính (có phụ phí đêm), gửi yêu cầu | Đã chạy | `Features/Rescue/RescueFlowView.swift`, `backend/src/catalog.ts` |
| Theo dõi cứu hộ | Các bước, KTV, xe cứu hộ và ETA, gọi KTV, ảnh, duyệt báo giá, nghiệm thu, thanh toán (xem), đánh giá sao | Đã chạy | `Features/Rescue/RescueJobView.swift` |
| Bản đồ | Chi nhánh, vị trí (Apple MapKit) | Đã chạy | `Features/Map/MapView.swift` |
| Hoạt động | Dòng thời gian thay đổi của xe | Đã chạy | `Features/Activity/ActivityView.swift` |
| Trợ lý AI | Hỏi đáp về xe (Gemini) | Chưa kiểm thử trên demo (cần `GEMINI_API_KEY` trên Render) | `Features/AI/AIAssistantView.swift`, `backend/src/ai.ts` |
| Hồ sơ | Tên, số điện thoại, quyền riêng tư, xoá tài khoản | Đã chạy | `Features/Profile/ProfileView.swift` |
| Thông báo đẩy (APNs) | Báo khi gara/KTV đổi trạng thái | Chưa kiểm thử (cần Apple Developer và khoá `.p8`) | `backend/src/push.ts` |

## App kỹ thuật viên (Expo, React Native)

| Màn hình / tính năng | Mô tả | Trạng thái | Code |
|---|---|---|---|
| Đăng nhập | Email + mã một lần (demo: mã chung cho `ktv1`) | Đã chạy | `apps/technician/src/screens/Login.tsx` |
| Ca trực | Vào ca (chọn xe trống), hết ca (bị chặn khi còn việc mở) | Đã chạy | `src/screens/Jobs.tsx` (`DutySection`), `backend/src/routes/duty.ts` |
| Danh sách ca | Đang làm / đã kết thúc, kéo để làm mới | Đã chạy | `src/screens/Jobs.tsx` |
| Chi tiết ca | Nhận/từ chối, xuất phát, đã đến (bán kính 100 m hoặc ghi lý do), chẩn đoán, chụp ảnh trước/trong/sau, báo giá, báo giá bổ sung, dùng/hoàn phụ tùng, bàn giao, ghi thu tiền, không xử lý được, gọi khách, mở bản đồ | Đã chạy | `src/screens/JobDetail.tsx`, `src/screens/Forms.tsx`, `src/actions.ts` |
| Vị trí | Gửi vị trí khi đang trên đường; chạy nền cần bản build EAS | Chưa hoàn thiện trong Expo Go (không có chạy nền) | `src/tracking.ts` |
| Hàng đợi offline | Giữ tối đa 10 thao tác an toàn khi mất mạng | Đã chạy (test logic) | `src/offline.ts` |
| SOS | Gửi cảnh báo kèm vị trí | Đã chạy | `src/sos.ts` |
| Thông báo đẩy | Không có (app hỏi lại máy chủ mỗi vài giây) | Chưa có | `src/usePoll.ts` |

Trang web `/field` (`backend/public/field.html`) làm được các bước chính của KTV kèm vào ca / hết ca. Dùng khi không chạy được app Expo.

## Console web (`/console`)

| Khu vực (vai trò) | Mô tả | Trạng thái | Code |
|---|---|---|---|
| Điều phối (điều phối, admin) | Hàng đợi, sơ đồ vị trí, chi tiết việc; giao việc cho KTV trong ca (ít việc rồi gần trước, đánh dấu vị trí cũ hơn 15 phút); duyệt/trả báo giá; quyết định thay khách (có ghi lý do, ghi nhật ký); huỷ việc; SOS | Đã chạy | `backend/public/console.html`, `backend/src/routes/console.ts` |
| Ca trực của điều phối | Vào ca / hết ca; số KTV và điều phối trong ca; băng đỏ kèm hotline khi không có KTV | Đã chạy | `console.html` (`dutyBar`), `routes/duty.ts` |
| Cảnh báo, chuyển cấp | Chờ giao quá 3 phút, KTV từ chối, quá 5 phút không nhận, SOS, không có KTV: báo người trực; quá 10 phút chưa xử lý: báo admin; tiếng báo trên console | Đã chạy (test giả lập thời gian) | `backend/src/routes/alerts.ts`, `src/core.ts` (`raiseAlert`) |
| Web Push | Thông báo khi đã đóng tab | Chưa kiểm thử trên trình duyệt thật | `backend/public/console-sw.js`, `src/webPush.ts` |
| Lịch hẹn | Xác nhận / hoàn tất / huỷ | Đã chạy | `console.html`, `routes/console.ts` |
| Khách & xe | Tìm xe, xem hồ sơ, lập báo giá sửa chữa, ghi bảo dưỡng | Đã chạy | `console.html` |
| Đội xe | Thêm xe; xem ai đang lái trong ca; admin buộc kết thúc ca | Đã chạy | `console.html` (`fleetView`) |
| Thủ kho | Tồn kho theo chi nhánh/xe, cảnh báo sắp hết (mức cố định), nhập / chuyển / xuất huỷ, sổ kho chỉ thêm không sửa | Đã chạy | `console.html`, `routes/console.ts` |
| Thanh toán | KTV ghi khoản thu (tiền mặt/chuyển khoản), admin đối soát | Đã chạy. **Không có cổng thanh toán** | `routes/field.ts` (`/payments`), `console.html` (`paymentSection`) |
| Quản trị | Tổng quan (số tài khoản, việc đang mở, hoàn tất hôm nay, xe đang chạy ca); cấp tài khoản và mã đăng nhập; đổi vai trò; thu hồi; nhật ký thao tác | Đã chạy. **Không có báo cáo doanh thu** | `console.html` (`overviewView`), `routes/console.ts` |

## Backend

| Tính năng | Trạng thái | Code |
|---|---|---|
| Máy trạng thái ca cứu hộ, mỗi bước ghi sự kiện kèm toạ độ | Đã chạy | `backend/src/rescueFlow.ts`, `src/core.ts` (`moveJob`) |
| Định giá: gói bảo dưỡng, cứu hộ, phụ phí đêm 22h–6h | Đã chạy | `backend/src/catalog.ts` |
| Phân quyền 5 vai trò, nhật ký thao tác nhạy cảm | Đã chạy | `src/core.ts`, bảng `audit_log` |
| Realtime (SSE) tới app khách và console | Đã chạy | `routes/common.ts` (`/rescue/stream`) |
| Giới hạn đăng nhập sai theo IP | Đã chạy | `routes/common.ts` |
| Giả lập giờ (chỉ demo) | Đã chạy | `src/demoClock.ts` |
| Lịch trực `on_call` | Chưa có | |
