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
| Tài khoản Render (web service `ivehicle-api`, Postgres `ivehicle-db`) | Máy chủ demo | Mời thêm thành viên vào workspace Render (Settings → Members) để không phụ thuộc một người |
| `External Database URL` của `ivehicle-db` | Chạy `npm run demo:reset` từ máy cá nhân | Trình quản lý mật khẩu dùng chung (ví dụ Bitwarden Organization gói free) |
| `SESSION_SECRET` | Ký phiên đăng nhập | Render tự sinh; không cần chia sẻ |
| `GEMINI_API_KEY` | Trợ lý AI | Render → Environment; bản sao trong trình quản lý mật khẩu |
| `VAPID_PUBLIC_KEY`, `VAPID_PRIVATE_KEY`, `VAPID_SUBJECT` | Web Push console | Render → Environment |
| `TEST_LOGIN_CODE` | Mã đăng nhập chung cho mọi tài khoản gara demo (danh sách email ở `TEST_LOGIN_EMAIL` trong `render.yaml`) | Render → Environment; gửi mã cho nhóm qua kênh riêng |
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

## 4. Deploy môi trường demo (Render)

1. Render → New → Blueprint → repo `liledrics/ivehicle`, nhánh `main`. Render đọc file `render.yaml`.
2. Điền các biến Render hỏi: `GEMINI_API_KEY`, `VAPID_*`, `TEST_LOGIN_CODE`. Biến nào chưa dùng thì để trống.
3. Sau khi deploy, ghi URL thật vào `HUONG-DAN-TRUY-CAP.md`. Nếu URL khác `ivehicle-api.onrender.com`, sửa thêm hai chỗ:
   - `APIConfig.productionURL` trong `iVehicle/App/APIClient.swift`.
   - `eas.json` của app KTV.
4. Chạy `npm run demo:reset` với External Database URL (HUONG-DAN-TRUY-CAP.md, mục 5).
5. Mỗi lần push lên `main`, Render tự deploy lại. Bảng dữ liệu tự cập nhật khi máy chủ khởi động.

`render.yaml` hiện là **môi trường demo**: `ALLOW_DEV_LOGIN=true`, `DEMO_MODE=true`. Khi làm production phải dùng Blueprint riêng: tắt dev login và không đặt các biến `DEMO_*` hay `TEST_LOGIN_*`. Máy chủ sẽ từ chối khởi động nếu có `DEMO_CLOCK_OFFSET_MIN` mà thiếu `DEMO_MODE=true`.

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

**Chưa chạy:** toàn bộ KICH-BAN-DEMO trên thiết bị thật với môi trường Render, vì chưa có service Render. Việc này cần nhóm làm sau khi deploy, và ghi kết quả từng bước (đạt / lỗi) vào bảng dưới:

| Bước | Người chạy | Thiết bị | Kết quả | Ghi chú |
|---|---|---|---|---|
| A1… | | | | |
