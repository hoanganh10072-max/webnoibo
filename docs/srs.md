# Đặc tả KUN GLOBAL ERP và CRM

Hệ thống phục vụ đội ngũ tiếp nhận, xử lý, quản lý, kế toán và nhân sự của KUN GLOBAL. Đơn vị nghiệp vụ trung tâm là hồ sơ: một khách hàng có nhiều hồ sơ, hồ sơ có nhiều dịch vụ và mỗi dịch vụ có nhiều đầu việc. Các quyền hành động được kiểm tra ở API, phạm vi ALL hoặc ASSIGNED giới hạn các hồ sơ liên quan.

## Vai trò

Hệ thống có một Admin tổng và một Admin cấp 2. Admin tổng quản lý toàn hệ thống, phân quyền và cấu hình; Admin cấp 2 quản lý vận hành và tài khoản nhân viên, không được sửa tài khoản quản trị, cấp quyền quản trị hoặc thay đổi chính sách hệ thống. Cấp quản trị đã đăng ký được bảo vệ và Admin tổng luôn hoạt động. Quản lý theo dõi vận hành và tài chính. Tiếp nhận quản lý khách hàng/hồ sơ/giao việc, không mặc nhiên xem tài chính. Nhân viên xử lý xem hồ sơ do mình phụ trách hoặc có đầu việc giao cho mình, chỉ sửa đầu việc của mình. Kế toán ghi nhận thu/hoàn/doanh thu/chi phí nhưng không mặc nhiên duyệt hoa hồng. Nhân sự xem danh sách nhân viên và báo cáo hoa hồng theo quyền. Admin tổng tạo vai trò nhân viên tùy chỉnh; phạm vi tổng hợp ALL nếu một vai trò được gán là ALL. Ma trận chi tiết ở admin-levels.md.

## Luồng vận hành

1. Quản trị tạo tài khoản nhân viên, gán vai trò và bàn giao mật khẩu qua kênh riêng.
2. Tiếp nhận tìm khách hàng trước khi tạo, nhập nhóm cá nhân/doanh nghiệp và thông tin liên hệ.
3. Tạo hồ sơ với loại, người phụ trách, ngày nhận/hẹn trả, ưu tiên và giai đoạn. PostgreSQL sequence cấp mã duy nhất.
4. Thêm nhiều dịch vụ, lưu tên và giá tại thời điểm thêm. Thay đổi catalog không sửa hồ sơ đã tạo.
5. Giao đầu việc theo dịch vụ. Nhân viên cập nhật trạng thái, ghi chú và tài liệu. Lưu lịch sử trạng thái và thông báo.
6. Kế toán điều chỉnh báo giá/giá vốn có lý do, ghi nhận doanh thu bằng bút toán riêng; thu tiền phân bổ vào từng dịch vụ, hoàn tiền gắn khoản thu gốc.
7. Tạo chi phí, chỉ tính chi phí đã duyệt/đã trả. Đánh dấu phần đã nằm trong giá vốn để không trừ hai lần.
8. Tính hoa hồng dự kiến theo quy tắc có hiệu lực. Bản ghi có snapshot, đề nghị duyệt sau khi việc hoàn thành, người có quyền duyệt rồi ghi nhận thanh toán.
9. Dashboard và báo cáo đọc database. Hoàn tất hồ sơ chỉ khi không còn đầu việc mở; hủy/lưu trữ phải có lý do và giữ sổ tài chính.

## Yêu cầu và tiêu chí chấp nhận

| Nhóm | Tiêu chí |
| --- | --- |
| Đăng nhập | Password scrypt có salt, session opaque 8 giờ, HttpOnly/SameSite, Secure production, đăng xuất và thay mật khẩu thu hồi session |
| Khôi phục | Token ngẫu nhiên hash trong DB, hết hạn 30 phút, dùng một lần, phản hồi không tiết lộ email tồn tại |
| Phân quyền | Chặn trực tiếp endpoint không có quyền; nhân viên không nhận trường tiền, không tải tệp của hồ sơ ngoài phạm vi |
| Khách hàng | CRUD không xóa cứng, unique điện thoại/mã số thuế đang dùng, lịch sử chăm sóc và hồ sơ |
| Hồ sơ | Mã không trùng khi tạo đồng thời, date validation, lọc nhóm/loại/dịch vụ/người/status/giai đoạn/deadline/ngày, sort và pagination |
| Dịch vụ | Nhiều dòng một hồ sơ, snapshot tên/giá, báo giá giảm giá/giá vốn có audit, giữ nguyên quá khứ khi sửa catalog |
| Công việc | Nhiều việc mỗi dịch vụ, người giao/người làm/deadline, lịch sử, nhắc hạn, không đóng hồ sơ khi còn việc mở |
| Tài liệu | PDF/PNG/JPEG, sniff magic bytes và MIME, tối đa 10 MB, liên kết hồ sơ/dịch vụ/việc, version tăng, không public URL |
| Thu và hoàn | Tổng phân bổ đúng số tiền, không thu vượt nợ, không hoàn vượt phần đã thu còn lại, reference duy nhất, transaction khóa hồ sơ |
| Doanh thu | Bút toán độc lập, điều chỉnh âm có lý do, lũy kế từ 0 đến số phải thu, không đồng nhất với tiền thu |
| Chi phí | Quy trình PENDING → APPROVED → PAID hoặc REJECTED, cờ included_in_cost tránh trừ hai lần, reference chống trùng |
| Hoa hồng | BPS 0–10000 hoặc số cố định, effective dates, quy tắc bất biến, snapshot; chặn production nếu chính sách chưa xác nhận hoặc rule demo |
| Báo cáo | Chi tiết dịch vụ cộng đúng sang hồ sơ và tổng, chỉ tiêu có định nghĩa, lọc và CSV an toàn công thức spreadsheet |
| Nhật ký | Append-only, actor/thời điểm/request ID, không chứa password/token/session hash |
| Vận hành | Health DB, Docker non-root, migration và bootstrap riêng, backup/restore có đối chiếu |

## Phạm vi vận hành và mở rộng

Báo giá hiện là các dòng phí dịch vụ sau giảm giá; có in hồ sơ/báo giá bằng trình duyệt, chưa có workflow báo giá gửi email/ký số. Giao dịch được ghi nhận và đối soát tại hệ thống, chưa đồng bộ ngân hàng. CSV dùng được với Excel; PDF qua chức năng In của trình duyệt. Trạng thái nghiệp vụ chuẩn có kiểm tra chuyển trạng thái; tên giai đoạn được nhập theo quy trình, chưa có trình thiết kế workflow tùy biến. Tài liệu “cần bổ sung” có thể phân loại trên tài liệu đã nhận; checklist giấy tờ chưa có file có thể quản lý bằng đầu việc.

Không suy diễn chính sách doanh thu, thuế, bảng lương, xóa nợ hoặc thanh toán thật. Các quyết định chưa xác nhận ở open-business-decisions.md. Tính năng production phụ thuộc domain, TLS, SMTP, lưu giữ dữ liệu và chủ thể duyệt được cấu hình trên hạ tầng đích.
