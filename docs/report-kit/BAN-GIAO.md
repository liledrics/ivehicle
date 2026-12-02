# Bàn giao

## 1. Mã nguồn và quyền

| Repo | Nội dung | Chủ |
|---|---|---|
| `github.com/liledrics/ivehicle` | Backend + console (`backend/`), app khách iOS (`iVehicle/`), tài liệu (`docs/`), `render.yaml` | `liledrics` |
| `github.com/liledrics/ivehicle-backend` | App kỹ thuật viên (`apps/technician`); thư mục gốc chứa backend Prisma cũ, **không còn dùng** | `liledrics` |

Đề xuất cấp quyền GitHub (repo → Settings → Collaborators → Add people):
- **Write** cho thành viên sửa tài liệu và dữ liệu demo.
- **Read** cho người chỉ xem; repo đang công khai nên không cần cấp quyền vẫn đọc và clone được.
- Ít nhất **2 người** cần quyền quản trị để không phụ thuộc một người: một người là chủ repo, người kia được cấp **Admin** trên repo.

Danh sách thành viên và quyền cụ thể: **[CẦN XÁC NHẬN, chưa có]**.

## 2. Khoá và tài khoản dịch vụ (chỉ ghi TÊN, không ghi giá trị)

| Thứ cần giữ | Dùng cho | Nơi đặt |
|---|---|---|
| Tài khoản Northflank (service backend, addon Postgres) | Máy chủ demo | Mời thêm thành viên vào team Northflank để không phụ thuộc một người |
| Chuỗi kết nối Postgres (truy cập từ ngoài) | Chạy `npm run demo:reset` từ máy cá nhân | Trình quản lý mật khẩu dùng chung (ví dụ Bitwarden Organization gói free) |
| `SESSION_SECRET` | Ký phiên đăng nhập | Render tự sinh; không cần chia sẻ |
| `GEMINI_API_KEY` | Trợ lý AI | Biến môi trường (secret) của service; bản sao trong trình quản lý mật khẩu |
| `VAPID_PUBLIC_KEY`, `VAPID_PRIVATE_KEY`, `VAPID_SUBJECT` | Web Push console | Biến môi trường (secret) của service |
| `TEST_LOGIN_CODE` | Mã đăng nhập chung cho mọi tài khoản gara demo (danh sách email ở `TEST_LOGIN_EMAIL` trong `render.yaml`) | Biến môi trường (secret) của service; gửi mã cho nhóm qua kênh riêng |
| `APNS_KEY_FILE`, `APNS_KEY_ID`, `APNS_TEAM_ID` | Push app khách | Chưa có (cần Apple Developer) |

Không bao giờ commit file `.env`, file `.p8` hay các URL có mật khẩu. `.gitignore` của backend đã loại trừ `.env`, `secrets/`, `*.p8` và `data/`.

## 3. Chạy trên máy cá nhân

Backend + console:
```bash
cd backend
cp .env.example .env          # điền SESSION_SECRET (openssl rand -base64 48); muốn đăng nhập bằng email thì đặt ALLOW_DEV_LOGIN=true
npm install
DEMO_MODE=true npm run demo:reset   # (tuỳ chọn) dữ liệu mẫu vào PGlite ./data/dev; dừng server trước
npm run dev                   # http://localhost:8080/console
npm test && npm run typecheck
```

App khách: mở `iVehicle.xcodeproj` trong Xcode → Run. Bản Debug tự nối `http://127.0.0.1:8080` khi chạy trên trình mô phỏng.

App KTV:
```bash
cd apps/technician && npm install
EXPO_PUBLIC_API_URL=http://localhost:8080 npx expo start
npm test && npx tsc --noEmit
```

## 4. Deploy môi trường demo (Northflank)

Môi trường demo chính của nhóm chạy trên **Northflank** (gói free: chạy liên tục, không ngủ). Backend đóng gói bằng `backend/Dockerfile`. Tên mục trên giao diện Northflank có thể khác đôi chút so với dưới đây.

1. Đăng ký Northflank, nối tài khoản GitHub, tạo một project (vùng gần Việt Nam nhất có sẵn).
2. **Cơ sở dữ liệu:** trong project → Addons → tạo **PostgreSQL** (chọn bản 16 nếu có). Nếu gói free không cho tạo addon, dùng **Neon** (neon.com, gói Free) và chép connection string của Neon.
3. **Service:** Create → **Combined service** (build và chạy cùng chỗ):
   - Repository: `liledrics/ivehicle`, nhánh `main`.
   - Build type: **Dockerfile**. Build context `/backend`, Dockerfile `/backend/Dockerfile`.
   - Port: `8080`, giao thức **HTTP**, bật **Public** để có URL.
4. **Biến môi trường** của service:

   | Biến | Giá trị |
   |---|---|
   | `DATABASE_URL` | Connection string của Postgres. Với addon Northflank: Linked addons / secret group → nối addon vào service và ánh xạ chuỗi kết nối của addon thành `DATABASE_URL`. Mình **không chắc** tên biến mà addon xuất ra; chọn biến có dạng `postgresql://…` |
   | `SESSION_SECRET` | Chuỗi ngẫu nhiên dài ≥ 32 ký tự (`openssl rand -base64 48`). Lưu dạng secret |
   | `ALLOW_DEV_LOGIN` | `true` |
   | `DEMO_MODE` | `true` |
   | `DEMO_CLOCK_OFFSET_MIN` | `0` |
   | `TRUST_PROXY` | `true` |
   | `TEST_LOGIN_EMAIL` | `admin@example.com,dieuphoi@example.com,thukho@example.com,ktv1@example.com,ktv2@example.com,ktv3@example.com,ktv4@example.com,ktv5@example.com,ktv6@example.com,ktv7@example.com,ktv8@example.com,ktv9@example.com` |
   | `TEST_LOGIN_CODE` | Mã chung của nhóm (secret) |
   | `GEMINI_API_KEY`, `VAPID_*` | Tuỳ chọn (secret) |

5. Deploy, chờ trạng thái chạy, mở `https://<URL Northflank>/health`. Đúng khi thấy `{"ok":true,"devLogin":true}`. Bảng dữ liệu tự tạo khi máy chủ khởi động.
6. Nạp dữ liệu demo từ máy cá nhân, dùng chuỗi kết nối Postgres **truy cập từ ngoài** (bật External access của addon nếu Northflank yêu cầu; với Neon thì dùng luôn connection string):
   ```bash
   cd backend && DEMO_MODE=true DATABASE_URL='<connection string>' npm run demo:reset
   ```
   Báo lỗi SSL thì thử thêm `?sslmode=no-verify` vào cuối chuỗi. Mình chưa thử với Northflank.
7. Có URL thật thì sửa ba chỗ rồi push:
   - `APIConfig.productionURL` trong `iVehicle/App/APIClient.swift`.
   - `eas.json` của app KTV (repo `ivehicle-backend`).
   - `HUONG-DAN-TRUY-CAP.md`.
8. Northflank tự build lại khi có commit mới trên `main`, nếu bật CI cho service.

Mời thêm thành viên vào team Northflank để không phụ thuộc một người.

**Render (phương án dự phòng):** `render.yaml` vẫn còn trong repo, có thể dùng để mỗi thành viên tự dựng một bản riêng. Gói free của Render cho máy chủ ngủ sau khoảng 15 phút không có truy cập.

Máy chủ từ chối khởi động nếu có `DEMO_CLOCK_OFFSET_MIN` mà thiếu `DEMO_MODE=true`. Khi làm production phải dùng service riêng: tắt dev login và không đặt các biến `DEMO_*` hay `TEST_LOGIN_*`.

## 5. Build bản phát hành (khi có điều kiện)
- **App khách:** cần Apple Developer (99 USD/năm) để TestFlight hoặc App Store. Bản Release nối `APIConfig.productionURL`.
- **App KTV:** dùng EAS Build. `eas.json` có `preview` và `production` trỏ tới URL Render. iOS cần Apple Developer; Android có thể build file APK để cài trực tiếp.

## 6. Kiểm tra cuối (giai đoạn 6): trạng thái
Tự động, đã chạy:

| Phần | Lệnh | Kết quả |
|---|---|---|
| Backend | `npm test` | 57/57 test pass |
| Backend | `npm run typecheck` | sạch |
| Dữ liệu demo | `demo:reset` trên PGlite, chạy 2 lần | đủ 11 trạng thái ca, ca đêm, SOS, kho, thanh toán, đánh giá, lịch hẹn |

**Chưa chạy:** toàn bộ KICH-BAN-DEMO trên thiết bị thật với môi trường Render, vì chưa có máy chủ demo chạy được. Việc này cần nhóm làm sau khi deploy, và ghi kết quả từng bước (đạt / lỗi) vào bảng dưới:

| Bước | Người chạy | Thiết bị | Kết quả | Ghi chú |
|---|---|---|---|---|
| A1… | | | | |
