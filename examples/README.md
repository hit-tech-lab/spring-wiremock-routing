# Ví dụ chạy thử

Mô phỏng một môi trường SIT gồm:

| Thành phần | Thư mục | Vai trò |
|---|---|---|
| `demo-app` | [`demo-app/`](demo-app/) | Spring Boot app dùng `mock-routing-spring-boot-starter`, gọi 2 API external (payment, sms) |
| WireMock | [`wiremock/mappings/`](wiremock/mappings/) | Kịch bản mock mẫu |
| `fake-partner-api` | [`fake-partner-api/`](fake-partner-api/) | Giả lập "API thật" của đối tác (trên SIT thật không cần) |

Trong `demo-app`, client gọi API **không có dòng code nào về mock**; xem
[`PaymentClient.java`](demo-app/src/main/java/com/example/demo/client/PaymentClient.java).
Mock chỉ được bật bằng [`application-sit.yml`](demo-app/src/main/resources/application-sit.yml).

## Chạy

```bash
# Ở thư mục gốc repo
mvn -DskipTests package
cd examples && docker compose up
```

Không dùng Docker (cần Java 17+, Node 18+): thêm `127.0.0.1 api.payment.com api.sms.com` vào `/etc/hosts`, rồi
`./examples/run-local.sh`.

App: `http://localhost:8081` · WireMock: `http://localhost:8080` (Admin: `/__admin/mappings`)

## Thử

```bash
# Không header → tất cả gọi thật
curl -X POST 'localhost:8081/orders/O1/checkout?amount=100'

# Mock riêng payment (response mặc định), sms vẫn thật
curl -X POST 'localhost:8081/orders/O2/checkout?amount=100' -H 'X-Mock: api.payment.com'

# Mock payment, kịch bản thẻ bị từ chối
curl -X POST 'localhost:8081/orders/O3/checkout?amount=100' -H 'X-Mock: api.payment.com' -H 'X-Mock-Scenario: declined'

# Mock tất cả
curl -X POST 'localhost:8081/orders/O4/checkout?amount=100' -H 'X-Mock: *'
```

## Kịch bản mẫu

| API | `X-Mock-Scenario` | Response |
|---|---|---|
| payment | *(không gửi)* | 200 SUCCESS |
| payment | `declined` | 402 CARD_DECLINED |
| payment | `timeout` | trả sau 10s (app timeout 3s) |
| payment | `error500` | 500 |
| sms | *(không gửi)* | 200 SENT |

Quy ước file: mỗi API một thư mục, mỗi kịch bản một file; path trên mock server là `/{host}{path gốc}`;
kịch bản theo header dùng `priority: 1`, bản mặc định dùng `priority: 10`.
