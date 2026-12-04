// Shared by every route module: types, row mappers, JSON schemas, and the per-app helpers (auth, role checks, rescue jobs, stock).
import { EventEmitter } from "node:events";
import { readFile } from "node:fs/promises";
import type { FastifyInstance, FastifyReply, FastifyRequest } from "fastify";
import type { JWTVerifyGetKey } from "jose";
import type { AIModel } from "./ai.ts";
import type { PushMessage, PushSender } from "./push.ts";
import type { WebPushSender } from "./webPush.ts";
import { Sessions } from "./auth.ts";
import type { Db, Queryable, Row } from "./db.ts";
import { branches, packages, rescueProblems, rescueProblemTitle, type RescueProblem, serviceClassOf } from "./catalog.ts";
import { canMove, etaMinutes, paymentStatus } from "./rescueFlow.ts";

export interface AppOptions {
  db: Db;
  sessionSecret: string;
  appleBundleId: string;
  allowDevLogin: boolean;
  appleKeys?: JWTVerifyGetKey; // injected in tests
  now?: () => Date;            // injected in tests
  ai?: AIModel;                // undefined: assistant not configured
  push?: PushSender;           // undefined: push notifications not configured
  webPush?: { send: WebPushSender; publicKey: string }; // undefined: Web Push tới console chưa cấu hình (chỉ còn cảnh báo trực tiếp qua SSE)
  escalateToAdminAfterMin?: number | null; // ghi đè dutyConfig (test); undefined: dùng ESCALATE_TO_ADMIN_AFTER_MIN
  aiHourlyLimit?: number;
  trustProxy?: boolean;        // sau proxy (Render): lấy IP thật từ X-Forwarded-For để giới hạn đăng nhập theo IP
  testLogin?: { email: string; code: string }; // chỉ để thử nhanh: các tài khoản gara (email cách nhau bằng dấu phẩy) đăng nhập bằng một mã cố định. Không dùng khi chạy thật.
  logger?: boolean;
}

export type Role = "customer" | "staff" | "warehouse" | "technician" | "admin";
export type GarageRole = Exclude<Role, "customer">;
export interface User { id: string; email: string | null; displayName: string; role: Role; phone: string }
/** Dispatch (role "staff") and admins see every job and vehicle; technicians only see jobs assigned to them. */
export const isStaff = (user: User) => user.role === "staff" || user.role === "admin";
/** The warehouse keeper and admins manage parts and the stock ledger. */
export const isWarehouse = (user: User) => user.role === "warehouse" || user.role === "admin";
declare module "fastify" { interface FastifyRequest { user: User } }

export class HttpError extends Error {
  statusCode: number;
  constructor(statusCode: number, message: string) { super(message); this.statusCode = statusCode; }
}
export const notFound = () => new HttpError(404, "Không tìm thấy");

// --- row mappers (snake_case rows -> camelCase JSON) ---
export const toUser = (r: Row): User => ({ id: r.id, email: r.email, displayName: r.display_name, role: r.role, phone: r.phone ?? "" });
/** Statuses in which the owner and the technician can call each other; phones are hidden before assignment and once the job ends. */
const callable = new Set(["assigned", "en_route", "on_site", "quote_review", "quote_sent", "in_progress", "awaiting_acceptance"]);
export const toVehicle = (r: Row) => ({
  id: r.id, plateNumber: r.plate_number, vin: r.vin, manufacturer: r.manufacturer, model: r.model, modelYear: r.model_year,
  vehicleType: r.vehicle_type, propulsionType: r.propulsion_type, carSegment: r.car_segment, odometer: r.odometer, isPrimary: r.is_primary,
  serviceClass: serviceClassOf({ vehicleType: r.vehicle_type, propulsionType: r.propulsion_type, carSegment: r.car_segment }),
  createdAt: r.created_at, updatedAt: r.updated_at,
});
export const toMaintenance = (r: Row) => ({ id: r.id, vehicleId: r.vehicle_id, title: r.title, performedAt: r.performed_at, odometer: r.odometer, intervalDays: r.interval_days, intervalKm: r.interval_km, costVnd: r.cost_vnd });
export const toBooking = (r: Row) => ({
  id: r.id, code: r.code, vehicleId: r.vehicle_id, packageId: r.package_id, branchId: r.branch_id, startsAt: r.starts_at, priceVnd: r.price_vnd, status: r.status, createdAt: r.created_at,
  packageTitle: packages.find((p) => p.id === r.package_id)?.title ?? r.package_id,
  branchName: branches.find((b) => b.id === r.branch_id)?.name ?? r.branch_id,
});
export const toQuote = (q: Row) => ({ id: q.id, version: q.version, status: q.status, lines: q.lines, totalVnd: q.total_vnd, note: q.note, createdAt: q.created_at, reviewedAt: q.reviewed_at, decidedAt: q.decided_at, decisionNote: q.decision_note });
export const toPayment = (p: Row) => ({ id: p.id, method: p.method, amountVnd: p.amount_vnd, reference: p.reference, recordedAt: p.recorded_at, confirmedAt: p.confirmed_at });
export const toJob = (r: Row, events: Row[], parts: Row[], photos: Row[], quotes: Row[] = [], payments: Row[] = [], review: Row | null = null) => {
  // parts rows are net quantities per part and price (consumed minus returned to the van)
  const used = parts.filter((p) => p.quantity > 0).map((p) => ({ id: p.id, sku: p.sku, name: p.name, quantity: p.quantity, unitPriceVnd: p.unit_price_vnd, totalVnd: p.quantity * p.unit_price_vnd }));
  const approved = quotes.find((q) => q.status === "approved");
  const amountDueVnd = approved?.total_vnd ?? 0, paidVnd = payments.reduce((sum, p) => sum + p.amount_vnd, 0);
  const vanLocated = r.van_latitude != null && r.latitude != null;
  return {
    id: r.id, vehicleId: r.vehicle_id, problem: r.problem, status: r.status, estimateVnd: r.estimate_vnd, afterHours: r.after_hours,
    distanceKm: (r.distance_m ?? 0) / 1000, latitude: r.latitude, longitude: r.longitude,
    branch: r.branch_id ? { id: r.branch_id, name: branches.find((b) => b.id === r.branch_id)?.name ?? r.branch_id } : null,
    vehicle: { plateNumber: r.plate_number, manufacturer: r.manufacturer, model: r.model },
    technician: r.technician_id ? { id: r.technician_id, displayName: r.technician_name || r.technician_email || "Kỹ thuật viên", phone: callable.has(r.status) && r.technician_phone || null } : null,
    // Only the owner, the assigned technician and dispatch can see a job, so each side gets the other's number while the job runs.
    customer: { displayName: r.owner_name || "Khách hàng", phone: callable.has(r.status) && r.owner_phone || null },
    // The van and its position are shown only while the technician is on the way or on site.
    rescueVehicle: (r.status === "en_route" || r.status === "on_site") && r.van_name
      ? { name: r.van_name, plateNumber: r.van_plate, latitude: r.van_latitude, longitude: r.van_longitude, locatedAt: r.van_located_at } : null,
    parts: used, partsTotalVnd: used.reduce((sum, p) => sum + p.totalVnd, 0),
    photos: photos.map((p) => ({ id: p.id, stage: p.stage, createdAt: p.created_at })),
    etaMinutes: r.status === "en_route" && vanLocated ? etaMinutes({ latitude: r.van_latitude, longitude: r.van_longitude }, { latitude: r.latitude, longitude: r.longitude }) : null,
    vehicleCheck: r.vehicle_check ?? null, // { plateMatches, modelMatches, sceneSafe, note, checkedAt }
    diagnosis: r.diagnosis_category ? { category: r.diagnosis_category, note: r.diagnosis_note, safetyNote: r.safety_note, plateConfirmed: r.plate_confirmed, resolution: r.resolution } : null,
    // Customers see a quote only once dispatch has sent it; drafts and returned drafts stay internal.
    quotes: quotes.map(toQuote), currentQuote: quotes[0] ? toQuote(quotes[0]) : null,
    amountDueVnd, paidVnd, paymentStatus: paymentStatus(amountDueVnd, paidVnd), payments: payments.map(toPayment),
    review: review ? { stars: review.stars, comment: review.comment, createdAt: review.created_at } : null,
    createdAt: r.created_at, updatedAt: r.updated_at,
    events: events.map((e) => ({ status: e.status, note: e.note, occurredAt: e.occurred_at, latitude: e.latitude, longitude: e.longitude })),
  };
};
export const toVan = (r: Row) => ({ id: r.id, name: r.name, plateNumber: r.plate_number, technicianId: r.technician_id, technicianName: r.technician_name ?? null, latitude: r.latitude, longitude: r.longitude, locatedAt: r.located_at });
export const toPart = (r: Row) => ({ id: r.id, sku: r.sku, name: r.name, unitPriceVnd: r.unit_price_vnd });
/** Customer-facing wording for each job status; also the activity title when it changes. */
export const jobStatusTitle: Record<string, string> = {
  requested: "Đã tiếp nhận yêu cầu cứu hộ", assigned: "Đã điều phối kỹ thuật viên", en_route: "Kỹ thuật viên đang tới",
  on_site: "Kỹ thuật viên đã tới nơi", quote_review: "Điều phối đang xem báo giá", quote_sent: "Báo giá chờ bạn duyệt",
  in_progress: "Đang xử lý", awaiting_acceptance: "Chờ bạn nghiệm thu", completed: "Cứu hộ hoàn tất",
  unresolved: "Không xử lý được", cancelled: "Đã hủy yêu cầu cứu hộ",
};

// --- JSON schemas ---
export const uuid = { type: "string", format: "uuid" } as const;
export const idParams = { type: "object", required: ["id"], properties: { id: uuid } } as const;
export const text = (max = 200) => ({ type: "string", minLength: 1, maxLength: max }) as const;
export const vnd = { type: "integer", minimum: 0, maximum: 2_000_000_000 } as const;
export const rescueBody = {
  type: "object", required: ["vehicleId", "problem"], additionalProperties: false,
  properties: {
    vehicleId: uuid, problem: { enum: rescueProblems },
    latitude: { type: "number", minimum: -90, maximum: 90 }, longitude: { type: "number", minimum: -180, maximum: 180 },
    distanceKm: { type: "number", minimum: 0, maximum: 500 },
  },
} as const;
export type Coordinates = { latitude: number; longitude: number };
export interface MoveOptions {
  note?: string;
  from?: string[];                 // allowed current statuses instead of the state machine (cancelling)
  technicianId?: string | null;    // set (assign) or clear (decline); undefined keeps it
  at?: Coordinates;                // where the actor was
  quiet?: boolean;                 // no push to the owner (steps that don't concern them)
  before?: (tx: Queryable, job: Row) => Promise<void>; // extra checks and writes in the same transaction
}
export type JobRequest<B = { note?: string }> = FastifyRequest<{ Params: { id: string }; Body: B }>;

const webTypes: Record<string, string> = { html: "text/html; charset=utf-8", js: "text/javascript; charset=utf-8", css: "text/css; charset=utf-8", ttf: "font/ttf", png: "image/png", ico: "image/x-icon", json: "application/json" };
/** Serves a file from public/ (the console and technician pages and their shared assets). */
export async function sendWeb(reply: FastifyReply, file: string) {
  return reply.type(webTypes[file.split(".").pop()!] ?? "application/octet-stream")
    .header("content-security-policy", "default-src 'self'; script-src 'self' 'unsafe-inline'; style-src 'self' 'unsafe-inline'; img-src 'self' blob: data:; font-src 'self' data:; media-src 'self' blob:; frame-src https://www.openstreetmap.org; frame-ancestors 'none'")
    .send(await readFile(new URL(`../public/${file}`, import.meta.url)));
}

export function makeContext(app: FastifyInstance, options: AppOptions) {
  const { db } = options;
  const now = options.now ?? (() => new Date());
  const sessions = new Sessions(options.sessionSecret);

  async function authenticate(request: FastifyRequest) {
    const header = request.headers.authorization ?? "";
    if (!header.startsWith("Bearer ")) throw new HttpError(401, "Cần đăng nhập");
    let userId: string;
    try { userId = await sessions.verify(header.slice(7)); } catch { throw new HttpError(401, "Phiên đăng nhập không hợp lệ"); }
    const { rows } = await db.query("select * from users where id = $1", [userId]);
    if (!rows[0]) throw new HttpError(401, "Tài khoản không còn tồn tại");
    request.user = toUser(rows[0]);
  }
  /** Owners see their vehicles; staff and admins see any. Others get 404 so ids don't leak. */
  async function vehicleFor(user: User, vehicleId: string, q: Queryable = db) {
    const staff = isStaff(user);
    const { rows } = await q.query(`select * from vehicles where id = $1 ${staff ? "" : "and owner_id = $2"}`, staff ? [vehicleId] : [vehicleId, user.id]);
    if (!rows[0]) throw notFound();
    return rows[0];
  }
  const requireStaff = (user: User) => { if (!isStaff(user)) throw new HttpError(403, "Chỉ nhân viên gara"); };
  const logActivity = (q: Queryable, vehicleId: string, kind: string, title: string, detail = "") =>
    q.query("insert into activities (vehicle_id, kind, title, detail, occurred_at) values ($1, $2, $3, $4, $5)", [vehicleId, kind, title, detail, now()]);
  async function upsertUser(column: "email" | "apple_sub", value: string, email: string | null, displayName: string) {
    const keepName = "display_name = case when users.display_name = '' then excluded.display_name else users.display_name end";
    const { rows } = column === "email"
      ? await db.query(`insert into users (email, display_name) values ($1, $2) on conflict (email) do update set ${keepName} returning *`, [value, displayName])
      : await db.query(`insert into users (apple_sub, email, display_name) values ($1, $2, $3) on conflict (apple_sub) do update set ${keepName} returning *`, [value, email, displayName]);
    const user = toUser(rows[0]!);
    return { token: await sessions.issue(user.id), user };
  }

  // --- repair proposals ---
  async function proposalsFor(vehicleId: string, q: Queryable = db, proposalId?: string) {
    const { rows } = await q.query(`select * from repair_proposals where vehicle_id = $1 ${proposalId ? "and id = $2" : ""} order by created_at desc`, proposalId ? [vehicleId, proposalId] : [vehicleId]);
    const lines = rows.length ? (await q.query("select * from quote_lines where proposal_id = any($1::uuid[]) order by title", [rows.map((r) => r.id)])).rows : [];
    return rows.map((r) => {
      const own = lines.filter((l) => l.proposal_id === r.id).map((l) => ({ id: l.id, title: l.title, kind: l.kind, quantity: l.quantity, unitPriceVnd: l.unit_price_vnd, totalVnd: l.quantity * l.unit_price_vnd }));
      return { id: r.id, vehicleId: r.vehicle_id, component: r.component, condition: r.condition, severity: r.severity, recommendation: r.recommendation, decision: r.decision, createdAt: r.created_at, decidedAt: r.decided_at, lines: own, totalVnd: own.reduce((sum, l) => sum + l.totalVnd, 0) };
    });
  }

  // --- rescue jobs: dispatch (staff) -> field (technician); the owner follows and can cancel before the technician sets off ---
  const jobSelect = `select j.*, v.owner_id, v.plate_number, v.manufacturer, v.model, t.display_name as technician_name, t.email as technician_email, t.phone as technician_phone, o.display_name as owner_name, o.phone as owner_phone,
      rv.name as van_name, rv.plate_number as van_plate, rv.latitude as van_latitude, rv.longitude as van_longitude, rv.located_at as van_located_at
    from rescue_requests j join vehicles v on v.id = j.vehicle_id join users o on o.id = v.owner_id left join users t on t.id = j.technician_id left join rescue_vehicles rv on rv.technician_id = j.technician_id`;
  const canSee = (user: User, job: Row) => isStaff(user) || job.owner_id === user.id || (user.role === "technician" && job.technician_id === user.id);
  async function jobRow(user: User, id: string, q: Queryable = db) {
    const { rows } = await q.query(`${jobSelect} where j.id = $1`, [id]);
    const job = rows[0];
    if (!job || !canSee(user, job)) throw notFound();
    return job;
  }
  /** The job as `viewer` may see it: the owner only sees quotes dispatch has sent them. */
  async function jobJSON(job: Row, viewer: User, q: Queryable = db) {
    const events = await q.query("select status, note, occurred_at, latitude, longitude from rescue_events where job_id = $1 order by occurred_at, seq", [job.id]);
    const parts = await q.query(`select p.id, p.sku, p.name, -sum(m.quantity)::int as quantity, m.unit_price_vnd, min(m.seq) as first from stock_movements m join parts p on p.id = m.part_id
      where m.job_id = $1 and m.reason in ('consume', 'return') group by p.id, m.unit_price_vnd order by first`, [job.id]);
    const photos = await q.query("select id, stage, created_at from rescue_photos where job_id = $1 order by created_at", [job.id]);
    const owner = job.owner_id === viewer.id && !isStaff(viewer);
    const quotes = await q.query(`select * from rescue_quotes where job_id = $1 ${owner ? "and (status in ('sent', 'approved') or decided_at is not null)" : ""} order by version desc`, [job.id]);
    const payments = await q.query("select * from rescue_payments where job_id = $1 order by recorded_at", [job.id]);
    const review = (await q.query("select * from rescue_reviews where job_id = $1", [job.id])).rows[0] ?? null;
    return toJob(job, events.rows, parts.rows, photos.rows, quotes.rows, payments.rows, review);
  }
  // shortcut: in-process events, so all clients must reach the same server instance; move to Postgres LISTEN/NOTIFY when running more than one.
  const jobChanged = new EventEmitter().setMaxListeners(0);
  /** A vehicle's bookings, quotes or service log changed (after commit): the owner's app and the console reload that part. */
  const notices = new EventEmitter().setMaxListeners(0);
  /** Sends to every iPhone of a user, in the background; dead tokens are dropped. Tokens are never logged. */
  function pushTo(userId: string, message: PushMessage) {
    const push = options.push;
    if (!push) return;
    void (async () => {
      const devices = (await db.query("select token, environment from push_devices where user_id = $1", [userId])).rows;
      for (const device of devices) {
        const result = await push({ token: device.token, environment: device.environment }, message);
        if (result === "gone") await db.query("delete from push_devices where token = $1", [device.token]);
        if (result === "failed") app.log.warn({ kind: message.data.kind }, "push not delivered");
      }
    })().catch((error) => app.log.warn({ err: error.message }, "push failed"));
  }
  const pushTitles = { booking: "Lịch hẹn", proposal: "Báo giá", maintenance: "Sổ bảo dưỡng" };
  /** Live notice to the owner's app and the console; when the garage made the change, also a push to the owner's iPhone. */
  const notify = (actor: User, vehicleId: string, kind: "booking" | "proposal" | "maintenance", text: string) => {
    notices.emit("notice", { actorId: actor.id, vehicleId, kind, text });
    if (!isStaff(actor)) return;
    void db.query("select owner_id, plate_number from vehicles where id = $1", [vehicleId]).then(({ rows }) => {
      if (rows[0]) pushTo(rows[0].owner_id, { title: `${pushTitles[kind]} · ${rows[0].plate_number}`, body: text, data: { kind, vehicleId } });
    }).catch(() => {});
  };
  /** Live notice for dispatch only (SOS, a job needing a decision): the console toasts it and reloads. */
  const alertDispatch = (actor: User, kind: "sos" | "dispatch", text: string) => notices.emit("notice", { actorId: actor.id, vehicleId: null, kind, text });
  /** Web Push tới mọi console một người đã bật thông báo, chạy nền; đăng ký đã huỷ thì xoá. Không ghi endpoint vào log. */
  function webPushTo(userId: string, message: PushMessage) {
    const web = options.webPush;
    if (!web) return;
    void (async () => {
      const subs = (await db.query("select endpoint, p256dh, auth from web_push_subscriptions where user_id = $1", [userId])).rows;
      for (const s of subs) {
        const result = await web.send({ endpoint: s.endpoint, keys: { p256dh: s.p256dh, auth: s.auth } }, message);
        if (result === "gone") await db.query("delete from web_push_subscriptions where endpoint = $1", [s.endpoint]);
        if (result === "failed") app.log.warn({ kind: message.data.kind }, "web push not delivered");
      }
    })().catch((error) => app.log.warn({ err: error.message }, "web push failed"));
  }
  /**
   * Người nhận cảnh báo. Fallback tạm cho tới khi có bảng lịch trực on_call (giai đoạn E):
   * mức on_call = điều phối và admin đang trong ca; không có ai trong ca thì gửi thẳng admin (mức admin).
   */
  async function alertRecipients(level: "on_call" | "admin", q: Queryable = db): Promise<{ level: "on_call" | "admin"; ids: string[] }> {
    if (level === "on_call") {
      const onDuty = (await q.query("select id from users where role in ('staff', 'admin') and on_duty_since is not null order by id")).rows.map((r) => r.id as string);
      if (onDuty.length) return { level, ids: onDuty };
    }
    return { level: "admin", ids: (await q.query("select id from users where role = 'admin' order by id")).rows.map((r) => r.id as string) };
  }
  /**
   * Ghi một cảnh báo vào nhật ký và báo người trực (SSE tới console đang mở + Web Push). `key` trùng thì bỏ qua, nên mỗi mốc chỉ gửi một lần.
   * Trả id cảnh báo, hoặc null nếu mốc này đã gửi rồi.
   */
  async function raiseAlert(a: { key: string; kind: "unassigned" | "declined" | "accept_timeout" | "sos" | "no_technician"; text: string; level?: "on_call" | "admin"; jobId?: string; sosId?: string; actor?: User }) {
    const to = await alertRecipients(a.level ?? "on_call");
    const { rows } = await db.query(`insert into dispatch_alerts (dedupe_key, kind, level, job_id, sos_id, text, recipient_ids, sent_at) values ($1, $2, $3, $4, $5, $6, $7, $8)
      on conflict (dedupe_key) do nothing returning id`, [a.key, a.kind, to.level, a.jobId ?? null, a.sosId ?? null, a.text, to.ids, now()]);
    if (!rows[0]) return null;
    notices.emit("notice", { actorId: a.actor?.id ?? null, vehicleId: null, kind: a.kind === "sos" ? "sos" : "dispatch", text: to.level === "admin" ? `[Chuyển admin] ${a.text}` : a.text });
    if (!to.ids.length) app.log.warn({ kind: a.kind }, "alert has no recipient: nobody on duty and no admin account");
    const message: PushMessage = { title: a.kind === "sos" ? "SOS" : to.level === "admin" ? "Cần admin xử lý" : "Cần điều phối", body: a.text, data: { kind: a.kind, alertId: rows[0].id, ...(a.jobId ? { jobId: a.jobId } : {}) } };
    for (const id of to.ids) webPushTo(id, message);
    return rows[0].id as string;
  }

  /** Locks the job, runs `change` on it, and tells live listeners once the change is committed. */
  async function changeJob(user: User, id: string, change: (tx: Queryable, job: Row) => Promise<void>) {
    const result = await db.transaction(async (tx) => {
      await tx.query("select 1 from rescue_requests where id = $1 for update", [id]);
      await change(tx, await jobRow(user, id, tx));
      const after = (await tx.query(`${jobSelect} where j.id = $1`, [id])).rows[0]!;
      // A technician who just declined no longer sees the job: they get its new status only.
      return canSee(user, after) ? jobJSON(after, user, tx) : { id, status: after.status as string } as Awaited<ReturnType<typeof jobJSON>>;
    });
    jobChanged.emit("job", id);
    return result;
  }
  /**
   * One status change: checks the move against the state machine (or `from`, for cancelling), records the event with where the actor was,
   * the owner's activity, and runs `then` in the same transaction. The owner gets a push unless they made the change.
   */
  const moveJob = async (user: User, id: string, to: string, check: (job: Row) => void, opts: MoveOptions = {}) => {
    let ownerId = "";
    const note = opts.note ?? "";
    const job = await changeJob(user, id, async (tx, job) => {
      ownerId = job.owner_id;
      check(job);
      if (!(opts.from ? opts.from.includes(job.status) : canMove(job.status, to))) throw new HttpError(409, `Việc đang ở trạng thái "${jobStatusTitle[job.status]}", không chuyển được sang "${jobStatusTitle[to]}"`);
      await opts.before?.(tx, job);
      const technician = opts.technicianId === undefined ? job.technician_id : opts.technicianId;
      await tx.query("update rescue_requests set status = $2, technician_id = $3, updated_at = $4 where id = $1", [id, to, technician, now()]);
      await tx.query("insert into rescue_events (job_id, status, actor_id, note, occurred_at, latitude, longitude) values ($1, $2, $3, $4, $5, $6, $7)",
        [id, to, user.id, note, now(), opts.at?.latitude ?? null, opts.at?.longitude ?? null]);
      await logActivity(tx, job.vehicle_id, "rescue", jobStatusTitle[to]!, note || rescueProblemTitle[job.problem as RescueProblem]);
      // Việc đã được gán / nhận / huỷ: cảnh báo đang chờ của việc này coi như đã xử lý, không chuyển cấp nữa.
      if (to !== "requested") await tx.query("update dispatch_alerts set handled_at = $2, handled_by = $3 where job_id = $1 and handled_at is null", [id, now(), user.id]);
    });
    if (ownerId !== user.id && !opts.quiet) pushTo(ownerId, { title: `Cứu hộ · ${job.vehicle.plateNumber}`, body: `${jobStatusTitle[to]}${job.technician && !["cancelled", "requested"].includes(to) ? `: ${job.technician.displayName}` : ""}${note ? ` · ${note}` : ""}`, data: { kind: "rescue", jobId: id } });
    return job;
  };
  const assignedTechnician = (user: User) => (job: Row) => { if (user.role !== "technician" || job.technician_id !== user.id) throw new HttpError(403, "Chỉ kỹ thuật viên được giao việc này"); };
  const noteBody = { type: "object", additionalProperties: false, properties: { note: { type: "string", maxLength: 500 } } } as const;

  const coordinates = { type: "object", additionalProperties: false, required: ["latitude", "longitude"], properties: { latitude: { type: "number", minimum: -90, maximum: 90 }, longitude: { type: "number", minimum: -180, maximum: 180 } } } as const;
  const requireTechnician = (user: User) => { if (user.role !== "technician") throw new HttpError(403, "Chỉ kỹ thuật viên"); };

  // --- rescue vehicles (dispatch manages the fleet; a technician sees the van they drive) ---
  const vanSelect = "select rv.*, u.display_name as technician_name from rescue_vehicles rv left join users u on u.id = rv.technician_id";


  /** Kết thúc ca đang mở của một người (tự hết ca, quản trị buộc kết thúc, hoặc thu hồi quyền): trả xe, xoá vị trí cũ. */
  async function endShift(tx: Queryable, userId: string, by: string) {
    await tx.query("update duty_shifts set ended_at = $2, ended_by = $3 where user_id = $1 and ended_at is null", [userId, now(), by]);
    await tx.query("update rescue_vehicles set technician_id = null, latitude = null, longitude = null, located_at = null where technician_id = $1", [userId]);
    await tx.query("update users set on_duty_since = null where id = $1", [userId]);
  }

  // --- parts and the stock ledger: on hand = sum of movements per location; every change is a new movement row ---
  async function lockPart(tx: Queryable, partId: string) {
    const part = (await tx.query("select * from parts where id = $1 for update", [partId])).rows[0]; // serialises stock changes of this part
    if (!part) throw new HttpError(422, "Phụ tùng không tồn tại");
    return part;
  }
  async function takeStock(tx: Queryable, part: Row, location: string, quantity: number) {
    const onHand = (await tx.query("select coalesce(sum(quantity), 0)::int as n from stock_movements where part_id = $1 and location = $2", [part.id, location])).rows[0]!.n;
    if (onHand < quantity) throw new HttpError(409, `Không đủ ${part.name}: còn ${onHand}`);
  }
  async function checkLocation(location: string) {
    const [kind, id] = location.split(/:(.*)/s);
    const ok = kind === "branch" ? branches.some((b) => b.id === id)
      : kind === "van" && /^[0-9a-f-]{36}$/i.test(id ?? "") && (await db.query("select 1 from rescue_vehicles where id = $1", [id])).rows.length > 0;
    if (!ok) throw new HttpError(422, `Kho không tồn tại: ${location}`);
  }
  const requireFieldStaff = (user: User) => { if (!isStaff(user)) requireTechnician(user); };
  const requireWarehouse = (user: User) => { if (!isWarehouse(user)) throw new HttpError(403, "Chỉ thủ kho"); };

  // --- admin: garage accounts ---
  const requireAdmin = (user: User) => { if (user.role !== "admin") throw new HttpError(403, "Chỉ quản trị viên"); };
  /** Sensitive changes (roles, revocations, cancellations, write-offs). No personal data in `detail`. */
  const audit = (q: Queryable, actor: User, action: string, target: string, detail = "") =>
    q.query("insert into audit_log (actor_id, action, target, detail, occurred_at) values ($1, $2, $3, $4, $5)", [actor.id, action, target, detail, now()]);

  return { app, options, db, now, sessions, authenticate, vehicleFor, requireStaff, logActivity, upsertUser, proposalsFor, jobSelect, jobRow, jobJSON, jobChanged, notices, notify, alertDispatch, raiseAlert, changeJob, moveJob, assignedTechnician, noteBody, coordinates, requireTechnician, vanSelect, endShift, lockPart, takeStock, checkLocation, requireFieldStaff, requireWarehouse, requireAdmin, audit };
}
export type Ctx = ReturnType<typeof makeContext>;
