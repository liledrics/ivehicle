// Technician app and screen (/field): only assigned jobs, the field workflow in order (accept/decline, arrive, diagnose, quote, work, hand over,
// payment), parts within the approved quote, van position, scene photos, SOS.
import { test } from "node:test";
import assert from "node:assert/strict";
import { app, call, fieldScene, login, stockVan } from "./helpers.ts";

const jpeg = Buffer.from([0xff, 0xd8, 0xff, 0xe0, 1, 2, 3, 0xff, 0xd9]);
const upload = (job: string, token: string, stage?: string, payload = jpeg, type = "image/jpeg") =>
  app.inject({ method: "POST", url: `/rescue/requests/${job}/photos${stage ? `?stage=${stage}` : ""}`, payload, headers: { authorization: `Bearer ${token}`, "content-type": type } });
const scene = { latitude: 10.77, longitude: 106.69 }; // where fieldScene's customer is
const near = { latitude: 10.7705, longitude: 106.69 };  // ~55 m away
const battery = [{ kind: "labor", title: "Công thay ắc quy", quantity: 1, unitPriceVnd: 200_000 }, { kind: "part", title: "Ắc quy 45Ah", quantity: 1, unitPriceVnd: 1_500_000 }];

/** Accept, arrive, diagnose, photograph, quote, dispatch sends, customer approves: the job is in progress. */
async function toInProgress(s: Awaited<ReturnType<typeof fieldScene>>, lines = battery) {
  await call("POST", `/rescue/requests/${s.job.id}/accept`, s.tech, {});
  await call("POST", `/rescue/requests/${s.job.id}/status`, s.tech, { status: "on_site", ...near });
  await call("POST", `/rescue/requests/${s.job.id}/diagnosis`, s.tech, { category: "battery", note: "Ắc quy hỏng", resolution: "repair", plateConfirmed: true });
  await upload(s.job.id, s.tech, "before");
  await call("POST", `/rescue/requests/${s.job.id}/quote`, s.tech, { lines });
  await call("POST", `/rescue/requests/${s.job.id}/quote/review`, s.dispatch, { approve: true });
  return (await call("POST", `/rescue/requests/${s.job.id}/quote/decision`, s.owner, { approve: true })).body;
}

test("technician: sees only assigned jobs and works them in order to the customer's acceptance", async () => {
  const s = await fieldScene("f1");
  const { owner, dispatch, tech, job, car } = s;
  const otherTech = await login("f1-other@example.com", "technician");
  assert.equal((await call("GET", `/rescue/requests/${job.id}`, otherTech)).status, 404);
  assert.equal((await call("GET", "/rescue/requests", otherTech)).body.length, 0);
  assert.equal((await call("GET", `/vehicles/${car}`, tech)).status, 404); // no access to customers' vehicles
  assert.equal((await call("POST", `/rescue/requests/${job.id}/accept`, otherTech, {})).status, 404);
  assert.equal((await call("POST", `/rescue/requests/${job.id}/accept`, owner, {})).status, 403);
  assert.equal((await call("POST", `/rescue/requests/${job.id}/status`, tech, { status: "on_site", ...near })).status, 409); // must accept first
  assert.equal((await call("POST", `/rescue/requests/${job.id}/accept`, tech, {})).body.status, "en_route");
  assert.equal((await call("POST", `/rescue/requests/${job.id}/cancel`, tech, {})).status, 403); // technicians can't cancel

  // Arrival: within 100 m of the scene, or a reason.
  assert.equal((await call("POST", `/rescue/requests/${job.id}/status`, tech, { status: "on_site" })).status, 422);
  const far = await call("POST", `/rescue/requests/${job.id}/status`, tech, { status: "on_site", latitude: 10.78, longitude: 106.69 });
  assert.deepEqual([far.status, /cách xe 1112 m/.test(far.body.error)], [422, true]);
  const arrived = (await call("POST", `/rescue/requests/${job.id}/status`, tech, { status: "on_site", ...near })).body;
  assert.deepEqual([arrived.status, arrived.events.at(-1).latitude], ["on_site", near.latitude]);

  // Quote needs a diagnosis and a scene photo; dispatch reviews before the customer sees it.
  assert.equal((await call("POST", `/rescue/requests/${job.id}/quote`, tech, { lines: battery })).status, 409);
  await call("POST", `/rescue/requests/${job.id}/diagnosis`, tech, { category: "battery", note: "Ắc quy hỏng", resolution: "repair", plateConfirmed: true });
  assert.match((await call("POST", `/rescue/requests/${job.id}/quote`, tech, { lines: battery })).body.error, /ảnh hiện trạng/);
  assert.equal((await upload(job.id, tech, "before")).statusCode, 201);
  const quoted = (await call("POST", `/rescue/requests/${job.id}/quote`, tech, { lines: battery, note: "Thay ắc quy mới" })).body;
  assert.deepEqual([quoted.status, quoted.currentQuote.totalVnd, quoted.currentQuote.status], ["quote_review", 1_700_000, "proposed"]);
  assert.equal((await call("GET", `/rescue/requests/${job.id}`, owner)).body.currentQuote, null); // not sent yet
  assert.equal((await call("POST", `/rescue/requests/${job.id}/quote/decision`, owner, { approve: true })).status, 409);
  assert.equal((await call("POST", `/rescue/requests/${job.id}/quote/review`, tech, { approve: true })).status, 403);
  assert.equal((await call("POST", `/rescue/requests/${job.id}/quote/review`, dispatch, { approve: false })).status, 422); // reason needed
  const returned = (await call("POST", `/rescue/requests/${job.id}/quote/review`, dispatch, { approve: false, note: "Giá công cao" })).body;
  assert.deepEqual([returned.status, returned.currentQuote.status], ["on_site", "rejected"]);
  assert.equal((await call("GET", `/rescue/requests/${job.id}`, owner)).body.quotes.length, 0); // dispatch-returned drafts stay internal

  const v2 = [{ ...battery[0]!, unitPriceVnd: 150_000 }, battery[1]!];
  await call("POST", `/rescue/requests/${job.id}/quote`, tech, { lines: v2 });
  const sent = (await call("POST", `/rescue/requests/${job.id}/quote/review`, dispatch, { approve: true })).body;
  assert.deepEqual([sent.status, sent.currentQuote.version], ["quote_sent", 2]);
  assert.equal((await call("GET", `/rescue/requests/${job.id}`, owner)).body.currentQuote.totalVnd, 1_650_000);
  assert.equal((await call("POST", `/rescue/requests/${job.id}/quote/decision`, dispatch, { approve: true })).status, 422); // on behalf needs a note
  const working = (await call("POST", `/rescue/requests/${job.id}/quote/decision`, owner, { approve: true })).body;
  assert.deepEqual([working.status, working.currentQuote.status, working.amountDueVnd], ["in_progress", "approved", 1_650_000]);

  // Hand over needs an after photo; the customer accepts (or reports a problem), never the technician.
  assert.equal((await call("POST", `/rescue/requests/${job.id}/result`, tech, { note: "Đã thay ắc quy" })).status, 409);
  await upload(job.id, tech, "after");
  assert.equal((await call("POST", `/rescue/requests/${job.id}/result`, tech, { note: "Đã thay ắc quy" })).body.status, "awaiting_acceptance");
  assert.equal((await call("POST", `/rescue/requests/${job.id}/acceptance`, tech, { accept: true })).status, 403);
  assert.equal((await call("POST", `/rescue/requests/${job.id}/acceptance`, owner, { accept: false })).status, 422);
  assert.equal((await call("POST", `/rescue/requests/${job.id}/acceptance`, owner, { accept: false, note: "Đèn báo vẫn sáng" })).body.status, "in_progress");
  await call("POST", `/rescue/requests/${job.id}/result`, tech, { note: "Đã xoá lỗi" });
  const done = (await call("POST", `/rescue/requests/${job.id}/acceptance`, owner, { accept: true })).body;
  assert.deepEqual(done.events.map((e: any) => e.status), ["requested", "assigned", "en_route", "on_site", "quote_review", "on_site", "quote_review", "quote_sent", "in_progress", "awaiting_acceptance", "in_progress", "awaiting_acceptance", "completed"]);
  assert.equal(done.technician.displayName, "f1-tech@example.com");
  assert.equal((await call("POST", `/rescue/requests/${job.id}/result`, tech, { note: "x" })).status, 409);

  // Payment: recorded by the technician, confirmed by an admin.
  assert.equal(done.paymentStatus, "none");
  const paid = await call("POST", `/rescue/requests/${job.id}/payments`, tech, { method: "cash", amountVnd: 1_650_000 });
  assert.deepEqual([paid.status, paid.body.paymentStatus, paid.body.paidVnd], [201, "paid", 1_650_000]);
  const paymentId = paid.body.payments[0].id;
  assert.equal((await call("POST", `/staff/payments/${paymentId}/confirm`, dispatch)).status, 403);
  const admin = await login("f1-admin@example.com", "admin");
  assert.equal((await call("POST", `/staff/payments/${paymentId}/confirm`, admin)).status, 204);
  assert.ok((await call("GET", `/rescue/requests/${job.id}`, owner)).body.payments[0].confirmedAt);
  assert.equal((await call("POST", `/staff/payments/${paymentId}/confirm`, admin)).status, 404);
});

test("technician: decline with a reason, and unaccepted jobs time out back to the queue", async () => {
  const s = await fieldScene("f3");
  assert.equal((await call("POST", `/rescue/requests/${s.job.id}/decline`, s.tech, {})).status, 400);
  assert.deepEqual((await call("POST", `/rescue/requests/${s.job.id}/decline`, s.tech, { reason: "Xe đang hỏng" })).body, { id: s.job.id, status: "requested" });
  const declined = (await call("GET", `/rescue/requests/${s.job.id}`, s.dispatch)).body;
  assert.deepEqual([declined.status, declined.technician, declined.events.at(-1).note], ["requested", null, "Kỹ thuật viên từ chối: Xe đang hỏng"]);
  assert.equal((await call("GET", `/rescue/requests/${s.job.id}`, s.tech)).status, 404); // no longer theirs

  await call("POST", `/rescue/requests/${s.job.id}/assign`, s.dispatch, { technicianId: s.techId });
  assert.equal(await app.expireOffers(), 0); // the test clock doesn't move: still within 5 minutes
  const { db } = await import("./helpers.ts");
  await db.query("update rescue_requests set updated_at = updated_at - interval '6 minutes' where id = $1", [s.job.id]);
  assert.equal(await app.expireOffers(), 1);
  const expired = (await call("GET", `/rescue/requests/${s.job.id}`, s.dispatch)).body;
  assert.deepEqual([expired.status, expired.technician, /Quá 5 phút/.test(expired.events.at(-1).note)], ["requested", null, true]);
});

test("technician: out of scope or no contact ends the job unresolved; tow and garage alert dispatch", async () => {
  const s = await fieldScene("f4");
  await call("POST", `/rescue/requests/${s.job.id}/accept`, s.tech, {});
  await call("POST", `/rescue/requests/${s.job.id}/status`, s.tech, { status: "on_site", note: "GPS lệch, khách xác nhận đúng chỗ" }); // reason instead of distance
  await call("POST", `/rescue/requests/${s.job.id}/diagnosis`, s.tech, { category: "engine", note: "Bó máy", resolution: "out_of_scope", plateConfirmed: true });
  await upload(s.job.id, s.tech, "before");
  assert.match((await call("POST", `/rescue/requests/${s.job.id}/quote`, s.tech, { lines: battery })).body.error, /ngoài phạm vi/);
  assert.equal((await call("POST", `/rescue/requests/${s.job.id}/unresolved`, s.tech, {})).status, 400);
  const ended = (await call("POST", `/rescue/requests/${s.job.id}/unresolved`, s.tech, { reason: "Cần đại tu, khách tự gọi hãng" })).body;
  assert.equal(ended.status, "unresolved");
  assert.equal((await call("POST", `/rescue/requests/${s.job.id}/cancel`, s.dispatch, {})).status, 409); // already final
});

test("technician: parts stay within the approved quote, unused parts go back to the van, supplementary quote", async () => {
  const s = await fieldScene("f2");
  const { owner, dispatch, tech, keeper, job, van } = s;
  assert.deepEqual((await call("GET", "/rescue-vehicles", tech)).body.map((v: any) => v.id), [van.id]);
  assert.equal((await call("POST", "/rescue-vehicles/mine/location", owner, { latitude: 10.78, longitude: 106.7 })).status, 403);
  assert.equal((await call("POST", "/rescue-vehicles/mine/location", await login("f2-novan@example.com", "technician"), { latitude: 10.78, longitude: 106.7 })).status, 409);
  assert.equal((await call("POST", "/rescue-vehicles/mine/location", tech, { latitude: 10.78, longitude: 106.7 })).body.latitude, 10.78);

  const part = await stockVan(keeper, van.id, 3);
  assert.deepEqual((await call("GET", "/stock", tech)).body.map((x: any) => x.onHand), [3]); // only their van
  assert.equal((await call("POST", `/rescue/requests/${job.id}/parts`, tech, { partId: part.id, quantity: 1 })).status, 409); // not approved yet
  await call("POST", `/rescue/requests/${job.id}/accept`, tech, {});
  const onTheWay = (await call("GET", `/rescue/requests/${job.id}`, owner)).body;
  assert.deepEqual([onTheWay.rescueVehicle.latitude, onTheWay.etaMinutes], [10.78, 5]); // ~1.5 km away
  const working = await toInProgressFrom(s);
  assert.equal(working.status, "in_progress");

  assert.equal((await call("POST", `/rescue/requests/${job.id}/parts`, dispatch, { partId: part.id, quantity: 1 })).status, 403);
  assert.match((await call("POST", `/rescue/requests/${job.id}/parts`, tech, { partId: part.id, quantity: 2 })).body.error, /Vượt phần phụ tùng đã duyệt/);
  const withPart = (await call("POST", `/rescue/requests/${job.id}/parts`, tech, { partId: part.id, quantity: 1 })).body;
  assert.deepEqual([withPart.parts[0].name, withPart.parts[0].quantity, withPart.partsTotalVnd], ["Ắc quy 45Ah", 1, 1_500_000]);
  assert.deepEqual((await call("GET", "/stock", tech)).body.map((x: any) => x.onHand), [2]);

  // A second battery costs more than approved: a supplementary quote goes through dispatch and the customer again.
  await call("POST", `/rescue/requests/${job.id}/quote`, tech, { lines: [...battery, battery[1]!], note: "Cần thêm ắc quy phụ" });
  assert.equal((await call("POST", `/rescue/requests/${job.id}/quote/review`, dispatch, { approve: false, note: "Không cần" })).body.status, "in_progress"); // back to work, old quote still applies
  await call("POST", `/rescue/requests/${job.id}/quote`, tech, { lines: [...battery, battery[1]!] });
  await call("POST", `/rescue/requests/${job.id}/quote/review`, dispatch, { approve: true });
  const approved = (await call("POST", `/rescue/requests/${job.id}/quote/decision`, owner, { approve: true })).body;
  assert.deepEqual([approved.amountDueVnd, approved.quotes.filter((q: any) => q.status === "approved").length], [3_200_000, 1]);
  await call("POST", `/rescue/requests/${job.id}/parts`, tech, { partId: part.id, quantity: 1 });

  assert.equal((await call("POST", `/rescue/requests/${job.id}/parts/return`, tech, { partId: part.id, quantity: 3 })).status, 409);
  const back = (await call("POST", `/rescue/requests/${job.id}/parts/return`, tech, { partId: part.id, quantity: 1 })).body;
  assert.deepEqual([back.parts[0].quantity, back.partsTotalVnd], [1, 1_500_000]);
  assert.deepEqual((await call("GET", "/stock", tech)).body.map((x: any) => x.onHand), [2]);

  const photo = await upload(job.id, tech, "after");
  assert.equal((await upload(job.id, tech, "after", jpeg, "application/pdf")).statusCode, 415);
  assert.equal((await upload(job.id, tech, "after", Buffer.alloc(6 * 1024 * 1024))).statusCode, 413);
  const photoId = photo.json().photos.find((p: any) => p.stage === "after").id;
  const got = await app.inject({ method: "GET", url: `/rescue/requests/${job.id}/photos/${photoId}`, headers: { authorization: `Bearer ${owner}` } });
  assert.deepEqual([got.statusCode, got.headers["content-type"], got.rawPayload.equals(jpeg)], [200, "image/jpeg", true]);
  await call("POST", `/rescue/requests/${job.id}/result`, tech, { note: "Xong" });
  assert.equal((await call("GET", `/rescue/requests/${job.id}`, owner)).body.rescueVehicle, null); // stops sharing once work starts
});
const toInProgressFrom = async (s: Awaited<ReturnType<typeof fieldScene>>) => {
  await call("POST", `/rescue/requests/${s.job.id}/status`, s.tech, { status: "on_site", ...near });
  await call("POST", `/rescue/requests/${s.job.id}/diagnosis`, s.tech, { category: "battery", note: "Ắc quy hỏng", resolution: "repair", plateConfirmed: true });
  await upload(s.job.id, s.tech, "before");
  await call("POST", `/rescue/requests/${s.job.id}/quote`, s.tech, { lines: battery });
  await call("POST", `/rescue/requests/${s.job.id}/quote/review`, s.dispatch, { approve: true });
  return (await call("POST", `/rescue/requests/${s.job.id}/quote/decision`, s.owner, { approve: true })).body;
};

test("technician: SOS reaches dispatch, who resolves it", async () => {
  const s = await fieldScene("f5");
  assert.equal((await call("POST", "/rescue-vehicles/mine/sos", s.owner, {})).status, 403);
  assert.equal((await call("POST", "/rescue-vehicles/mine/sos", s.tech, { ...scene, note: "Bị đe doạ" })).status, 201);
  const open = (await call("GET", "/staff/sos", s.dispatch)).body;
  assert.deepEqual([open.length, open[0].note, open[0].jobId, open[0].latitude], [1, "Bị đe doạ", s.job.id, scene.latitude]);
  assert.equal((await call("GET", "/staff/sos", s.tech)).status, 403);
  assert.equal((await call("POST", `/staff/sos/${open[0].id}/resolve`, s.dispatch, { note: "Đã gọi công an" })).status, 204);
  assert.equal((await call("GET", "/staff/sos", s.dispatch)).body.length, 0);
});

test("dispatch accepts on the customer's behalf only with a note, and it is audited", async () => {
  const s = await fieldScene("f6");
  await toInProgress(s);
  await upload(s.job.id, s.tech, "after");
  await call("POST", `/rescue/requests/${s.job.id}/result`, s.tech, { note: "Xong" });
  assert.equal((await call("POST", `/rescue/requests/${s.job.id}/acceptance`, s.dispatch, { accept: true })).status, 422);
  assert.equal((await call("POST", `/rescue/requests/${s.job.id}/acceptance`, s.dispatch, { accept: true, note: "Khách xác nhận qua điện thoại" })).body.status, "completed");
  const admin = await login("f6-admin@example.com", "admin");
  const actions = (await call("GET", "/admin/audit", admin)).body.map((a: any) => a.action);
  assert.ok(actions.includes("acceptance.accept_on_behalf"));
});

test("technician screen is served", async () => {
  const page = await app.inject({ method: "GET", url: "/field" });
  assert.equal(page.statusCode, 200);
  assert.match(page.body, /iVehicle Kỹ thuật viên/);
});

test("phones: each side sees the other's number only while the job runs", async () => {
  const { owner, tech, dispatch, job } = await fieldScene("phone");
  assert.equal((await call("PATCH", "/me", owner, { phone: "12345" })).status, 400);
  assert.equal((await call("PATCH", "/me", owner, { phone: "0901234567" })).body.phone, "0901234567");
  assert.equal((await call("PATCH", "/me", tech, { phone: "+84912345678" })).body.displayName, "", "name untouched when only the phone changes");
  const seen = async (token: string) => (await call("GET", `/rescue/requests/${job.id}`, token)).body;
  assert.equal((await seen(owner)).technician.phone, "+84912345678");
  assert.equal((await seen(tech)).customer.phone, "0901234567");
  assert.equal((await seen(dispatch)).customer.phone, "0901234567");
  const other = await login("phone-other@example.com");
  assert.equal((await call("GET", `/rescue/requests/${job.id}`, other)).status, 404);
  await call("POST", `/rescue/requests/${job.id}/cancel`, dispatch, { note: "test" });
  const ended = await seen(owner);
  assert.equal(ended.technician.phone, null);
  assert.equal(ended.customer.phone, null);
  assert.equal((await call("PATCH", "/me", owner, { phone: "" })).body.phone, "");
});

test("technician: vehicle check on site, a mismatch needs a note and is stored with the job", async () => {
  const s = await fieldScene("f9");
  const check = (body: object) => call("POST", `/rescue/requests/${s.job.id}/vehicle-check`, s.tech, body);
  const ok = { plateMatches: true, modelMatches: true, sceneSafe: true };
  assert.equal((await check(ok)).status, 409); // not on site yet
  await call("POST", `/rescue/requests/${s.job.id}/accept`, s.tech, {});
  await call("POST", `/rescue/requests/${s.job.id}/status`, s.tech, { status: "on_site", ...near });
  assert.equal((await call("POST", `/rescue/requests/${s.job.id}/vehicle-check`, s.owner, ok)).status, 403);
  assert.equal((await check({ ...ok, modelMatches: false })).status, 422); // mismatch without a note
  const stored = (await check({ ...ok, modelMatches: false, note: "Xe là City đời cũ, khách xác nhận đúng xe" })).body;
  assert.deepEqual([stored.vehicleCheck.plateMatches, stored.vehicleCheck.modelMatches, stored.vehicleCheck.note], [true, false, "Xe là City đời cũ, khách xác nhận đúng xe"]);
  assert.equal((await check(ok)).body.vehicleCheck.modelMatches, true); // can be redone
});

test("technician web app: /ktv serves the Expo web build, deep links fall back to index.html, no path escape", async () => {
  const get = (url: string) => app.inject({ method: "GET", url });
  assert.equal((await get("/ktv")).statusCode, 302);
  const home = await get("/ktv/");
  assert.equal(home.statusCode, 200);
  assert.match(home.body, /\/ktv\/_expo\/static\/js\/web\//);
  assert.equal((await get("/ktv/jobs/123")).body, home.body);
  assert.equal((await get("/ktv/../package.json")).statusCode, 404);
  assert.equal((await get("/ktv/%2e%2e/package.json")).statusCode, 404);
});
