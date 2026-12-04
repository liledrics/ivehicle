// Technician app and screen (/field): accept or decline, travel, arrive, diagnose, quote, work with parts from the van, hand over, record payment; van position and SOS.
import { randomUUID } from "node:crypto";
import type { FastifyRequest } from "fastify";
import { sendWeb, HttpError, idParams, type Coordinates, type JobRequest, toVan, text, uuid, vnd, type Ctx, type User } from "../core.ts";
import type { Queryable, Row } from "../db.ts";
import { ACCEPT_TIMEOUT_MS, ARRIVAL_RADIUS_M, distanceMeters, quotePartsTotal, quoteTotal, type QuoteLine } from "../rescueFlow.ts";

const optionalCoordinates = { latitude: { type: "number", minimum: -90, maximum: 90 }, longitude: { type: "number", minimum: -180, maximum: 180 } } as const;
const at = (b: { latitude?: number; longitude?: number } | undefined): Coordinates | undefined =>
  b?.latitude != null && b.longitude != null ? { latitude: b.latitude, longitude: b.longitude } : undefined;
export const diagnosisCategories = ["battery", "tire", "fuel", "engine", "electrical", "lockout", "accident", "other"] as const;

export function fieldRoutes(ctx: Ctx) {
  const { authenticate, logActivity, jobChanged, changeJob, moveJob, assignedTechnician, coordinates, requireTechnician, requireStaff, requireAdmin, alertDispatch, raiseAlert, audit, lockPart, takeStock, app, db, now } = ctx;
  const plate = (job: Row) => job.plate_number as string;
  const vanOf = async (tx: Queryable, user: User) => {
    const van = (await tx.query("select id from rescue_vehicles where technician_id = $1", [user.id])).rows[0];
    if (!van) throw new HttpError(409, "Bạn chưa được gán xe cứu hộ");
    return van.id as string;
  };
  const approvedQuote = async (tx: Queryable, jobId: string) => (await tx.query("select * from rescue_quotes where job_id = $1 and status = 'approved'", [jobId])).rows[0];
  const hasPhoto = async (tx: Queryable, jobId: string, stage: string) => (await tx.query("select 1 from rescue_photos where job_id = $1 and stage = $2 limit 1", [jobId, stage])).rows.length > 0;
  const netUsed = async (tx: Queryable, jobId: string, partId?: string) => (await tx.query(
    `select coalesce(-sum(quantity * unit_price_vnd), 0)::int as value, coalesce(-sum(quantity) filter (where part_id = $2), 0)::int as quantity
     from stock_movements where job_id = $1 and reason in ('consume', 'return')`, [jobId, partId ?? null])).rows[0]!;

  // --- van position (shared while on the way) and SOS ---

  app.post("/rescue-vehicles/mine/location", { preHandler: authenticate, schema: { body: coordinates } },
    async (request: FastifyRequest<{ Body: Coordinates }>) => {
      requireTechnician(request.user);
      const { rows } = await db.query("update rescue_vehicles set latitude = $2, longitude = $3, located_at = $4 where technician_id = $1 returning *", [request.user.id, request.body.latitude, request.body.longitude, now()]);
      if (!rows[0]) throw new HttpError(409, "Bạn chưa được gán xe cứu hộ");
      const open = await db.query("select id from rescue_requests where technician_id = $1 and status in ('en_route', 'on_site')", [request.user.id]);
      for (const job of open.rows) jobChanged.emit("job", job.id);
      return toVan(rows[0]);
    });

  app.post("/rescue-vehicles/mine/sos", { preHandler: authenticate, schema: { body: { type: "object", additionalProperties: false, properties: { ...optionalCoordinates, note: { type: "string", maxLength: 500 } } } } },
    async (request: FastifyRequest<{ Body: { latitude?: number; longitude?: number; note?: string } }>, reply) => {
      const user = request.user;
      requireTechnician(user);
      const job = (await db.query("select id from rescue_requests where technician_id = $1 and status not in ('completed', 'unresolved', 'cancelled') order by updated_at desc limit 1", [user.id])).rows[0];
      const { rows } = await db.query("insert into sos_alerts (technician_id, job_id, latitude, longitude, note, created_at) values ($1, $2, $3, $4, $5, $6) returning id, created_at",
        [user.id, job?.id ?? null, request.body?.latitude ?? null, request.body?.longitude ?? null, request.body?.note ?? "", now()]);
      if (request.body?.latitude != null && request.body.longitude != null)
        await db.query("update rescue_vehicles set latitude = $2, longitude = $3, located_at = $4 where technician_id = $1", [user.id, request.body.latitude, request.body.longitude, now()]);
      // SOS gửi ngay, không chờ mốc thời gian nào.
      await raiseAlert({ key: `sos:${rows[0]!.id}`, kind: "sos", sosId: rows[0]!.id, jobId: job?.id, actor: user, text: `SOS từ ${user.displayName || user.email || "kỹ thuật viên"}${request.body?.note ? `: ${request.body.note}` : ""}` });
      return reply.status(201).send({ id: rows[0]!.id, createdAt: rows[0]!.created_at });
    });

  app.get("/staff/sos", { preHandler: authenticate }, async (request) => {
    requireStaff(request.user);
    const { rows } = await db.query(`select s.*, u.display_name, u.email, rv.name as van_name from sos_alerts s join users u on u.id = s.technician_id
      left join rescue_vehicles rv on rv.technician_id = s.technician_id where s.resolved_at is null order by s.created_at`);
    return rows.map((r) => ({ id: r.id, technician: { id: r.technician_id, displayName: r.display_name || r.email }, vanName: r.van_name, jobId: r.job_id, latitude: r.latitude, longitude: r.longitude, note: r.note, createdAt: r.created_at }));
  });
  app.post("/staff/sos/:id/resolve", { preHandler: authenticate, schema: { params: idParams, body: { type: "object", additionalProperties: false, properties: { note: { type: "string", maxLength: 500 } } } } },
    async (request: JobRequest, reply) => {
      requireStaff(request.user);
      const { rows } = await db.query("update sos_alerts set resolved_by = $2, resolved_at = $3 where id = $1 and resolved_at is null returning id", [request.params.id, request.user.id, now()]);
      if (!rows[0]) throw new HttpError(404, "Không có cảnh báo SOS đang mở này");
      await db.query("update dispatch_alerts set handled_at = $2, handled_by = $3 where sos_id = $1 and handled_at is null", [request.params.id, now(), request.user.id]);
      await audit(db, request.user, "sos.resolve", request.params.id, request.body?.note ?? "");
      return reply.status(204).send();
    });

  // --- accept / decline (and the timeout that declines for them) ---

  const moveBody = (extra: Record<string, unknown> = {}, required: string[] = []) =>
    ({ type: "object", additionalProperties: false, required, properties: { note: { type: "string", maxLength: 500 }, ...optionalCoordinates, ...extra } }) as const;
  type MoveBody = { note?: string; latitude?: number; longitude?: number };

  app.post("/rescue/requests/:id/accept", { preHandler: authenticate, schema: { params: idParams, body: moveBody() } },
    async (request: JobRequest<MoveBody>) => moveJob(request.user, request.params.id, "en_route", assignedTechnician(request.user), { note: request.body?.note, at: at(request.body) }));

  app.post("/rescue/requests/:id/decline", { preHandler: authenticate, schema: { params: idParams, body: moveBody({ reason: text(500) }, ["reason"]) } },
    async (request: JobRequest<MoveBody & { reason: string }>) => {
      const user = request.user;
      let plateNumber = "";
      const job = await moveJob(user, request.params.id, "requested", assignedTechnician(user), {
        note: `Kỹ thuật viên từ chối: ${request.body.reason}`, technicianId: null, at: at(request.body), quiet: true, before: async (_tx, job) => { plateNumber = plate(job); },
      });
      await raiseAlert({ key: `declined:${randomUUID()}`, kind: "declined", jobId: request.params.id, actor: user, text: `${plateNumber}: kỹ thuật viên từ chối, cần điều phối lại` });
      return job;
    });

  /** Assigned jobs nobody accepted within ACCEPT_TIMEOUT_MS go back to the queue. Runs every 30 s; returns how many it moved. */
  async function expireOffers() {
    const cutoff = new Date(now().getTime() - ACCEPT_TIMEOUT_MS);
    const stale = (await db.query("select id, (select plate_number from vehicles where id = vehicle_id) as plate from rescue_requests where status = 'assigned' and updated_at < $1", [cutoff])).rows;
    let moved = 0;
    for (const job of stale) {
      const changed = await db.transaction(async (tx) => {
        const current = (await tx.query("select status, updated_at from rescue_requests where id = $1 for update", [job.id])).rows[0];
        if (current?.status !== "assigned" || new Date(current.updated_at) >= cutoff) return false; // accepted or reassigned meanwhile
        await tx.query("update rescue_requests set status = 'requested', technician_id = null, updated_at = $2 where id = $1", [job.id, now()]);
        await tx.query("insert into rescue_events (job_id, status, note, occurred_at) values ($1, 'requested', $2, $3)", [job.id, `Quá ${ACCEPT_TIMEOUT_MS / 60_000} phút không nhận, trả về hàng chờ`, now()]);
        return true;
      });
      if (!changed) continue;
      moved++;
      jobChanged.emit("job", job.id);
      await raiseAlert({ key: `accept_timeout:${randomUUID()}`, kind: "accept_timeout", jobId: job.id, text: `${job.plate}: quá ${ACCEPT_TIMEOUT_MS / 60_000} phút kỹ thuật viên không nhận, cần điều phối lại` });
    }
    return moved;
  }
  app.decorate("expireOffers", expireOffers);
  let sweeper: NodeJS.Timeout | undefined;
  app.addHook("onReady", async () => { sweeper = setInterval(() => void expireOffers().catch((e) => app.log.warn({ err: e.message }, "expireOffers failed")), 30_000).unref(); });
  app.addHook("onClose", async () => clearInterval(sweeper));

  // --- arrive, diagnose, quote, or give up ---

  app.post("/rescue/requests/:id/status", { preHandler: authenticate, schema: { params: idParams, body: moveBody({ status: { enum: ["on_site"] } }, ["status"]) } },
    async (request: JobRequest<MoveBody & { status: "on_site" }>) => moveJob(request.user, request.params.id, "on_site", assignedTechnician(request.user), {
      note: request.body.note, at: at(request.body),
      // Within ARRIVAL_RADIUS_M of the scene, or a reason (GPS drift, customer moved…). Jobs without scene coordinates can't be checked.
      before: async (_tx, job) => {
        const here = at(request.body);
        if (job.latitude == null || job.longitude == null || request.body.note?.trim()) return;
        if (!here) throw new HttpError(422, "Cần vị trí hiện tại hoặc lý do để xác nhận đã đến");
        const away = Math.round(distanceMeters(here, { latitude: job.latitude, longitude: job.longitude }));
        if (away > ARRIVAL_RADIUS_M) throw new HttpError(422, `Bạn đang cách xe ${away} m (quá ${ARRIVAL_RADIUS_M} m). Ghi lý do để xác nhận đã đến.`);
      },
    }));

  /** Xác nhận xe khi tới nơi: đúng biển số, đúng hãng/mẫu, hiện trường an toàn. Có điều không khớp thì phải ghi chú và điều phối được báo ngay. */
  app.post("/rescue/requests/:id/vehicle-check", { preHandler: authenticate, schema: { params: idParams, body: { type: "object", additionalProperties: false, required: ["plateMatches", "modelMatches", "sceneSafe"], properties: {
    plateMatches: { type: "boolean" }, modelMatches: { type: "boolean" }, sceneSafe: { type: "boolean" }, note: { type: "string", maxLength: 500 },
  } } } }, async (request: JobRequest<{ plateMatches: boolean; modelMatches: boolean; sceneSafe: boolean; note?: string }>) => {
    const user = request.user, b = request.body, note = (b.note ?? "").trim();
    const problems = [!b.plateMatches && "biển số không khớp", !b.modelMatches && "hãng/mẫu xe không khớp", !b.sceneSafe && "hiện trường chưa an toàn"].filter(Boolean) as string[];
    if (problems.length && !note) throw new HttpError(422, "Ghi rõ điều không khớp hoặc chưa an toàn");
    let plateNumber = "";
    const job = await changeJob(user, request.params.id, async (tx, job) => {
      assignedTechnician(user)(job);
      if (job.status !== "on_site") throw new HttpError(409, "Chỉ xác nhận xe khi đã tới nơi");
      plateNumber = plate(job);
      await tx.query("update rescue_requests set vehicle_check = $2, plate_confirmed = $3, updated_at = $4 where id = $1",
        [job.id, JSON.stringify({ plateMatches: b.plateMatches, modelMatches: b.modelMatches, sceneSafe: b.sceneSafe, note, checkedAt: now().toISOString() }), b.plateMatches, now()]);
    });
    if (problems.length) alertDispatch(user, "dispatch", `${plateNumber}: ${problems.join(", ")}${note ? ` · ${note}` : ""}`);
    return job;
  });

  app.post("/rescue/requests/:id/diagnosis", {
    preHandler: authenticate,
    schema: { params: idParams, body: { type: "object", additionalProperties: false, required: ["category", "note", "resolution", "plateConfirmed"], properties: {
      category: { enum: diagnosisCategories }, note: text(1000), safetyNote: { type: "string", maxLength: 500 }, plateConfirmed: { type: "boolean" },
      resolution: { enum: ["repair", "tow", "garage", "out_of_scope"] },
    } } },
  }, async (request: JobRequest<{ category: string; note: string; safetyNote?: string; plateConfirmed: boolean; resolution: string }>) => {
    const user = request.user, b = request.body;
    let plateNumber = "";
    const job = await changeJob(user, request.params.id, async (tx, job) => {
      assignedTechnician(user)(job);
      if (job.status !== "on_site") throw new HttpError(409, "Chỉ chẩn đoán khi đã tới nơi");
      plateNumber = plate(job);
      await tx.query("update rescue_requests set diagnosis_category = $2, diagnosis_note = $3, safety_note = $4, plate_confirmed = $5, resolution = $6, updated_at = $7 where id = $1",
        [job.id, b.category, b.note, b.safetyNote ?? "", b.plateConfirmed, b.resolution, now()]);
      await logActivity(tx, job.vehicle_id, "rescue", "Kết quả kiểm tra", b.note);
    });
    if (b.resolution === "tow" || b.resolution === "garage") alertDispatch(user, "dispatch", `${plateNumber}: cần ${b.resolution === "tow" ? "kéo xe" : "chuyển xưởng"}`);
    return job;
  });

  const quoteLine = { type: "object", additionalProperties: false, required: ["kind", "title", "quantity", "unitPriceVnd"], properties: {
    kind: { enum: ["labor", "part", "travel", "towing"] }, title: text(100), quantity: { type: "integer", minimum: 1, maximum: 1000 }, unitPriceVnd: vnd,
  } } as const;
  /** A new quote for dispatch to review: after diagnosis (with a scene photo), or mid-work when costs grow. Older open quotes are superseded. */
  app.post("/rescue/requests/:id/quote", { preHandler: authenticate, schema: { params: idParams, body: { type: "object", additionalProperties: false, required: ["lines"], properties: { lines: { type: "array", minItems: 1, maxItems: 30, items: quoteLine }, note: { type: "string", maxLength: 500 } } } } },
    async (request: JobRequest<{ lines: QuoteLine[]; note?: string }>, reply) => {
      const user = request.user, total = quoteTotal(request.body.lines);
      let plateNumber = "";
      const job = await moveJob(user, request.params.id, "quote_review", assignedTechnician(user), {
        note: `Báo giá ${total.toLocaleString("vi-VN")} đ chờ điều phối duyệt`, quiet: true,
        before: async (tx, job) => {
          plateNumber = plate(job);
          if (job.status === "on_site") {
            if (!job.diagnosis_category) throw new HttpError(409, "Ghi kết quả chẩn đoán trước khi báo giá");
            if (job.resolution === "out_of_scope") throw new HttpError(409, "Việc ngoài phạm vi: báo không xử lý được thay vì báo giá");
            if (!(await hasPhoto(tx, job.id, "before"))) throw new HttpError(409, "Chụp ảnh hiện trạng trước khi báo giá");
          }
          const version = (await tx.query("select coalesce(max(version), 0)::int + 1 as v from rescue_quotes where job_id = $1", [job.id])).rows[0]!.v;
          await tx.query("update rescue_quotes set status = 'superseded' where job_id = $1 and status in ('proposed', 'sent')", [job.id]);
          await tx.query("insert into rescue_quotes (job_id, version, status, lines, total_vnd, note, created_by, created_at) values ($1, $2, 'proposed', $3, $4, $5, $6, $7)",
            [job.id, version, JSON.stringify(request.body.lines), total, request.body.note ?? "", user.id, now()]);
        },
      });
      alertDispatch(user, "dispatch", `${plateNumber}: báo giá chờ duyệt`);
      return reply.status(201).send(job);
    });

  app.post("/rescue/requests/:id/unresolved", { preHandler: authenticate, schema: { params: idParams, body: moveBody({ reason: text(500) }, ["reason"]) } },
    async (request: JobRequest<MoveBody & { reason: string }>) => {
      let plateNumber = "";
      const job = await moveJob(request.user, request.params.id, "unresolved", assignedTechnician(request.user), { note: request.body.reason, at: at(request.body), before: async (_tx, job) => { plateNumber = plate(job); } });
      alertDispatch(request.user, "dispatch", `${plateNumber}: không xử lý được — ${request.body.reason}`);
      return job;
    });

  // --- work: parts from the van within the approved quote, unused parts back to the van, hand over ---

  const partBody = { type: "object", additionalProperties: false, required: ["partId", "quantity"], properties: { partId: uuid, quantity: { type: "integer", minimum: 1, maximum: 100 } } } as const;
  app.post("/rescue/requests/:id/parts", { preHandler: authenticate, schema: { params: idParams, body: partBody } },
    async (request: JobRequest<{ partId: string; quantity: number }>) => {
      const user = request.user;
      return changeJob(user, request.params.id, async (tx, job) => {
        assignedTechnician(user)(job);
        if (job.status !== "in_progress") throw new HttpError(409, "Chỉ ghi phụ tùng khi khách đã duyệt báo giá");
        const van = await vanOf(tx, user);
        const part = await lockPart(tx, request.body.partId);
        // Extra cost needs the customer's approval first: parts may not exceed the approved quote's parts lines.
        const quote = await approvedQuote(tx, job.id), allowed = quote ? quotePartsTotal(quote.lines) : 0;
        const after = (await netUsed(tx, job.id)).value + part.unit_price_vnd * request.body.quantity;
        if (after > allowed) throw new HttpError(409, `Vượt phần phụ tùng đã duyệt (${allowed.toLocaleString("vi-VN")} đ). Gửi báo giá bổ sung trước.`);
        await takeStock(tx, part, `van:${van}`, request.body.quantity);
        await tx.query("insert into stock_movements (part_id, location, quantity, reason, job_id, unit_price_vnd, actor_id, occurred_at) values ($1, $2, $3, 'consume', $4, $5, $6, $7)",
          [part.id, `van:${van}`, -request.body.quantity, job.id, part.unit_price_vnd, user.id, now()]);
        await logActivity(tx, job.vehicle_id, "rescue", "Đã dùng phụ tùng", `${part.name} × ${request.body.quantity}`);
      });
    });

  app.post("/rescue/requests/:id/parts/return", { preHandler: authenticate, schema: { params: idParams, body: partBody } },
    async (request: JobRequest<{ partId: string; quantity: number }>) => {
      const user = request.user;
      return changeJob(user, request.params.id, async (tx, job) => {
        assignedTechnician(user)(job);
        if (job.status !== "in_progress") throw new HttpError(409, "Chỉ hoàn phụ tùng khi đang xử lý");
        const van = await vanOf(tx, user);
        const part = await lockPart(tx, request.body.partId);
        const used = (await netUsed(tx, job.id, part.id)).quantity;
        if (request.body.quantity > used) throw new HttpError(409, `Việc này mới dùng ${used} ${part.name}`);
        // Returned at the price it was charged, so the job's parts total nets out.
        const price = (await tx.query("select unit_price_vnd from stock_movements where job_id = $1 and part_id = $2 and reason = 'consume' order by seq desc limit 1", [job.id, part.id])).rows[0]!.unit_price_vnd;
        await tx.query("insert into stock_movements (part_id, location, quantity, reason, job_id, unit_price_vnd, actor_id, occurred_at) values ($1, $2, $3, 'return', $4, $5, $6, $7)",
          [part.id, `van:${van}`, request.body.quantity, job.id, price, user.id, now()]);
        await logActivity(tx, job.vehicle_id, "rescue", "Hoàn phụ tùng không dùng", `${part.name} × ${request.body.quantity}`);
      });
    });

  /** Work done: a short report and an after photo; the customer then accepts (or reports a problem). */
  app.post("/rescue/requests/:id/result", { preHandler: authenticate, schema: { params: idParams, body: moveBody({ note: text(1000) }, ["note"]) } },
    async (request: JobRequest<MoveBody & { note: string }>) => moveJob(request.user, request.params.id, "awaiting_acceptance", assignedTechnician(request.user), {
      note: request.body.note, at: at(request.body),
      before: async (tx, job) => { if (!(await hasPhoto(tx, job.id, "after"))) throw new HttpError(409, "Chụp ảnh sau xử lý trước khi bàn giao"); },
    }));

  // --- payment, collected on the spot and confirmed by an admin ---

  app.post("/rescue/requests/:id/payments", { preHandler: authenticate, schema: { params: idParams, body: { type: "object", additionalProperties: false, required: ["method", "amountVnd"], properties: {
    method: { enum: ["cash", "transfer"] }, amountVnd: { ...vnd, minimum: 1 }, reference: { type: "string", maxLength: 100 },
  } } } }, async (request: JobRequest<{ method: string; amountVnd: number; reference?: string }>, reply) => {
    const user = request.user;
    const job = await changeJob(user, request.params.id, async (tx, job) => {
      assignedTechnician(user)(job);
      if (!["awaiting_acceptance", "completed"].includes(job.status)) throw new HttpError(409, "Chỉ ghi thanh toán sau khi bàn giao");
      await tx.query("insert into rescue_payments (job_id, method, amount_vnd, reference, recorded_by, recorded_at) values ($1, $2, $3, $4, $5, $6)",
        [job.id, request.body.method, request.body.amountVnd, request.body.reference ?? "", user.id, now()]);
      await logActivity(tx, job.vehicle_id, "rescue", "Đã thu tiền cứu hộ", `${request.body.amountVnd.toLocaleString("vi-VN")} đ · ${request.body.method === "cash" ? "tiền mặt" : "chuyển khoản"}`);
    });
    return reply.status(201).send(job);
  });

  app.post("/staff/payments/:id/confirm", { preHandler: authenticate, schema: { params: idParams } }, async (request: JobRequest, reply) => {
    requireAdmin(request.user);
    const { rows } = await db.query("update rescue_payments set confirmed_by = $2, confirmed_at = $3 where id = $1 and confirmed_at is null returning job_id, amount_vnd", [request.params.id, request.user.id, now()]);
    if (!rows[0]) throw new HttpError(404, "Không có khoản thu chờ đối soát này");
    await audit(db, request.user, "payment.confirm", request.params.id, `${rows[0].amount_vnd} VND`);
    jobChanged.emit("job", rows[0].job_id);
    return reply.status(204).send();
  });

  app.get("/field", async (_request, reply) => sendWeb(reply, "field.html"));

  // App kỹ thuật viên bản web (Expo export, apps/technician: npm run build:web), cùng địa chỉ với API nên không cần CORS.
  app.get("/ktv", async (_request, reply) => reply.redirect("/ktv/"));
  app.get("/ktv/*", async (request: FastifyRequest<{ Params: { "*": string } }>, reply) => {
    const path = request.params["*"];
    const isFile = /^[\w@./-]+\.\w+$/.test(path) && !path.split("/").includes("..");
    return sendWeb(reply, `ktv/${isFile ? path : "index.html"}`).catch(() => reply.status(404).type("application/json").send({ error: "Không tìm thấy" }));
  });
}

declare module "fastify" { interface FastifyInstance { expireOffers(): Promise<number> } }
