# Sao lưu và khôi phục

Sao lưu gồm PostgreSQL custom-format dump, thư mục documents private và manifest SHA256. File outbox development chứa reset token không đưa vào archive documents. Bản sao có dữ liệu nhạy cảm: lưu ở volume mã hóa, giới hạn truy cập, chuyển thêm một bản ra hạ tầng khác và đặt retention theo chính sách doanh nghiệp.

## Local Windows

```powershell
.\ops\backup.ps1
.\ops\verify-restore.ps1 -BackupDirectory 'D:\webnoibo\backups\<timestamp>'
```

Script dump chạy trong container PostgreSQL và dùng docker cp, tránh ghi binary qua PowerShell redirect. verify-restore kiểm tra checksum, tạo database mới `kun_restore_<uuid>`, restore no-owner/no-privileges, so sánh khách hàng/hồ sơ/dịch vụ/công việc/tài liệu/khoản thu/audit và tổng tiền thu với nguồn. Chỉ xóa database test được sinh và kiểm tra tên, không thay thế nguồn. Nếu kiểm tra thất bại, database test được giữ để chẩn đoán. Chạy khi tạm ngưng ghi hoặc nguồn không có thay đổi kể từ backup.

`restore-report.json` ghi bằng chứng và số đối chiếu. Checksum ZIP bảo đảm tệp backup không thay đổi; khi phục hồi thực tế cần giải nén documents vào volume riêng rồi kiểm chứng tải tài liệu với quyền đúng. Kiểm tra khôi phục documents cũng so sánh hash từng file với nguồn và ID storage_key của bản dump trong bài kiểm chứng local.

## Production

Thực hiện trong cửa sổ bảo trì hoặc snapshot nhất quán: tạm dừng các request ghi API, tạo dump và snapshot documents, kiểm tra manifest, sau đó mở lại. Không dùng script local mặc định để sao lưu volume Docker production: mount documents volume vào container backup chỉ đọc và archive thư mục documents. Dùng pg_dump của cùng major hoặc phù hợp với PostgreSQL server.

Khôi phục thử vào DB/volume/network riêng, không route traffic thật. Tạo role migration owner, pg_restore, cấp lại quyền runtime, khôi phục documents và kiểm tra hash. Thu hồi sessions/password reset tokens trên bản phục hồi trước khi mở vận hành. Kiểm tra đăng nhập, đối chiếu công nợ/doanh thu, tải một tài liệu, khôi phục hàng đợi thông báo nếu cần. Không chuyển mail hoặc kết nối ngân hàng từ môi trường thử.

Lập lịch backup qua công cụ hạ tầng được doanh nghiệp chọn; trong lần triển khai này chưa tạo automation theo lịch hay đẩy dữ liệu ra dịch vụ ngoài. RPO/RTO, lưu giữ và người có quyền restore là quyết định vận hành phải chốt trước production.
