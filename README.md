# Mock API external theo từng request trên SIT/Dev (Spring Boot + WireMock)

Trên cùng một môi trường SIT: **ai cần mock API nào thì gửi header để mock API đó**,
người khác vẫn gọi API thật. Không sửa config, không deploy lại, không cấu hình theo từng API.

- **Kế hoạch & ý tưởng chi tiết:** [docs/PLAN.md](docs/PLAN.md)
- **Demo chạy được:** Spring Boot app + WireMock + API "thật" giả lập

## Cách dùng (tester)

```bash
# Không header → mọi API gọi thật
curl -X POST 'http://app-sit/orders/O1/checkout?amount=100'

# Chỉ mock API payment (response mặc định), các API khác vẫn gọi thật
curl -X POST 'http://app-sit/orders/O2/checkout?amount=100' -H 'X-Mock: api.payment.com'

# Mock payment với kịch bản "declined"
curl -X POST 'http://app-sit/orders/O3/checkout?amount=100' \
  -H 'X-Mock: api.payment.com' -H 'X-Mock-Scenario: declined'

# Mock tất cả API
curl -X POST 'http://app-sit/orders/O4/checkout?amount=100' -H 'X-Mock: *'
```

## Cấu hình (chỉ SIT/Dev)

```yaml
mock:
  enabled: true
  server-url: http://wiremock:8080
```

Production không khai báo → không nạp interceptor → luôn gọi API thật.

## Cấu trúc

```
app/                                   Spring Boot demo
  src/main/java/.../mock/
    MockRoutingInterceptor.java        ← toàn bộ logic mock (1 class)
    MockRoutingConfig.java             ← chỉ bật khi mock.enabled=true
    MockProperties.java
  src/main/java/.../client/            client gọi API external (không có code mock)
  src/main/resources/application*.yml
wiremock/mappings/                     kịch bản mock (mỗi API 1 thư mục, mỗi kịch bản 1 file)
partner-api/server.js                  giả lập "API thật" của đối tác cho demo
docker-compose.yml                     chạy cả bộ
scripts/run-local.sh                   chạy không cần Docker
docs/PLAN.md                           kế hoạch & ý tưởng
```

## Chạy demo

Yêu cầu: Java 17+, Maven, Docker (hoặc Node.js 18+ nếu chạy không Docker).

```bash
(cd app && mvn -DskipTests package)
docker compose up
```

Không dùng Docker: thêm `127.0.0.1 api.payment.com api.sms.com` vào `/etc/hosts`, rồi chạy `./scripts/run-local.sh`.

App: `http://localhost:8081` · WireMock: `http://localhost:8080` (Admin: `/__admin/mappings`)

## Kịch bản có sẵn

| API | `X-Mock-Scenario` | Response |
|---|---|---|
| payment | *(không truyền)* | 200 SUCCESS |
| payment | `declined` | 402 CARD_DECLINED |
| payment | `timeout` | trả sau 10s (app timeout 3s) |
| payment | `error500` | 500 |
| sms | *(không truyền)* | 200 SENT |

## Thêm kịch bản lúc runtime

```bash
curl -X POST http://localhost:8080/__admin/mappings -d '{
  "priority": 1,
  "metadata": { "owner": "an" },
  "request": {
    "method": "POST",
    "urlPath": "/api.payment.com/v1/payments",
    "headers": { "X-Mock-Scenario": { "equalTo": "an.fraud" } }
  },
  "response": { "status": 403, "jsonBody": { "code": "FRAUD_SUSPECTED" } }
}'
```
