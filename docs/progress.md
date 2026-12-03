# Báo cáo triển khai ngày 25 tháng 11 năm 2026

## Phase 0 Kiểm tra workspace

Đã kiểm tra thư mục trống, Node/npm/Docker, các container hiện có và trạng thái chưa có Git. Đã trích xuất, xem đủ năm ảnh. Không xóa hay sửa dự án khác. Bằng chứng và quyết định stack ở project-audit.md.

## Phase 1 Phân tích

Đã viết SRS, business flow, vai trò/use case/acceptance criteria và data dictionary. Các chính sách tài chính và vận hành chưa xác nhận được giữ ở open-business-decisions.md, không tự chốt cho production.

## Phase 2 Kiến trúc và UI

Hai ứng dụng TypeScript strict, Next.js/Express, PostgreSQL, ERD, shared components, responsive sidebar, form/dialog/table/filter/pagination/loading/error/empty. Font local, navy và teal theo ảnh. Lint, typecheck và build được chạy; chi tiết bằng chứng ở test-report.md.

## Phase 3 Auth và RBAC

Scrypt, session opaque 8 giờ, reset token một lần, đổi mật khẩu thu hồi session, server-side RBAC ALL/ASSIGNED, CSRF/Origin/rate limit. Tài khoản/roles/permissions có UI quản trị. Integration và browser test kiểm tra chặn API không quyền, hồ sơ ngoài phạm vi và file private. Bootstrap admin đã thử trên database mới trong container.

## Phase 4 CRM và hồ sơ

Khách hàng cá nhân/doanh nghiệp, liên hệ chăm sóc, archive; hồ sơ và mã sequence duy nhất, danh mục active/inactive, snapshot dịch vụ, nhiều đầu việc; search/filter/sort/page và chi tiết. Service status có validation và audit. Test tạo đồng thời mã khác nhau, duplicate contact và lịch sử; E2E tạo dữ liệu qua UI.

## Phase 5 Công việc và tài liệu

Phân công/đổi người/deadline/status/notes, lịch sử và thông báo; deadline job dedupe. Tệp private 10 MB, PDF/PNG/JPEG, magic bytes, version, liên kết case/customer/service/task. Kiểm tra tệp giả, ngoài phạm vi, tải và version qua integration. E2E upload thật trên desktop/mobile.

## Phase 6 Tài chính

Giá/giảm giá/giá vốn có audit, thu nhiều lần và phân bổ, hoàn theo khoản gốc, doanh thu độc lập, chi phí duyệt và cờ trong giá vốn. BigInt/VND, parent row lock, transaction, reference chống trùng và sổ append-only. Fixture đối chiếu thu ròng/nợ/chi phí/lợi nhuận đã đạt.

## Phase 7 Hoa hồng

Quy tắc phiên bản theo hiệu lực, BPS hoặc fixed, snapshot, tính dự kiến, đề nghị/duyệt/ghi nhận đã thanh toán. Production chặn rule demo và policy chưa xác nhận. Test rule mới không sửa khoản cũ, không duyệt khi thiếu quyền, không mở lại đầu việc đã có khoản duyệt.

## Phase 8 Dashboard và báo cáo

KPI từ database theo phạm vi, hồ sơ cần chú ý, tỷ lệ hoàn thành việc. Báo cáo nhóm hồ sơ tiếp nhận theo tuần/tháng/ngày lọc, nhóm khách/dịch vụ/owner, chỉ tiêu riêng tiền thu và doanh thu, chi tiết dịch vụ không cộng trùng. CSV; in hồ sơ/báo giá để lưu PDF. Đây là báo cáo vận hành lũy kế nhóm hồ sơ, chưa phải báo cáo chốt kỳ kế toán.

## Phase 9 Kiểm thử

Node runner đạt 17/17, Playwright đạt 4/4 desktop/mobile. Lint/typecheck/build đã chạy thành công. Các lỗi phát hiện khi chạy (SQL UUID casting, DATE parser, accessible label) đã được sửa và chạy lại. Backup/restore đã thực hiện trên database riêng, đối chiếu counts/payment totals/audit/SHA256 tài liệu.

## Phase 10 Đóng gói và bàn giao

Docker API và Next standalone đã build và smoke test cùng database mới, migration, admin bootstrap, runtime DB giới hạn quyền, Secure cookie và proxy login. Có production compose/Nginx, HTTPS configuration, grants, CI, API spec và hướng dẫn vận hành. Chưa triển khai Internet, chưa kiểm chứng SMTP và chứng thư domain thật, chưa kết nối monitoring hoặc tự đặt lịch backup trên máy chủ đích. Các bước này cần hạ tầng thật, không đánh dấu đã triển khai.

Ứng dụng local đang chạy nền bằng scripts/start-local.ps1. Dữ liệu E2E giữ trong database QA riêng, không xóa; database vận hành local là seed minh họa sạch. Credentials hiện hành ở .runtime/demo-access.txt. Bản backup cuối đã được restore đối chiếu và giao diện cuối đã xem trực tiếp trên desktop/mobile.

## Phần cần chốt khi tiếp nhận production

Cập nhật theo yêu cầu hai cấp quản trị: migration 003 và admin_accounts giới hạn một tài khoản mỗi cấp; Admin tổng hiện có giữ mật khẩu, Admin cấp 2 đã được tạo với mật khẩu riêng. API/UI chặn cấp 2 nâng quyền hoặc sửa quản trị, vai trò và cấu hình bảo mật. Bổ sung ma trận admin-levels.md, 18/18 backend tests và 4/4 browser tests cho phân cấp; đã build và khởi động lại ứng dụng local.

Chính sách tài chính và các người duyệt; domain/TLS/SMTP; mã hóa/lưu giữ tài liệu; RPO/RTO và nơi backup ngoài máy; monitoring và thử tải. Chưa có chữ ký số, hóa đơn điện tử, kết nối ngân hàng, payroll hoặc trình thiết kế workflow; các phần đó không được giả lập như đã vận hành.
