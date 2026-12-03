# Hai cấp quản trị

Hệ thống có một **Admin tổng** (cấp 1) và một **Admin cấp 2**. Admin tổng giám sát toàn bộ hồ sơ, phân công, tiến độ và báo cáo. Admin cấp 2 tiếp nhận hồ sơ, tải giấy tờ, nhập dịch vụ và phân công. Các chức danh nhân viên dùng phạm vi công việc được giao.

| Chức năng | Admin tổng | Admin cấp 2 |
| --- | --- | --- |
| Khách hàng, hồ sơ, dịch vụ, công việc và tài liệu | Toàn bộ | Toàn bộ |
| Báo cáo công việc và tệp kết quả | Toàn bộ nhân viên | Toàn bộ nhân viên |
| Tài chính, báo cáo doanh số, duyệt hoa hồng và nhật ký hệ thống | Có | |
| Tạo, sửa, khóa và phân vai nghiệp vụ cho nhân viên | Có | Có |
| Tạo tài khoản Admin cấp 2 khi vị trí còn trống | Có | Không |
| Sửa hoặc khóa Admin cấp 2 | Có | Không; đổi mật khẩu cá nhân qua Tài khoản của tôi |
| Sửa thông tin Admin tổng | Chính Admin tổng | Không |
| Khóa hoặc gỡ vai trò Admin tổng | Không | Không |
| Tạo/sửa vai trò và quyền của nhân viên | Có | Không |
| Xác nhận chính sách tài chính và cấu hình hệ thống | Có | Không |
| Danh mục dịch vụ và loại hồ sơ | Có | Có |
| Danh mục chi phí và quy tắc hoa hồng | Có | |

Nhân viên vào **Công việc của tôi**, nhấn **Nhận việc**, rồi **Gửi báo cáo** với phần trăm tiến độ, kết quả, vướng mắc và tệp đính kèm nếu có. Để hoàn thành, chọn trạng thái **Hoàn thành** và nhập 100%. Hai admin xem báo cáo ở mục **Báo cáo công việc** hoặc ngay trong đầu việc. Báo cáo mới gửi thông báo trong hệ thống cho hai admin. Khi Admin cấp 2 đổi người phụ trách, đầu việc về trạng thái chờ người mới nhận.

Trong **Tiếp nhận hồ sơ**, Admin cấp 2 chọn các công việc cần làm và gán một nhân viên cho mỗi công việc. Danh sách lấy từ dịch vụ đang hoạt động. Khi lưu, hệ thống tạo hồ sơ, các dịch vụ và đầu việc chờ nhận trong cùng một giao dịch. Mỗi đầu việc dùng ngày hẹn trả của hồ sơ và người được giao nhận thông báo ngay.

Khi đang thực hiện, nhân viên có thể chọn **Báo trục trặc** và nêu điều cần hỗ trợ. Admin cấp 2 nhận thông báo, xem yêu cầu tại **Trục trặc công việc**, gửi hướng xử lý và cập nhật trạng thái. Nhân viên nhận thông báo phản hồi và mở lịch sử từ đầu việc hoặc từ mục **Trục trặc công việc**. Admin tổng có quyền xem để giám sát.

API trả `user.adminLevel` (0, 1, 2), danh sách tài khoản trả `admin_level` và `can_manage`. UI sử dụng các trường này để hiển thị thao tác phù hợp. API kiểm tra độc lập, nên sửa request trực tiếp không vượt được quyền.

Migration 003 đổi vai trò Super Admin thành Admin tổng và Admin thành Admin cấp 2, giữ nguyên ID tài khoản, mật khẩu và dữ liệu. Thu hồi phiên quản trị cũ để đăng nhập lại. Bảng admin_accounts dùng khóa chính level và unique user_id, đảm bảo tối đa một tài khoản mỗi cấp, không cho cùng tài khoản giữ cả hai cấp. Gán cấp quản trị đã đăng ký không được gỡ; tài khoản Admin tổng luôn hoạt động. Chỉ vai trò hệ thống mới có admin.manage; chỉ cấp 1 có admin.roles.manage và admin.settings.manage. Không thể tạo vai trò nhân viên có quyền quản trị để lách giới hạn.

Demo hiện dùng `admin@kun.demo` và `admin2@kun.demo`; theo yêu cầu sử dụng local, hai tài khoản đã được đặt mật khẩu tạm riêng và thu hồi các phiên cũ. Thông tin hiện hành ở `.runtime/demo-access.txt`, riêng Admin cấp 2 ở `.runtime/admin2-access.txt`. Chính sách tạo/đổi/khôi phục mật khẩu mạnh không thay đổi. Tạo môi trường demo mới bằng seed vẫn sinh mật khẩu ngẫu nhiên và có sẵn hai cấp. Với production, bootstrap tạo Admin tổng trước; Admin tổng tạo Admin cấp 2 duy nhất qua màn hình Tài khoản. Nếu migration gặp nhiều quản trị viên ở cùng một cấp trong dữ liệu cũ, migration thất bại để xử lý rõ ràng, không âm thầm hạ quyền.

Migration làm thay đổi quyền DB nên môi trường production cần chạy lại ops/runtime-grants.sql bằng owner để cấp quyền cho bảng mới. Backup trước migration; không sửa sổ tài chính hoặc tài liệu.
