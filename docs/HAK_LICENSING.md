> Quy trình đầy đủ từ kiểm tra, cài đặt, quản lý tài khoản đến phục hồi mật khẩu: [QUY_TRINH_CAI_DAT_VA_PHUC_HOI_TAI_KHOAN.md](QUY_TRINH_CAI_DAT_VA_PHUC_HOI_TAI_KHOAN.md).

# Cấp phép offline HAK v4 trong Control Center

## Phạm vi
- **HAK_AI_AGENT_CONTROL_CENTER và HAK_AI_SKILLS không bị khóa cấp phép.** Hai repo này chỉ mang chức năng kiểm tra và tạo cấp phép cho repo khác.
- Chức năng **chỉ chạy khi người dùng xác nhận repo đích là ứng dụng của HAK** (ô "Repo đích là ứng dụng của HAK" trong form Giao việc cho AI, hoặc `hakProject:true` ở API). Không xác nhận thì không kiểm tra, không hỏi, không tạo gì. Repo ngoài HAK không bị ảnh hưởng.

## Tài khoản người dùng (chức năng bổ sung cho repo đích, không áp dụng cho Control Center và Skills)
Khi cài app (hoặc lần chạy đầu), người dùng chọn một trong hai:
1. **1 người sử dụng**: bấm **Bỏ qua**. Đăng nhập không cần tài khoản, không cần mật khẩu. Có thể bật tài khoản sau trong Cấu hình (khi đó phải tạo tài khoản + mật khẩu).
2. **Sử dụng tài khoản đăng nhập**: bắt buộc tạo tài khoản + mật khẩu (tối thiểu 8 ký tự, băm scrypt). Muốn chuyển sang không dùng tài khoản, phải nhập đúng tên đăng nhập và mật khẩu hiện tại.

Phân quyền (role/permission) và chức năng tạo tài khoản cũ bị bỏ, không dùng nữa; bước kiểm tra liệt kê các file nghi là mã cũ để agent loại bỏ. Mẫu: `account-store.js`, `access.js`, `web/account.*`. Phiên đăng nhập dùng cookie HttpOnly SameSite=Strict, khóa 60 giây sau 5 lần sai.

Bước kiểm tra repo HAK cũng đề xuất phần này khi repo chưa có. Mọi thay đổi chỉ là mã trên nhánh; **chưa phát hành** (không tag, không release).

## Thông tin công ty từ giấy phép và đối chiếu mã số thuế
Thông tin công ty chỉ lấy từ giấy phép (đối tượng phẳng `{TenCty, MST, DiaChi, SDT, ...}` trong phần cấu hình mã hóa); đổi thông tin thì phải cấp lại mã và file. Khi kích hoạt chọn **Cài mới** hoặc **Cập nhật thay đổi** (`complete({mode})`); phục hồi mật khẩu và mỗi lần mở app đều đối chiếu MST của giấy phép với dữ liệu gắn trên máy (`company.hakcompany` trong kho bảo vệ) và dữ liệu của app (`dataCompany`). Mã: `company.js`, `gate.js`, `recovery.js`. Chi tiết: mục 4A của [QUY_TRINH_CAI_DAT_VA_PHUC_HOI_TAI_KHOAN.md](QUY_TRINH_CAI_DAT_VA_PHUC_HOI_TAI_KHOAN.md).

## Phục hồi mật khẩu quản trị bằng giấy phép
Khi kiểm tra repo (HAK hoặc ngoài HAK khi operator đã đồng ý), nếu app có tài khoản đăng nhập mà chưa có đường phục hồi, câu hỏi đề xuất thêm **"Quên mật khẩu quản trị"**. Đồng ý thì lời nhắc có khối phục hồi và `licensing.recoveryPrompt` (prompt đã điền sẵn repo, tên và mã app) để agent nâng cấp repo qua PR. Nguồn prompt: `templates/hak-licensing/PROMPT_PHUC_HOI_BANG_GIAY_PHEP.md`.
- Mẫu chạy được: `templates/hak-licensing/node/recovery.js` (`createRecoveryFlow`: `start` → `verifyResponse` → `importFile` → `reset`; trạng thái `idle → started → responseOk → verified → done/expired`), `account-store.js` (`resetByRecovery` chỉ nhận bằng chứng nội bộ của luồng phục hồi), `access.js` (kênh `/api/account/recover/*` tách khỏi API nghiệp vụ, chỉ cùng nguồn), giao diện trong `web/account.*`.
- Mã phục hồi 32 byte chỉ trong bộ nhớ, hết hạn sau 10 phút, dùng một lần, mất hiệu lực khi bắt đầu phiên mới. Giấy phép mới chỉ thay giấy phép cũ sau khi đặt mật khẩu thành công; nhật ký `AUTH_RESET_BY_LICENSE` không chứa bí mật.
- Rà soát tự động (`checklist` trong kết quả): (a) có tài khoản mà không có phục hồi: cảnh báo; (b) lưu giấy phép bằng `safeStorage`: cảnh báo; (c) `policy.qa.json` hoặc lệnh `--qa-*` trong mã phát hành: chặn; (d) smoke dùng lại thư mục dữ liệu: cảnh báo; (e) script nghiệm thu không in chẩn đoán: cảnh báo; (f) khóa công khai của nhà phát hành đọc từ biến môi trường hoặc cờ: chặn. Đây là heuristic trên tối đa 40 file nguồn đầu tiên, cần người rà soát xác nhận.
- Mẫu bàn giao cho HAK: "Mã app → tên cần thêm vào `productNames`", "không cần đổi tải trọng `{}`", "cần xác minh người xin phục hồi qua kênh khác trước khi cấp" (yêu cầu giống yêu cầu kích hoạt thông thường trong HTML quản trị).

## Giấy phép riêng cho repo NGOÀI HAK (không liên quan giấy phép HAK)
Chỉ khi operator tick **"Repo đích NGOÀI HAK"** và đồng ý với câu hỏi đề xuất. Không dùng khóa công khai, tiền tố (`HAK4.`/`HAKA4.`), miền ký, tên file hay HTML của HAK.
- `src/standalone-licensing.js` sinh bộ riêng từ mẫu: `src/licensing/*` (cùng giao thức nhưng thương hiệu riêng trong `brand.js`: tiền tố `<NHAPHATHANH>1.`/`<NHAPHATHANH>A1.`, định dạng `<nhaphathanh>setup-ed25519-v1`, đuôi `.<nhaphathanh>setup`), `web/activate.*`, `web/account.*`, `tools/<nhaphathanh>-license-issuer.html`, `docs/LICENSING.md`. Mã app dạng `com.<nhaphathanh>.<ma-app>`; không cho dùng không gian tên HAK.
- HTML cấp phép riêng chạy offline trong Chrome/Edge: tạo khóa Ed25519 riêng (bản sao lưu mã hóa `.<nhaphathanh>key`, mật khẩu ≥10 ký tự), xuất khóa công khai để lưu thành `src/licensing/issuer-public-key.jwk`, nhận mã yêu cầu, tạo mã phản hồi và file cấp phép (chỉ nhận đúng mã app của repo đó).
- Chưa có `issuer-public-key.jwk` thì ứng dụng từ chối kích hoạt. Khóa riêng không commit.
- Agent chạy: `node scripts/scaffold-standalone-licensing.mjs --name "<Tên>" --id com.<nha>.<app> --out <repo đích>`; sau đó tích hợp vào luồng khởi động và mở PR (vận hành hoàn toàn trên GitHub qua Control Center, không cần cài gì cục bộ).
- API: `standaloneLicensing:true` thay cho `hakProject:true`; hai chế độ loại trừ nhau.

## Luồng
1. Operator chọn repo đích và tick xác nhận HAK.
2. `src/licensing-audit.js` đọc cây repo qua GitHub API (chỉ đọc), tìm dấu `HAK4.`, `hak-unlock-v4`, `hak-setup-v4`, `haksetup-ed25519-v4` và khóa công khai HAK.
3. Chưa có (hoặc mới có một phần) → API trả `409 {needsDecision:'licensing', question}`; giao diện hỏi: tên hiển thị (lấy từ `build.productName` hoặc tên repo) và mã app `com.hakgroup.<ma-app>`.
4. Operator đồng ý → gửi lại với `licensingConfirmed:true`; lời nhắc nhiệm vụ có thêm khối `[HAK_LICENSING_SETUP]` để agent triển khai theo skill `hak-offline-licensing` và mẫu `templates/hak-licensing/node`. Từ chối → `licensingDeclined:true`, công việc chạy bình thường.
5. Agent vẫn đi qua PR, CI và duyệt của con người như mọi thay đổi khác.

## Mẫu Node (`templates/hak-licensing/node`)
`protocol.js` (HAK4./HAKA4., Ed25519, X25519, HKDF-SHA256, AES-256-GCM), `machine-identity.js`, `store.js` (DPAPI trên Windows; Linux/macOS: AES-GCM theo mã máy, quyền 0600), `gate.js`, `http.js` + `web/activate.*` (màn kích hoạt, chặn 423 đến khi hợp lệ). Thay `__DISPLAY_NAME__`, `__PRODUCT_ID__`, `__STORAGE_FOLDER__` trong `app.json`. Repo không phải Node dùng cùng giao thức bằng thư viện chuẩn của nền tảng (xem skill).

## Kiểm thử
```bash
npm run check
npm test
```
`tests/hak-licensing-template.test.js` dùng khóa thử, phát hành giả lập đúng như HTML quản trị, và kiểm tra: thành công với `{}`, máy khác, mã app khác, yêu cầu cũ, hết hạn, sửa chữ ký/file, thiếu HAKA4 hoặc file, mở lại sau khi lưu, chạy trực tiếp khi chưa kích hoạt (423). `tests/licensing-audit.test.js` kiểm tra việc hỏi/tạo và việc không hỏi khi chưa xác nhận HAK.

## Còn cần xác nhận trên máy thật
- Lưu DPAPI và đọc MachineGuid/serial trên Windows (mã Windows chỉ chạy được trên runner Windows của CI).
- Vòng cấp phép thật với HTML `HAK-CapPhep.html` và khóa chính thức cho từng app sau khi HAK thêm cặp mã app → tên vào `productNames`.
