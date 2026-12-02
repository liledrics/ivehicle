# Dữ kiện từ code theo các khía cạnh thương mại điện tử

Tài liệu này chỉ liệt kê **những gì code thực sự làm**, kèm vị trí file. Phần lý thuyết và nhận định để nhóm tự viết.

## 1. Mô hình giao dịch
- **Bên tham gia:** khách hàng (chủ xe) đặt dịch vụ, gara cung cấp. Phía gara có bốn vai trò: điều phối, kỹ thuật viên, thủ kho, quản trị. Nguồn: `backend/src/core.ts` (`Role`, `isStaff`, `isWarehouse`).
- **Dịch vụ bán qua app:**
  - Cứu hộ tại chỗ: `POST /rescue/requests`.
  - Gói bảo dưỡng đặt lịch tại chi nhánh: `POST /bookings`.
  - Báo giá sửa chữa do gara lập: `POST /vehicles/:id/proposals`.
  - Nguồn: `backend/src/routes/customer.ts`, `backend/src/routes/console.ts`.
- **Danh mục và chi nhánh:** khai báo trong code, chưa có trang quản lý danh mục. Nguồn: `backend/src/catalog.ts` (`packages`, `branches`).

## 2. Hành trình khách hàng (luồng cứu hộ)
1. Xem giá ước tính trước khi gửi (`POST /rescue/quote`).
2. Gửi yêu cầu kèm vị trí.
3. Theo dõi trạng thái trực tiếp qua SSE (`GET /rescue/stream`): xem KTV, xe cứu hộ, thời gian tới dự kiến; gọi điện cho KTV, số điện thoại chỉ hiện khi ca đang chạy (`core.ts`, `callable`).
4. Duyệt báo giá do gara gửi. Báo giá chưa qua điều phối thì khách không thấy (`core.ts`, `jobJSON`).
5. Nghiệm thu, hoặc báo "chưa ổn" để KTV làm tiếp.
6. Đánh giá 1–5 sao (`POST /rescue/requests/:id/review`).

Màn hình tương ứng: `iVehicle/Features/Rescue/RescueFlowView.swift`, `RescueJobView.swift`.

## 3. Thanh toán điện tử
- **Không có cổng thanh toán trực tuyến.** KTV ghi khoản đã thu (`cash` hoặc `transfer`, kèm mã tham chiếu chuyển khoản), sau đó admin đối soát. Nguồn: `backend/src/routes/field.ts` (`/payments`, `/staff/payments/:id/confirm`), bảng `rescue_payments`.
- **Trạng thái thanh toán:**
  - Tính từ tổng báo giá đã duyệt và số đã thu.
  - Các giá trị: `none` (chưa thu), `pending` (thu thiếu), `paid` (đã thu đủ), `over` (thu thừa, cần kiểm tra).
  - Nguồn: `backend/src/rescueFlow.ts` (`paymentStatus`).
- **Thời điểm bắt đầu tính tiền:** sau khi khách duyệt báo giá. Phụ tùng dùng không được vượt các dòng phụ tùng trong báo giá đã duyệt (`field.ts`, `/parts`).

## 4. Định giá dịch vụ
- **Giá cứu hộ ước tính** (`catalog.ts`, `rescueEstimate`):

  | Loại sự cố | Ô tô | Xe máy |
  |---|---|---|
  | Kéo xe | 550.000 đ cho 10 km đầu, sau đó 25.000 đ/km | 175.000 đ cho 5 km đầu, sau đó 15.000 đ/km |
  | Sự cố khác | Giá cố định theo sự cố, ví dụ ắc quy 200.000 đ | Phí cơ bản 75.000 đ cộng giá theo sự cố |

- **Phụ phí đêm:**
  - Áp dụng từ 22:00 đến 06:00 giờ Việt Nam (`catalog.ts`, `isAfterHours`).
  - Mức phụ phí: ô tô +200.000 đ, xe máy +100.000 đ.
  - Giá được tính ở **máy chủ**; app chỉ hiển thị (`routes/customer.ts`, hàm `quote`).
- **Quãng đường kéo:** đường chim bay × 1,3 tới chi nhánh gần nhất (`catalog.ts`, `nearestBranch`).
- **Giá cuối cùng:** là báo giá KTV lập theo từng dòng (công, di chuyển, kéo xe, phụ tùng), có phiên bản, phải được điều phối rồi khách duyệt (`rescueFlow.ts`, `quoteTotal`; bảng `rescue_quotes`).
- **Gói bảo dưỡng:** giá theo loại xe; tài liệu nguồn giá ở `docs/PRICING_SOURCES.md`.

## 5. Vận hành và logistics hiện trường
- **Ca trực:**
  - KTV vào ca bằng cách chọn một xe còn trống. Ràng buộc unique ở CSDL đảm bảo một xe chỉ có một người lái.
  - Còn việc mở thì không hết ca được.
  - Nguồn: `backend/src/routes/duty.ts`, migration `011_duty.sql`.
- **Giao việc:**
  - Chỉ giao cho KTV đang trong ca và đang rảnh.
  - Danh sách sắp theo số việc đang làm, rồi khoảng cách tới khách; đánh dấu vị trí cũ hơn 15 phút.
  - Khoá dòng KTV khi giao để hai điều phối không giao trùng.
  - Nguồn: `routes/console.ts` (`/assign`, `/candidates`), `src/dutyConfig.ts`.
- **Thời hạn và cảnh báo:**
  - KTV quá 5 phút không nhận thì việc về hàng chờ.
  - Chờ giao quá 3 phút thì báo người trực; quá 10 phút chưa ai xử lý thì báo admin.
  - Khi không có KTV trong ca thì báo ngay, kèm hotline.
  - Nguồn: `routes/field.ts` (`expireOffers`), `routes/alerts.ts`, `src/dutyConfig.ts`.
- **Tại hiện trường:**
  - Xác nhận đã đến trong bán kính 100 m, nếu xa hơn phải ghi lý do.
  - Ảnh trước khi sửa là bắt buộc để báo giá; ảnh sau khi sửa là bắt buộc để bàn giao.
  - Mỗi bước ghi kèm toạ độ.
  - Nguồn: `rescueFlow.ts` (`ARRIVAL_RADIUS_M`), `routes/field.ts`, bảng `rescue_events`.
- **Kho:**
  - Tồn kho tại chi nhánh và trên từng xe cứu hộ, tính bằng tổng các dòng biến động.
  - Các loại biến động: nhập, chuyển, xuất huỷ, dùng cho việc, hoàn về xe.
  - Nguồn: bảng `stock_movements`, `routes/console.ts` (`/stock/movements`).
- **Thời gian tới dự kiến (ETA):** đường chim bay × 1,3 ở tốc độ 25 km/h (`rescueFlow.ts`, `etaMinutes`).
- **SOS của KTV:** cảnh báo ngay tới người trực (`routes/field.ts`, `/rescue-vehicles/mine/sos`).

## 6. Bảo mật và quyền riêng tư
- **Đăng nhập:**
  - Khách dùng Sign in with Apple: máy chủ kiểm tra chữ ký và audience của token Apple (`src/auth.ts`, `verifyAppleToken`).
  - Tài khoản gara dùng mã một lần: chỉ lưu mã đã băm, hết hạn sau 24 giờ, mỗi mã cho sai tối đa 5 lần (`auth.ts`).
  - Một IP sai mã 10 lần trong 15 phút bị chặn (`routes/common.ts`).
- **Phiên đăng nhập:** JWT HS256, hạn 30 ngày (`auth.ts`, `Sessions`).
- **Phân quyền ở từng API:** khách chỉ thấy xe và ca của mình; KTV chỉ thấy ca được giao cho mình (`core.ts`, `canSee`, `vehicleFor`).
- **Hạn chế lộ dữ liệu cá nhân:**
  - Số điện thoại hai bên chỉ hiện khi ca đang chạy; vị trí xe cứu hộ chỉ hiện khi KTV đang tới hoặc đã đến (`core.ts`, `toJob`).
  - Nhật ký thao tác không ghi số điện thoại, vị trí hay ảnh (`audit_log`, comment trong migration `005_roles_audit.sql`).
- **Nhật ký thao tác nhạy cảm:** cấp hoặc thu hồi quyền, huỷ việc, xuất huỷ kho, quyết định thay khách, đối soát, buộc kết thúc ca (`core.ts`, `audit`).
- **Giới hạn tải ảnh:** tối đa 5 MB mỗi ảnh, 20 ảnh mỗi ca, chỉ nhận định dạng JPEG, PNG, HEIC (`routes/common.ts`).
- **Khoá bí mật:** chỉ nằm trong biến môi trường của máy chủ; repo chỉ có file mẫu `.env.example` (`backend/.env.example`).
