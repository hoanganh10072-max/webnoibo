# Từ điển dữ liệu và chỉ tiêu

UUID là khóa chính nghiệp vụ, bigint identity cho audit. Quan hệ có khóa ngoại, mã khách/hồ sơ/phiếu thu/email đăng nhập và reference tài chính có unique constraints. Schema thực thi nằm trong `web-backend/migrations/`.

| Nhóm bảng | Trường và ràng buộc chính |
| --- | --- |
| users, employees | name/email/password_hash/active/session_version; nhân viên liên kết user duy nhất |
| roles, permissions, user_roles, role_permissions | Vai trò cấu hình; scope ALL hoặc ASSIGNED; unique cặp quan hệ |
| admin_accounts | Một dòng mỗi cấp 1/2, user_id duy nhất; vai trò hệ thống có admin_level, cấp quản trị được bảo vệ và Admin tổng luôn hoạt động |
| sessions, password_resets | Token hash; thời hạn; CSRF gắn session; reset dùng một lần |
| customers | code, kind PERSONAL/BUSINESS, name, contact, phone/email/address/tax_code/source/notes; archived_at |
| customer_contacts | note, created_by, thời điểm chăm sóc |
| case_types, service_catalog, expense_categories | Danh mục active/inactive; giá tham khảo không sửa giá lịch sử |
| cases | code duy nhất, customer/type/owner, received_at/due_at/returned_at, status, stage, priority, notes, close_reason |
| case_services | catalog_id, snapshot name/price, discount <= price, cost, owner, due_at, status |
| tasks | case/service, title/description, assigned_by/assignee, start/deadline/status/priority/notes |
| case_status_history, task_status_history | old/new status, actor, thời điểm và lý do hồ sơ |
| attachments | case/customer/service/task, document_key/version unique, filename/mime/size/storage_key/category/status/uploader |
| payments, payment_allocations | amount > 0, method/reference/date/actor; phân bổ theo dịch vụ, tổng bằng receipt |
| refunds, refund_allocations | Khoản thu gốc, reason/reference/date; phân bổ không vượt số còn hoàn |
| revenue_entries | amount có thể âm, reason/reference/recognized_at; lũy kế không âm hoặc vượt phí phải thu |
| expenses | service/category/title/amount/included_in_cost/incurred_at/payee/reference/status/reason |
| commission_rules | basis REVENUE/GROSS_PROFIT/FIXED, rate_bps, fixed_amount, hiệu lực, demo; chỉ thêm phiên bản |
| commission_records | task/employee/rule/snapshot/basis_amount/amount/calculated_at/status; unique task+rule |
| commission_approvals | Lịch sử chuyển trạng thái, reason và người duyệt |
| notifications | user/title/message/case/read_at/dedupe_key |
| audit_logs | actor/action/entity/id/before/after/request_id/time, append-only |
| system_settings | JSON policy xác nhận tài chính và prefix hồ sơ |

## Công thức

Phí phải thu = price − discount. Tiền thực thu ròng = tổng payment allocations − refund allocations. Công nợ = phí phải thu − tiền thực thu ròng. Khoản hoàn khôi phục công nợ; nếu đồng thời giảm nghĩa vụ khách hàng, cần điều chỉnh báo giá có lý do riêng. Không tự động giảm doanh thu khi hoàn tiền.

Doanh thu ghi nhận = tổng revenue_entries, độc lập dòng tiền. Giá vốn = cost của dịch vụ. Chi phí ngoài giá vốn = các expenses đã APPROVED/PAID và included_in_cost=false. Chi phí included_in_cost=true là chứng từ giải thích giá vốn, không trừ lần nữa; tổng phần đã duyệt không được vượt cost.

Lợi nhuận gộp = doanh thu ghi nhận − giá vốn − chi phí ngoài giá vốn. Hoa hồng = max(cơ sở, 0) × rate_bps / 10000, làm tròn half up VND; hoặc fixed_amount. Lợi nhuận sau chia = lợi nhuận gộp − hoa hồng APPROVED/PAID. Dự kiến và chờ duyệt không trừ vào lợi nhuận đã duyệt.

Các báo cáo hiện chọn **nhóm hồ sơ có ngày tiếp nhận trong khoảng lọc**, rồi tổng hợp số tài chính lũy kế đến hiện tại của dịch vụ thuộc nhóm. Lọc dịch vụ chỉ tính phần dịch vụ khớp, không lấy tổng phí cả hồ sơ lặp lại. Biểu đồ là doanh số phí dịch vụ theo ngày tiếp nhận, không phải biểu đồ doanh thu theo ngày hạch toán. Báo cáo kỳ kế toán/chốt sổ phải xây trên chính sách ghi nhận được doanh nghiệp phê duyệt; không đánh đồng báo cáo nhóm hồ sơ với báo cáo kế toán kỳ.

## Bộ đối chiếu test

Hai dịch vụ phí 1.000.000 và 500.000 VND, giá vốn 400.000 và 200.000. Thu 700.000 rồi 100.000, hoàn 50.000 → thu ròng 750.000, công nợ 750.000. Doanh thu được ghi nhận riêng 1.500.000. Chi phí 300.000 nằm trong giá vốn và 50.000 ngoài giá vốn → lợi nhuận gộp 850.000. Hoa hồng đầu việc ở dịch vụ thứ nhất 10% × 550.000 = 55.000 → lợi nhuận sau chia 795.000. Các số này là fixture nhất quán, không lấy từ ảnh.
