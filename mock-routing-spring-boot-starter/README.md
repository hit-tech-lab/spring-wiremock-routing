# mock-routing-spring-boot-starter

Thư viện cho service Spring Boot 3.2+: chuyển lời gọi API external sang mock server **theo từng request**,
dựa vào header `X-Mock` của request đi vào. Chỉ bật ở SIT/Dev.

## Cài đặt

```xml
<dependency>
  <groupId>io.hittechlab</groupId>
  <artifactId>mock-routing-spring-boot-starter</artifactId>
  <version>0.1.0-SNAPSHOT</version>
</dependency>
```

> Chưa publish lên Maven repository. Hiện tại: `mvn install` từ repo này, hoặc publish lên Nexus/Artifactory nội bộ.

## Cấu hình

```yaml
# application-sit.yml (KHÔNG khai báo ở production)
mock:
  enabled: true
  server-url: http://wiremock:8080
```

| Thuộc tính | Mặc định | Ý nghĩa |
|---|---|---|
| `mock.enabled` | `false` | Bật/tắt. `false` hoặc không khai báo thì không có bean nào được tạo |
| `mock.server-url` | — | Địa chỉ mock server, bắt buộc khi `enabled=true` |

## Cách hoạt động

Với mỗi lời gọi ra ngoài qua `RestClient` / `RestTemplate`:

1. Không nằm trong HTTP request (cron, consumer MQ) → gọi thật.
2. Request đi vào **không có** `X-Mock`, hoặc host không nằm trong danh sách → gọi thật.
3. Host nằm trong `X-Mock` (hoặc `X-Mock: *`) →
   - `https://api.payment.com/v1/payments?x=1` ⇒ `{server-url}/api.payment.com/v1/payments?x=1`
   - chuyển tiếp `X-Mock-Scenario`
   - bỏ `Authorization`, `X-Api-Key`, `Cookie` (không gửi token đối tác sang mock server)

## Yêu cầu với code

Client phải tạo từ Builder do Spring inject, để interceptor được gắn tự động:

```java
// ĐÚNG
public PaymentClient(RestClient.Builder builder) { this.client = builder.baseUrl(url).build(); }
public PaymentClient(RestTemplateBuilder builder) { this.rest = builder.build(); }

// SAI: không đi qua interceptor
RestClient.create(url);
new RestTemplate();
```

## Giới hạn hiện tại

| Trường hợp | Trạng thái |
|---|---|
| `RestClient`, `RestTemplate` | Hỗ trợ |
| `WebClient`, OpenFeign | Chưa (xem kế hoạch trong `docs/PLAN.md`) |
| `@Async` / thread pool | Header không sang thread khác → gọi thật. Cần `TaskDecorator` copy `RequestAttributes` |
| Service A → B → đối tác | B phải nhận được `X-Mock*` từ A (chuyển tiếp header giữa service) |
