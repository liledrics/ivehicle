import { readFile } from "node:fs/promises";
import { gemini } from "./ai.ts";
import { apns } from "./push.ts";
import { webPushSender } from "./webPush.ts";
import { demoClock } from "./demoClock.ts";
import { buildApp } from "./app.ts";
import { connect, migrate } from "./db.ts";

// Ô nhập biến trên Render cho xuống dòng: "true\n" hay mã có dấu cách thừa sẽ không khớp. Bỏ khoảng trắng hai đầu mọi biến trước khi đọc.
for (const [name, value] of Object.entries(process.env)) if (value !== undefined) process.env[name] = value.trim();

const env = (name: string, fallback?: string) => {
  const value = process.env[name] ?? fallback;
  if (value === undefined || value === "") throw new Error(`Missing environment variable ${name} (see .env.example)`);
  return value;
};

// production: không có DATABASE_URL thì dừng, không âm thầm ghi vào đĩa tạm (mất dữ liệu mỗi lần deploy).
const db = await connect(env("DATABASE_URL", process.env.NODE_ENV === "production" ? undefined : "pglite:./data/dev"));
await migrate(db);
const app = buildApp({
  db,
  sessionSecret: env("SESSION_SECRET"),
  appleBundleId: env("APPLE_BUNDLE_ID", "com.ivehicle.customer"),
  allowDevLogin: process.env.ALLOW_DEV_LOGIN === "true",
  ai: process.env.GEMINI_API_KEY
    ? gemini(process.env.GEMINI_API_KEY, (process.env.GEMINI_MODELS ?? "gemini-3.5-flash,gemini-3.5-flash-lite,gemini-flash-latest").split(",").map((m) => m.trim()).filter(Boolean))
    : undefined,
  aiHourlyLimit: Number(process.env.AI_HOURLY_LIMIT ?? 30),
  // Push needs all three; the key file stays on the server (never in the app or in git).
  push: process.env.APNS_KEY_FILE && process.env.APNS_KEY_ID && process.env.APNS_TEAM_ID
    ? apns({ keyPem: await readFile(process.env.APNS_KEY_FILE, "utf8"), keyId: process.env.APNS_KEY_ID, teamId: process.env.APNS_TEAM_ID, topic: env("APPLE_BUNDLE_ID", "com.ivehicle.customer") })
    : undefined,
  // Web Push tới console: tạo khoá một lần bằng `npx web-push generate-vapid-keys`; khoá riêng chỉ nằm trong .env của máy chủ.
  webPush: process.env.VAPID_PUBLIC_KEY && process.env.VAPID_PRIVATE_KEY && process.env.VAPID_SUBJECT
    ? { publicKey: process.env.VAPID_PUBLIC_KEY, send: webPushSender({ publicKey: process.env.VAPID_PUBLIC_KEY, privateKey: process.env.VAPID_PRIVATE_KEY, subject: process.env.VAPID_SUBJECT }) }
    : undefined,
  // Tài khoản thử: TEST_LOGIN_EMAIL + TEST_LOGIN_CODE (mã cố định, dùng lại được). Tài khoản phải là tài khoản gara đã có.
  testLogin: process.env.TEST_LOGIN_EMAIL && process.env.TEST_LOGIN_CODE ? { email: process.env.TEST_LOGIN_EMAIL, code: process.env.TEST_LOGIN_CODE } : undefined,
  trustProxy: process.env.TRUST_PROXY === "true",
  now: demoClock(process.env), // undefined = giờ thật; chỉ môi trường demo mới lệch được giờ
  logger: true,
});
if (process.env.DEMO_CLOCK_OFFSET_MIN && process.env.DEMO_CLOCK_OFFSET_MIN !== "0") app.log.warn({ offsetMin: Number(process.env.DEMO_CLOCK_OFFSET_MIN) }, "DEMO clock: server time is shifted (demo only)");
if (process.env.TEST_LOGIN_EMAIL && process.env.TEST_LOGIN_CODE) app.log.warn("TEST_LOGIN is on: one garage account signs in with a fixed code. Remove TEST_LOGIN_* before real use.");
if (process.env.ALLOW_DEV_LOGIN === "true") app.log.warn("ALLOW_DEV_LOGIN is on: anyone can sign in with just an email. Never enable this in production.");

// SIGHUP: closing the terminal tab; PGlite must close cleanly or its data dir can be left unreadable.
for (const signal of ["SIGINT", "SIGTERM", "SIGHUP"]) process.once(signal, async () => { await app.close(); await db.close(); process.exit(0); });
await app.listen({ port: Number(process.env.PORT ?? 8080), host: process.env.HOST ?? "0.0.0.0" });
