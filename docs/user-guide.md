# Hướng dẫn sử dụng và quản trị

## Bắt đầu

Mở ứng dụng qua đúng origin đã cấu hình. Đăng nhập bằng email và mật khẩu được cấp. Demo local có file `.runtime/demo-access.txt`. Nhấn tên tài khoản trên header để đổi mật khẩu; thao tác này đăng xuất mọi phiên. Quên mật khẩu gửi hướng dẫn qua SMTP; khi chạy development không có SMTP, mail thử nằm trong `web-backend/storage/outbox/`, không public.

## Khách hàng và hồ sơ

Tại Khách hàng, tìm theo tên/mã/điện thoại trước khi thêm. Chọn cá nhân hoặc doanh nghiệp, bổ sung người liên hệ và mã số thuế nếu có. Nhấn tên để xem lịch sử hồ sơ và ghi nhận chăm sóc. Lưu trữ cần lý do và giữ nguyên lịch sử.

Tại Tổng quan hoặc Hồ sơ, chọn Tiếp nhận hồ sơ, khách hàng, loại, người phụ trách và ngày hẹn trả. Trong chi tiết, thêm dịch vụ và giá/giảm giá tại thời điểm phát sinh. Giao nhiều đầu việc theo từng dịch vụ. Bộ lọc mở rộng có ngày, giai đoạn, loại hồ sơ, deadline và thứ tự. Nhấn nút mở ở đầu dòng để xem đầu việc ngay trong bảng.

Nhân viên vào Công việc để tìm việc của mình, cập nhật trạng thái và ghi chú. Người có quyền giao việc có thể đổi người và hạn. Hồ sơ hoàn thành chỉ khi mọi đầu việc hoàn thành. Hồ sơ đã đóng cần mở lại trước khi thay đổi công việc. Đầu việc đã có hoa hồng chờ duyệt/đã duyệt không được mở lại hoặc đổi người để tránh sai người hưởng.

## Tài liệu

Trong tab Tài liệu, tải PDF/PNG/JPEG tối đa 10 MB. Có thể liên kết dịch vụ và đầu việc, chọn phân loại. Khi bổ sung bản mới, dùng Phiên bản mới để tăng version thay vì ghi đè. Cập nhật trạng thái nhận/kiểm tra/hợp lệ. Tải xuống chỉ được thực hiện nếu quyền và phạm vi còn hiệu lực.

## Tài chính

Tab Tài chính và chi phí hiển thị phí, doanh thu, thu ròng, công nợ, giá vốn, chi phí và lợi nhuận. Nút sửa tại dịch vụ dùng điều chỉnh báo giá/giá vốn, yêu cầu lý do. Không thể giảm phí thấp hơn doanh thu hoặc thu ròng đang ghi nhận.

Ghi nhận thu tiền: chọn phương thức, ngày, mã tham chiếu duy nhất và nhập số phân bổ cho từng dịch vụ. Hệ thống tự cộng tổng; không thu vượt công nợ. Hoàn tiền: chọn phiếu thu gốc, lý do, tham chiếu và phân bổ phần hoàn vào các dịch vụ đã thu. Thực hiện điều chỉnh báo giá/doanh thu riêng nếu chính sách yêu cầu; hoàn tiền không tự xóa công nợ hay doanh thu.

Ghi nhận doanh thu: nhập giá trị và căn cứ; giá trị âm để điều chỉnh bút toán cũ, vẫn giữ lịch sử. Chi phí cần duyệt trước khi tính vào báo cáo. Nếu khoản chi đã nằm trong giá vốn, bật đúng cờ để tránh trừ hai lần. Chứng từ có thể tải ở tab Tài liệu và liên kết dịch vụ tương ứng.

In hồ sơ/báo giá bằng trình duyệt; muốn có báo cáo chi phí trong bản in, mở tab Tài chính trước khi in. Lưu PDF qua hộp thoại In của trình duyệt. CSV tại Doanh số và báo cáo có thể mở bằng Excel.

## Hoa hồng

Trong Cấu hình → Quy tắc hoa hồng, tạo phiên bản mới, chọn cơ sở tính, tỷ lệ basis points (1000 = 10%), thời gian hiệu lực và cờ demo. Không sửa quy tắc cũ. Tại Hoa hồng, chọn đầu việc hoàn thành và quy tắc phù hợp để tính dự kiến. Kiểm tra snapshot trước khi đề nghị duyệt; người có quyền riêng xác nhận và ghi nhận đã thanh toán. Trạng thái không tự thực hiện chuyển tiền.

Production chặn duyệt nếu chưa xác nhận chính sách hoặc quy tắc là demo. Cấu hình chính sách chỉ sau khi doanh nghiệp xác nhận nội dung trong open-business-decisions.md. Khi sửa báo giá/chi phí sau khi đã duyệt, hoa hồng đã lưu không tự đổi; cần quy trình điều chỉnh riêng được duyệt.

## Quản trị

Tạo tài khoản và hồ sơ nhân viên trong Cấu hình → Tài khoản. Gán nhiều vai trò bằng Ctrl trên desktop. Khóa tài khoản có hiệu lực với session hiện hữu qua session_version. Vai trò có quyền và phạm vi ALL/ASSIGNED; nhiều vai trò hợp nhất quyền và sử dụng ALL nếu bất kỳ vai trò nào có ALL. Kiểm tra tổ hợp quyền trước khi giao tài khoản.

Chỉ có một Admin tổng và một Admin cấp 2. Admin tổng hiện có giữ nguyên mật khẩu; đăng nhập lại sau khi áp dụng migration phân quyền. Admin cấp 2 chỉ được tạo/sửa/khóa tài khoản nhân viên và gán vai trò nghiệp vụ đã có; không sửa được hai tài khoản quản trị, không xem tab Vai trò & quyền hoặc Chính sách tài chính. Admin tổng tạo/sửa vai trò nhân viên và quản lý Admin cấp 2. Hai vai trò quản trị hệ thống được bảo vệ, không tạo bản sao bằng vai trò tùy chỉnh. Xem admin-levels.md và .runtime/admin2-access.txt cho bản demo.

Danh mục cho phép thêm, sửa và ngừng sử dụng, giữ dữ liệu lịch sử. Tiền tố mã hồ sơ thay đổi không tác động mã đã cấp. Nhật ký hoạt động dành cho người có quyền audit.read, bao gồm cả chi tiết tài chính; chỉ cấp quyền này cho người được phép xem toàn bộ nhật ký. Nhật ký không có chức năng sửa/xóa.
