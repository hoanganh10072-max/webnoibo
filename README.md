# KUN GLOBAL ERP và CRM

Ứng dụng nội bộ quản lý khách hàng, hồ sơ nhiều dịch vụ, công việc, tài liệu riêng tư và tài chính. Giao diện tiếng Việt, VND, ngày `dd/MM/yyyy`, múi giờ `Asia/Ho_Chi_Minh`. Giao diện bám năm ảnh gốc trong `references/`, dữ liệu demo được tạo riêng.

Hai ứng dụng trong npm workspace: `web-frontend` dùng Next.js 16 và React 19; `web-backend` dùng Express 5, PostgreSQL 16 và node-postgres. SQL tham số hóa, migration có version, TypeScript strict. Không lưu dữ liệu nghiệp vụ trong localStorage.

## Chạy local

Máy hiện tại đã cài dependencies, tạo `.env` riêng, migrate và seed. Mở **http://localhost:3000**. Thông tin tài khoản demo nằm trong `.runtime/demo-access.txt`, không đưa vào Git. Nếu cần khởi động lại:

```powershell
cd D:\webnoibo
docker compose --env-file .env -p kun-global -f ops/compose.dev.yaml up -d
npm run dev
```

Để chạy nền bằng bản đã build trên Windows: `scripts/start-local.ps1` (hoặc thêm `-Build` để dừng bản nền cũ và build trước). Dừng bằng `scripts/stop-local.ps1`. Trên Windows phải dừng bản standalone đang chạy trước khi dùng `npm run build` để tránh khóa thư mục. Các script chỉ quản lý process có command path của dự án; giữ nguyên volume database. Tại lần bàn giao này ứng dụng được chạy nền theo cách đó.

Trên máy mới: cài Node 24, Docker, chạy `npm ci`, tạo root `.env` với `POSTGRES_PASSWORD` ngẫu nhiên, sao chép `web-backend/.env.example` thành `.env`, đặt `DATABASE_URL` khớp mật khẩu. Khởi động database bằng lệnh trên. Chỉ với môi trường demo, đặt `DEMO_MODE=true`, chạy `npm run db:migrate` rồi `npm run db:seed`. Seed từ chối production và không ghi đè database đã có tài khoản.

Frontend: 3000. Backend: 4000 (loopback). PostgreSQL: 55432 (loopback). Truy cập qua `localhost`, khớp `APP_ORIGIN`. Cổng của các dự án Docker khác trên máy được giữ nguyên.

## Kiểm tra

```powershell
npm run lint
npm run typecheck
npm test
npm run build
npm run test:e2e
npm audit
```

Integration test tự tạo database `kun_test_<timestamp>`, migrate và xóa đúng database test khi kết thúc. User database của môi trường test cần quyền CREATEDB. E2E cần app đang chạy, demo access file và Chrome; tạo bản ghi QA riêng trong database demo, không chạy trên dữ liệu production. Không bật trace/video cho tài khoản production. Kết quả kiểm chứng ở `docs/test-report.md`.

## Tài liệu

- `docs/srs.md`: yêu cầu, use case, tiêu chí nghiệm thu.
- `docs/architecture.md`: kiến trúc, ERD và bảo mật.
- `docs/data-dictionary.md`: bảng dữ liệu và chỉ tiêu tài chính.
- `docs/api.md`, `web-backend/docs/openapi.yaml`: API.
- `docs/user-guide.md`: sử dụng và quản trị.
- `docs/admin-levels.md`: một Admin tổng và một Admin cấp 2, phạm vi quyền và tài khoản demo.
- `docs/deployment-guide.md`: Docker, HTTPS, admin đầu tiên, SMTP và vận hành.
- `docs/backup-restore.md`: sao lưu và khôi phục.
- `docs/open-business-decisions.md`: chính sách cần chủ doanh nghiệp xác nhận.
- `docs/progress.md`: phạm vi và bằng chứng theo giai đoạn.

## Trước khi dùng dữ liệu thật

Tạo môi trường production sạch, không nạp seed demo. Xác nhận chính sách tài chính và người được cấp quyền, cấu hình domain/TLS/SMTP, lưu trữ có mã hóa và backup ngoài máy. Bộ hiện tại đã kiểm tra local; chứng thư, email thực tế, monitoring bên ngoài và triển khai lên máy chủ của doanh nghiệp cần được cấu hình trên hạ tầng đích. Không có kết nối ngân hàng và không tự chuyển tiền. Ghi nhận “Đã thanh toán” chỉ là trạng thái vận hành có audit.
