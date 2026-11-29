# Quy trình cài đặt và phục hồi tài khoản

Tài liệu này thay các mô tả rải rác về cài đặt cấp phép, chọn tài khoản và phục hồi mật khẩu. Chi tiết kỹ thuật của giao thức nằm ở `docs/HAK_LICENSING.md`; mã mẫu ở `templates/hak-licensing/node`.

## 1. Phạm vi

- Áp dụng cho **repo đích được kiểm tra**, không áp dụng cho HAK_AI_AGENT_CONTROL_CENTER và HAK_AI_SKILLS.
- Chỉ chạy khi operator chủ động chọn trong Control Center:
  - **Repo đích là ứng dụng của HAK**: dùng giấy phép HAK v4 và HTML quản trị chung của HAK.
  - **Repo đích NGOÀI HAK**: chỉ khi đồng ý đề xuất thì tạo giấy phép riêng và HTML cấp phép riêng, không dùng khóa, tiền tố hay HTML của HAK.
  - Không chọn gì thì không kiểm tra và không hỏi.
- Mọi thay đổi vào repo đích đi qua nhánh và PR. Quy trình này không tự phát hành, tự gộp hay tạo tag.

## 2. Ai làm gì

| Vai trò | Việc |
|---|---|
| Operator (Control Center) | Chọn repo đích và loại (HAK hoặc ngoài HAK), trả lời câu hỏi đề xuất, duyệt PR |
| Agent | Nâng cấp repo đích theo lời nhắc, chạy kiểm thử, mở PR |
| Người dùng cuối | Cài app, sao chép mã yêu cầu, nạp phản hồi, chọn cách dùng, đặt mật khẩu |
| Quản trị app | Thêm, xóa tài khoản, đổi mật khẩu trong app |
| Quản trị cấp phép (HAK, hoặc chủ repo với repo ngoài HAK) | Cấp mã phản hồi và file cấp phép; giữ khóa riêng (`.hakkey` hoặc `.<nhà-phát-hành>key`) và mật khẩu |

## 3. Quy trình A: kiểm tra repo và đề xuất

1. Operator nhập repo đích trong form "Giao việc cho AI" và tick đúng một ô (HAK hoặc ngoài HAK).
2. Control Center đọc repo qua GitHub (chỉ đọc, tối đa 40 file nguồn) và báo bốn chức năng:
   - `licenseInstall`: cài đặt cấp phép;
   - `accountChoice`: chọn 1 người sử dụng hoặc dùng tài khoản khi cài;
   - `multiAccount`: một hoặc nhiều tài khoản (tài khoản đầu là quản trị);
   - `passwordRecovery`: phục hồi mật khẩu quản trị bằng giấy phép.
   Kèm rà soát (a) thiếu phục hồi, (b) lưu giấy phép bằng `safeStorage`, (c) `policy.qa.json` hoặc lệnh `--qa-*` trong mã phát hành (chặn), (d) smoke dùng lại thư mục dữ liệu, (e) script nghiệm thu không in chẩn đoán, (f) khóa công khai đọc từ biến môi trường hoặc cờ (chặn).
3. Thiếu chức năng nào, API trả `409` kèm câu hỏi nêu đúng phần thiếu, tên hiển thị và mã app đề xuất (`com.hakgroup.<ma-app>` hoặc `com.<nhà-phát-hành>.<ma-app>`).
4. Operator chọn:
   - **Đồng ý** → `licensingConfirmed:true`: lời nhắc có thêm khối cài đặt, phục hồi và prompt đã điền sẵn (`licensing.recoveryPrompt`); agent nâng cấp repo đích.
   - **Từ chối** → `licensingDeclined:true`: công việc chạy bình thường, không đổi gì.
5. Kết quả kiểm tra chỉ là gợi ý. Người rà soát xác nhận trước khi tin.

## 4. Quy trình B: cài đặt lần đầu trên máy người dùng

Thứ tự cố định: **giấy phép trước, tài khoản sau**.

1. **Kích hoạt giấy phép**
   1. App hiện tên và nút sao chép mã yêu cầu (`HAK4.…`, hoặc tiền tố riêng với repo ngoài HAK). Mỗi lần tạo mới có nonce 16 byte và cặp X25519 mới, mã máy tính lại.
   2. Người dùng gửi mã cho quản trị cấp phép và **giữ cửa sổ mở**.
   3. Quản trị dán mã vào HTML cấp phép, kiểm tra mã app, mã máy, hạn dùng, rồi gửi lại **cả hai**: mã phản hồi (`HAKA4.…`) và file cấp phép (`.haksetup`).
   4. App chỉ mở khóa khi cả hai đạt: đúng chữ ký, đúng yêu cầu đang chờ, đúng mã app, đúng mã máy, còn hạn, giải mã ra cấu hình `{}`.
2. **Chọn kiểu cài đặt** (khi app yêu cầu thông tin công ty, mặc định là có): xem mục 4A.
3. **Chọn cách dùng** (một lần khi cài; đổi được trong Cấu hình):
   - **1 người sử dụng**: bấm **Bỏ qua**. Đăng nhập không cần tài khoản, không cần mật khẩu.
   - **Sử dụng tài khoản đăng nhập**: bắt buộc tạo tên đăng nhập và mật khẩu (tối thiểu 8 ký tự). Tài khoản đầu tiên là quản trị.
4. App mở. Mỗi lần chạy sau đó app tự kiểm tra lại chữ ký, mã app, mã máy và hạn dùng; mọi lối mở trực tiếp đều phải qua kiểm tra này.

Cài lại hoặc đổi máy cần yêu cầu mới và phê duyệt mới. Giấy phép hết hạn thì kích hoạt lại; việc này **không** đổi tài khoản.

## 4A. Thông tin công ty: lấy từ giấy phép và đối chiếu mã số thuế

**Nguyên tắc:** thông tin công ty (`TenCty`, `MST`, `DiaChi`, `SDT`, ...) chỉ lấy từ giấy phép do quản trị cấp phép (capphep) cấp, nằm trong phần cấu hình đã mã hóa của file cấp phép. App chỉ đọc, không có chỗ sửa. Mỗi lần đổi thông tin công ty phải **cấp lại mã yêu cầu mới, mã phản hồi và file**. Mã số thuế (MST) là khóa nhận diện công ty: 10 số, hoặc 10 số-3 số cho chi nhánh; bỏ khoảng trắng và dấu chấm khi so sánh.

Mục đích: giấy phép của công ty A không mở được app đang giữ dữ liệu của công ty B.

Khi kích hoạt, người cài **bắt buộc** chọn một trong hai:

| Kiểu | Khi dùng | App làm gì |
|---|---|---|
| **Cài mới** | Máy mới hoặc cài lại | Thông tin công ty trong app đúng như giấy phép. Nếu máy đang có dữ liệu của công ty khác (MST khác) thì **từ chối**, nêu rõ hai MST; chọn "Cập nhật thay đổi" với giấy phép đúng công ty, hoặc xóa dữ liệu cũ rồi cài mới |
| **Cập nhật thay đổi** | Đổi tên, địa chỉ, điện thoại... của cùng công ty, hoặc gia hạn | Đối chiếu MST của giấy phép với dữ liệu gắn trên máy và dữ liệu của app. Khớp thì thay thông tin theo giấy phép, giữ dữ liệu; không khớp thì từ chối và đề nghị cấp phép lại đúng công ty |

Các điểm đối chiếu (đều nêu **lý do rõ ràng** khi không khớp):
1. **Cài mới / cập nhật**: như bảng trên.
2. **Phục hồi mật khẩu quản trị**: MST trong file cấp phép phải khớp dữ liệu công ty trên máy và dữ liệu của app; không khớp thì không đổi mật khẩu ("Không phục hồi được mật khẩu: ... giấy phép của ... nhưng ... là ..."). Phục hồi không đổi công ty đã gắn.
3. **Mỗi lần mở app** (và mỗi 30 giây khi chạy): so MST của giấy phép với (a) công ty gắn trên máy lúc cài và (b) công ty trong dữ liệu của chính app (ứng dụng cung cấp hàm `dataCompany`). Không khớp, hoặc chưa gắn công ty, thì app khóa, hiện màn kích hoạt kèm lý do và đề nghị cấp phép lại.

Với app chỉ cần kích hoạt (không có công ty), đặt `requireCompany:false` và giữ cấu hình `{}`.

## 5. Quy trình C: quản lý tài khoản

| Việc | Ai | Điều kiện |
|---|---|---|
| Thêm, xóa tài khoản, đổi mật khẩu | Quản trị | Phiên đăng nhập của quản trị; luôn còn ít nhất một quản trị; tối đa 50 tài khoản; xóa tài khoản hoặc đổi mật khẩu thì mọi phiên đang đăng nhập của tài khoản đó bị hủy ngay |
| Chuyển từ "1 người" sang tài khoản | Người dùng trong Cấu hình | Tạo tài khoản đầu (quản trị) và mật khẩu |
| Chuyển từ tài khoản về "1 người" | Quản trị | Nhập đúng tên và mật khẩu của một quản trị |
| Đăng nhập sai | Mọi tài khoản | Sai 5 lần thì khóa tài khoản đó 60 giây; tài khoản khác không bị khóa |

Không có vai trò hay phân quyền chi tiết. Phân quyền và cách tạo tài khoản của phiên bản cũ bị bỏ; bước kiểm tra liệt kê file nghi là mã cũ để agent loại bỏ.

## 6. Quy trình D: phục hồi mật khẩu quản trị bằng giấy phép

Dùng khi quên mật khẩu của **tài khoản quản trị**. Nút **Quên mật khẩu quản trị** chỉ hiện khi chế độ tài khoản đang bật.

1. **Mã yêu cầu mới**: bấm nút, app tạo mã yêu cầu mới (nonce và khóa mới, mã máy tính lại), hiện nút sao chép và nhắc giữ cửa sổ mở. Bắt đầu lại luôn hủy lần trước.
2. **Gửi và nhận phản hồi**: gửi mã cho quản trị cấp phép. Quản trị **xác minh người xin qua kênh khác** (yêu cầu giống hệt yêu cầu kích hoạt thông thường), rồi cấp mã phản hồi và file cấp phép như bình thường. HTML quản trị dùng chung không phải sửa.
3. **Kiểm tra mã phản hồi**: dán mã phản hồi và bấm **Kiểm tra mã**. Chỉ khi đạt mới được chọn file.
4. **Nạp file** (≤ 32 KB): app xác minh bằng đúng bộ kiểm tra của kích hoạt (chữ ký, yêu cầu đang chờ, mã app, mã máy, hạn dùng). Hợp lệ thì app cấp **mã phục hồi**: 32 byte ngẫu nhiên, chỉ trong bộ nhớ, hết hạn sau 10 phút, dùng một lần, mất hiệu lực khi bắt đầu phiên mới.
5. **Đặt mật khẩu mới**: chọn **một tài khoản quản trị** trong danh sách (danh sách chỉ gồm quản trị và chỉ hiện sau bước 4), nhập mật khẩu mới hai lần (≥ 8 ký tự). Nhập sai hoặc không khớp thì không tiêu hao mã.

Kết quả khi thành công:
- Chỉ tài khoản đã chọn đổi mật khẩu và được mở khóa; tài khoản khác và dữ liệu nghiệp vụ giữ nguyên.
- Giấy phép mới thay giấy phép cũ **chỉ sau khi** đặt mật khẩu thành công; mọi phiên đăng nhập bị hủy.
- Nhật ký ghi `AUTH_RESET_BY_LICENSE` gồm tên tài khoản, `issuedAt`, `expiresAt` và 8 ký tự đầu của mã băm yêu cầu. Không ghi mật khẩu, khóa riêng hay mã phục hồi.

An toàn: các kênh `recover.*` nằm ở tầng cổng cấp phép, tách khỏi API nghiệp vụ, chỉ nhận yêu cầu cùng nguồn; mã nghiệp vụ không tự đặt lại được mật khẩu. Thất bại ở bước nào cũng không làm mất giấy phép đang dùng.

Nếu giấy phép đã hết hạn, kích hoạt lại trước (mục 4), rồi mới phục hồi mật khẩu.

## 7. Lỗi thường gặp

| Thông báo | Nguyên nhân | Xử lý |
|---|---|---|
| Phản hồi thiếu chữ ký hợp lệ hoặc đã bị sửa | Mã hoặc file bị sửa, hoặc của nhà phát hành khác | Xin lại đúng cặp mã và file |
| File phản hồi thuộc mã yêu cầu khác | Đã tạo yêu cầu mới sau khi xin | Dùng mã và file của yêu cầu **hiện tại** |
| Giấy phép thuộc ứng dụng hoặc thiết bị khác | Sai mã app hoặc sai máy | Tạo yêu cầu trên đúng máy, đúng app |
| Giấy phép đã hết hạn hoặc chưa có hiệu lực | Ngoài thời hạn | Xin giấy phép mới |
| Thông tin công ty không khớp: giấy phép của ... nhưng ... là ... | MST của giấy phép khác dữ liệu trên máy hoặc dữ liệu app | Xin giấy phép đúng công ty (yêu cầu mới); nếu thật sự đổi công ty, xóa dữ liệu cũ rồi cài mới |
| Không thể cài mới: máy đang có dữ liệu của công ty khác | Cài mới đè lên dữ liệu công ty khác | Dùng "Cập nhật thay đổi" với giấy phép đúng công ty, hoặc xóa dữ liệu cũ |
| Chưa gắn thông tin công ty vào ứng dụng | Máy chưa cài mới, hoặc mất dữ liệu gắn | Kích hoạt lại và chọn "Cài mới" |
| Giấy phép không có thông tin công ty | File cấp phép không kèm công ty | Xin giấy phép có tên công ty và MST |
| Chọn "Cài mới" hoặc "Cập nhật thay đổi" | Chưa chọn kiểu cài đặt | Chọn một kiểu |
| Sai thứ tự các bước phục hồi | Nạp file trước khi kiểm tra mã, hoặc bắt đầu lại | Làm lại từ bước 1 |
| Mã phục hồi đã hết hạn | Quá 10 phút hoặc đã dùng | Làm lại từ bước 1 |
| Chọn một tài khoản quản trị | Chọn tài khoản không phải quản trị | Chọn tài khoản trong danh sách |
| Nhập sai nhiều lần | 5 lần sai liên tiếp | Chờ 60 giây |

## 8. Kiểm thử trước khi bàn giao

- Thành công với cấu hình `{}`; máy khác; mã app khác; yêu cầu cũ; hết hạn hoặc chưa hiệu lực; sửa chữ ký hoặc file; thiếu mã phản hồi hoặc file; chạy trực tiếp khi chưa kích hoạt; mở lại sau khởi động.
- Hai chế độ tài khoản; sai mật khẩu; tắt tài khoản khi nhập sai; nhiều tài khoản; không xóa được quản trị cuối.
- Phục hồi: chỉ một quản trị được đặt lại; mã dùng một lần, hết hạn 10 phút, mất hiệu lực khi bắt đầu phiên mới; giấy phép đang dùng không mất khi thất bại; nhật ký không chứa bí mật.
- Công ty: cài mới lấy đúng thông tin giấy phép; cài mới đè công ty khác bị từ chối; cập nhật cùng MST đổi thông tin, khác MST bị từ chối; phục hồi mật khẩu với MST khác bị từ chối; mỗi lần mở app đối chiếu với dữ liệu gắn trên máy và dữ liệu app; giấy phép không có công ty bị từ chối khi `requireCompany`.
- Mỗi từ chối phải đúng **lý do** (mã lỗi), không chỉ "bị từ chối". Dùng khóa thử cho kiểm thử tự động; bản phát hành chỉ tin khóa chính thức, không có biến môi trường hay cờ đổi khóa (mẫu chỉ nhận khóa thử qua `createLicenseGate({issuer})` trong kiểm thử).
- Windows: lưu bằng DPAPI CurrentUser trực tiếp (không `safeStorage`); mã máy có timeout đủ dài và thử lại một lần; smoke dùng thư mục dữ liệu riêng; script nghiệm thu in chẩn đoán khi thất bại.

## 9. Bàn giao cho HAK

- Cặp **mã app → tên hiển thị** cần thêm vào `productNames` của HTML quản trị (chỉ với app HAK mới).
- Tải trọng cấu hình là **đối tượng công ty phẳng** `{TenCty, MST, DiaChi, SDT, ...}` (đúng dạng Báo cáo ngày đang dùng). App chỉ cần kích hoạt dùng `{}` và `requireCompany:false`. App mới cần công ty thì HTML quản trị dùng chung phải cho nhập và cấp ít nhất `TenCty` và `MST`; **đây là thay đổi (nếu có) trên HTML dùng chung, HAK cập nhật**.
- Phục hồi mật khẩu: cần xác minh người xin qua kênh khác trước khi cấp.
- Phần xác nhận trên máy thật (Windows, HTML quản trị và khóa thật) HAK đã xác nhận đã chạy.

## 10. Giới hạn đã biết

- Mẫu chỉ có bản Node. Repo Electron, C# hoặc ngôn ngữ khác do agent viết lại theo cùng giao thức.
- Màn Cấu hình quản lý tài khoản (thêm, xóa, đổi mật khẩu, bật hoặc tắt chế độ) chỉ có API; mỗi app tự làm màn hình.
- Kiểm tra repo là suy đoán trên tối đa 40 file, có thể sai với repo lớn.
- Bản Node không chống sửa mã như bản biên dịch: ai sửa được mã nguồn thì gỡ được khóa.
