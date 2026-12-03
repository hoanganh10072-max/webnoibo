# Báo cáo kiểm chứng local

Ngày 25 tháng 11 năm 2026. Môi trường Windows, Node 24, PostgreSQL 16 trong Docker, Chrome qua Playwright. Dữ liệu dùng hoàn toàn là demo/QA.

| Kiểm tra | Kết quả và bằng chứng |
| --- | --- |
| TypeScript strict frontend/backend | npm run typecheck đạt |
| ESLint | npm run lint đạt |
| Unit và integration | npm test đạt 18/18 theo Node test runner: 3 unit, 14 bước integration và test cha sau cập nhật hai cấp quản trị |
| Browser desktop/mobile | npm run test:e2e đạt 4/4, hai kịch bản trên mỗi viewport |
| Production build | npm run build đạt cho cả Next.js và Express |
| Dependency audit | npm audit: 0 vulnerabilities tại thời điểm kiểm tra |
| Docker API | Build kun-global-api:local đạt, runtime user node |
| Docker web | Build kun-global-web:local đạt, Next standalone và assets chạy được |
| Container smoke | scripts/package-smoke.mjs PASS: migrate DB sạch, bootstrap admin, grants tối thiểu, login qua Next proxy, Secure/HttpOnly cookie, customer+audit transaction |
| Backup và restore | ops/backup.ps1 + verify-restore.ps1 PASS: SHA256 archive, restore database mới, counts và tổng payment/audit khớp, giải nén và đối chiếu hash từng tài liệu được DB tham chiếu |

## Bộ integration

Tạo employee/accounts và roles, kiểm tra unauthenticated/Origin/CSRF/RBAC, tạo khách/trùng điện thoại, danh mục, hồ sơ đồng thời mã khác nhau, nhiều dịch vụ/đầu việc, phạm vi nhân viên, không lộ trường tài chính, tài liệu private/version/MIME giả, nhiều lần thu/phân bổ/duplicate/overpay, hoàn tiền, ghi nhận doanh thu độc lập, chi phí trong/ngoài giá vốn, snapshot hoa hồng/version/duyệt, policy chặn production khi chưa xác nhận, báo cáo và audit, admin cuối cùng, đóng hồ sơ, archive và password/session/reset một lần.

Expected fixture: phí và doanh thu 1.500.000, thu ròng 750.000, nợ 750.000, giá vốn 600.000, chi phí ngoài giá vốn 50.000, lợi nhuận gộp 850.000, hoa hồng duyệt 55.000 và lợi nhuận sau chia 795.000 VND. Chi tiết hồ sơ, dịch vụ và báo cáo khớp.

## Bộ browser

Đăng nhập admin, chờ KPI và bảng API, tạo khách qua form, tìm kiếm, tiếp nhận hồ sơ, thêm dịch vụ, giao đầu việc, hoàn thành việc, thu tiền và tải PDF. Mở các trang tasks/employees/commissions/settings/audit/notifications/account và các tab cấu hình; không có lỗi JavaScript. Nhân viên bị chặn admin và báo cáo tài chính. Kiểm tra menu mobile và không tràn ngang toàn trang (bảng scroll riêng).

Ảnh kiểm chứng được xem trực tiếp ở test-results; báo cáo HTML ở playwright-report/index.html. Đây là artifact QA bỏ qua bởi Git. Báo cáo package smoke ở .runtime/package-smoke/report.json; bản backup và restore-report.json ở backups theo timestamp. Không phát hành các env/grants/credential file trong .runtime.

Khi bàn giao, database có các bản ghi E2E đã được giữ nguyên dưới tên QA riêng, tên ở `.runtime/qa-database.txt`; database `kun_global` được migrate và seed bộ minh họa sạch. Kiểm tra đọc cuối xác nhận 12 khách hàng, 12 hồ sơ, 10 đang xử lý, 5 sắp hạn, 2 quá hạn và 6 nhân viên. Biểu đồ có 12 cột dữ liệu hiển thị. Ảnh cuối của dashboard, báo cáo, chi phí dịch vụ và mobile ở `.runtime/previews/`. Không chạy lại E2E ghi dữ liệu vào bộ demo sạch sau bước này.

## Giới hạn kết luận

Cập nhật hai cấp quản trị đã kiểm tra thêm: tạo đồng thời hai Admin cấp 2 chỉ một request thành công; cấp 2 bị chặn tạo admin, tự nâng quyền, sửa/khóa hai tài khoản quản trị, tạo/sửa vai trò và thay đổi chính sách hệ thống. Admin tổng vẫn sửa được Admin cấp 2, nhân viên vẫn do cấp 2 quản lý. SQL trực tiếp cũng bị chặn khi gán trùng Admin tổng, gỡ đăng ký quản trị hoặc khóa Admin tổng. Playwright admin-levels.spec.ts đạt 4/4 trên desktop/mobile, kiểm tra các nút, biểu mẫu và request bị cấm. Lint, typecheck, build frontend/backend và hai Docker image đạt. Database local xác nhận đúng một admin@kun.demo cấp 1 và một admin2@kun.demo cấp 2. Dữ liệu khách hàng/hồ sơ và mật khẩu Admin tổng được giữ nguyên; số nhân viên nay là 7 do thêm tài khoản cấp 2.

Kiểm thử local/container không thay thế UAT nghiệp vụ trên quy tắc được doanh nghiệp xác nhận, thử tải theo dung lượng thật hoặc audit bảo mật độc lập. Chưa thử domain HTTPS thật, SMTP delivery, restore lên máy chủ đích, monitoring bên ngoài và quy trình backup theo lịch. Không tuyên bố đã deploy Internet. Chỉ trạng thái vận hành được ghi nhận khi duyệt/thanh toán, không chuyển tiền thật.
