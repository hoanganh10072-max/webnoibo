# API KUN GLOBAL

Base path `/api`, JSON UTF-8, tiền là chuỗi nguyên VND, ngày là `YYYY-MM-DD`, UUID cho ID. Response lỗi `{error,requestId}`; status 400 validation, 401 session, 403 quyền/CSRF/Origin, 404 ngoài phạm vi hoặc không tồn tại, 409 trùng/reference/trạng thái/số dư, 413 tệp lớn, 429 rate limit. SQL lỗi nội bộ không được trả về client.

OpenAPI được sinh từ các route thực tế ở `web-backend/docs/openapi.yaml`. Chạy `node scripts/generate-api-docs.mjs` khi thêm endpoint. Payload nghiệp vụ bên dưới là giao ước chi tiết; schema trong OpenAPI gồm trường bắt buộc cho các thao tác tạo chính.

## Xác thực

`POST /auth/login` nhận `{email,password}`. Khi bật chế độ demo, trường `email` cũng chấp nhận `NHANVIEN` để đăng nhập tài khoản thử đã tạo. API trả csrfToken và cookie `kun_session`. Mọi request ghi phải có `Origin` khớp APP_ORIGIN. Sau login, request ghi bảo vệ phải có `X-CSRF-Token` và cookie được tự gửi cùng origin. `GET /auth/me` trả user, permissions, roles, scope và csrfToken. `POST /auth/logout` xóa session. `POST /auth/password` nhận `{currentPassword,newPassword}` (>=12 ký tự) và thu hồi mọi session.

`POST /auth/forgot-password` nhận `{email}`, phản hồi chung. `POST /auth/reset-password` nhận `{token,password}`. Token 30 phút, dùng một lần, database chỉ giữ hash. Không có endpoint tạo tài khoản công khai; admin tạo tài khoản trong `/admin/users`.

## Danh sách và phạm vi

Các danh sách chính trả `{items,total,page,limit}`; `page>=1`, `limit` 1–100, `q` tìm kiếm, `sort=newest|oldest|name|deadline` tùy loại. Khách hàng thêm `kind`. Hồ sơ thêm `status,owner,type,service,kind,deadline=overdue|upcoming,from,to,stage`. Công việc thêm `status,assignee,case_id,deadline`.

`GET /catalog` trả services/caseTypes/employees và expenseCategories theo quyền. Default_price chỉ trả cho người có finance.read hoặc cases.write. Nhân viên không có finance.read không nhận price/cost/discount/fee trong response hồ sơ. `/finance/*`, `/reports*`, `/commissions*` có quyền riêng. Phạm vi ASSIGNED là hồ sơ owner_id trùng user hoặc có task.assignee_id trùng user.

## Payload tạo và cập nhật chính

| Endpoint | Payload |
| --- | --- |
| POST /customers | name, kind PERSONAL/BUSINESS, contact_name/phone/email/address/tax_code/notes/source tùy chọn |
| PATCH /customers/{id} | Toàn bộ thông tin khách hàng như tạo |
| POST /customers/{id}/archive | reason |
| POST /customers/{id}/contacts | note |
| POST /cases | customer_id (tùy chọn), type_name (hoặc type_id của loại đã có), owner_id, received_at, due_at, priority LOW/NORMAL/HIGH, stage, notes, company_name (tùy chọn), assignments [{catalog_id,assignee_id}]. Admin cấp 2 phải chọn ít nhất một công việc. Gửi `assignee_id: null` để mở cho nhân viên tự nhận. |
| POST /cases/{id}/work/claim | service_ids chứa các dịch vụ mở nhận, task_ids chứa các việc chờ nhận đã giao cho nhân viên hiện tại. Chọn từ 1 đến 50 việc. Trả task_ids đã chuyển sang PROCESSING. |
| PATCH /cases/{id} | owner_id, due_at, stage, priority, notes, company_name (tùy chọn, gửi chuỗi rỗng để xóa tên công ty) |
| POST /cases/{id}/status | status PREPARING/PROCESSING/WAITING/COMPLETED/CANCELLED/ARCHIVED, reason |
| POST /cases/{id}/services | catalog_id, price, discount, due_at, owner_id |
| POST /tasks | case_id, service_id, title, description, assignee_id, start_at, due_at, priority |
| PATCH /tasks/{id} | status WAITING/PROCESSING/COMPLETED, notes; assignee_id/due_at cần tasks.assign |
| POST /files | multipart file, case_id, category, service_id/task_id/document_key tùy chọn |
| PATCH /files/{id} | status MISSING/RECEIVED/REVIEW/VALID/INVALID |
| PATCH /finance/services/{id} | price, discount, cost, reason |
| POST /finance/{caseId}/payments | amount, method BANK/CASH/OTHER, reference, paid_at, allocations [{service_id,amount}] |
| POST /finance/{caseId}/refunds | payment_id, amount, reference, reason, refunded_at, allocations [{service_id,amount}] |
| POST /finance/{caseId}/revenue | service_id, amount (có thể âm), reference, recognized_at, reason |
| POST /finance/{caseId}/expenses | service_id, category_id tùy chọn, title, amount, included_in_cost, incurred_at, payee, reference |
| POST /expenses/{id}/status | status APPROVED/PAID/REJECTED, reason |
| POST /commission-rules | name, catalog_id, basis REVENUE/GROSS_PROFIT/FIXED, rate_bps, fixed_amount, effective_from, effective_to hoặc null, demo |
| POST /commissions/calculate | task_id, rule_id, calculated_at |
| POST /commissions/{id}/status | status PENDING/APPROVED/PAID/REJECTED, reason |
| POST /admin/users | name, email, password, role_ids[], department/position/phone tùy chọn |
| PATCH /admin/users/{id} | name, active, role_ids[], department/position |
| POST /admin/roles | name, scope ALL/ASSIGNED, permissions[] |
| PATCH /admin/roles/{id} | scope, permissions[] |
| POST /admin/catalog/{type} | name, description/default_price cho services; type services/caseTypes/expenseCategories |
| PATCH /admin/catalog/{type}/{id} | name, active, description/default_price nếu services |
| PUT /admin/settings/{key} | value; key case_prefix hoặc finance_policy |
| POST /notifications/{id}/read | {} |

`GET /cases/{id}` trả services/tasks/history/attachments; file không lộ storage_key. `GET /finance/{caseId}` trả dịch vụ và totals cùng payments/refunds/expenses/revenueEntries. `GET /tasks/{id}/history` trả lịch sử. `GET /customers/{id}` trả liên hệ chăm sóc và các hồ sơ trong phạm vi. `GET /files/{id}/download` trả attachment no-store sau kiểm tra quyền; không public URL.

Nhân viên dùng `GET /cases?view=work` để xem các hồ sơ đang mở còn ít nhất một đầu việc tự nhận. `GET /cases/{id}/work` trả thông tin hồ sơ tóm tắt và các đầu việc còn mở tự nhận. Việc đã giao đích danh tiếp tục xuất hiện qua `GET /tasks` theo phạm vi người thực hiện. Chi tiết và tệp hồ sơ tiếp tục kiểm tra quyền được giao.

Ô tìm kiếm hồ sơ dùng `GET /cases?search_by=names&q=...` để tìm theo tên công ty, tên khách hàng hoặc loại hồ sơ.

`GET /dashboard` KPI trong phạm vi. `GET /reports` và `/reports/export` cần from/to, optional kind/service/owner. Báo cáo theo nhóm hồ sơ tiếp nhận và số tài chính lũy kế, định nghĩa được trả trong `definition`. CSV có BOM và escape công thức spreadsheet. `GET /audit` chỉ cho audit.read, bao gồm nhật ký tài chính; không cấp quyền này cho người bị cấm xem dữ liệu đó.

Không có endpoint DELETE cho khách hàng/hồ sơ/sổ tài chính. Các điều chỉnh tài chính phải được thêm bằng bút toán hoặc cập nhật có audit tại endpoint được phép. Không có endpoint chuyển tiền ngân hàng.

## Hai cấp quản trị

`GET /auth/me` trả thêm `user.adminLevel` = 0/1/2. `GET /admin/users` trả `admin_level` và `can_manage`; `GET /admin/roles` trả `admin_level` và `occupied` để chọn vai trò hợp lệ. Một tài khoản mỗi cấp, giữ nguyên đăng ký cấp quản trị, Admin tổng không được khóa. Admin cấp 2 chỉ ghi tài khoản có admin_level=0 và chỉ gán vai trò nhân viên. POST/PATCH /admin/roles và GET/PUT /admin/settings yêu cầu Admin tổng, kiểm tra cấp thực tế ở server. Quyền admin.manage dành cho hai vai trò hệ thống; admin.roles.manage/admin.settings.manage chỉ dành cho Admin tổng. Không cấp các quyền này cho vai trò tùy chỉnh. Request vi phạm quyền trả 403, cấp trùng hoặc gỡ cấp quản trị trả 409.
