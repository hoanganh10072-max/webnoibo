# Các quyết định nghiệp vụ còn mở

Chưa có xác nhận chính sách vận hành thực tế. Hệ thống ban đầu khóa duyệt và thanh toán hoa hồng trong production cho đến khi quản trị viên xác nhận cấu hình. Demo được phép dùng quy tắc minh họa có nhãn và snapshot.

| Quyết định | Cấu hình và cách xử lý hiện tại |
| --- | --- |
| Thời điểm ghi nhận doanh thu | Ghi nhận thủ công bằng bút toán có quyền, ngày và lý do; không suy từ tiền thu |
| Cơ sở hoa hồng | REVENUE, GROSS_PROFIT hoặc FIXED; snapshot phiên bản quy tắc |
| Chi phí trong giá vốn | Mỗi chi phí có included_in_cost, chỉ trừ phần chưa trong giá vốn |
| Thời điểm phát sinh hoa hồng | Tính dự kiến theo yêu cầu; phải hoàn thành việc trước khi đề nghị và duyệt |
| Làm tròn | Demo làm tròn VND half up bằng BigInt, rate tính bằng basis points |
| Giảm giá và hoàn tiền | Báo giá chưa nhận doanh thu được chỉnh có audit; hoàn phải liên kết khoản thu và giới hạn số còn hoàn |
| Công nợ khó đòi, hủy hồ sơ đã ghi nhận | Không tự xóa công nợ hay đảo doanh thu; dùng bút toán điều chỉnh có lý do |
| Quyền duyệt tài chính | Vai trò cấu hình, quyền tách read/write/approve; production cần xác nhận người được cấp |
| Định dạng mã hồ sơ | Prefix cấu hình, sequence PostgreSQL bảo đảm duy nhất |
| Danh mục và trạng thái | Quản trị được chỉnh danh mục; workflow chuẩn có lịch sử; workflow tùy biến cần xác nhận thêm |
| Tệp nhạy cảm và lưu trữ | Private filesystem ngoài public, quyền kiểm tra khi tải; production mount volume mã hóa và lịch lưu giữ cần xác nhận |
| Thuế, kế toán và bảng lương | Báo cáo vận hành, chưa phải phần mềm kế toán/khai thuế hay payroll theo pháp luật |

Không dùng dữ liệu từ các ảnh làm expected result. Không tự gửi tiền, chốt sổ hoặc thanh toán ngân hàng.
