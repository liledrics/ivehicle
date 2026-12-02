// Ca trực: vào ca / hết ca, chọn xe theo ca, không hết ca khi còn việc, quản trị buộc kết thúc ca.
import { test } from "node:test";
import assert from "node:assert/strict";
import { app, call, db, fieldScene, login } from "./helpers.ts";

test("duty: technician starts a shift with a free van, one van per technician, ends it", async () => {
  const dispatch = await login("d1-dispatch@example.com", "staff"), owner = await login("d1-owner@example.com");
  const a = await login("d1-a@example.com", "technician"), b = await login("d1-b@example.com", "technician");
  const van = (await call("POST", "/rescue-vehicles", dispatch, { name: "Xe D1", plateNumber: "51C-D1" })).body;

  assert.equal((await call("GET", "/duty", owner)).status, 403);
  const off = (await call("GET", "/duty", a)).body;
  assert.equal(off.onDutySince, null);
  assert.equal(off.freeVehicles.some((v: any) => v.id === van.id), true);

  assert.equal((await call("POST", "/duty/start", a, {})).status, 422); // a technician must pick a van
  const on = (await call("POST", "/duty/start", a, { vehicleId: van.id })).body;
  assert.notEqual(on.onDutySince, null);
  assert.equal(on.vehicle.id, van.id);
  assert.equal((await call("POST", "/duty/start", a, { vehicleId: van.id })).status, 409); // already on shift

  const taken = await call("POST", "/duty/start", b, { vehicleId: van.id });
  assert.deepEqual([taken.status, taken.body.error], [409, "Xe này đã có kỹ thuật viên khác chọn trong ca"]);
  assert.equal((await call("GET", "/duty", b)).body.freeVehicles.some((v: any) => v.id === van.id), false);

  const ended = (await call("POST", "/duty/end", a)).body;
  assert.deepEqual([ended.onDutySince, ended.vehicle], [null, null]);
  assert.equal((await call("POST", "/duty/end", a)).status, 409);
  assert.equal((await call("POST", "/duty/start", b, { vehicleId: van.id })).status, 200); // the van is free again
  const shifts = (await db.query("select ended_at from duty_shifts where vehicle_id = $1 order by started_at, ended_at nulls last", [van.id])).rows;
  assert.deepEqual(shifts.map((s) => s.ended_at === null), [false, true]);
});

test("duty: two technicians racing for the same van, only one gets it", async () => {
  const dispatch = await login("d2-dispatch@example.com", "staff");
  const techs = await Promise.all(["x", "y", "z"].map((t) => login(`d2-${t}@example.com`, "technician")));
  const van = (await call("POST", "/rescue-vehicles", dispatch, { name: "Xe D2", plateNumber: "51C-D2" })).body;
  const results = await Promise.all(techs.map((t) => call("POST", "/duty/start", t, { vehicleId: van.id })));
  assert.deepEqual(results.map((r) => r.status).sort(), [200, 409, 409]);
});

test("duty: no ending a shift with an open job; dispatch shifts need no van; admin can force-end", async () => {
  const s = await fieldScene("d3");
  const blocked = await call("POST", "/duty/end", s.tech);
  assert.equal(blocked.status, 409);
  assert.match(blocked.body.error, /^Còn việc đang mở \(51A-123\.45\)/);

  assert.equal((await call("POST", "/duty/start", await login("d3-dispatch2@example.com", "staff"), { vehicleId: s.van.id })).status, 422);
  assert.equal((await call("GET", "/duty", s.dispatch)).body.vehicle, null); // dispatch is on shift without a van

  const admin = await login("d3-admin@example.com", "admin");
  assert.equal((await call("POST", `/admin/users/${s.techId}/end-duty`, s.dispatch)).status, 403);
  assert.equal((await call("POST", `/admin/users/${s.techId}/end-duty`, admin)).status, 204);
  assert.equal((await call("GET", "/duty", s.tech)).body.onDutySince, null);
  assert.equal((await call("GET", "/rescue-vehicles", s.dispatch)).body.find((v: any) => v.id === s.van.id).technicianId, null);
  assert.equal((await db.query("select count(*)::int as n from audit_log where action = 'duty.forceEnd'")).rows[0]!.n, 1);
});

test("test login: a fixed code works only for that existing garage account", async () => {
  const code = (email: string, c: string) => call("POST", "/auth/code", undefined, { email, code: c });
  assert.equal((await code("fixed@example.com", "1")).status, 401); // no account yet
  await login("fixed@example.com"); // a customer account is not enough
  assert.equal((await code("fixed@example.com", "1")).status, 401);
  await login("fixed@example.com", "admin");
  const ok = await code("FIXED@example.com", "1");
  assert.deepEqual([ok.status, ok.body.user.role], [200, "admin"]);
  assert.equal((await code("fixed@example.com", "1")).status, 200); // reusable
  assert.equal((await code("fixed@example.com", "2")).status, 401);
  assert.equal((await code("other@example.com", "1")).status, 401);
  await login("fixed2@example.com", "technician");
  assert.equal((await code("fixed2@example.com", "1")).body.user.role, "technician"); // a second listed account shares the code
});

test("sign-in codes: 10 wrong tries from one IP lock that IP out for 15 minutes, other IPs are unaffected", async () => {
  const tryCode = (ip: string, code = "WRONG") => app.inject({ method: "POST", url: "/auth/code", remoteAddress: ip, payload: { email: "nobody@example.com", code } });
  for (let i = 0; i < 10; i++) assert.equal((await tryCode("10.0.0.9")).statusCode, 401);
  const locked = await tryCode("10.0.0.9");
  assert.deepEqual([locked.statusCode, locked.json().error], [429, "Sai mã quá nhiều lần. Thử lại sau 15 phút."]);
  assert.equal((await tryCode("10.0.0.10")).statusCode, 401); // another IP still gets a normal answer
});
