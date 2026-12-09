#!/usr/bin/env bash
# Deploy WireMock lên máy SIT bằng docker.
#
#   ./deploy.sh          chạy mới hoặc cập nhật (git pull + chạy lại container)
#   ./deploy.sh stop     dừng và xóa container
#   ./deploy.sh logs     xem log
#
# Có thể đổi bằng biến môi trường: PORT (mặc định 9999), NAME (wiremock), IMAGE (wiremock/wiremock:3.10.0)
set -euo pipefail
cd "$(dirname "$0")"

PORT="${PORT:-9999}"
NAME="${NAME:-wiremock}"
IMAGE="${IMAGE:-wiremock/wiremock:3.10.0}"
MAPPINGS="$(pwd)/mappings"

case "${1:-up}" in
  up)
    if git rev-parse --is-inside-work-tree >/dev/null 2>&1; then
      echo "==> Lấy mock mới nhất từ Git"
      git pull --ff-only
    fi

    echo "==> Kiểm tra file mock"
    find "$MAPPINGS" -name '*.json' -print0 | while IFS= read -r -d '' f; do
      python3 -m json.tool "$f" >/dev/null || { echo "File JSON lỗi: $f"; exit 1; }
    done

    echo "==> Chạy lại container $NAME"
    docker rm -f "$NAME" >/dev/null 2>&1 || true
    docker run -d --name "$NAME" --restart unless-stopped \
      -p "$PORT:8080" \
      -v "$MAPPINGS:/home/wiremock/mappings:ro" \
      "$IMAGE" >/dev/null

    echo "==> Chờ WireMock sẵn sàng"
    for _ in $(seq 1 30); do
      if curl -sf "http://localhost:$PORT/__admin/health" >/dev/null; then
        count=$(curl -s "http://localhost:$PORT/__admin/mappings" | grep -o '"id"' | wc -l)
        echo "OK: WireMock chạy ở http://$(hostname -I 2>/dev/null | awk '{print $1}'):$PORT, đã nạp $count mock"
        exit 0
      fi
      sleep 1
    done
    echo "WireMock không khởi động được. Xem log: ./deploy.sh logs"
    exit 1
    ;;
  stop)
    docker rm -f "$NAME"
    ;;
  logs)
    docker logs -f "$NAME"
    ;;
  *)
    echo "Dùng: ./deploy.sh [up|stop|logs]"
    exit 1
    ;;
esac
