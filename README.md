# HAK AI Agent Control Center

Quản lý task và giám sát AI Agent HAK. Mọi thay đổi chức năng đi qua PR và CI.

## Khóa công khai cấp phép dùng chung HAK

Agent tích hợp cấp phép HAK v4 lấy [HAK-PublicKey.jwk](https://raw.githubusercontent.com/saoluucvhak-pixel/HAK_AI_AGENT_CONTROL_CENTER/main/config/licensing/HAK-PublicKey.jwk) từ repo này. Đưa file vào repo ứng dụng và nhúng vào bộ xác minh của Setup và app chính khi đóng gói. Dùng lại cùng khóa qua các phiên bản ứng dụng. Các bản đã đóng gói xác minh giấy phép offline.

Khóa là Ed25519 public JWK. SHA-256 của 32 byte thu được khi giải mã Base64URL trường `x` là `d30874bfa60984599b21222284e9b1a14bcd41146f947771531b99b3cf07b34a`. HAK giữ bản sao phục hồi `.hakkey` và mật khẩu tại máy quản trị.

## Kiểm tra và tạo cấp phép cho repo HAK khác

Control Center và HAK_AI_SKILLS không bị khóa. Khi giao việc cho repo đích mà operator xác nhận là ứng dụng của HAK, Control Center kiểm tra cấp phép offline HAK v4 và hỏi tạo nếu thiếu; repo ngoài HAK không bị hỏi. Với repo ngoài HAK, nếu operator đồng ý thì tạo giấy phép riêng và file HTML cấp phép riêng (không dùng khóa HAK). Xem [docs/HAK_LICENSING.md](docs/HAK_LICENSING.md) và quy trình cài đặt, phục hồi tài khoản tại [docs/QUY_TRINH_CAI_DAT_VA_PHUC_HOI_TAI_KHOAN.md](docs/QUY_TRINH_CAI_DAT_VA_PHUC_HOI_TAI_KHOAN.md).

## Windows quick start

Install Node.js 22+ once, then double-click `HAK_START_WINDOWS.cmd`. It starts the local dashboard at http://127.0.0.1:4317 and opens your browser. If HAK is already running, it opens the existing instance; if another program owns the port, it refuses to connect to it. Task Observer status reads require no manual token. Sending agent events still requires a configured bearer token. This is not a Windows installer or an acceptance of external AI agents.

## Windows acceptance baseline
After pulling the latest `main`, double-click `HAK_ACCEPT_WINDOWS.cmd` to run local syntax, unit tests and configured loopback connectivity checks. This is separate from `HAK_START_WINDOWS.cmd` (dashboard startup). The console remains open to show a sanitized status summary. It does not run real agents, certify external tools or mark production readiness. See `docs/PRODUCTION_ACCEPTANCE.md` and Issue #32 for the remaining operator-approved checks.

## Run a real AI task on Windows (MVP)

1. Install Node.js 22+ and run a compatible **local OmniRoute gateway**. The gateway must accept OpenAI-compatible `POST /v1/chat/completions`, and you need its API key and model identifier.
2. Double-click `HAK_CONFIG_AI_WINDOWS.cmd` once. Enter the **local** gateway URL, model, and API key at the hidden prompt. Settings are written to the Git-ignored local `.env` file. Do not share or commit this file.
3. Restart `HAK_START_WINDOWS.cmd`, open `http://127.0.0.1:4317`, and use **Giao việc cho AI**. Confirm before sending non-sensitive content.
4. Refresh the job list and choose **Xem kết quả AI**. Job metadata and outputs are stored under `data/agent-results` and restored on restart.

This MVP requires a working gateway; it does not automatically install Claude, Gemini or OmniRoute, and it does not modify code or merge PRs. AI output is a proposal requiring human review. Do not use it for sensitive documents without an approved provider/data policy. If HAK is already running, close its existing process before restarting with new settings.

## One-click live AI gateway acceptance on Windows

After running `HAK_CONFIG_AI_WINDOWS.cmd` and starting your local OmniRoute gateway, double-click `HAK_TEST_AI_WINDOWS.cmd`. This sends **one harmless challenge prompt** through the configured provider and reports PASS/FAIL without displaying the API key or prompt response. A PASS verifies only that the configured gateway returned the expected response; it does **not** establish the upstream model's identity, billing, security posture, or production readiness. If PASS, restart `HAK_START_WINDOWS.cmd` and submit one non-sensitive operator job in the Dashboard to finish the manual acceptance.
