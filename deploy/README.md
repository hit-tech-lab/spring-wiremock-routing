# Deploy lên SIT

## 1. Chạy WireMock trên máy SIT (cần docker, git)

```bash
git clone https://github.com/hit-tech-lab/spring-wiremock-routing
cd spring-wiremock-routing/deploy
./deploy.sh
```

Lần sau muốn cập nhật mock: sửa file trong `mappings/`, push lên Git, rồi trên máy SIT chạy lại `./deploy.sh`.

| Lệnh | Làm gì |
|---|---|
| `./deploy.sh` | Chạy mới hoặc cập nhật |
| `./deploy.sh stop` | Dừng |
| `./deploy.sh logs` | Xem log |

Đổi port: `PORT=9000 ./deploy.sh`

## 2. Service cần mock

Thêm dependency `mock-routing-spring-boot-starter` và cấu hình SIT:

```yaml
mock:
  enabled: true
  server-url: http://<máy-sit>:8080
```

## 3. Tester

```
X-Mock: api.payment.com
X-Mock-Scenario: declined
```

## Thêm mock

Mỗi API một thư mục trong `mappings/`, mỗi kịch bản một file. Mẫu: `mappings/payment/`.
