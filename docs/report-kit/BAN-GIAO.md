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
| Tài khoản Render (service `ivehicle-api`) và Neon (project Postgres) | Máy chủ và cơ sở dữ liệu demo | Mời thêm thành viên vào workspace Render và project Neon |
| Chuỗi kết nối Neon (`DATABASE_URL`) | Máy chủ Render và `npm run demo:reset` | Trình quản lý mật khẩu dùng chung (ví dụ Bitwarden Organization gói free) |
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

Bản web của app KTV (`/ktv`) là file build sẵn trong `backend/public/ktv`, do backend phục vụ. Sửa app KTV xong thì build lại và chép vào repo `ivehicle` rồi commit:
```bash
cd apps/technician && npm run build:web
rm -rf <repo ivehicle>/backend/public/ktv && cp -R dist-web <repo ivehicle>/backend/public/ktv
```

## 4. Deploy môi trường demo (Render + Neon, miễn phí)

Máy chủ chạy trên **Render** (`render.yaml`). Cơ sở dữ liệu ở **Neon** (Postgres free, 1 GB, không hết hạn).

**a) Tạo cơ sở dữ liệu Neon**
1. Đăng ký neon.com (gói Free), tạo project ở vùng gần Việt Nam nhất (ví dụ Singapore), Postgres 16 nếu có lựa chọn.
2. Mục Connect → chọn chuỗi kết nối **không pooled** (host không có `-pooler`), chép lại. Chuỗi có dạng `postgresql://user:pass@ep-…neon.tech/neondb?sslmode=require&channel_binding=require`.
3. Sửa đuôi thành `?sslmode=verify-full` (bỏ `channel_binding`) để thư viện `pg` không cảnh báo. Chuỗi này là **khoá bí mật**: chỉ lưu trong trình quản lý mật khẩu của nhóm.

**b) Máy chủ Render**
Service demo hiện tại của nhóm là **`ivehicle`** (`https://ivehicle.onrender.com`), tạo tay bằng Web Service và chạy kiểu **Docker** (`backend/Dockerfile`). Render **không** áp `render.yaml` vào service tạo tay: mọi biến đặt ở service → Environment.
1. Biến cần có (Environment): `DATABASE_URL` (chuỗi Neon, bắt buộc), `SESSION_SECRET` (Add variable → Generated secret), `ALLOW_DEV_LOGIN=true`, `DEMO_MODE=true`, `DEMO_CLOCK_OFFSET_MIN=0`, `TRUST_PROXY=true`, `TEST_LOGIN_EMAIL` (chép dòng trong `render.yaml`), `TEST_LOGIN_CODE`; tuỳ chọn `GEMINI_API_KEY`, `VAPID_*`. Image Docker đã đặt sẵn `NODE_ENV=production`.
2. Sau khi điền, bấm **Save, rebuild, and deploy**. Chỉ "Add" mà chưa Save thì biến không được lưu.
3. Tạo service mới bằng Blueprint (New → Blueprint, repo `liledrics/ivehicle`, nhánh `main`): Render đọc `render.yaml` (chạy Node) và hỏi các biến bí mật. Đây là cách cho thành viên muốn tự dựng bản riêng.
4. Lấy **URL thật** ở ngay dưới tên service trên dashboard. Mở `<URL>/health`, đúng khi thấy `{"ok":true,"devLogin":true}`. Bảng dữ liệu tự tạo khi máy chủ khởi động.
5. Postgres `ivehicle-db` do Render tạo trước đây không còn dùng; người quản lý tự xoá nếu muốn, và nên xoá đúng tên đó.

**c) Nạp dữ liệu demo** (từ máy cá nhân, cùng chuỗi Neon):
```bash
cd backend && npm install && DEMO_MODE=true DATABASE_URL='<chuỗi Neon>' npm run demo:reset
```

**d) Cập nhật URL thật** ở ba chỗ rồi push:
- `APIConfig.productionURL` trong `iVehicle/App/APIClient.swift`.
- `eas.json` của app KTV.
- `HUONG-DAN-TRUY-CAP.md`.

**Mời thành viên vào workspace Render và project Neon** để không phụ thuộc một người.

Giới hạn của Render free: máy chủ ngủ sau khoảng 15 phút không có truy cập, và lần mở đầu tiên chậm khoảng một phút. Khi máy chủ ngủ, cảnh báo và chuyển cấp không chạy, nên lúc chụp luồng cảnh báo hãy giữ một tab console mở. Dữ liệu nằm ở Neon nên không mất khi máy chủ ngủ.

**Phương án khác (máy chủ không ngủ):** Northflank, build từ `backend/Dockerfile` (context `/backend`, port `8080`), dùng các biến môi trường như trong `render.yaml`.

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
