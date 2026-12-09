# sit-mock-mcp

MCP server để agent (Claude Code, Cursor, ...) **tạo/sửa/xóa kịch bản mock** trên WireMock SIT bằng hội thoại.

MCP này không chứa mock: mọi tool chỉ gọi **Admin API của WireMock**, kèm quy ước và giới hạn quyền của dự án.

```
Bạn ─► Agent ──tool──► sit-mock-mcp ──HTTP──► WireMock Admin API (/__admin/...)
```

## Cài vào Claude Code

```bash
cd mcp-server && npm ci && npm run build
claude mcp add sit-mock \
  -e WIREMOCK_URL=http://wiremock-sit:9999 \
  -e MOCK_OWNER=an \
  -- node /đường/dẫn/tới/mcp-server/dist/index.js
```

| Biến môi trường | Bắt buộc | Ý nghĩa |
|---|---|---|
| `WIREMOCK_URL` | Có | WireMock SIT. **Không trỏ tới môi trường production** |
| `MOCK_OWNER` | Để tạo/sửa/xóa | Tên của bạn (chữ thường, số, `-`). Mọi mock bạn tạo được gắn tên này |
| `WIREMOCK_ADMIN_USER`, `WIREMOCK_ADMIN_PASS` | Không | Khi WireMock bật `--admin-api-basic-auth` |

`MOCK_OWNER` lấy từ cấu hình lúc cài, **agent không tự điền**, nên không thể sửa/xóa nhầm mock của người khác.

## Tool

| Tool | Làm gì | Admin API |
|---|---|---|
| `list_apis` | Liệt kê API external đang có mock | `GET /__admin/mappings` |
| `list_scenarios(host?, only_mine?)` | Liệt kê kịch bản, ghi rõ **dùng chung** hay **tạm của ai** | `GET /__admin/mappings` |
| `get_scenario(id)` | Chi tiết một kịch bản | `GET /__admin/mappings/{id}` |
| `create_scenario(host, method, path, scenario, status, body?, delay_ms?, fault?)` | Tạo kịch bản tạm; tự ghép path `/{host}{path}`, đặt tên `owner.scenario`, gắn owner | `POST /__admin/mappings` |
| `update_scenario(id, status?, body?, delay_ms?, fault?)` | Sửa kịch bản tạm **của mình** | `PUT /__admin/mappings/{id}` |
| `delete_scenario(id)` | Xóa kịch bản tạm **của mình** | `DELETE /__admin/mappings/{id}` |
| `delete_my_scenarios()` | Xóa toàn bộ mock tạm của mình | `DELETE` từng mapping của mình |
| `get_test_headers(hosts, scenario?)` | Trả header cần gửi + ví dụ curl | — |
| `recent_requests(host?, limit?)` | Request gần đây vào WireMock | `GET /__admin/requests` |
| `unmatched_requests()` | Request không khớp mock nào + kịch bản gần nhất | `GET /__admin/requests/unmatched/near-misses` |

**Cố ý không có:** sửa/xóa mock dùng chung (chỉ đổi qua PR vào Git), sửa/xóa mock của người khác, reset toàn bộ.

## Quy ước

| | Mock dùng chung | Mock tạm |
|---|---|---|
| Tạo bởi | File JSON trong Git | MCP (`create_scenario`) |
| Nhận biết | Không có `metadata.source = "mcp"` | `metadata: { source: "mcp", owner, createdAt }` |
| Tên kịch bản (`X-Mock-Scenario`) | `declined`, `timeout`, ... | `<owner>.<tên>`, ví dụ `an.fraud` |
| Sửa/xóa qua MCP | Không | Chỉ người tạo |

## Ví dụ hội thoại

> **Bạn:** Mock API payment `POST /v1/payments` trả lỗi 403 FRAUD_SUSPECTED cho tôi.
>
> **Agent** → `create_scenario(host="api.payment.com", method="POST", path="/v1/payments", scenario="fraud", status=403, body={"code":"FRAUD_SUSPECTED"})`
>
> ```
> Đã tạo kịch bản "an.fraud" (id 2418cbab-...) cho POST api.payment.com/v1/payments.
>
> Gửi kèm header khi gọi app trên SIT:
> X-Mock: api.payment.com
> X-Mock-Scenario: an.fraud
> ```

> **Bạn:** Sao tôi gọi mà không nhận được mock?
>
> **Agent** → `unmatched_requests()`
>
> ```
> - POST /api.payment.com/v1/payment | scenario gửi: (không có)
>   gần nhất: POST /api.payment.com/v1/payments | scenario: (mặc định) | id ...
> ```

> **Bạn:** Test xong rồi, dọn đi. → **Agent** → `delete_my_scenarios()`

## Dọn mock tạm bị quên

Chạy định kỳ (cron/CI), ví dụ mỗi đêm:

```bash
WIREMOCK_URL=http://wiremock-sit:9999 node dist/cleanup.js --max-age-hours 24
# xem trước:  ... --dry-run
```

Chỉ xóa mock có `metadata.source = "mcp"` quá hạn; mock dùng chung không bị đụng tới.

## Bảo mật

Việc chặn sửa/xóa mock của người khác **do MCP kiểm tra**, không phải WireMock. Ai gọi thẳng Admin API vẫn xóa được.
Nên: đặt WireMock trong mạng nội bộ SIT, bật `--admin-api-basic-auth`, chỉ MCP và CI giữ mật khẩu.

## Test

Cần WireMock đang chạy với `examples/wiremock/mappings`:

```bash
WIREMOCK_URL=http://localhost:8080 npm test
```
