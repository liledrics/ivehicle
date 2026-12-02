// Giả lập giờ cho môi trường demo: lệch đồng hồ máy chủ DEMO_CLOCK_OFFSET_MIN phút để chụp luồng ban đêm (phụ phí 22h–6h, chuyển cấp) mà không phải chờ.
// Chỉ đổi NGUỒN thời gian (AppOptions.now); logic tính phí và chuyển cấp giữ nguyên. Mặc định tắt; thiếu DEMO_MODE=true thì từ chối khởi động.
const MAX_OFFSET_MIN = 7 * 24 * 60;

export function demoClock(env: Record<string, string | undefined>): (() => Date) | undefined {
  const raw = env.DEMO_CLOCK_OFFSET_MIN?.trim();
  if (!raw || raw === "0") return undefined;
  if (env.DEMO_MODE !== "true") throw new Error("DEMO_CLOCK_OFFSET_MIN chỉ dùng được trên môi trường demo (DEMO_MODE=true). Xoá biến này ở production.");
  const minutes = Number(raw);
  if (!Number.isInteger(minutes) || Math.abs(minutes) > MAX_OFFSET_MIN) throw new Error(`DEMO_CLOCK_OFFSET_MIN phải là số phút nguyên, tối đa ±${MAX_OFFSET_MIN}`);
  return () => new Date(Date.now() + minutes * 60_000);
}
