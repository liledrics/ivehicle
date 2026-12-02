# iVehicle API

REST API cho app iVehicle: tài khoản, xe, bảo dưỡng, báo giá sửa chữa, đặt lịch, cứu hộ. Server là nơi quyết định giá (`src/catalog.ts`, cùng số liệu với app; nguồn giá ở `../docs/PRICING_SOURCES.md`).

- Node ≥ 22.18 (chạy TypeScript trực tiếp, không cần build), Fastify, PostgreSQL.
- Máy dev không cần cài Postgres: `DATABASE_URL=pglite:./data/dev` chạy Postgres trong tiến trình (PGlite). Production dùng `postgres://…`.

## Chạy

```bash
cp .env.example .env        # điền SESSION_SECRET: openssl rand -base64 48
npm install
npm run dev                 # http://localhost:8080, tự chạy migrations
npm test                    # test trên PGlite trong bộ nhớ
npm run typecheck
```

## Đăng nhập

- `POST /auth/apple { identityToken, displayName? }`: kiểm tra token Sign in with Apple (chữ ký, issuer, audience = `APPLE_BUNDLE_ID`), trả `{ token, user }`.
- `POST /auth/code { email, code }`: tài khoản gara (điều phối, thủ kho, kỹ thuật viên, quản trị) đăng nhập bằng mã một lần do quản trị viên cấp (24 giờ, dùng 1 lần, sai 5 lần là hủy mã). Một IP sai 10 lần trong 15 phút bị chặn (429) tới hết 15 phút; sau proxy (Render) đặt `TRUST_PROXY=true` để tính theo IP thật. Quản trị viên đầu tiên: dừng server rồi chạy `node scripts/invite.ts <email> admin "<tên>"` (với Render: `DATABASE_URL=<External Database URL>`).
- Thử nhanh: đặt `TEST_LOGIN_EMAIL` + `TEST_LOGIN_CODE` thì tài khoản gara đó đăng nhập bằng mã cố định, dùng lại được. Ai biết cả hai là vào được: chỉ dùng trên máy dev.
- `POST /auth/dev { email, role? }` (`role`: `customer`, `staff`, `warehouse`, `technician`, `admin`): chỉ khi `ALLOW_DEV_LOGIN=true`, để dev/test. **Không bật ở production.**
- Các API còn lại gửi `Authorization: Bearer <token>` (JWT HS256, 30 ngày).

Vai trò: `customer` chỉ thấy xe của mình; `staff` (nhân viên gara, điều phối) xem mọi xe, tạo báo giá và giao việc cứu hộ; `warehouse` (thủ kho) quản lý phụ tùng và sổ kho, xem đội xe nhưng không thấy việc cứu hộ; `technician` (kỹ thuật viên hiện trường) chỉ thấy việc được giao cho mình; `admin` làm được mọi việc của `staff` và `warehouse`, quản lý tài khoản gara và xem nhật ký thao tác; `staff` chỉ xem tồn kho, không ghi sổ kho; chỉ chủ xe được duyệt báo giá.

## Ba ứng dụng, một API

| Người dùng | Ứng dụng | Route (`src/routes/`) | Giao diện | Test |
|---|---|---|---|---|
| Khách hàng | app iOS (`../iVehicle`) | `customer.ts`: xe, bảo dưỡng, báo giá, đặt lịch, gửi cứu hộ, AI | app iOS | `npm run test:customer` |
| Kỹ thuật viên | app Expo (repo `ivehicle-backend`, `apps/technician`) và trang `/field` dự phòng | `field.ts`: vị trí xe, nhận việc → tới nơi → chẩn đoán, báo giá → hoàn tất, ghi phụ tùng, thu tiền, SOS; `duty.ts`: vào ca / hết ca | `public/field.html` | `npm run test:field` |
| Điều phối, thủ kho, quản trị | trang `/console` (mỗi vai trò thấy khu làm việc riêng) | `console.ts`: giao việc, báo giá, đội xe, kho, tài khoản, nhật ký; `alerts.ts`: chuyển cấp cảnh báo, Web Push | `public/console.html` | `npm run test:console` |

Dùng chung: `routes/common.ts` (đăng nhập, `/me`, danh mục, xem/theo dõi/hủy việc, ảnh, các API đọc xe cứu hộ/phụ tùng/tồn kho phân quyền theo vai trò), `src/core.ts` (kiểu dữ liệu, kiểm tra quyền, xử lý việc cứu hộ và kho), `public/shared.js` + `shared.css` (đăng nhập, gọi API, luồng realtime, thẻ việc). Test dùng chung `test/helpers.ts` (mỗi tệp test một cơ sở dữ liệu riêng; `fieldScene()` dựng sẵn khách, điều phối và kỹ thuật viên đang trong ca, một việc đã giao). `npm test` chạy tất cả.

Mỗi trang web giữ phiên đăng nhập riêng, nên một máy có thể mở `/console` và `/field` bằng hai tài khoản khác nhau. Trình duyệt chỉ cho trang `/field` lấy vị trí qua HTTPS hoặc `localhost`.

## API

| Method | Path | Ghi chú |
|---|---|---|
| GET | `/health` | |
| GET/PATCH/DELETE | `/me` | PATCH đổi `displayName` và/hoặc `phone` (`0`/`+84` + 9–10 số, `""` để xoá); DELETE xóa tài khoản cùng toàn bộ dữ liệu |
| GET | `/catalog/packages?serviceClass=` | công khai |
| GET | `/catalog/branches` | công khai |
| GET/POST | `/vehicles` | xe đầu tiên tự là xe chính |
| PATCH | `/vehicles/:id` | `odometer` (chỉ tăng), `carSegment`, `isPrimary: true` |
| DELETE | `/vehicles/:id` | |
| GET/POST | `/vehicles/:id/maintenance` | POST thêm chi phí, hoạt động, cập nhật ODO |
| GET | `/vehicles/:id/expenses`, `/vehicles/:id/activities` | |
| GET/POST | `/vehicles/:id/proposals` | POST chỉ `staff` |
| POST | `/proposals/:id/decision` | `approved` / `declined`, một lần |
| GET/POST | `/bookings` | giá lấy từ server; gói phải đúng loại xe; giờ tròn, trong giờ mở cửa, tương lai, ≤ 30 ngày |
| POST | `/bookings/:id/cancel` | |
| POST | `/ai/chat` | iVehicle AI qua Google Gemini. Server thêm thông tin xe và bảng giá đúng phân khúc vào câu hỏi; tối đa `AI_HOURLY_LIMIT` câu/giờ/người; chỉ ghi số ký tự và token, không lưu nội dung |
| POST | `/rescue/quote`, `/rescue/requests` | kéo xe: có `latitude/longitude` thì tự tính quãng đường tới chi nhánh gần nhất; phụ phí 22:00–06:00 |
| GET | `/rescue/requests?status=`, `/rescue/requests/:id` | việc cứu hộ kèm dòng thời gian `events`; `technician.phone` và `customer.phone` chỉ có từ `assigned` tới `awaiting_acceptance`; khách thấy việc của mình, kỹ thuật viên thấy việc được giao, `staff` thấy tất cả |
| GET | `/staff/technicians` | chỉ `staff`, để chọn người giao việc |
| POST | `/rescue/requests/:id/assign { technicianId, note? }` | chỉ `staff`; giao hoặc đổi người khi việc chưa xuất phát. Thợ phải đang trong ca và không có việc mở khác (409), khoá dòng thợ để hai điều phối không gán trùng |
| GET | `/rescue/requests/:id/candidates` | `staff`: thợ đang trong ca, ít việc trước rồi gần khách trước, kèm `distanceKm`, `locationStale` |
| POST | `/rescue/requests/:id/accept { latitude?, longitude? }` | kỹ thuật viên được giao nhận ca và lên đường |
| POST | `/rescue/requests/:id/decline { reason }` | kỹ thuật viên trả ca về hàng chờ; quá 5 phút không nhận thì máy chủ tự trả về |
| POST | `/rescue/requests/:id/status { status: "on_site", latitude?, longitude?, note? }` | đã đến: trong 100 m quanh xe khách, hoặc phải có `note` (lý do) |
| POST | `/rescue/requests/:id/diagnosis { category, note, resolution, plateConfirmed, safetyNote? }` | khi đã tới; `resolution` = repair · tow · garage · out_of_scope (kéo xe/chuyển xưởng báo ngay điều phối) |
| POST | `/rescue/requests/:id/quote { lines[{ kind, title, quantity, unitPriceVnd }], note? }` | kỹ thuật viên; cần chẩn đoán và ảnh `before`; báo giá bổ sung khi đang xử lý. Server cộng tổng |
| POST | `/rescue/requests/:id/quote/review { approve, note? }` | `staff`: gửi khách hoặc trả lại (bắt buộc lý do) |
| POST | `/rescue/requests/:id/quote/decision { approve, note? }` | chủ xe duyệt/từ chối; `staff` quyết thay khách phải có `note`, ghi `audit_log` |
| POST | `/rescue/requests/:id/unresolved { reason }` | kỹ thuật viên: không liên lạc được khách, ngoài phạm vi… |
| POST | `/rescue/requests/:id/result { note }` | kỹ thuật viên bàn giao (cần ảnh `after`) → chờ khách nghiệm thu |
| POST | `/rescue/requests/:id/acceptance { accept, note? }` | chủ xe nghiệm thu hoặc báo chưa ổn (bắt buộc `note`); `staff` thay khách như trên |
| POST | `/rescue/requests/:id/review { stars, comment? }` | chủ xe đánh giá 1–5 sao, một lần, chỉ khi `completed`; ca trả về `review` |
| POST | `/rescue/requests/:id/payments { method: cash\|transfer, amountVnd, reference? }` | kỹ thuật viên ghi tiền đã thu sau bàn giao; `POST /staff/payments/:id/confirm` (admin) đối soát |
| POST | `/rescue-vehicles/mine/sos { latitude?, longitude?, note? }` | kỹ thuật viên; điều phối thấy ở `GET /staff/sos`, đóng bằng `POST /staff/sos/:id/resolve` |
| POST | `/rescue/requests/:id/cancel { note? }` | chủ xe hủy được trước khi kỹ thuật viên lên đường; `staff` hủy được việc chưa xong |
| GET | `/rescue/stream` | realtime (server-sent events): mỗi thay đổi của việc người gọi được xem gửi về dạng `data: <job JSON>`; ping 25 giây |
|  | (cùng luồng) | thêm `data: {"notice":"booking|proposal|maintenance","vehicleId","text"}` khi lịch hẹn, báo giá hoặc sổ bảo dưỡng của xe thay đổi: gửi cho chủ xe và điều phối, không gửi lại cho người vừa thao tác; app và trang gara tải lại phần đó |
| POST | `/rescue/requests/:id/parts { partId, quantity }` | kỹ thuật viên được giao, chỉ khi `in_progress`; không vượt phần phụ tùng của báo giá đã duyệt; trừ kho trên xe, lưu giá lúc dùng |
| POST | `/rescue/requests/:id/parts/return { partId, quantity }` | hoàn phụ tùng không dùng về xe (dòng `return` trong sổ kho, không sửa dòng cũ) |
| POST | `/rescue/requests/:id/photos?stage=before\|during\|after` (body là ảnh JPEG/PNG/HEIC, ≤ 5 MB) | chủ xe hoặc kỹ thuật viên được giao; tối đa 20 ảnh/việc |
| GET | `/rescue/requests/:id/photos/:photoId` | ai xem được việc thì xem được ảnh |
| GET, POST | `/rescue-vehicles` | đội xe cứu hộ: `staff` thêm xe; không còn gán người lái cố định, kỹ thuật viên chọn xe khi vào ca |
| GET, POST | `/duty`, `/duty/start { vehicleId }`, `/duty/end` | ca trực của kỹ thuật viên (chọn xe trống) và điều phối; không hết ca khi còn việc mở |
| GET | `/staff/duty` | `staff`: ca của mình, số người trong ca, hotline trực |
| POST | `/admin/users/:id/end-duty` | admin buộc kết thúc ca (ghi `audit_log`) |
| GET, POST, DELETE | `/staff/push/key`, `/staff/push/subscriptions` | Web Push cho console (điều phối, admin) |
| POST | `/rescue-vehicles/mine/location { latitude, longitude }` | kỹ thuật viên gửi vị trí xe; khách chỉ thấy khi việc đang `en_route`/`on_site` |
| GET, POST | `/parts` | danh mục phụ tùng (`warehouse` thêm) |
| GET | `/stock?location=` | tồn kho theo kho (`branch:<id>` hoặc `van:<id>`); kỹ thuật viên chỉ thấy xe mình |
| POST | `/stock/movements { partId, quantity, from?, to?, note? }` | chỉ `warehouse`: chỉ `to` = nhập, chỉ `from` = xuất hủy, cả hai = chuyển kho; không cho âm kho |
| GET | `/stock/movements` | sổ kho 200 dòng gần nhất |
| GET, POST | `/admin/users`, `/admin/users { email, displayName?, role }` | chỉ `admin`: tạo/đổi quyền tài khoản gara, trả mã đăng nhập một lần |
| POST | `/admin/users/:id/revoke` | chỉ `admin`: thu hồi quyền (về khách), hủy mã, bỏ gán xe |
| POST, DELETE | `/me/devices { token, environment }`, `/me/devices/:token` | iPhone đăng ký nhận thông báo đẩy sau khi đăng nhập (`sandbox` cho bản Xcode, `production` cho TestFlight/App Store), gỡ khi đăng xuất |
| GET | `/staff/vehicles?q=` | `staff`: tìm xe khách theo biển số (bỏ qua dấu), email hoặc tên chủ; lịch sử, báo giá, bảo dưỡng dùng các route `/vehicles/:id/*` |
| GET | `/staff/bookings?branchId=` | `staff`: lịch hẹn từ hôm qua trở đi, kèm xe và chủ xe |
| POST | `/staff/bookings/:id/status { status, note? }` | `staff`: `confirmed` (từ chờ), `completed` hoặc `cancelled` (từ chờ/đã xác nhận); khách thấy trong hoạt động của app |
| GET | `/admin/audit` | chỉ `admin`: 100 thao tác gần nhất (cấp quyền, thu hồi, hủy việc, xuất hủy phụ tùng) |

Trạng thái việc: `requested → assigned → en_route → on_site → completed` (hoặc `cancelled`). Mỗi lần đổi ghi một dòng vào `rescue_events` (ai, lúc nào, ghi chú) và một hoạt động cho chủ xe. Chuyển sai thứ tự trả 409.

Kho là sổ cái chỉ thêm (`stock_movements`): tồn = tổng các dòng của một phụ tùng tại một kho; mọi thay đổi khóa dòng phụ tùng nên hai người không trừ trùng.

Lỗi trả `{ "error": "<thông báo tiếng Việt>" }` với mã 400/401/403/404/409/422.

### Vòng đời một ca cứu hộ (`src/rescueFlow.ts`)

`requested → assigned → en_route → on_site → quote_review → quote_sent → in_progress → awaiting_acceptance → completed`.
Nhánh: `assigned → requested` (từ chối/quá hạn), `on_site → unresolved`, điều phối hoặc khách trả báo giá về bước đang làm, `in_progress → quote_review` (báo giá bổ sung),
`awaiting_acceptance → in_progress` (khách báo chưa ổn); hủy: chủ xe khi `requested|assigned`, điều phối khi chưa kết thúc. Mỗi bước ghi `rescue_events` kèm toạ độ.
Việc tính phí chỉ bắt đầu sau khi khách duyệt; phụ tùng không vượt báo giá; thanh toán ghi thủ công (chưa có cổng thanh toán). ETA = đường chim bay × 1,3 ở 25 km/h.

## iVehicle AI

Đặt `GEMINI_API_KEY` trong `.env` (chỉ ở server, không bao giờ đưa vào app). `GEMINI_MODELS` là danh sách thử lần lượt: model quá tải (429/5xx) được thử lại một lần, model treo quá 12 giây hoặc đã ngừng (404) thì chuyển ngay sang model sau. Log ghi model nào trả lời và mất bao lâu.

## Triển khai (Render)

`../render.yaml` (Blueprint): web service `ivehicle-api` (Node 26, `rootDir: backend`, migration tự chạy khi khởi động) và PostgreSQL 16 `ivehicle-db`. Render: New → Blueprint → repo `ivehicle`, nhánh `main`; điền `GEMINI_API_KEY`, `VAPID_*` khi được hỏi.
App khách bản Release và app kỹ thuật viên (EAS `preview`/`production`) trỏ tới `https://ivehicle.onrender.com`; nếu Render cấp URL khác thì sửa `APIConfig.productionURL` (`iVehicle/App/APIClient.swift`) và `eas.json`.
Gói free ngủ sau ~15 phút không có truy cập: bộ quét cảnh báo dừng theo, nên chuyển cấp 24/7 cần gói trả phí.

## Chưa làm

Lưu tài liệu xe (signed URL); app kỹ thuật viên chưa có thông báo đẩy (đang hỏi lại máy chủ mỗi vài giây); lịch trực `on_call` (giai đoạn E, chờ dữ liệu). Realtime và giới hạn đăng nhập đang chạy trong một tiến trình: chạy nhiều server thì cần Postgres LISTEN/NOTIFY và bảng đếm. Ảnh lưu trong Postgres: nhiều ảnh thì chuyển sang object storage.

## Ca trực và chuyển cấp cảnh báo (`src/dutyConfig.ts`, `src/routes/duty.ts`, `src/routes/alerts.ts`)

- Kỹ thuật viên vào ca bằng cách chọn một xe đang trống; điều phối vào ca không cần xe. Chỉ người trong ca mới được giao việc.
- Cảnh báo tới người trực (tạm thời: điều phối/admin đang trong ca; không ai thì admin), qua SSE trên console đang mở và Web Push:
  yêu cầu chờ gán quá `UNASSIGNED_ALERT_AFTER_MIN`; thợ từ chối; quá hạn nhận; SOS; yêu cầu mới khi không có thợ nào trong ca.
  Chưa ai xử lý sau `ESCALATE_TO_ADMIN_AFTER_MIN` (10 phút) thì báo admin. Vị trí xe cũ hơn `STALE_LOCATION_MIN` (15 phút) bị đánh dấu khi chọn thợ. Nhật ký ở bảng `dispatch_alerts`, mỗi mốc gửi một lần.
- Bật Web Push: `npx web-push generate-vapid-keys`, điền `VAPID_PUBLIC_KEY`, `VAPID_PRIVATE_KEY`, `VAPID_SUBJECT` (mailto:) trong `.env`,
  rồi bấm "Bật thông báo trên máy này" trên console. Cần HTTPS (hoặc localhost); iPhone phải thêm console ra Màn hình chính.
- Test race với Postgres thật: `TEST_DATABASE_URL=postgres://… node --test test/console.test.ts` (cơ sở dữ liệu trống).

## Thông báo đẩy (APNs, chỉ iPhone)

Máy chủ gửi thẳng tới Apple, không qua Firebase. Chủ xe nhận thông báo khi:
- việc cứu hộ đổi bước (đã giao, đang tới, đã tới, hoàn tất, bị gara hủy);
- gara xác nhận, hoàn tất hoặc hủy lịch hẹn;
- gara gửi báo giá mới hoặc ghi sổ bảo dưỡng.

Không gửi cho chính người vừa thao tác. Bấm thông báo mở đúng việc cứu hộ hoặc hồ sơ xe. Token chết (gỡ app) tự bị xoá.

Cài đặt:
1. developer.apple.com > Certificates, IDs & Profiles > Keys: tạo key có **Apple Push Notifications service (APNs)**, tải tệp `.p8` (chỉ tải được một lần), ghi Key ID; Team ID ở mục Membership.
2. Đặt tệp vào `backend/secrets/` (đã nằm trong `.gitignore`), rồi điền vào `.env`: `APNS_KEY_FILE=./secrets/AuthKey_XXXX.p8`, `APNS_KEY_ID`, `APNS_TEAM_ID`. Thiếu một trong ba thì server chạy bình thường, chỉ không gửi thông báo.
3. Xcode > target iVehicle > Signing & Capabilities: chọn team trả phí, kiểm tra có **Push Notifications** (app đã kèm `iVehicle.entitlements`).
