// Giả lập giờ: mặc định tắt, chỉ bật khi DEMO_MODE=true, chỉ dời nguồn thời gian.
import { test } from "node:test";
import assert from "node:assert/strict";
import { demoClock } from "../src/demoClock.ts";
import { isAfterHours } from "../src/catalog.ts";

test("demo clock: off by default, refuses to run outside demo mode, shifts time only", () => {
  assert.equal(demoClock({}), undefined);
  assert.equal(demoClock({ DEMO_MODE: "true" }), undefined);
  assert.equal(demoClock({ DEMO_MODE: "true", DEMO_CLOCK_OFFSET_MIN: "0" }), undefined);
  assert.throws(() => demoClock({ DEMO_CLOCK_OFFSET_MIN: "600" }), /DEMO_MODE=true/); // production: server must not start
  assert.throws(() => demoClock({ DEMO_MODE: "false", DEMO_CLOCK_OFFSET_MIN: "600" }), /DEMO_MODE=true/);
  assert.throws(() => demoClock({ DEMO_MODE: "true", DEMO_CLOCK_OFFSET_MIN: "1.5" }), /số phút nguyên/);
  assert.throws(() => demoClock({ DEMO_MODE: "true", DEMO_CLOCK_OFFSET_MIN: "999999" }), /tối đa/);

  const clock = demoClock({ DEMO_MODE: "true", DEMO_CLOCK_OFFSET_MIN: "-90" })!;
  assert.ok(Math.abs(clock().getTime() - (Date.now() - 90 * 60_000)) < 1000);
  // Same pricing rule, new time source: 15:00 Vietnam + 8 h = 23:00 is night.
  const at15 = Date.UTC(2026, 9, 14, 8, 0);
  const realNow = Date.now;
  Date.now = () => at15;
  try {
    assert.equal(isAfterHours(new Date(Date.now())), false);
    assert.equal(isAfterHours(demoClock({ DEMO_MODE: "true", DEMO_CLOCK_OFFSET_MIN: "480" })!()), true);
  } finally { Date.now = realNow; }
});
