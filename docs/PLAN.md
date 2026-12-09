# Kế hoạch & ý tưởng: Mock API external theo từng request trên SIT/Dev

## 1. Bối cảnh & vấn đề

Hệ thống gọi rất nhiều API external (payment, SMS, eKYC, ...). Khi test trên SIT/Dev:

- **Gọi API thật**: khó tạo các case lỗi (từ chối, timeout, 5xx, rate limit), phụ thuộc đối tác, tốn quota/phí.
- **Mock theo cấu hình** (đổi URL sang mock rồi deploy): mỗi case phải sửa config + deploy lại,
  và khi đã đổi thì **mọi người** trên SIT đều bị mock.

**Mục tiêu**

1. Người cần mock thì mock, người khác vẫn gọi API thật, trên **cùng một môi trường SIT**.
2. Nhiều người test **cùng lúc**, cùng một API, mỗi người một kịch bản lỗi khác nhau.
3. **Không sửa config / không deploy lại** khi đổi case test.
4. **Không cấu hình theo từng API**: có 100 API cũng chỉ một chỗ xử lý.
5. Production **không bị ảnh hưởng**.

## 2. Ý tưởng

Quyết định mock hay gọi thật **theo từng request**, dựa vào header mà tester gửi vào app.
Một interceptor chung trong app đọc header và chuyển hướng lời gọi API external sang mock server (WireMock).

```
                       ┌────────────────────────── Spring App (SIT) ─────────────────────────┐
Tester                 │                                                                     │
 │ X-Mock: api.payment.com                                                                   │
 │ X-Mock-Scenario: declined   PaymentClient ─┐                                              │
 └────────────────────────────►               ├─► MockRoutingInterceptor (1 class dùng chung)│
                       │       SmsClient ─────┘         │                                    │
                       └────────────────────────────────┼────────────────────────────────────┘
                                                        │
                    host có trong X-Mock ───────────────┼──────────── host KHÔNG có trong X-Mock
                                │                                                 │
                                ▼                                                 ▼
           WireMock: /api.payment.com/v1/payments                     https://api.sms.com/v1/send
           (chọn response theo X-Mock-Scenario)                                (API THẬT)
```

### 2.1. Header (do tester gửi)

| Header | Ý nghĩa | Ví dụ |
|---|---|---|
| `X-Mock` | Danh sách host API cần mock, hoặc `*` để mock tất cả | `api.payment.com,api.sms.com` |
| `X-Mock-Scenario` | Tên kịch bản; chuyển tiếp sang WireMock để chọn response | `declined` |

Không gửi header nào thì mọi API đều gọi thật.

### 2.2. Cấu hình (chỉ SIT/Dev)

```yaml
mock:
  enabled: true
  server-url: http://wiremock:8080
```

Production không khai báo, nên class mock **không được nạp** vào Spring context.
URL thật của từng API **giữ nguyên**, không đổi gì.

### 2.3. Quy ước đường dẫn trên mock server

```
https://api.payment.com/v1/payments?x=1   ⇒   {mock.server-url}/api.payment.com/v1/payments?x=1
```

Thêm host vào đầu path, nhờ đó một WireMock phục vụ được mọi API mà không trùng path.

### 2.4. Vì sao nhiều người test cùng lúc không đụng nhau

- Header gắn theo **từng request**, không có trạng thái chung kiểu "đang bật mock cho cả hệ thống".
- Các mapping trong WireMock giống một **thực đơn dùng chung, chỉ đọc**: mỗi request tự chọn kịch bản qua `X-Mock-Scenario`.
- Người A gửi `X-Mock-Scenario: declined` nhận lỗi 402; người B cùng lúc gửi `error500` nhận lỗi 500;
  người C không gửi header thì gọi API thật.

## 3. Thiết kế chi tiết

### 3.1. Phía ứng dụng (Spring Boot)

Đóng gói thành thư viện `mock-routing-spring-boot-starter` (thư mục cùng tên trong repo).

| Thành phần | Vai trò |
|---|---|
| `MockRoutingInterceptor` | Đọc `X-Mock` từ request đi vào; nếu host của lời gọi external nằm trong danh sách thì đổi URI sang mock server, chuyển tiếp `X-Mock-Scenario`, bỏ header xác thực (`Authorization`, `X-Api-Key`, `Cookie`) |
| `MockRoutingAutoConfiguration` | `@ConditionalOnProperty(mock.enabled=true)`; đăng ký interceptor cho **mọi** `RestClient` (`RestClientCustomizer`) và `RestTemplate` (`RestTemplateCustomizer`) |
| `MockRoutingProperties` | `mock.enabled`, `mock.server-url` |
| Các client (`PaymentClient`, ...) | Không có dòng code nào liên quan tới mock; chỉ cần tạo từ `RestClient.Builder` do Spring inject |

Tương đương cho các loại client khác:

| Client | Chỗ đăng ký |
|---|---|
| `RestClient` | `RestClientCustomizer` (đã có trong starter) |
| `RestTemplate` | `RestTemplateCustomizer` (đã có trong starter) |
| `WebClient` | `WebClientCustomizer` + `ExchangeFilterFunction`; lấy header từ Reactor Context |
| OpenFeign | Bean `RequestInterceptor` toàn cục |

### 3.2. Phía mock server: WireMock

**Lý do chọn:** mã nguồn mở, đang phát triển tích cực, hợp với Java/Spring, thêm/sửa mock lúc runtime qua Admin API,
mock định nghĩa bằng file JSON (lưu trong Git), giả lập được lỗi/delay/đứt kết nối, có response template.

Đã cân nhắc thêm:

| Công cụ | Nhận xét |
|---|---|
| Mountebank | Hỗ trợ TCP/SMTP, nhưng dự án gốc **đã ngừng bảo trì** (khoảng 5/2024), không chọn cho dự án mới |
| Mockoon | Có giao diện, dễ cho QA; cân nhắc nếu QA tự tạo mock |
| MockServer | Tương đương WireMock |
| Prism | Tự sinh mock từ OpenAPI; phù hợp khi đối tác có spec |

**Tổ chức mapping (commit vào Git):**

```
wiremock/mappings/
├── payment/
│   ├── success.json        # priority 10 - mặc định khi không truyền scenario
│   ├── declined.json       # priority 1  - X-Mock-Scenario: declined
│   ├── timeout.json        # priority 1  - X-Mock-Scenario: timeout
│   └── server-error.json   # priority 1  - X-Mock-Scenario: error500
└── sms/
    └── success.json
```

- Một thư mục cho mỗi API, một file cho mỗi kịch bản.
- Kịch bản có header dùng priority nhỏ hơn (được ưu tiên) so với bản mặc định.
- Kịch bản tạm thời: thêm qua `POST /__admin/mappings`, đặt tên có tiền tố người tạo (`an.fraud`)
  kèm `metadata.owner`, xóa bằng `POST /__admin/mappings/remove-by-metadata`.

### 3.3. MCP cho agent: `sit-mock-mcp`

Thư mục `mcp-server/`. Agent (Claude Code, Cursor, ...) quản lý kịch bản mock bằng hội thoại; MCP chỉ gọi
Admin API của WireMock, kèm quy ước và giới hạn quyền:

- Mock tạm gắn `metadata: { source: "mcp", owner, createdAt }`; `owner` lấy từ `MOCK_OWNER` lúc cài, agent không tự điền.
- Tên kịch bản mock tạm là `<owner>.<tên>` để không trùng.
- Chỉ sửa/xóa mock tạm của chính mình; mock dùng chung (từ Git) chỉ được xem; không có tool reset toàn bộ.
- Tool: `list_apis`, `list_scenarios`, `get_scenario`, `create_scenario`, `update_scenario`, `delete_scenario`,
  `delete_my_scenarios`, `get_test_headers`, `recent_requests`, `unmatched_requests`.
- `cleanup.js` chạy định kỳ xóa mock tạm quá hạn.

## 4. Kế hoạch triển khai

| Giai đoạn | Nội dung | Kết quả | Trạng thái |
|---|---|---|---|
| **0. Chuẩn hoá client** | Rà soát toàn bộ chỗ gọi API external; đảm bảo tạo từ Builder/bean do Spring quản lý (không `new RestTemplate()`, không `RestClient.create()`); gom vào các class client riêng | Danh sách API external + client đã chuẩn hoá | Chưa bắt đầu |
| **1. Thư viện dùng chung** | Đóng gói `MockRoutingInterceptor` + auto-config thành 1 starter nội bộ (`mock-routing-spring-boot-starter`) hỗ trợ RestClient/RestTemplate/WebClient/Feign | Các service chỉ cần thêm dependency + `mock.enabled` | Đã có cho RestClient/RestTemplate; còn WebClient/Feign |
| **2. Dựng WireMock trên SIT** | Deploy WireMock (Docker/K8s) trong mạng nội bộ SIT, không mở ra ngoài; mount mappings từ repo; cấu hình `mock.server-url` cho các service SIT | WireMock chạy ổn định trên SIT | Chưa bắt đầu (có mẫu trong `examples/`) |
| **3. Kịch bản mock** | Mỗi API external: success + các lỗi chính (4xx nghiệp vụ, 5xx, timeout, rate limit). Review qua PR | Bộ mapping chuẩn trong Git | Có mẫu trong `examples/wiremock/mappings` |
| **4. Hướng dẫn QA** | Postman collection/environment có sẵn header `X-Mock`, `X-Mock-Scenario`; tài liệu danh sách kịch bản cho từng API | QA tự test các case lỗi không cần dev | Chưa bắt đầu |
| **5. Mở rộng** | `TaskDecorator` cho `@Async`/thread pool; lan truyền header giữa các microservice (thư viện chung hoặc OpenTelemetry Baggage); header trong message Kafka/MQ cho consumer | Mock hoạt động xuyên suốt chuỗi service | Chưa bắt đầu |
| **6. Bảo vệ & giám sát** | Chặn `X-Mock*` ở API Gateway production; CI kiểm tra config prod không có `mock.enabled=true`; job định kỳ gọi API thật/sandbox (smoke test) để phát hiện mock lệch so với API thật | Không rò rỉ sang prod; mock luôn sát API thật | Chưa bắt đầu |
| **7. MCP cho agent** | MCP server để agent tạo/sửa/xóa kịch bản mock tạm theo owner; job dọn mock quá hạn; cài cho dev/QA | Tạo case lỗi bằng hội thoại, không cần viết JSON | Đã có bản 0.1 (`mcp-server/`) |

## 5. Rủi ro & lưu ý

| Rủi ro | Biện pháp |
|---|---|
| Bật nhầm `mock.enabled` ở production | Không khai báo trong config prod; CI kiểm tra; Gateway prod chặn header `X-Mock*` |
| Lời gọi chạy ở thread khác (`@Async`, `CompletableFuture`) không đọc được header → gọi thật | `TaskDecorator` copy request context sang thread mới |
| Microservice A → B → đối tác: B không nhận được header | Mọi service chuyển tiếp `X-Mock*` (thư viện chung / OpenTelemetry Baggage) |
| Cron, Kafka/MQ consumer không có HTTP request | Mặc định gọi thật; nếu cần, đưa `X-Mock` vào header của message |
| Gửi `X-Mock` cho API chưa có mapping → WireMock trả 404 | Kiểm tra `GET /__admin/requests/unmatched`; bổ sung mapping |
| Ai đó sửa mapping dùng chung qua Admin API làm ảnh hưởng người khác | Mapping dùng chung chỉ thay đổi qua PR vào Git; mock tạm đặt tên có tiền tố người tạo |
| Mock lệch so với API thật | Contract test / validate theo OpenAPI; smoke test định kỳ với API thật hoặc sandbox |
| Lộ token đối tác sang mock server | Interceptor bỏ `Authorization`, `X-Api-Key`, `Cookie` trước khi gửi sang mock |

## 6. Các phương án đã cân nhắc

| Phương án | Lý do không chọn |
|---|---|
| Đổi URL từng API sang mock trong config | Phải deploy lại; mọi người trên SIT đều bị mock; phải cấu hình từng API |
| Router trong code với bản mock viết tay cho từng API (`MockPaymentGateway`, ...) | Thêm kịch bản phải sửa code + deploy; nhiều API thì tốn công |
| WireMock `--proxy-all` (luôn đi qua mock, không khớp thì proxy sang API thật) | Dùng được, nhưng mọi request thật đều đi thêm một hop qua mock server; mock server thành điểm lỗi chung |
| Truyền URL mock server qua header (`X-Mock-Server`) | Linh hoạt nhưng biến app thành công cụ gọi tới bất kỳ đâu (SSRF), có nguy cơ lộ dữ liệu; nhu cầu mỗi người một kịch bản đã giải quyết bằng `X-Mock-Scenario` |
