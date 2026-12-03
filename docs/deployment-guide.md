# Triển khai và vận hành

Production dùng PostgreSQL, API Express, Next.js và Nginx HTTPS. Không dùng database demo cho production. Cần máy chủ Docker, domain trỏ đúng, chứng thư TLS hợp lệ, SMTP và volume private được backup. Các giá trị thật đặt trong secret manager hoặc file env ngoài Git, giới hạn quyền đọc.

## Frontend trên Netlify

`netlify.toml` build workspace `web-frontend` từ thư mục gốc. Đặt `API_INTERNAL_URL` ở phạm vi build trên Netlify thành địa chỉ HTTPS của máy chủ Express, không thêm `/api`. Đặt `APP_ORIGIN` trên máy chủ Express thành địa chỉ HTTPS mà người dùng mở để đăng nhập, không thêm dấu `/` cuối. PostgreSQL, thư mục tài liệu riêng tư, SMTP và tác vụ nhắc hạn chạy cùng phía Express theo cấu hình production bên dưới.

Khi cần xem giao diện trước khi có API, đặt `NEXT_PUBLIC_KUN_NETLIFY_PREVIEW=true` cho bản deploy nháp. Bản này hiển thị trạng thái kết nối và ẩn form đăng nhập. Gỡ biến này khi build bản chính thức có `API_INTERNAL_URL`, rồi kiểm tra `/api/health`, đăng nhập và tải tệp từ cùng tên miền của frontend.

## Cấu hình

`ops/compose.prod.yaml` yêu cầu POSTGRES_PASSWORD cho migration owner, APP_DATABASE_URL cho role runtime `kun_app`, APP_ORIGIN là origin HTTPS không có slash cuối, TLS_CERT_DIR chứa fullchain.pem/privkey.pem, SMTP_HOST/PORT/USER/PASSWORD/FROM. URL encode ký tự đặc biệt trong database URL. Không expose PostgreSQL/API/web ra Internet, chỉ Nginx 443.

```text
POSTGRES_PASSWORD=<owner random password>
APP_DATABASE_URL=postgresql://kun_app:<runtime password>@postgres:5432/kun_global
APP_ORIGIN=https://erp.example.vn
TLS_CERT_DIR=/secure/kun/tls
SMTP_HOST=smtp.example.vn
SMTP_PORT=587
SMTP_USER=<username>
SMTP_PASSWORD=<secret>
SMTP_FROM=erp@example.vn
```

## Migration và role runtime

1. Build từ workspace root: `docker compose --env-file /secure/kun/prod.env -p kun-prod -f ops/compose.prod.yaml build`.
2. Chỉ khởi động database: cùng lệnh compose với `up -d postgres`.
3. Chạy image API one-off với DATABASE_URL của `kun_owner`, NODE_ENV=production, APP_ORIGIN/SMTP đầy đủ: `node dist/scripts/migrate.js`. Tệp migration được đóng gói trong image; không cần tsx trong runtime.
4. Chạy `ops/runtime-grants.sql` bằng owner qua psql, cung cấp `app_password` bằng input bảo mật. Script tạo role kun_app khi chưa có và cấp quyền tối thiểu trên database hiện tại. Khi thêm bảng bằng migration mới, chạy lại grants; muốn đổi mật khẩu role đã có dùng ALTER ROLE trong kênh quản trị bảo mật.
5. Bootstrap trên database chưa có user bằng image API với DATABASE_URL owner và BOOTSTRAP_EMAIL/NAME/PASSWORD (>=16 ký tự) trong môi trường one-off: `node dist/scripts/bootstrap.js`. Script khóa đồng thời, từ chối khi đã có user, không in password.
6. Khởi động toàn stack, API dùng APP_DATABASE_URL runtime. Kiểm tra health HTTPS, đăng nhập, SMTP đặt lại mật khẩu, upload/download, backup và quyền nhân viên trên hạ tầng đích.

Không đặt migration vào command khởi động API dùng role app; không cho role runtime quyền CREATE/ALTER/DROP. Không tự tạo tài khoản mặc định production. Sau bootstrap, bỏ BOOTSTRAP_* khỏi môi trường và đổi mật khẩu qua giao diện theo quy trình bàn giao.

## Kiểm tra trước khi mở vận hành

Đối chiếu role thật, policy tài chính và rule không có cờ demo. Production từ chối DEMO_MODE=true, APP_ORIGIN không HTTPS hoặc thiếu SMTP. Cookie Secure chỉ hoạt động trên HTTPS. API không bật CORS cross-origin. Nginx là reverse proxy duy nhất, Express production tin một hop proxy; không expose API port trực tiếp cho nguồn không tin cậy.

Volume documents cần thuộc user node (UID 1000 trong image), không mount dưới public, mã hóa ở tầng lưu trữ. Lưu database và documents trong một bộ backup nhất quán. SMTP production cần TLS và tài khoản gửi riêng. Nếu cần antivirus/DLP, tích hợp scanner trước khi nhận tài liệu từ nguồn không tin cậy.

Health `/api/health` kiểm tra kết nối PostgreSQL. Thu container logs và cảnh báo lỗi 5xx, disk usage, thời hạn chứng thư, DB connections và tuổi bản backup. Deadline job chạy giờ trong API, DB dedupe. Môi trường nhiều replica cần rate-limit store chung và giám sát scheduler riêng.

## Nâng cấp và phục hồi

Backup trước migration. Build image có tag/version cố định, chạy migrations bằng owner, cấp lại grants cho bảng mới, khởi động image mới và chạy smoke test. Không tự động rollback bằng xóa dữ liệu; nếu thay đổi không tương thích, dùng migration sửa tiến và quy trình phục hồi có xác nhận. Không thực hiện restore đè production để thử nghiệm.

Hiện chưa có domain/TLS/SMTP thật hoặc máy chủ đích được cung cấp; báo cáo kiểm chứng local và container nằm trong test-report.md. Việc có Dockerfile không được hiểu là đã xuất bản website lên Internet.
