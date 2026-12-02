# Kịch bản demo

Trước khi bắt đầu:
- Chạy reset dữ liệu (HUONG-DAN-TRUY-CAP.md, mục 5).
- Mở máy chủ demo một lần cho nó thức dậy.
- Ảnh lưu theo tên gợi ý trong cột "Ảnh", đặt trong thư mục `anh/` của nhóm.

Dữ liệu sau reset đã có sẵn:
- Mỗi trạng thái của yêu cầu cứu hộ có một ca mẫu.
- Một ca đêm.
- Một SOS đang mở.
- Hàng trong kho.
- Hai khoản thanh toán: một khoản đã đối soát, một khoản chờ đối soát.
- Lịch hẹn và báo giá sửa chữa.

Các luồng dưới đây tạo **ca mới** để chụp từng bước. Nếu chỉ cần chụp trạng thái, mở thẳng các ca mẫu.

## A. Luồng chính: đặt cứu hộ → hoàn tất

| # | Vai trò (tài khoản) | Thao tác | Kết quả mong đợi | Ảnh |
|---|---|---|---|---|
| A1 | Khách (`khach1`, app iOS) | Mở app, đăng nhập bằng email (dev) | Vào Trang chủ, thấy xe và nhắc bảo dưỡng | `A01-khach-trang-chu.png` |
| A2 | Khách | Trang chủ → Gọi cứu hộ → chọn xe, sự cố "Ắc quy", cho phép vị trí | Hiện giá ước tính; ngoài giờ có phụ phí đêm | `A02-khach-chon-su-co.png` |
| A3 | Khách | Gửi yêu cầu | Màn theo dõi: "Đã tiếp nhận yêu cầu cứu hộ" | `A03-khach-da-gui.png` |
| A4 | Điều phối (`dieuphoi`, console) | Đăng nhập → Điều phối | Yêu cầu mới ở đầu hàng đợi, chấm cam trên sơ đồ | `A04-dieu-phoi-hang-doi.png` |
| A5 | Điều phối | Chọn yêu cầu → "Kỹ thuật viên trong ca" → chọn `ktv1` → Giao việc | Trạng thái "Đã giao"; danh sách KTV sắp ít việc, rồi gần khách trước | `A05-dieu-phoi-giao-viec.png` |
| A6 | KTV (`ktv1`, app Expo) | Mở app → ca mới → Nhận | Trạng thái "Đang tới"; app bắt đầu gửi vị trí | `A06-ktv-nhan-viec.png` |
| A7 | Khách | Mở yêu cầu | Thấy KTV, xe cứu hộ, thời gian tới dự kiến | `A07-khach-theo-doi.png` |
| A8 | KTV | "Đã đến" (trong bán kính 100 m, hoặc ghi lý do) | Trạng thái "Đã tới nơi" | `A08-ktv-da-den.png` |
| A9 | KTV | Chẩn đoán → chụp ảnh hiện trạng → Báo giá (công + ắc quy) | Trạng thái "Điều phối đang xem báo giá" | `A09-ktv-bao-gia.png` |
| A10 | Điều phối | Chi tiết việc → "Gửi khách duyệt" | Trạng thái "Báo giá chờ bạn duyệt" | `A10-dieu-phoi-duyet-bao-gia.png` |
| A11 | Khách | Mở báo giá → Đồng ý | Trạng thái "Đang xử lý" | `A11-khach-duyet-bao-gia.png` |
| A12 | KTV | Dùng phụ tùng (Ắc quy 45Ah ×1) → chụp ảnh sau → Bàn giao | Trạng thái "Chờ bạn nghiệm thu"; tồn kho trên xe giảm 1 | `A12-ktv-ban-giao.png` |
| A13 | Khách | Nghiệm thu → Đạt | Trạng thái "Cứu hộ hoàn tất" | `A13-khach-nghiem-thu.png` |
| A14 | KTV | Ghi thu tiền (tiền mặt, đúng số phải thu) | Trạng thái thanh toán "Đã thu đủ" | `A14-ktv-thu-tien.png` |
| A15 | Admin (`admin`, console) | Chi tiết việc → "Đối soát" | Khoản thu "Đã đối soát" | `A15-admin-doi-soat.png` |
| A16 | Khách | Đánh giá 5 sao kèm nhận xét | Đánh giá hiện trên ca | `A16-khach-danh-gia.png` |

Ghi chú thanh toán: hệ thống **không có cổng thanh toán**. A14–A15 là ghi nhận thủ công rồi đối soát. Xem HAN-CHE-HIEN-TAI.md.

## B. Thủ kho

| # | Vai trò | Thao tác | Kết quả mong đợi | Ảnh |
|---|---|---|---|---|
| B1 | Thủ kho (`thukho`) | Tồn kho | Tồn theo chi nhánh và từng xe, đánh dấu sắp hết | `B01-kho-ton.png` |
| B2 | Thủ kho | Nhập & chuyển → Nhập 5 "Lốp 185/65 R15" về Quận 10 | Sổ kho thêm dòng "Nhập kho" | `B02-kho-nhap.png` |
| B3 | Thủ kho | Chuyển 1 lốp từ Quận 10 lên một xe cứu hộ | Hai dòng chuyển kho, tồn hai nơi đổi | `B03-kho-chuyen.png` |
| B4 | Thủ kho | Sổ kho | Có dòng "Dùng cho việc" từ bước A12 (trừ tồn trên xe) | `B04-so-kho.png` |

## C. Quản trị

| # | Thao tác | Kết quả mong đợi | Ảnh |
|---|---|---|---|
| C1 | Tổng quan | Số tài khoản, việc đang mở, hoàn tất hôm nay, xe đang chạy ca, bảng phân quyền | `C01-admin-tong-quan.png` |
| C2 | Thêm tài khoản (email giả, vai trò KTV) | Hiện mã đăng nhập một lần | `C02-admin-cap-tai-khoan.png` |
| C3 | Nhật ký thao tác | Các thao tác nhạy cảm: huỷ, đối soát, quyết định thay khách… | `C03-admin-nhat-ky.png` |
| C4 | Đội xe → "Kết thúc ca" một KTV | Xe về trạng thái trống; nhật ký có "Buộc kết thúc ca" | `C04-admin-ket-thuc-ca.png` |

Hệ thống **không có báo cáo doanh thu hay thống kê theo thời gian**; chỉ có các số đếm ở Tổng quan.

## D. Luồng ban đêm

| # | Vai trò | Thao tác | Kết quả mong đợi | Ảnh |
|---|---|---|---|---|
| D1 | Điều phối | Mở ca mẫu đêm (khách `khach2`, sự cố kéo xe) | Ước tính ghi "ngoài giờ" | `D01-ca-dem-phu-phi.png` |
| D2 | Người quản lý máy chủ demo | Đặt `DEMO_CLOCK_OFFSET_MIN` để giờ máy chủ rơi vào 22h–6h, chờ khởi động lại | — | — |
| D3 | Khách | Gửi yêu cầu cứu hộ mới | Giá ước tính đã cộng phụ phí đêm | `D03-khach-phu-phi-dem.png` |
| D4 | Điều phối | Không giao, chờ quá 3 phút | Toast và tiếng báo "chờ quá 3 phút chưa được giao" | `D04-canh-bao-3-phut.png` |
| D5 | (chờ thêm) | Chưa ai xử lý quá 10 phút | Cảnh báo "[Chuyển admin] …" trên console của admin | `D05-chuyen-cap-admin.png` |
| D6 | Mọi KTV hết ca, khách gửi yêu cầu mới | — | Băng đỏ "Không có kỹ thuật viên nào trong ca" kèm hotline | `D06-khong-co-ktv.png` |
| D7 | Người quản lý máy chủ demo | Đặt lại `DEMO_CLOCK_OFFSET_MIN=0` | — | — |

Lưu ý:
- Cảnh báo cần máy chủ đang chạy. Nếu dùng bản Render dự phòng (gói free ngủ khi không có truy cập), giữ một tab console mở trong lúc chờ.
- Bước D6 làm khi KTV không còn việc mở; trong dữ liệu mẫu chỉ `ktv1`, `ktv2` hết ca được ngay. Cách nhanh nhất là admin "Kết thúc ca" từng KTV ở Đội xe.

## E. Nhánh ngoại lệ

| # | Vai trò | Thao tác | Kết quả mong đợi | Ảnh |
|---|---|---|---|---|
| E1 | Điều phối → KTV `ktv2` | Giao một ca cho `ktv2`; `ktv2` (trang `/field`) bấm Từ chối, ghi lý do | Ca về "Chờ điều phối"; điều phối nhận cảnh báo từ chối | `E01-ktv-tu-choi.png` |
| E2 | Khách | Gửi yêu cầu rồi Huỷ (trước khi KTV xuất phát) | Trạng thái "Đã hủy yêu cầu cứu hộ" | `E02-khach-huy.png` |
| E3 | KTV | Ca mẫu "Không xử lý được" | Lý do và dòng thời gian | `E03-khong-xu-ly-duoc.png` |
| E4 | KTV | Bấm SOS | Console: băng SOS màu đỏ | `E04-sos.png` |
| E5 | Điều phối | Giao việc cho KTV đang có việc khác | Báo lỗi "Kỹ thuật viên này đang có việc khác" | `E05-chan-gan-trung.png` |
| E6 | KTV đang có việc | Bấm Hết ca | Bị chặn, kèm lý do | `E06-chan-het-ca.png` |
