# Kế hoạch triển khai

0. Kiểm tra thư mục, môi trường và năm hình tham chiếu.
1. SRS, luồng nghiệp vụ, từ điển dữ liệu, tiêu chí nghiệm thu và quyết định còn mở.
2. Hai ứng dụng, migration PostgreSQL, design system navy và teal, scripts kiểm tra.
3. Session opaque, scrypt, CSRF, role và permission với phạm vi ALL/ASSIGNED, nhật ký bất biến.
4. Khách hàng, hồ sơ, catalog, dịch vụ nhiều dòng, history, archive, search/filter/sort/page.
5. Giao việc, status history, deadline, thông báo, tài liệu private có version.
6. Báo giá, thu phân bổ, hoàn, doanh thu riêng, chi phí, transaction và idempotency.
7. Quy tắc phiên bản, snapshot và tính/duyệt hoa hồng có cấu hình khóa production.
8. Dashboard từ database, báo cáo và CSV.
9. Unit tài chính, integration RBAC và full lifecycle, browser desktop/mobile, backup/restore.
10. Docker, CI, bootstrap, tài liệu và báo cáo bằng chứng, nêu rõ phần cần hạ tầng production.

Mỗi phần được ghi nhận theo kết quả thực thi trong progress.md và test-report.md; tạo file không đồng nghĩa nghiệm thu.
