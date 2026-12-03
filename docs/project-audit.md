# Kiểm tra dự án ngày 25 tháng 11 năm 2026

Workspace triển khai là `D:\webnoibo`, thư mục trống, chưa có Git repository, mã nguồn hay cấu hình cần bảo tồn. Đường dẫn visualizations ở giao diện chat cũng trống và không phải mã nguồn ứng dụng. Không sửa các container hay dự án khác trên máy.

Đã đọc toàn bộ DOCX và trích xuất, xem trực tiếp cả năm ảnh trong `references/`. Ảnh là mockup độc lập, có mã HS-003 và số liệu tài chính không nhất quán. Seed sẽ dùng bộ riêng, có nhãn minh họa.

Máy có Node 24, npm 11, Docker Engine 29. Sử dụng hai ứng dụng theo cấu trúc đã trao đổi: Next.js App Router TypeScript và Express TypeScript; PostgreSQL, SQL migration và node-postgres với câu lệnh tham số hóa. Không cần ORM để thực thi ràng buộc hoặc transaction. CSS design system riêng cho dashboard dữ liệu dày; thư viện Lucide và Recharts.

Chạy local ở cổng 3000, 4000, PostgreSQL 55432. Cổng database bind loopback. Không đăng ký hosting Sites vì backend Node/PostgreSQL cần môi trường Docker được mô tả trong ops, không phải Worker tĩnh.
