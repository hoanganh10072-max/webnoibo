# Kiến trúc hệ thống

Next.js cung cấp routing, layout và client UI tương tác. Request `/api/*` được proxy về Express, production Nginx chuyển trực tiếp API và web trên cùng origin HTTPS. Express xác thực session, kiểm tra CSRF, quyền hành động và phạm vi hồ sơ trước khi gọi nghiệp vụ và truy cập PostgreSQL. SQL dùng tham số; tên bảng động chỉ lấy từ whitelist nội bộ.

Các module backend: auth, CRM, operations, finance, reports và admin. Core chứa auth/RBAC, lỗi, validation, audit và hàm tài chính thuần. Infrastructure quản lý pool và transaction dùng cùng một connection. Frontend chia shared UI, shell, hooks, API client và feature screens. CSS tokens định nghĩa navy, teal, màu trạng thái; font Be Vietnam Pro được đóng gói local.

```mermaid
flowchart LR
    Browser[Trình duyệt] --> HTTPS[Nginx HTTPS]
    HTTPS --> Web[Next.js]
    HTTPS --> API[Express API]
    Web --> API
    API --> Auth[Session và RBAC]
    Auth --> Modules[CRM Công việc Tài chính]
    Modules --> DB[(PostgreSQL)]
    Modules --> Files[Private filesystem]
    Modules --> SMTP[SMTP]
```

## Quan hệ dữ liệu

```mermaid
erDiagram
    users ||--o{ user_roles : assigned
    roles ||--o{ user_roles : contains
    roles ||--o{ role_permissions : grants
    permissions ||--o{ role_permissions : defines
    users ||--o| employees : identifies
    users ||--o{ sessions : authenticates
    customers ||--o{ customer_contacts : care
    customers ||--o{ cases : owns
    case_types ||--o{ cases : classifies
    cases ||--o{ case_services : includes
    service_catalog ||--o{ case_services : snapshots
    case_services ||--o{ tasks : includes
    tasks ||--o{ task_status_history : tracks
    cases ||--o{ attachments : protects
    cases ||--o{ payments : receives
    payments ||--o{ payment_allocations : allocates
    case_services ||--o{ payment_allocations : settles
    payments ||--o{ refunds : refunds
    refunds ||--o{ refund_allocations : allocates
    case_services ||--o{ revenue_entries : recognizes
    case_services ||--o{ expenses : incurs
    commission_rules ||--o{ commission_records : snapshots
    tasks ||--o{ commission_records : earns
    commission_records ||--o{ commission_approvals : approves
    users ||--o{ notifications : receives
    users ||--o{ audit_logs : performs
```

## Tính nhất quán

Các thay đổi tài chính khóa hàng hồ sơ `FOR UPDATE` trước khi đọc số dư và ghi sổ. Không thể vượt công nợ do hai request thu tiền đồng thời. Mỗi receipt/refund/revenue/expense có reference duy nhất. Thu, phân bổ thu, hoàn, phân bổ hoàn, bút toán doanh thu, quy tắc hoa hồng, lịch sử duyệt và audit có trigger chống UPDATE/DELETE. Chính sách tài chính được xác nhận rõ ràng qua cấu hình; demo không được bật ở production.

Tiền dùng bigint PostgreSQL và BigInt JavaScript, trả qua JSON dưới dạng chuỗi. Tỷ lệ dùng integer basis points, half up đến VND, không dùng float cho phép tính tiền. DATE được giữ dạng chuỗi ngày, connection timezone là Asia/Ho_Chi_Minh. Chuyển timezone chỉ khi hiển thị timestamp.

## Bảo mật và vận hành

Cookie session opaque chỉ giữ raw token trong cookie HttpOnly; database giữ SHA256 hash. Mỗi request ghi phải có Origin khớp cấu hình và token CSRF gắn session. Có rate limit toàn API và riêng auth, Helmet, giới hạn body, dữ liệu React được escape. API file kiểm tra quyền khi tải, không có static mount thư mục storage. Upload kiểm tra dung lượng/MIME/magic bytes và lưu tên vật lý UUID. PDF được trả attachment và no-store. Chưa tích hợp antivirus; production hạn chế quyền storage, mã hóa volume và bổ sung scanner nếu chính sách yêu cầu.

Runtime production dùng role DB không có DDL hoặc quyền sửa sổ bất biến; migration và bootstrap dùng owner riêng. Tài khoản admin không ghi password vào log. Docker API/web chạy user node. Deadline worker chạy hàng giờ trong tiến trình API và dedupe bằng DB, phù hợp một instance; scale nhiều instance vẫn dedupe nhưng rate limit cần shared store ở môi trường nhiều replica.

Log lỗi chỉ có request ID và error code. Chưa kết nối dịch vụ monitoring bên ngoài. Health kiểm tra PostgreSQL; hạ tầng đích cần thu thập container logs, probe HTTPS, dung lượng volume và cảnh báo backup.
