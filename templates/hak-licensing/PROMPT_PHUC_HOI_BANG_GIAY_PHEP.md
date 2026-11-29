# PROMPT: Phục hồi mật khẩu quản trị bằng giấy phép HAK v4 (dùng cho Control Center và skill cấp phép)

> Dán nguyên văn cho agent làm việc trên repo app đích. Điền `<...>` trước khi dùng.
> Điều kiện: app đã có cấp phép offline HAK v4 (`HAKA4.` + `.haksetup`, `haksetup-ed25519-v4`) và có chế độ tài khoản/đăng nhập.

---

## Vai trò và mục tiêu
Bạn làm việc trên repo `<owner>/<repo>` (app `<tên hiển thị>`, mã app `com.hakgroup.<ma-app>`).
Thêm chức năng **Quên mật khẩu quản trị → phục hồi bằng giấy phép HAK**: người dùng quên mật khẩu quản trị thì xin HAK một phản hồi cấp phép mới (cùng giao thức v4, cùng HTML quản trị) và dùng nó làm bằng chứng để đặt mật khẩu quản trị mới. Không đổi giao thức, không đổi HTML quản trị dùng chung, không đổi khóa công khai.

## Nguyên tắc bắt buộc
1. **Tái dùng bộ xác minh đã có.** Không viết lại mật mã. Yêu cầu mới = `newEnrollment()` (nonce 16 byte từ bộ sinh số ngẫu nhiên mật mã + cặp X25519 mới + mã máy tính lại ngay lúc đó). Chấp nhận khi và chỉ khi cả hai đều đạt: mã `HAKA4.` (chữ ký trên `"hak-unlock-v4\n" + mã HAK4. đầy đủ`) và file `.haksetup` (chữ ký trên `"hak-setup-v4\n" + body Base64URL gốc`), đúng mã yêu cầu đang chờ, đúng mã app, đúng mã máy, trong hạn, giải mã X25519 + HKDF-SHA256 (salt = mã HAK4. đầy đủ, info `hak-company-v4`) + AES-256-GCM (AAD = mã HAK4. đầy đủ) ra tải trọng `{}`.
2. **Mã phục hồi dùng một lần, chỉ trong bộ nhớ tiến trình chính.** Sau khi xác minh thành công, tiến trình chính (Electron main / backend) cấp một mã ngẫu nhiên 32 byte, hết hạn sau 10 phút, vô hiệu sau lần dùng đầu hoặc khi đóng cửa sổ. Không lưu ra đĩa, không đưa vào preload dưới dạng khóa riêng.
3. **Không mở qua kênh IPC/API chung của app.** Các kênh phục hồi (`recover.start`, `recover.verify`, `recover.import`, `recover.reset`) nằm ở tầng cổng cấp phép (cùng chỗ với `--enroll-install`), kiểm tra `event.sender` đúng cửa sổ, và **không** đi qua `dispatch`/`ipcMain.handle('api')`. Kênh nghiệp vụ không được tự gọi đặt lại mật khẩu.
4. **Chỉ khi phân quyền đang bật** và còn ít nhất một tài khoản quản trị. Nếu phân quyền tắt thì từ chối (không có gì để phục hồi).
5. **Phạm vi tác động tối thiểu**: đặt lại mật khẩu của đúng một tài khoản quản trị người dùng chọn; giữ nguyên tài khoản khác và dữ liệu nghiệp vụ; mở khóa tài khoản đó nếu đang bị khóa/đếm sai; hủy mọi phiên đăng nhập; mật khẩu mới ≥ 8 ký tự, nhập hai lần; băm bằng đúng hàm đang dùng. Ghi nhật ký kiểm toán `AUTH_RESET_BY_LICENSE` (tên tài khoản, `issuedAt`/`expiresAt`, hash 8 ký tự đầu của mã yêu cầu; **không** ghi mật khẩu, khóa riêng, mã phục hồi).
6. **Giấy phép mới thay giấy phép cũ** khi phục hồi thành công (đã được ghi nguyên tử bởi `accept`); thất bại ở bất kỳ bước nào không được làm mất giấy phép đang dùng.
7. **Giữ đường dự phòng** `<BIEN_MOI_TRUONG>_RESET_AUTH=1` nếu đã có; không xóa.
8. Giữ nguyên mọi chức năng khác. Không commit khóa riêng, `.hakkey`, mật khẩu quản trị HAK, khóa thử.

## Việc cần làm
1. Đọc mã: cổng cấp phép, bộ lưu giấy phép (Windows dùng **DPAPI trực tiếp** — xem bài học bên dưới), dịch vụ xác thực, màn đăng nhập.
2. Logic thuần, test được không cần Electron: `src/licensing/recovery.js` — `RecoveryFlow({ guard, auth, now, random })` với `start()`, `verifyResponse(text)`, `importFile(bytes)`, `reset({ tenDangNhap, matKhauMoi, matKhauLai })`; trạng thái máy hữu hạn: `idle → started → responseOk → verified → done/expired`.
3. `AuthService.resetAdminByRecovery(tenDangNhap, matKhauMoi)` (hoặc tương đương): chỉ gọi được từ `RecoveryFlow` sau khi đã verified; kiểm tra tài khoản tồn tại, là quản trị, đang hoạt động hoặc bị khóa (không phải đã xóa).
4. Nối mỏng: cổng cấp phép + preload riêng + màn đăng nhập: nút **Quên mật khẩu quản trị** → (1) hiện mã `HAK4.` + nút Sao chép + dòng "giữ cửa sổ này mở trong lúc chờ HAK" → (2) dán `HAKA4.` + **Kiểm tra mã** → (3) **Nạp file HAK…** (chọn `.haksetup`, ≤ 32 KB) → (4) chọn tài khoản quản trị, nhập mật khẩu mới hai lần → xong, quay về đăng nhập. Giao diện tiếng Việt, có `role="status"` cho thông báo, focus rõ, thao tác bằng bàn phím, nút bị khóa đúng thứ tự (không nạp file trước khi mã `HAKA4.` đạt).
5. Tài liệu: cập nhật tài liệu cấp phép của app (luồng, cơ chế, bảng file) và README (mục "Quên mật khẩu quản trị"), nêu rõ HAK nên xác minh người xin qua kênh khác vì yêu cầu này giống yêu cầu kích hoạt thông thường trong HTML quản trị.

## Test bắt buộc (khóa thử; bản phát hành chỉ tin khóa chính thức)
Unit (Node, không cần Electron) — mỗi ý một test:
- đúng: yêu cầu → `HAKA4.` đúng → file đúng → đặt mật khẩu mới → đăng nhập được bằng mật khẩu mới, không đăng nhập được bằng mật khẩu cũ; tài khoản khác không đổi; số tài khoản không đổi; tài khoản bị khóa được mở;
- từ chối: chữ ký của khóa khác; `HAKA4.` của yêu cầu khác; file của yêu cầu cũ (đã tạo yêu cầu mới); máy khác; mã app khác; hết hạn / chưa hiệu lực; file hoặc mã bị sửa; file > 32 KB; tải trọng không phải đối tượng; Base64URL không chuẩn;
- mã phục hồi: dùng một lần; hết hạn sau 10 phút (đồng hồ giả); mất hiệu lực khi bắt đầu phiên mới; không dùng được khi chưa verified;
- chỉ khi phân quyền bật; mật khẩu < 8 ký tự hoặc hai lần nhập khác nhau bị từ chối; nhật ký `AUTH_RESET_BY_LICENSE` không chứa bí mật;
- giấy phép đang dùng không mất khi bước phục hồi thất bại; phục hồi thành công thì giấy phép mới kiểm tra mỗi lần chạy vẫn đạt.
Giao diện (Playwright, `licenseApi` giả): thứ tự các bước, thông báo lỗi, nút bị khóa đúng, phím Tab/Enter, ảnh chụp.
Cổng Electron với module `electron` giả: kênh `recover.*` bị từ chối khi `event.sender` sai; không gọi được qua kênh `api`.
Windows CI trên bản đóng gói thật (bản dựng kiểm thử có `policy.qa.json`, **không** commit): thêm lệnh kiểm thử `--qa-recover-*` (chỉ có khi `policy.qa`, bản phát hành trả mã thoát 2) và các ca: phục hồi đúng; yêu cầu cũ; máy khác; hết hạn; sửa file/mã. Sau đó dựng lại **bản phát hành không có khóa thử** và kiểm: không còn `policy.qa.json`/bộ cấp phép thử trong `app.asar`, từ chối lệnh `--qa-*`, khóa app khi chỉ có giấy phép của khóa thử.

## Bài học đã trả giá — bắt buộc áp dụng
- **Windows: lưu bằng DPAPI CurrentUser trực tiếp** (`ProtectedData` qua PowerShell, entropy = mã app), **không** dùng `safeStorage` của Electron: khóa của nó nằm ở `Local State` và không bền khi tiến trình thoát bằng `app.exit` → dữ liệu ghi ở tiến trình trước không giải mã được ở tiến trình sau (đã làm hỏng Setup và lệnh kiểm thử trong CI).
- Mã máy: đọc `MachineGuid` (reg 64-bit) + serial (bo mạch → UUID → ổ đĩa 0), bỏ giá trị giả của nhà sản xuất, **đặt timeout đủ dài và thử lại một lần**; không đọc được thì báo lỗi rõ chứ không dùng chuỗi rỗng cho định danh chính.
- Bài kiểm tra "mở lại sau khởi động" phải dùng **thư mục dữ liệu riêng** cho mỗi lần smoke (smoke tự chốt/khôi phục phiếu nên không chạy lại được trên dữ liệu đã dùng); thư mục giấy phép giữ nguyên.
- Script nghiệm thu phải in **chẩn đoán** (nội dung file kết quả `qa.json` + stack rút gọn) khi một ca thất bại; log chỉ có "FAIL" thì không sửa được.
- Đối chiếu giao thức bằng cách chạy **chính hàm `createSetup` của HTML quản trị** vào bộ xác minh, không chỉ test bằng bộ cấp phép tự viết.
- Mọi từ chối phải kiểm tra **đúng lý do** (mã lỗi `SIGNATURE`/`REQUEST`/`DEVICE`/`EXPIRED`/`DECRYPT`), không chỉ "bị từ chối".
- Không dùng biến môi trường hay cờ nào để đổi khóa công khai hoặc bỏ qua kiểm tra ở bản phát hành.

## Bàn giao (báo cáo cuối)
URL repo, tên hiển thị, mã app, danh sách file sửa/thêm, cách chạy test, commit/PR, kết quả từng bước (đã chạy / chưa chạy được ở đâu), phần cần HAK xác nhận trên máy thật (cấp phản hồi thật bằng HTML quản trị + `.hakkey` thật, một vòng phục hồi đầy đủ), và ghi rõ **không cần** sửa HTML quản trị dùng chung (trừ khi app mới chưa có cặp mã app → tên trong `productNames`).

## Dành cho skill / Control Center (phần bổ sung vào skill cấp phép)
- Thêm mục "Phục hồi mật khẩu quản trị bằng giấy phép" vào skill: dùng lại luồng yêu cầu → phản hồi → file của giao thức v4; mã phục hồi dùng một lần trong bộ nhớ; kênh ngoài `dispatch`; nhật ký `AUTH_RESET_BY_LICENSE`; danh sách test bắt buộc ở trên.
- Thêm vào checklist rà soát của Control Center: (a) app có chế độ tài khoản mà không có đường phục hồi → cảnh báo; (b) lưu giấy phép bằng `safeStorage` trên Windows → cảnh báo; (c) bản phát hành chứa `policy.qa.json`/lệnh `--qa-*` → chặn; (d) smoke dùng lại thư mục dữ liệu → cảnh báo; (e) script nghiệm thu không in chẩn đoán → cảnh báo.
- Mẫu bàn giao cho HAK: "Mã app → tên cần thêm vào `productNames`", "không cần đổi tải trọng `{}`", "cần xác minh người xin phục hồi qua kênh khác trước khi cấp".
