// Shared test setup: each test file gets its own in-memory database and app (node --test runs files in separate processes).
import { after, before } from "node:test";
import { generateKeyPair } from "jose";
import { buildApp } from "../src/app.ts";
import { connect, migrate, type Db } from "../src/db.ts";
import type { PushDevice, PushMessage } from "../src/push.ts";

// Wednesday 14/10/2026 09:30 in Vietnam (UTC+7).
export const now = new Date(Date.UTC(2026, 9, 14, 2, 30));
export const vnSlot = (day: number, hour: number) => new Date(Date.UTC(2026, 9, day, hour - 7)).toISOString();
export const sessionSecret = "test-secret-that-is-at-least-32-characters";

export let db: Db;
export let app: ReturnType<typeof buildApp>;
export let applePrivateKey: CryptoKey;
/** Every push the app tried to send; tokens starting with "dead" are reported gone by the fake APNs. */
export const pushes: { device: PushDevice; message: PushMessage }[] = [];
/** Every Web Push to a console; endpoints containing "dead" are reported gone. */
export const webPushes: { endpoint: string; message: PushMessage }[] = [];
const fakeWebPush = async (sub: { endpoint: string }, message: PushMessage) => { webPushes.push({ endpoint: sub.endpoint, message }); return sub.endpoint.includes("dead") ? "gone" as const : "sent" as const; };
const fakePush = async (device: PushDevice, message: PushMessage) => { pushes.push({ device, message }); return device.token.startsWith("dead") ? "gone" as const : "sent" as const; };

before(async () => {
  db = await connect(process.env.TEST_DATABASE_URL ?? "pglite:memory"); // TEST_DATABASE_URL: a fresh, empty Postgres, to test races with real row locks
  await migrate(db);
  await migrate(db); // idempotent
  const { publicKey, privateKey } = await generateKeyPair("RS256");
  applePrivateKey = privateKey;
  app = buildApp({ db, sessionSecret, appleBundleId: "com.ivehicle.customer", allowDevLogin: true, appleKeys: async () => publicKey, now: () => now, push: fakePush, webPush: { publicKey: "test-vapid-public-key", send: fakeWebPush }, escalateToAdminAfterMin: 10, testLogin: { email: "fixed@example.com, fixed2@example.com", code: "1" } });
});
after(async () => { await app.close(); await db.close(); });

export async function call(method: string, url: string, token?: string, payload?: unknown) {
  const res = await app.inject({ method: method as any, url, payload: payload as any, headers: token ? { authorization: `Bearer ${token}` } : {} });
  return { status: res.statusCode, body: res.body ? res.json() : undefined };
}
export async function login(email: string, role?: "staff" | "warehouse" | "technician" | "admin") { return (await call("POST", "/auth/dev", undefined, { email, role })).body.token as string; }
export const city = { plateNumber: "51a-123.45", manufacturer: "Honda", model: "City RS", modelYear: 2022, vehicleType: "car", propulsionType: "gasoline", carSegment: "ab", odometer: 28_450 };

/** A customer with a car, a technician on shift driving a van, dispatch on shift, a warehouse keeper, and a battery job already assigned to the technician. `tag` keeps emails and plates unique. */
export async function fieldScene(tag: string) {
  const owner = await login(`${tag}-owner@example.com`), dispatch = await login(`${tag}-dispatch@example.com`, "staff"), tech = await login(`${tag}-tech@example.com`, "technician");
  const keeper = await login(`${tag}-keeper@example.com`, "warehouse");
  const techId = (await call("GET", "/me", tech)).body.id as string;
  const car = (await call("POST", "/vehicles", owner, city)).body.id as string;
  const van = (await call("POST", "/rescue-vehicles", dispatch, { name: `Xe kéo ${tag}`, plateNumber: `51C-${tag}` })).body;
  await call("POST", "/duty/start", tech, { vehicleId: van.id });
  await call("POST", "/duty/start", dispatch, {});
  const job = (await call("POST", "/rescue/requests", owner, { vehicleId: car, problem: "battery", latitude: 10.77, longitude: 106.69 })).body;
  await call("POST", `/rescue/requests/${job.id}/assign`, dispatch, { technicianId: techId });
  return { owner, dispatch, tech, keeper, techId, car, van, job };
}

/** Puts `quantity` of a new part in the van (received at Quận 10, then transferred). */
export async function stockVan(keeper: string, vanId: string, quantity: number, sku = "BAT-45AH") {
  const part = (await call("POST", "/parts", keeper, { sku, name: "Ắc quy 45Ah", unitPriceVnd: 1_500_000 })).body;
  await call("POST", "/stock/movements", keeper, { partId: part.id, quantity, to: "branch:q10" });
  await call("POST", "/stock/movements", keeper, { partId: part.id, quantity, from: "branch:q10", to: `van:${vanId}` });
  return part;
}

/** Starts the app on a random local port (for the live stream, which inject can't hold open). */
export async function listen() {
  if (!app.server.listening) await app.listen({ port: 0, host: "127.0.0.1" });
  return `http://127.0.0.1:${(app.server.address() as any).port}`;
}
/** Reads a server-sent event stream until `until` matches (or `ms` passes), then closes it. */
export async function readStream(response: Response, until: RegExp, ms = 2000) {
  const reader = response.body!.getReader(), decoder = new TextDecoder();
  let text = "";
  const deadline = Date.now() + ms;
  while (!until.test(text) && Date.now() < deadline) {
    const chunk = await Promise.race([reader.read(), new Promise<null>((r) => setTimeout(() => r(null), deadline - Date.now()))]);
    if (!chunk || chunk.done) break;
    text += decoder.decode(chunk.value);
  }
  await reader.cancel();
  return text;
}
