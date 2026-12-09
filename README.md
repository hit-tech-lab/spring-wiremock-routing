# spring-wiremock-routing

Mock API external **theo từng request** trên SIT/Dev: ai cần mock API nào thì gửi header để mock API đó,
người khác vẫn gọi API thật. Không sửa config, không deploy lại, không cấu hình theo từng API.

```
Tester ── X-Mock: api.payment.com ──► Spring App (SIT) ──┬─► api.payment.com  →  WireMock (mock)
          X-Mock-Scenario: declined                      └─► api.sms.com      →  API THẬT
Người khác (không header) ─────────────► Spring App ──────────► mọi API       →  API THẬT
```

## Repo gồm những gì

| Thư mục | Loại | Dành cho | Nội dung |
|---|---|---|---|
| [`mock-routing-spring-boot-starter/`](mock-routing-spring-boot-starter/) | **Triển khai** | Dev các service Spring | Thư viện: thêm dependency + 2 dòng config là service hỗ trợ mock theo header |
| [`deploy/`](deploy/) | **Triển khai** | Người deploy SIT | Script `deploy.sh` chạy WireMock bằng docker + kịch bản mock dùng chung |
| [`mcp-server/`](mcp-server/) | **Triển khai** | Dev/QA dùng agent (Claude Code, Cursor...) | MCP server để agent tạo/sửa/xóa kịch bản mock trên WireMock SIT |
| [`examples/`](examples/) | **Ví dụ** | Người muốn chạy thử | App demo dùng starter + WireMock + "API thật" giả lập, chạy bằng Docker hoặc script |
| [`docs/PLAN.md`](docs/PLAN.md) | Tài liệu | Cả team | Bối cảnh, thiết kế, kế hoạch triển khai, rủi ro, các phương án đã cân nhắc |

## Bắt đầu nhanh

**1. Service Spring:** thêm starter (xem [hướng dẫn](mock-routing-spring-boot-starter/README.md))

```yaml
# application-sit.yml
mock:
  enabled: true
  server-url: http://wiremock:9999
```

**2. WireMock trên SIT:** trên máy SIT chạy `cd deploy && ./deploy.sh` (xem [`deploy/README.md`](deploy/README.md)).

**3. Tester gửi header:**

| Header | Ý nghĩa | Ví dụ |
|---|---|---|
| `X-Mock` | API nào cần mock (`*` = tất cả) | `api.payment.com,api.sms.com` |
| `X-Mock-Scenario` | Kịch bản nào (bỏ trống = mặc định) | `declined` |

**4. (Tuỳ chọn) Agent quản lý mock qua MCP:** xem [`mcp-server/`](mcp-server/README.md).

**Chạy thử toàn bộ:** xem [`examples/`](examples/README.md).

## Build

```bash
mvn package                         # starter + demo-app (kèm unit test)
(cd mcp-server && npm ci && npm run build)
```
