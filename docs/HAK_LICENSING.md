# Cấp phép offline HAK v4 trong Control Center

## Phạm vi
- **HAK_AI_AGENT_CONTROL_CENTER và HAK_AI_SKILLS không bị khóa cấp phép.** Hai repo này chỉ mang chức năng kiểm tra và tạo cấp phép cho repo khác.
- Chức năng **chỉ chạy khi người dùng xác nhận repo đích là ứng dụng của HAK** (ô "Repo đích là ứng dụng của HAK" trong form Giao việc cho AI, hoặc `hakProject:true` ở API). Không xác nhận thì không kiểm tra, không hỏi, không tạo gì. Repo ngoài HAK không bị ảnh hưởng.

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
