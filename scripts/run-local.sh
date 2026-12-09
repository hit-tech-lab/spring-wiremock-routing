#!/usr/bin/env bash
# Chạy demo không cần Docker. Cần thêm vào /etc/hosts:  127.0.0.1 api.payment.com api.sms.com
set -e
cd "$(dirname "$0")/.."
[ -f .tools/wiremock.jar ] || { mkdir -p .tools; curl -sSfL -o .tools/wiremock.jar \
  https://repo1.maven.org/maven2/org/wiremock/wiremock-standalone/3.10.0/wiremock-standalone-3.10.0.jar; }
[ -f app/target/mock-demo-0.0.1.jar ] || (cd app && mvn -q -DskipTests package)
mkdir -p logs
PORT=9090 node partner-api/server.js > logs/partner.log 2>&1 &
java -jar .tools/wiremock.jar --port 8080 --root-dir wiremock > logs/wiremock.log 2>&1 &
PAYMENT_URL=http://api.payment.com:9090 SMS_URL=http://api.sms.com:9090 MOCK_SERVER_URL=http://localhost:8080 \
  java -jar app/target/mock-demo-0.0.1.jar --spring.profiles.active=sit > logs/app.log 2>&1 &
echo "App: http://localhost:8081 | WireMock: http://localhost:8080 | API thật giả lập: :9090 (log ở logs/)"
