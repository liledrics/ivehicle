-- Xác nhận xe tại hiện trường (trước khi chẩn đoán): biển số khớp, đúng hãng/mẫu, hiện trường an toàn, ghi chú khi có điều sai khác.
alter table rescue_requests add column vehicle_check jsonb;
