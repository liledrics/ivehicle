// Xoá sạch và dựng lại dữ liệu demo (toàn dữ liệu giả, khu vực TP.HCM). Đi qua đúng các API thật nên mọi trạng thái, giá và ràng buộc giống khi người dùng thao tác.
//   DEMO_MODE=true DATABASE_URL=<External Database URL của Render> npm run demo:reset
// Máy dev (PGlite): dừng server trước, rồi DEMO_MODE=true npm run demo:reset
// Từ chối chạy nếu thiếu DEMO_MODE=true: script XOÁ TOÀN BỘ dữ liệu.
import { randomBytes } from "node:crypto";
import { deflateSync, crc32 } from "node:zlib";
import { buildApp } from "../src/app.ts";
import { connect, migrate } from "../src/db.ts";

if (process.env.DEMO_MODE !== "true") {
  console.error("Từ chối: script này xoá toàn bộ dữ liệu. Chỉ chạy trên môi trường demo, với DEMO_MODE=true.");
  process.exit(1);
}
const url = process.env.DATABASE_URL ?? "pglite:./data/dev";
if (url.startsWith("pglite:") && await fetch(`http://127.0.0.1:${process.env.PORT ?? 8080}/health`).then(() => true, () => false)) {
  console.error("Server đang chạy trên cơ sở dữ liệu này. Dừng server (Ctrl-C) rồi chạy lại.");
  process.exit(1);
}

const db = await connect(url);
await migrate(db);
const tables = (await db.query("select tablename from pg_tables where schemaname = 'public' and tablename <> 'schema_migrations'")).rows.map((r) => `"${r.tablename}"`);
await db.query(`truncate ${tables.join(", ")} restart identity cascade`);

// Đồng hồ của script: giờ thật, trừ một ca dựng lúc 23:30 để có phụ phí đêm.
let clockOverride: Date | null = null;
const app = buildApp({ db, sessionSecret: randomBytes(32).toString("hex"), appleBundleId: "demo", allowDevLogin: true, now: () => clockOverride ?? new Date() });

async function call(method: string, path: string, token: string | null, body?: unknown, raw?: { payload: Buffer; type: string }) {
  const res = await app.inject({
    method: method as "POST", url: path, payload: raw ? raw.payload : (body as object | undefined),
    headers: { ...(token ? { authorization: `Bearer ${token}` } : {}), ...(raw ? { "content-type": raw.type } : {}) },
  });
  if (res.statusCode >= 300) throw new Error(`${method} ${path} -> ${res.statusCode}: ${res.body}`);
  return res.body ? res.json() : undefined;
}
type Role = "customer" | "staff" | "warehouse" | "technician" | "admin";
async function account(email: string, role: Role, displayName: string, phone: string) {
  const { token } = await call("POST", "/auth/dev", null, { email, role });
  await call("PATCH", "/me", token, { displayName, phone });
  return token as string;
}

// Ảnh PNG 64×64 một màu (ảnh hiện trường giả), tự tạo để không cần tệp ngoài.
function png(r: number, g: number, b: number) {
  const chunk = (type: string, data: Buffer) => {
    const body = Buffer.concat([Buffer.from(type), data]);
    const out = Buffer.alloc(body.length + 8);
    out.writeUInt32BE(data.length, 0); body.copy(out, 4); out.writeUInt32BE(crc32(body), body.length + 4);
    return out;
  };
  const size = 64, row = Buffer.concat([Buffer.from([0]), Buffer.alloc(size * 3).fill(Buffer.from([r, g, b]))]);
  const ihdr = Buffer.alloc(13); ihdr.writeUInt32BE(size, 0); ihdr.writeUInt32BE(size, 4); ihdr.set([8, 2, 0, 0, 0], 8);
  return Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), chunk("IHDR", ihdr), chunk("IDAT", deflateSync(Buffer.concat(Array(size).fill(row)))), chunk("IEND", Buffer.alloc(0))]);
}
const photo = (job: string, token: string, stage: "before" | "during" | "after") =>
  call("POST", `/rescue/requests/${job}/photos?stage=${stage}`, token, undefined, { payload: png(stage === "before" ? 180 : 60, stage === "after" ? 170 : 90, 90), type: "image/png" });

// --- tài khoản (dùng chung cả nhóm; email đuôi example.com, số điện thoại giả) ---
const admin = await account("admin@example.com", "admin", "Quản trị Demo", "0900000001");
const dispatch = await account("dieuphoi@example.com", "staff", "Điều phối Demo", "0900000002");
const keeper = await account("thukho@example.com", "warehouse", "Thủ kho Demo", "0900000003");
const techNames = ["Nguyễn Văn An", "Trần Thị Bình", "Lê Văn Cường", "Phạm Thị Dung", "Hoàng Văn Em", "Võ Thị Phương", "Đặng Văn Giang", "Bùi Thị Hoa", "Đỗ Văn Khoa"];
const techs = await Promise.all(techNames.map((name, i) => account(`ktv${i + 1}@example.com`, "technician", name, `09100000${String(i + 1).padStart(2, "0")}`)));
const customers = await Promise.all(["Khách Demo Một", "Khách Demo Hai", "Khách Demo Ba"].map((name, i) => account(`khach${i + 1}@example.com`, "customer", name, `09200000${String(i + 1).padStart(2, "0")}`)));
const techId = async (token: string) => (await call("GET", "/me", token)).id as string;

// --- đội xe: mỗi KTV một xe, vị trí rải quanh TP.HCM ---
const spots = [[10.7769, 106.7009], [10.7626, 106.6602], [10.8012, 106.7146], [10.7540, 106.6340], [10.7883, 106.6793], [10.8231, 106.6297], [10.7327, 106.7219], [10.8494, 106.7537], [10.7995, 106.6531]];
const vans: string[] = [];
for (let i = 0; i < techs.length; i++) {
  const van = await call("POST", "/rescue-vehicles", dispatch, { name: `Xe cứu hộ ${String(i + 1).padStart(2, "0")}`, plateNumber: `51C-9${String(i + 1).padStart(2, "0")}.${10 + i}` });
  vans.push(van.id);
  await call("POST", "/duty/start", techs[i]!, { vehicleId: van.id });
  await call("POST", "/rescue-vehicles/mine/location", techs[i]!, { latitude: spots[i]![0], longitude: spots[i]![1] });
}
await call("POST", "/duty/start", dispatch, {});
await call("POST", "/duty/start", admin, {});

// --- phụ tùng và kho: nhập về chi nhánh, chuyển lên xe ---
const partList = [["BAT-45AH", "Ắc quy 45Ah", 1_500_000], ["BAT-60AH", "Ắc quy 60Ah", 1_950_000], ["TIRE-R15", "Lốp 185/65 R15", 1_350_000], ["FUSE-SET", "Bộ cầu chì", 120_000], ["COOL-1L", "Nước làm mát 1L", 95_000]] as const;
const parts: Record<string, string> = {};
for (const [sku, name, price] of partList) {
  parts[sku] = (await call("POST", "/parts", keeper, { sku, name, unitPriceVnd: price })).id;
  await call("POST", "/stock/movements", keeper, { partId: parts[sku], quantity: 20, to: "branch:q10", note: "Nhập hàng demo" });
  await call("POST", "/stock/movements", keeper, { partId: parts[sku], quantity: 8, to: "branch:thu-duc", note: "Nhập hàng demo" });
}
for (const van of vans) for (const sku of ["BAT-45AH", "FUSE-SET", "COOL-1L"]) await call("POST", "/stock/movements", keeper, { partId: parts[sku], quantity: 2, from: "branch:q10", to: `van:${van}` });
await call("POST", "/stock/movements", keeper, { partId: parts["TIRE-R15"], quantity: 1, from: "branch:thu-duc", note: "Lốp rách khi vận chuyển" }); // xuất huỷ

// --- xe của khách ---
const models = [["Toyota", "Vios", "ab"], ["Honda", "City", "ab"], ["Mazda", "CX-5", "suv"], ["Hyundai", "Accent", "ab"], ["Kia", "Seltos", "suv"], ["VinFast", "VF 5", "ab"]] as const;
let plateNo = 0;
async function car(owner: string, i = plateNo) {
  const [manufacturer, model, carSegment] = models[i % models.length]!;
  plateNo++;
  return (await call("POST", "/vehicles", owner, { plateNumber: `51A-${String(100 + plateNo)}.${String(10 + plateNo).padStart(2, "0")}`, manufacturer, model, modelYear: 2018 + (plateNo % 7), vehicleType: "car", propulsionType: model === "VF 5" ? "electric" : "gasoline", carSegment, odometer: 20_000 + plateNo * 7_300 })).id as string;
}

// --- cứu hộ: mỗi trạng thái một ca ---
const scenes = [[10.7721, 106.6983], [10.7805, 106.6950], [10.7590, 106.6800], [10.7950, 106.7210], [10.7420, 106.7020], [10.8100, 106.7090], [10.7680, 106.6430], [10.8420, 106.7700], [10.7870, 106.6650], [10.7550, 106.6650], [10.8000, 106.6600], [10.7700, 106.7050], [10.7300, 106.7150]];
let sceneNo = 0;
const repairLines = (sku: "BAT-45AH" | "FUSE-SET") => [{ kind: "labor", title: "Công kiểm tra và thay thế", quantity: 1, unitPriceVnd: 200_000 }, { kind: "travel", title: "Phí di chuyển", quantity: 1, unitPriceVnd: 100_000 },
  sku === "BAT-45AH" ? { kind: "part", title: "Ắc quy 45Ah", quantity: 1, unitPriceVnd: 1_500_000 } : { kind: "part", title: "Bộ cầu chì", quantity: 1, unitPriceVnd: 120_000 }];
async function request(owner: string, problem: string) {
  const [latitude, longitude] = scenes[sceneNo++ % scenes.length]!;
  const job = await call("POST", "/rescue/requests", owner, { vehicleId: await car(owner), problem, latitude, longitude });
  return { id: job.id as string, latitude: latitude!, longitude: longitude! };
}
/** Chạy một ca tới `until` bằng đúng các bước của KTV, điều phối và khách. */
async function run(owner: string, tech: string, problem: string, until: string, opts: { sku?: "BAT-45AH" | "FUSE-SET"; useParts?: boolean } = {}) {
  const job = await request(owner, problem);
  const at = { latitude: job.latitude + 0.0003, longitude: job.longitude };
  const step = async (status: string, fn: () => Promise<unknown>) => { await fn(); return status === until; };
  const technicianId = await techId(tech);
  if (await step("assigned", () => call("POST", `/rescue/requests/${job.id}/assign`, dispatch, { technicianId, note: "Ca gần nhất" }))) return job.id;
  if (await step("en_route", () => call("POST", `/rescue/requests/${job.id}/accept`, tech, {}))) return job.id;
  if (await step("on_site", async () => {
    await call("POST", `/rescue/requests/${job.id}/status`, tech, { status: "on_site", ...at });
    await call("POST", `/rescue/requests/${job.id}/diagnosis`, tech, { category: opts.sku === "FUSE-SET" ? "electrical" : "battery", note: opts.sku === "FUSE-SET" ? "Cháy cầu chì đề" : "Ắc quy yếu, không đề nổ", resolution: "repair", plateConfirmed: true, safetyNote: "Đã đặt biển cảnh báo" });
    await photo(job.id, tech, "before");
  })) return job.id;
  if (await step("quote_review", () => call("POST", `/rescue/requests/${job.id}/quote`, tech, { lines: repairLines(opts.sku ?? "BAT-45AH"), note: "Báo giá tại chỗ" }))) return job.id;
  if (await step("quote_sent", () => call("POST", `/rescue/requests/${job.id}/quote/review`, dispatch, { approve: true }))) return job.id;
  if (await step("in_progress", async () => {
    await call("POST", `/rescue/requests/${job.id}/quote/decision`, owner, { approve: true });
    if (opts.useParts !== false) await call("POST", `/rescue/requests/${job.id}/parts`, tech, { partId: parts[opts.sku ?? "BAT-45AH"], quantity: 1 });
    await photo(job.id, tech, "during");
  })) return job.id;
  if (await step("awaiting_acceptance", async () => {
    await photo(job.id, tech, "after");
    await call("POST", `/rescue/requests/${job.id}/result`, tech, { note: "Đã xử lý xong, xe nổ máy bình thường", ...at });
  })) return job.id;
  await call("POST", `/rescue/requests/${job.id}/acceptance`, owner, { accept: true });
  return job.id;
}
const [k1, k2, k3] = customers as [string, string, string];
const [t1, t2, t3, t4, t5, t6, t7, t8, t9] = techs as [string, string, string, string, string, string, string, string, string];

// Đã xong (để có lịch sử, thanh toán, đánh giá): KTV làm xong rồi mới nhận ca đang mở.
const paid = await run(k1, t3, "battery", "completed");
const payment = await call("POST", `/rescue/requests/${paid}/payments`, t3, { method: "cash", amountVnd: 1_800_000 });
await call("POST", `/staff/payments/${payment.payments[0].id}/confirm`, admin);
await call("POST", `/rescue/requests/${paid}/review`, k1, { stars: 5, comment: "Tới nhanh, làm gọn gàng" });
const transfer = await run(k2, t4, "wontStart", "completed", { sku: "FUSE-SET" });
await call("POST", `/rescue/requests/${transfer}/payments`, t4, { method: "transfer", amountVnd: 420_000, reference: "DEMO-CK-0001" }); // chờ admin đối soát

// Không xử lý được tại chỗ.
const stuck = await request(k3, "accident");
await call("POST", `/rescue/requests/${stuck.id}/assign`, dispatch, { technicianId: await techId(t5) });
await call("POST", `/rescue/requests/${stuck.id}/accept`, t5, {});
await call("POST", `/rescue/requests/${stuck.id}/status`, t5, { status: "on_site", note: "Khách đã đẩy xe vào lề, xác nhận qua điện thoại" });
await call("POST", `/rescue/requests/${stuck.id}/diagnosis`, t5, { category: "accident", note: "Va chạm, gãy càng trước", resolution: "tow", plateConfirmed: true });
await call("POST", `/rescue/requests/${stuck.id}/unresolved`, t5, { reason: "Cần xe kéo về xưởng, khách tự gọi bảo hiểm" });

// Khách huỷ.
const cancelled = await request(k2, "flatTire");
await call("POST", `/rescue/requests/${cancelled.id}/cancel`, k2, { note: "Đã tự thay lốp dự phòng" });

// Ca đang mở, mỗi trạng thái một KTV (mỗi KTV chỉ có một ca mở).
await run(k1, t3, "battery", "assigned");
await run(k2, t4, "outOfFuel", "en_route");
await run(k3, t5, "battery", "on_site");
await run(k1, t6, "battery", "quote_review");
await run(k2, t7, "wontStart", "quote_sent", { sku: "FUSE-SET" });
await run(k3, t8, "battery", "in_progress");
await run(k1, t9, "battery", "awaiting_acceptance");

// Chờ giao: có lịch sử KTV từ chối. ktv1 và ktv2 rảnh để thử giao việc trực tiếp.
const waiting = await request(k3, "locked");
await call("POST", `/rescue/requests/${waiting.id}/assign`, dispatch, { technicianId: await techId(t1) });
await call("POST", `/rescue/requests/${waiting.id}/decline`, t1, { reason: "Xe đang hết nhiên liệu" });

// Ca ban đêm (23:30 hôm nay, giờ VN): có phụ phí đêm, khách vẫn đang chờ.
const vnMidnightUtc = new Date(); vnMidnightUtc.setUTCHours(-7, 0, 0, 0);
clockOverride = new Date(vnMidnightUtc.getTime() + (23 * 60 + 30) * 60_000 - (vnMidnightUtc.getTime() + 7 * 3600_000 > Date.now() ? 86_400_000 : 0));
await request(k2, "towing");
clockOverride = null;

// SOS chưa xử lý.
await call("POST", "/rescue-vehicles/mine/sos", t4, { latitude: 10.7935, longitude: 106.7195, note: "Bị chặn xe, cần hỗ trợ" });

// --- lịch hẹn, báo giá sửa chữa, sổ bảo dưỡng ---
const tomorrow9 = new Date(); tomorrow9.setUTCHours(24 + 2, 0, 0, 0); // 09:00 ngày mai, giờ VN
const slot = (days: number, hour: number) => new Date(tomorrow9.getTime() + (days * 24 + hour - 9) * 3600_000).toISOString();
const bookingCar = await car(k1);
const b1 = await call("POST", "/bookings", k1, { vehicleId: bookingCar, packageId: "carAB-10k", branchId: "q10", startsAt: slot(0, 9) });
const b2 = await call("POST", "/bookings", k1, { vehicleId: bookingCar, packageId: "carAB-5k", branchId: "q7", startsAt: slot(1, 14) });
await call("POST", "/bookings", k1, { vehicleId: bookingCar, packageId: "carAB-5k", branchId: "binh-tan", startsAt: slot(2, 10) });
await call("POST", `/staff/bookings/${b1.id}/status`, dispatch, { status: "confirmed", note: "Hẹn 9h, mang theo sổ bảo dưỡng" });
await call("POST", `/bookings/${b2.id}/cancel`, k1);
await call("POST", `/vehicles/${bookingCar}/maintenance`, dispatch, { title: "Thay dầu động cơ", performedAt: new Date(Date.now() - 60 * 86_400_000).toISOString(), odometer: 25_000, intervalDays: 180, intervalKm: 5_000, costVnd: 650_000 });
const proposal = await call("POST", `/vehicles/${bookingCar}/proposals`, dispatch, { component: "Má phanh trước", condition: "Mòn còn 3 mm", severity: "attention", recommendation: "Thay trong 1.000 km tới",
  lines: [{ title: "Má phanh trước", kind: "part", quantity: 1, unitPriceVnd: 850_000 }, { title: "Công thay", kind: "labor", quantity: 1, unitPriceVnd: 200_000 }] });
await call("POST", `/vehicles/${bookingCar}/proposals`, dispatch, { component: "Lốp sau", condition: "Nứt chân gai", severity: "monitor", recommendation: "Theo dõi, thay khi mòn tới vạch",
  lines: [{ title: "Lốp 185/65 R15", kind: "part", quantity: 2, unitPriceVnd: 1_350_000 }] });
await call("POST", `/proposals/${proposal.id}/decision`, k1, { decision: "approved" });

await app.close();
await db.close();
console.log(`Đã dựng lại dữ liệu demo.
Đăng nhập (email, môi trường demo bật ALLOW_DEV_LOGIN):
  admin@example.com (quản trị) · dieuphoi@example.com (điều phối) · thukho@example.com (thủ kho)
  ktv1@example.com … ktv9@example.com (kỹ thuật viên; ktv1, ktv2 đang rảnh) · khach1@example.com … khach3@example.com (khách hàng)`);
