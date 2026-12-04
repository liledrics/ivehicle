# Hướng dẫn truy cập môi trường demo iVehicle

Môi trường demo chỉ chứa **dữ liệu giả**. Ai có địa chỉ đều vào được bằng tài khoản demo, nên **không nhập thông tin cá nhân thật** vào đây.

| Phần | Ai dùng | Cách mở |
|---|---|---|
| Console web | Điều phối, thủ kho, quản trị | Trình duyệt: `https://<URL demo>/console` |
| Trang kỹ thuật viên (web) | Kỹ thuật viên | Trình duyệt (Safari trên iPhone): `https://<URL demo>/field` |
| App kỹ thuật viên (bản web) | Kỹ thuật viên | Trình duyệt: `https://<URL demo>/ktv`, không cần cài gì (xem mục 3) |
| App kỹ thuật viên | Kỹ thuật viên | Expo Go trên iPhone (xem mục 3) |
| App khách hàng | Khách hàng | Chỉ iOS, cần máy Mac có Xcode (xem mục 4) |

`<URL demo>` là `https://ivehicle.onrender.com` (service `ivehicle` trên Render, xem BAN-GIAO.md, mục 4).

## 1. Tài khoản demo (dùng chung cả nhóm)

Môi trường demo bật đăng nhập bằng email (`ALLOW_DEV_LOGIN=true`), không cần mã.

| Vai trò | Email | Ghi chú |
|---|---|---|
| Quản trị | `admin@example.com` | |
| Điều phối | `dieuphoi@example.com` | |
| Thủ kho | `thukho@example.com` | |
| Kỹ thuật viên | `ktv1@example.com` … `ktv9@example.com` | `ktv1`, `ktv2` đang rảnh để thử giao việc; `ktv3`…`ktv9` mỗi người đang giữ một ca ở một trạng thái |
| Khách hàng | `khach1@example.com` … `khach3@example.com` | |

**Quan trọng:** ở form "Máy chủ dev" trên `/console` và `/field`, hãy **chọn đúng vai trò của email đó**. Nếu chọn sai, ví dụ chọn "Quản trị" cho `ktv1@example.com`, tài khoản sẽ bị **đổi hẳn vai trò**. Khi lỡ chọn sai, chạy reset (mục 5).

Vì dùng chung tài khoản, hai người cùng thao tác một ca sẽ thấy thay đổi của nhau. Trước khi chụp ảnh, hẹn trong nhóm ai dùng tài khoản nào.

## 2. Console web (điều phối, thủ kho, quản trị)

1. Mở `https://<URL demo>/console`.
2. Bấm "Máy chủ dev", nhập email, chọn đúng vai trò, bấm "Đăng nhập dev".
3. Gói Render free cho máy chủ **ngủ sau khoảng 15 phút không có truy cập**. Lần mở đầu tiên có thể mất khoảng một phút, cứ chờ rồi tải lại trang. Dữ liệu nằm ở Neon nên không mất khi máy chủ ngủ.

Thông báo đẩy của console ("Bật thông báo trên máy này"):
- Chạy được trên Chrome máy tính.
- Trên iPhone, cần thêm trang vào Màn hình chính trước. Tính năng này **chưa kiểm thử** trên iPhone.

## 3. App kỹ thuật viên (Expo, iPhone)

**Cách nhanh nhất: bản web.** Mở `https://<URL demo>/ktv` trên Safari/Chrome (điện thoại hoặc máy tính), đăng nhập bằng email `ktv…@example.com` và mã chung (xem bước 4 dưới). Giao diện giống app; khác ở chỗ:
- Bản đồ là OpenStreetMap nhúng, chỉ có một ghim; các điểm còn lại liệt kê bên dưới bản đồ.
- Không gửi vị trí khi tắt tab; quét mã vạch phụ tùng và chụp ảnh trên web **chưa kiểm thử**.

Cần ảnh chụp đúng app trên iPhone thì làm theo các bước dưới.

Cần: một máy tính có Node.js 20 trở lên và Git, cùng iPhone đã cài **Expo Go** từ App Store.

1. Tải mã nguồn:
   ```bash
   git clone https://github.com/liledrics/ivehicle-backend.git
   cd ivehicle-backend/apps/technician && npm install
   ```
2. Chạy app, trỏ tới máy chủ demo:
   ```bash
   EXPO_PUBLIC_API_URL=https://<URL demo> npx expo start --tunnel
   ```
   Nếu máy tính và iPhone cùng Wi‑Fi thì có thể bỏ `--tunnel`.
3. Mở Camera trên iPhone, quét mã QR hiện trong terminal để mở app trong Expo Go.
4. Đăng nhập: app này dùng **email + mã**. Mọi tài khoản `ktv1`…`ktv9@example.com` dùng **chung một mã**. Mã do người quản lý máy chủ demo đặt ở biến `TEST_LOGIN_CODE` và gửi riêng cho nhóm, không ghi vào tài liệu này. Mã chung này cũng dùng được ở ô "Mã đăng nhập" trên `/console` và `/field` cho các tài khoản gara demo.
   - Muốn điền sẵn email và mã khi chạy: thêm `EXPO_PUBLIC_DEV_EMAIL=ktv1@example.com EXPO_PUBLIC_DEV_CODE=<mã>` trước lệnh `npx expo start`.

Giới hạn khi chạy trong Expo Go:
- Không có gửi vị trí khi app chạy nền; vị trí chỉ gửi khi app đang mở.
- Expo Go trên App Store chỉ chạy được một phiên bản SDK nhất định. App dùng **SDK 58**; nếu Expo Go báo không tương thích thì chưa có cách khác khi không có tài khoản Apple Developer. Mình **chưa kiểm chứng** Expo Go hiện hành có hỗ trợ SDK 58 hay không.

## 4. App khách hàng (iOS, cần máy Mac)

Nhóm chưa có tài khoản Apple Developer, nên không phân phối qua TestFlight được. Có hai cách:

**a) Trình mô phỏng iPhone trên Mac (khuyên dùng để chụp ảnh)**
1. Cài Xcode và clone repo: `git clone https://github.com/liledrics/ivehicle.git`.
2. Mở `iVehicle.xcodeproj`, chọn scheme `iVehicle`, chọn một iPhone mô phỏng.
3. Product → Scheme → Edit Scheme → Run → Arguments → thêm `-APIBaseURL https://<URL demo>`.
4. Bấm Run. Ở màn hình đăng nhập, nhập email khách (ví dụ `khach1@example.com`) vào "Đăng nhập bằng email (dev)".

**b) Cài lên iPhone thật bằng Apple ID miễn phí** (bản Debug, không cần trả phí)
1. Xcode → Settings → Accounts → thêm Apple ID của bạn.
2. Chọn target `iVehicle` → Signing & Capabilities → Team: chọn "<tên bạn> (Personal Team)". Nếu Xcode báo bundle ID đã có người dùng, đổi `Bundle Identifier` thành tên riêng, ví dụ `com.ivehicle.customer.<tên>`, và **không commit** thay đổi này.
3. Cắm iPhone vào Mac bằng cáp. Trên iPhone, bật Cài đặt → Quyền riêng tư & Bảo mật → Chế độ nhà phát triển, rồi khởi động lại máy.
4. Thêm tham số `-APIBaseURL https://<URL demo>` như ở cách (a), chọn iPhone của bạn làm đích, bấm Run.
5. Lần đầu mở app, iPhone báo "nhà phát triển không đáng tin cậy": vào Cài đặt → Cài đặt chung → VPN & Quản lý thiết bị → tin cậy Apple ID của bạn.

Giới hạn của cách (b):
- Bản cài **hết hạn sau 7 ngày**; khi hết hạn thì bấm Run lại.
- Mỗi Apple ID miễn phí cài được một số ít app cùng lúc; theo mình biết là 3.
- Bản Debug **không có thông báo đẩy và Sign in with Apple**, vì hai quyền này cần tài khoản trả phí. Dùng ô "Đăng nhập bằng email (dev)".
- Mình **chưa thử ký thật** bằng Personal Team. Nếu Xcode vẫn báo lỗi về capability, chụp lỗi gửi nhóm và tạm dùng cách (a).

Các tính năng cần iPhone thật như camera, đọc chữ từ ảnh giấy đăng ký và vị trí thật chỉ chạy đúng ở cách (b). Trình mô phỏng có thể giả lập vị trí qua Features → Location.

## 5. Reset dữ liệu demo

Lệnh reset **xoá toàn bộ** dữ liệu rồi dựng lại bộ dữ liệu mẫu, khoảng 1 phút. Cần Node.js 20 trở lên, mã nguồn repo `ivehicle`, và **chuỗi kết nối Neon** của môi trường demo. Chuỗi này là khoá bí mật: lấy từ người quản lý, không ghi vào tài liệu.

```bash
cd ivehicle/backend && npm install
DEMO_MODE=true DATABASE_URL='<chuỗi kết nối Neon>' npm run demo:reset
```
- Dùng chuỗi có `?sslmode=verify-full` (BAN-GIAO.md, mục 4a).
- Sau khi reset, mọi người phải đăng nhập lại.

## 6. Giả lập giờ để chụp luồng ban đêm

1. Render → service `ivehicle-api` → Environment → đặt `DEMO_CLOCK_OFFSET_MIN` bằng số phút cần lệch, ví dụ đang 15:00 muốn thành 23:00 thì đặt `480`. Lưu lại; Render sẽ khởi động lại service.
2. Tạo yêu cầu cứu hộ mới: giá ước tính sẽ có phụ phí đêm (ô tô +200.000 đ, xe máy +100.000 đ).
3. Chụp xong thì đặt lại `0`.

Giới hạn:
- Chỉ phần do **máy chủ** tính, như phụ phí và mốc chuyển cấp, mới theo giờ giả lập. Giờ hiển thị trên điện thoại và trình duyệt vẫn là giờ thật.
- Các ca đã tạo trước đó không đổi phụ phí.
- Bộ dữ liệu reset có sẵn một ca đêm (khách `khach2`, sự cố kéo xe) để chụp mà không cần đổi giờ.

## 7. Lỗi thường gặp

| Hiện tượng | Cách xử lý |
|---|---|
| Trang tải rất lâu hoặc lỗi 502 lần đầu | Máy chủ free đang thức dậy, hoặc đang deploy lại. Chờ khoảng một phút rồi tải lại |
| "Không kết nối được máy chủ iVehicle" trên app | Kiểm tra `EXPO_PUBLIC_API_URL` hoặc `-APIBaseURL` có đúng `https://` và đúng URL demo |
| Không thấy form "Máy chủ dev" | Máy chủ chưa bật `ALLOW_DEV_LOGIN=true` |
| "Sai mã quá nhiều lần" | Một IP nhập sai 10 lần trong 15 phút bị chặn. Chờ 15 phút |
| Tài khoản bị đổi vai trò | Chạy reset (mục 5) |
| KTV không hết ca được | Đúng thiết kế: KTV còn việc đang mở thì không hết ca được |
| Không giao việc được cho KTV | KTV phải đang trong ca và không có việc mở nào khác |
