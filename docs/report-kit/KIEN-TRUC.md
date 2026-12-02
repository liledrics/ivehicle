# Kiến trúc iVehicle (dựng từ code)

## 1. Kiến trúc tổng thể

```mermaid
flowchart LR
  subgraph Client["Thiết bị người dùng"]
    IOS["App khách hàng<br/>iOS · SwiftUI<br/>iVehicle/"]
    TECH["App kỹ thuật viên<br/>Expo · React Native<br/>apps/technician"]
    WEB["Console web /console<br/>Trang KTV /field<br/>backend/public"]
  end
  subgraph Server["Máy chủ (Render, môi trường demo)"]
    API["API Fastify · Node 26<br/>backend/src"]
    SWEEP["Bộ quét 30 giây<br/>quá hạn nhận việc, chuyển cấp cảnh báo"]
    DB[("PostgreSQL 16")]
  end
  subgraph Ext["Dịch vụ ngoài"]
    GEM["Google Gemini<br/>trợ lý AI"]
    APNS["Apple Push (APNs)<br/>chưa cấu hình"]
    WP["Web Push của trình duyệt<br/>chưa kiểm thử"]
    MAPS["Apple Maps / Google Maps<br/>mở ứng dụng ngoài"]
  end
  IOS -- "HTTPS JSON + SSE" --> API
  TECH -- "HTTPS JSON (hỏi lại mỗi vài giây)" --> API
  WEB -- "HTTPS JSON + SSE" --> API
  API --> DB
  SWEEP --> DB
  API --> GEM
  API -.-> APNS -.-> IOS
  API -.-> WP -.-> WEB
  TECH -.-> MAPS
```

Ghi chú:
- Một API dùng chung cho ba ứng dụng. Phân quyền theo vai trò: `customer`, `staff` (điều phối), `warehouse`, `technician`, `admin`.
- Realtime dùng Server-Sent Events `GET /rescue/stream` (`backend/src/routes/common.ts`). Sự kiện được phát trong một tiến trình duy nhất (`src/core.ts`, `jobChanged` và `notices`).

## 2. Luồng dữ liệu giữa các phần

```mermaid
flowchart TB
  K["App khách"] -- "POST /rescue/requests<br/>POST /rescue/quote" --> A["API"]
  A -- "SSE: thay đổi ca của khách" --> K
  C["Console điều phối"] -- "POST /rescue/requests/:id/assign<br/>POST /quote/review" --> A
  A -- "SSE: mọi ca + cảnh báo (notice)" --> C
  T["App KTV"] -- "accept · status · diagnosis · photos · quote<br/>parts · result · payments · location · sos" --> A
  T -- "GET /rescue/requests (định kỳ)" --> A
  W["Console thủ kho"] -- "POST /stock/movements" --> A
  A -- "stock_movements (chỉ thêm dòng)" --> D[("CSDL")]
  A -- "rescue_events, audit_log, dispatch_alerts" --> D
```

## 3. Trạng thái yêu cầu cứu hộ (`backend/src/rescueFlow.ts`)

```mermaid
stateDiagram-v2
  [*] --> requested: khách gửi
  requested --> assigned: điều phối giao
  assigned --> assigned: giao lại
  assigned --> requested: KTV từ chối / quá 5 phút
  assigned --> en_route: KTV nhận
  en_route --> on_site: đã đến (≤100 m hoặc lý do)
  on_site --> quote_review: KTV báo giá
  on_site --> unresolved: không xử lý được
  quote_review --> quote_sent: điều phối gửi khách
  quote_review --> on_site: điều phối trả lại
  quote_review --> in_progress: trả lại báo giá bổ sung
  quote_sent --> in_progress: khách đồng ý
  quote_sent --> on_site: khách từ chối
  in_progress --> quote_review: báo giá bổ sung
  in_progress --> awaiting_acceptance: KTV bàn giao
  awaiting_acceptance --> completed: khách nghiệm thu
  awaiting_acceptance --> in_progress: khách báo chưa ổn
  requested --> cancelled: khách / điều phối huỷ
  assigned --> cancelled: khách / điều phối huỷ
  completed --> [*]
  unresolved --> [*]
  cancelled --> [*]
```

Điều phối huỷ được ở mọi trạng thái chưa kết thúc (`staffCancellable`); khách chỉ huỷ được khi đang `requested` hoặc `assigned` (`ownerCancellable`).

## 4. Cơ sở dữ liệu chính (`backend/migrations/*.sql`)

```mermaid
erDiagram
  users ||--o{ vehicles : "sở hữu"
  users ||--o{ duty_shifts : "ca trực"
  rescue_vehicles ||--o{ duty_shifts : "xe trong ca"
  users |o--o| rescue_vehicles : "đang lái (technician_id)"
  vehicles ||--o{ rescue_requests : "gặp sự cố"
  users |o--o{ rescue_requests : "KTV được giao"
  rescue_requests ||--o{ rescue_events : "lịch sử trạng thái"
  rescue_requests ||--o{ rescue_quotes : "báo giá (phiên bản)"
  rescue_requests ||--o{ rescue_photos : "ảnh trước/trong/sau"
  rescue_requests ||--o{ rescue_payments : "khoản thu"
  rescue_requests ||--o| rescue_reviews : "đánh giá"
  rescue_requests ||--o{ dispatch_alerts : "cảnh báo"
  parts ||--o{ stock_movements : "biến động kho"
  rescue_requests |o--o{ stock_movements : "dùng/hoàn cho việc"
  vehicles ||--o{ bookings : "lịch hẹn"
  vehicles ||--o{ maintenance_records : "sổ bảo dưỡng"
  vehicles ||--o{ repair_proposals : "báo giá sửa chữa"
  repair_proposals ||--o{ quote_lines : "dòng giá"
  users ||--o{ sos_alerts : "KTV gửi SOS"
  users ||--o{ audit_log : "thao tác nhạy cảm"

  rescue_requests {
    uuid id
    text status
    text problem
    float latitude
    float longitude
    bool after_hours
    int estimate_vnd
    uuid technician_id
  }
  rescue_quotes {
    int version
    text status
    jsonb lines
    int total_vnd
  }
  rescue_payments {
    text method
    int amount_vnd
    timestamptz confirmed_at
  }
  stock_movements {
    text location
    int quantity
    text reason
  }
  users {
    text email
    text role
    timestamptz on_duty_since
  }
  dispatch_alerts {
    text dedupe_key
    text kind
    text level
    timestamptz handled_at
  }
```

Tồn kho = tổng `stock_movements` theo phụ tùng và kho (`branch:<id>` hoặc `van:<id>`). Sổ kho chỉ thêm dòng mới, không sửa dòng cũ.

## 5. Tuần tự: đặt cứu hộ và giao việc

```mermaid
sequenceDiagram
  actor K as Khách (app iOS)
  participant A as API
  participant D as CSDL
  actor C as Điều phối (console)
  actor T as KTV (app Expo)
  K->>A: POST /rescue/quote (xe, sự cố, vị trí)
  A-->>K: giá ước tính (catalog.ts: rescueEstimate, phụ phí đêm)
  K->>A: POST /rescue/requests
  A->>D: rescue_requests (requested) + rescue_events
  A-->>C: SSE: ca mới
  Note over A: Không có KTV trong ca → cảnh báo ngay;<br/>chờ quá 3 phút → cảnh báo người trực
  C->>A: GET /rescue/requests/:id/candidates
  A-->>C: KTV trong ca, ít việc rồi gần trước
  C->>A: POST /rescue/requests/:id/assign
  A->>D: khoá dòng KTV, kiểm tra trong ca và rảnh → assigned
  T->>A: GET /rescue/requests (định kỳ)
  T->>A: POST /accept → en_route; POST /rescue-vehicles/mine/location
  A-->>K: SSE: KTV, xe, ETA
```

## 6. Tuần tự: báo giá và thanh toán

```mermaid
sequenceDiagram
  actor T as KTV
  participant A as API
  actor C as Điều phối
  actor K as Khách
  actor Ad as Admin
  T->>A: POST /diagnosis, POST /photos?stage=before
  T->>A: POST /quote (dòng: công, di chuyển, phụ tùng)
  A-->>C: quote_review
  C->>A: POST /quote/review approve=true
  A-->>K: quote_sent (khách chỉ thấy báo giá đã gửi)
  K->>A: POST /quote/decision approve=true
  A->>A: in_progress, số phải thu = tổng báo giá đã duyệt
  T->>A: POST /parts (không vượt báo giá) → stock_movements: consume
  T->>A: POST /photos?stage=after, POST /result → awaiting_acceptance
  K->>A: POST /acceptance accept=true → completed
  T->>A: POST /payments (tiền mặt / chuyển khoản, ghi tay)
  Ad->>A: POST /staff/payments/:id/confirm (đối soát)
  K->>A: POST /review (1–5 sao)
```

Không có cổng thanh toán: tiền được thu ngoài hệ thống, và hệ thống chỉ ghi nhận rồi đối soát.
