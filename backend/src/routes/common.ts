// Used by all three apps: sign-in, account, catalogue, reading/following/cancelling rescue jobs, photos, and the field/console read views.
import type { ServerResponse } from "node:http";
import type { FastifyRequest } from "fastify";
import { hashSignInCode, verifyAppleToken } from "../auth.ts";
import { branches, packages, type ServiceClass } from "../catalog.ts";
import { ownerCancellable, staffCancellable } from "../rescueFlow.ts";
import { sendWeb, HttpError, idParams, isStaff, isWarehouse, type JobRequest, jobStatusTitle, notFound, type Role, text, toPart, toUser, toVan, uuid, type Ctx } from "../core.ts";

export function commonRoutes(ctx: Ctx) {
  const { authenticate, upsertUser, jobSelect, jobRow, jobJSON, jobChanged, notices, changeJob, moveJob, noteBody, requireTechnician, vanSelect, requireFieldStaff, audit, app, options, db, now, sessions } = ctx;

  app.get("/health", async () => ({ ok: true, devLogin: options.allowDevLogin }));

  // --- auth ---
  app.post("/auth/apple", { schema: { body: { type: "object", required: ["identityToken"], additionalProperties: false, properties: { identityToken: text(4000), displayName: { type: "string", maxLength: 100 } } } } },
    async (request: FastifyRequest<{ Body: { identityToken: string; displayName?: string } }>) => {
      let identity;
      try { identity = await verifyAppleToken(request.body.identityToken, options.appleBundleId, options.appleKeys); } catch { throw new HttpError(401, "Token Apple không hợp lệ"); }
      return upsertUser("apple_sub", identity.sub, identity.email ?? null, request.body.displayName ?? "");
    });

  app.post("/auth/dev", { schema: { body: { type: "object", required: ["email"], additionalProperties: false, properties: { email: { type: "string", format: "email", maxLength: 200 }, role: { enum: ["customer", "staff", "warehouse", "technician", "admin"] } } } } },
    async (request: FastifyRequest<{ Body: { email: string; role?: Role } }>) => {
      if (!options.allowDevLogin) throw notFound();
      const email = request.body.email.toLowerCase();
      const session = await upsertUser("email", email, email, "");
      if (request.body.role && request.body.role !== session.user.role) {
        await db.query("update users set role = $2 where id = $1", [session.user.id, request.body.role]);
        session.user.role = request.body.role;
      }
      return session;
    });

  // Giới hạn đăng nhập sai theo IP: 5 lần/mã chưa đủ khi dò hàng loạt email. Sai quá LOGIN_FAILS_PER_IP trong LOGIN_WINDOW_MS thì chặn tới hết cửa sổ.
  // shortcut: đếm trong bộ nhớ một tiến trình (khởi động lại là xoá); chuyển sang bảng Postgres khi chạy nhiều server.
  const LOGIN_FAILS_PER_IP = 10, LOGIN_WINDOW_MS = 15 * 60_000;
  const loginFails = new Map<string, number[]>();
  const recentFails = (ip: string) => {
    const since = now().getTime() - LOGIN_WINDOW_MS;
    const list = (loginFails.get(ip) ?? []).filter((t) => t > since);
    if (list.length) loginFails.set(ip, list); else loginFails.delete(ip);
    return list;
  };

  /** Garage accounts sign in with the one-time code an admin gave them; each try counts, 5 per code. */
  app.post("/auth/code", { schema: { body: { type: "object", required: ["email", "code"], additionalProperties: false, properties: { email: { type: "string", format: "email", maxLength: 200 }, code: text(20) } } } },
    async (request: FastifyRequest<{ Body: { email: string; code: string } }>) => {
      if (recentFails(request.ip).length >= LOGIN_FAILS_PER_IP) throw new HttpError(429, "Sai mã quá nhiều lần. Thử lại sau 15 phút.");
      const fail = () => { loginFails.set(request.ip, [...recentFails(request.ip), now().getTime()]); return new HttpError(401, "Mã đăng nhập không đúng hoặc đã hết hạn"); };
      const fixed = options.testLogin, email = request.body.email.toLowerCase();
      // TEST_LOGIN_EMAIL có thể là nhiều email, cách nhau bằng dấu phẩy: mọi tài khoản đó dùng chung một mã.
      if (fixed && fixed.email.split(",").map((e) => e.trim().toLowerCase()).includes(email) && request.body.code === fixed.code) {
        const row = (await db.query("select * from users where email = $1 and role <> 'customer'", [email])).rows[0];
        if (row) { const user = toUser(row); return { token: await sessions.issue(user.id), user }; }
      }
      const { rows } = await db.query(
        `update sign_in_codes c set attempts = attempts + 1 from users u
         where u.id = c.user_id and u.email = $1 and c.attempts < 5 and c.expires_at > $2 returning c.user_id, c.code_hash`, [request.body.email.toLowerCase(), now()]);
      if (rows[0]?.code_hash !== hashSignInCode(request.body.code)) throw fail();
      await db.query("delete from sign_in_codes where user_id = $1", [rows[0]!.user_id]);
      const user = toUser((await db.query("select * from users where id = $1", [rows[0]!.user_id])).rows[0]!);
      return { token: await sessions.issue(user.id), user };
    });

  app.get("/me", { preHandler: authenticate }, async (request) => request.user);

  /** The app registers this iPhone for push after sign-in; a token moves to whoever signs in on that phone. */
  app.post("/me/devices", { preHandler: authenticate, schema: { body: { type: "object", additionalProperties: false, required: ["token", "environment"], properties: { token: { type: "string", pattern: "^[0-9a-f]{64,200}$" }, environment: { enum: ["sandbox", "production"] } } } } },
    async (request: FastifyRequest<{ Body: { token: string; environment: string } }>, reply) => {
      await db.query(`insert into push_devices (token, user_id, environment, updated_at) values ($1, $2, $3, $4)
        on conflict (token) do update set user_id = excluded.user_id, environment = excluded.environment, updated_at = excluded.updated_at`, [request.body.token, request.user.id, request.body.environment, now()]);
      return reply.status(204).send();
    });
  /** Sign-out: this phone stops getting the account's notifications. */
  app.delete("/me/devices/:token", { preHandler: authenticate, schema: { params: { type: "object", required: ["token"], properties: { token: { type: "string", pattern: "^[0-9a-f]{64,200}$" } } } } },
    async (request: FastifyRequest<{ Params: { token: string } }>, reply) => {
      await db.query("delete from push_devices where token = $1 and user_id = $2", [request.params.token, request.user.id]);
      return reply.status(204).send();
    });

  // Vietnamese mobile or landline as typed by the user: 0 or +84, then 9–10 digits; "" clears it.
  const phone = { type: "string", pattern: "^$|^(0|\\+84)[0-9]{9,10}$" } as const;
  app.patch("/me", { preHandler: authenticate, schema: { body: { type: "object", additionalProperties: false, minProperties: 1, properties: { displayName: { type: "string", maxLength: 100 }, phone } } } },
    async (request: FastifyRequest<{ Body: { displayName?: string; phone?: string } }>) => {
      const { displayName, phone } = request.body;
      return toUser((await db.query("update users set display_name = coalesce($2, display_name), phone = coalesce($3, phone) where id = $1 returning *",
        [request.user.id, displayName?.trim() ?? null, phone ?? null])).rows[0]!);
    });

  /** Deletes the account and, through cascades, its vehicles, records, bookings and AI usage rows (App Store guideline 5.1.1(v)). */
  app.delete("/me", { preHandler: authenticate }, async (request, reply) => {
    await db.query("delete from users where id = $1", [request.user.id]);
    return reply.status(204).send();
  });

  // --- catalogue (public) ---
  app.get("/catalog/packages", { schema: { querystring: { type: "object", properties: { serviceClass: { enum: ["motorbike", "electricMotorbike", "carAB", "carCD", "carSUV"] } } } } },
    async (request: FastifyRequest<{ Querystring: { serviceClass?: ServiceClass } }>) =>
      request.query.serviceClass ? packages.filter((p) => p.serviceClass === request.query.serviceClass) : packages);
  app.get("/catalog/branches", async () => branches);

  app.get("/rescue/requests", { preHandler: authenticate, schema: { querystring: { type: "object", properties: { status: { enum: Object.keys(jobStatusTitle) } } } } },
    async (request: FastifyRequest<{ Querystring: { status?: string } }>) => {
      const user = request.user;
      const scope = isStaff(user) ? "$1::uuid is not null" /* every job; still binds $1 */ : user.role === "technician" ? "j.technician_id = $1" : "v.owner_id = $1";
      const { rows } = await db.query(`${jobSelect} where ${scope} and ($2::text is null or j.status = $2) order by j.created_at desc limit 100`, [user.id, request.query.status ?? null]);
      // shortcut: one events query per job (≤ 100); batch it if dispatch lists get slow
      return Promise.all(rows.map((r) => jobJSON(r, user)));
    });

  app.get("/rescue/requests/:id", { preHandler: authenticate, schema: { params: idParams } },
    async (request: JobRequest) => jobJSON(await jobRow(request.user, request.params.id), request.user));

  app.post("/rescue/requests/:id/cancel", { preHandler: authenticate, schema: { params: idParams, body: noteBody } },
    async (request: JobRequest) => {
      const user = request.user;
      // Owners can cancel until a technician is on the way; dispatch can cancel any open job. Technicians can't cancel.
      const from = isStaff(user) ? staffCancellable : ownerCancellable;
      const job = await moveJob(user, request.params.id, "cancelled", (job) => { if (!isStaff(user) && job.owner_id !== user.id) throw new HttpError(403, "Không có quyền hủy việc này"); }, { from, note: request.body?.note });
      if (isStaff(user)) await audit(db, user, "job.cancel", job.vehicle.plateNumber, request.body?.note ?? "");
      return job;
    });

  /** Live updates (server-sent events): each change to a job the caller can see arrives as `data: <job JSON>`. */
  const streams = new Set<ServerResponse>();
  app.addHook("preClose", async () => { for (const stream of streams) stream.end(); });
  app.get("/rescue/stream", { preHandler: authenticate }, async (request, reply) => {
    const user = request.user;
    reply.hijack();
    const stream = reply.raw;
    stream.writeHead(200, { "content-type": "text/event-stream", "cache-control": "no-cache", "x-accel-buffering": "no" });
    stream.write(": connected\n\n");
    const send = async (id: string) => {
      try { stream.write(`data: ${JSON.stringify(await jobJSON(await jobRow(user, id), user))}\n\n`); } catch { /* not this caller's job */ }
    };
    const ping = setInterval(() => stream.write(": ping\n\n"), 25_000); // keeps proxies and the app's idle timeout from closing it
    // Notices go to dispatch and to the vehicle's owner, never back to whoever made the change. Old app builds skip them (not a job).
    // Notices without a vehicle (SOS, jobs needing dispatch) are for dispatch only.
    const notice = async (n: { actorId: string; vehicleId: string | null; kind: string; text: string }) => {
      if (n.actorId === user.id) return;
      try {
        if (!isStaff(user) && (!n.vehicleId || (await db.query("select owner_id from vehicles where id = $1", [n.vehicleId])).rows[0]?.owner_id !== user.id)) return;
        stream.write(`data: ${JSON.stringify({ notice: n.kind, vehicleId: n.vehicleId, text: n.text })}\n\n`);
      } catch { /* vehicle gone or stream closed */ }
    };
    jobChanged.on("job", send);
    notices.on("notice", notice);
    streams.add(stream);
    request.raw.on("close", () => { clearInterval(ping); jobChanged.off("job", send); notices.off("notice", notice); streams.delete(stream); });
  });

  app.addContentTypeParser(["image/jpeg", "image/png", "image/heic"], { parseAs: "buffer", bodyLimit: 5 * 1024 * 1024 }, (_request, body, done) => done(null, body));
  /** The owner and the assigned technician can add photos (raw image body, ≤ 5 MB, ≤ 20 per job) until the job is cancelled. */
  // `stage`: before (scene on arrival), during, after (finished work) — the technician's before/after photos gate quoting and handing over.
  app.post("/rescue/requests/:id/photos", { preHandler: authenticate, schema: { params: idParams, querystring: { type: "object", properties: { stage: { enum: ["before", "during", "after"] } } } } },
    async (request: FastifyRequest<{ Params: { id: string }; Querystring: { stage?: string }; Body: Buffer }>, reply) => {
    const user = request.user, contentType = request.headers["content-type"]?.split(";")[0];
    const stage = user.role === "technician" ? request.query.stage ?? "during" : "during";
    if (!Buffer.isBuffer(request.body) || !request.body.length) throw new HttpError(415, "Gửi ảnh JPEG, PNG hoặc HEIC");
    const job = await changeJob(user, request.params.id, async (tx, job) => {
      if (job.owner_id !== user.id && !(user.role === "technician" && job.technician_id === user.id)) throw new HttpError(403, "Chỉ chủ xe hoặc kỹ thuật viên được giao");
      if (["cancelled", "completed", "unresolved"].includes(job.status)) throw new HttpError(409, "Việc đã kết thúc");
      if ((await tx.query("select count(*)::int as n from rescue_photos where job_id = $1", [job.id])).rows[0]!.n >= 20) throw new HttpError(409, "Mỗi việc tối đa 20 ảnh");
      await tx.query("insert into rescue_photos (job_id, content_type, data, actor_id, created_at, stage) values ($1, $2, $3, $4, $5, $6)", [job.id, contentType, request.body, user.id, now(), stage]);
    });
    return reply.status(201).send(job);
  });

  app.get("/rescue/requests/:id/photos/:photoId", { preHandler: authenticate, schema: { params: { type: "object", required: ["id", "photoId"], properties: { id: uuid, photoId: uuid } } } },
    async (request: FastifyRequest<{ Params: { id: string; photoId: string } }>, reply) => {
      await jobRow(request.user, request.params.id);
      const photo = (await db.query("select content_type, data from rescue_photos where id = $1 and job_id = $2", [request.params.photoId, request.params.id])).rows[0];
      if (!photo) throw notFound();
      return reply.type(photo.content_type).header("cache-control", "private, max-age=86400").send(Buffer.from(photo.data));
    });

  app.get("/rescue-vehicles", { preHandler: authenticate }, async (request) => {
    const all = isStaff(request.user) || isWarehouse(request.user);
    if (!all) requireTechnician(request.user);
    const mine = !all;
    return (await db.query(`${vanSelect} ${mine ? "where rv.technician_id = $1" : "where $1::uuid is not null"} order by rv.name`, [request.user.id])).rows.map(toVan);
  });

  app.get("/parts", { preHandler: authenticate }, async (request) => {
    if (!isWarehouse(request.user)) requireFieldStaff(request.user);
    return (await db.query("select * from parts order by name")).rows.map(toPart);
  });

  /** Stock on hand per part and location. Technicians only see their own van. */
  app.get("/stock", { preHandler: authenticate, schema: { querystring: { type: "object", properties: { location: text(60) } } } },
    async (request: FastifyRequest<{ Querystring: { location?: string } }>) => {
      let location = request.query.location ?? null;
      if (!isStaff(request.user) && !isWarehouse(request.user)) {
        requireTechnician(request.user);
        const van = (await db.query("select id from rescue_vehicles where technician_id = $1", [request.user.id])).rows[0];
        if (!van) return [];
        location = `van:${van.id}`;
      }
      const { rows } = await db.query(
        `select p.*, m.location, sum(m.quantity)::int as on_hand from stock_movements m join parts p on p.id = m.part_id
         where ($1::text is null or m.location = $1) group by p.id, m.location having sum(m.quantity) <> 0 order by m.location, p.name`, [location]);
      return rows.map((r) => ({ part: toPart(r), location: r.location, onHand: r.on_hand }));
    });

  /** Assets shared by the console and technician pages. */
  app.get("/web/:file", { schema: { params: { type: "object", required: ["file"], properties: { file: { enum: ["shared.js", "shared.css", "console.css"] } } } } },
    async (request: FastifyRequest<{ Params: { file: string } }>, reply) => sendWeb(reply, request.params.file));
  /** Be Vietnam Pro, the app's typeface, self-hosted (SIL OFL, see public/fonts/OFL.txt). */
  app.get("/web/fonts/:file", { schema: { params: { type: "object", required: ["file"], properties: { file: { enum: ["BeVietnamPro-Regular.ttf", "BeVietnamPro-Medium.ttf", "BeVietnamPro-SemiBold.ttf"] } } } } },
    async (request: FastifyRequest<{ Params: { file: string } }>, reply) => sendWeb(reply.header("cache-control", "public, max-age=604800"), `fonts/${request.params.file}`));
}
