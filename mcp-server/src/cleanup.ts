#!/usr/bin/env node
/**
 * Dọn mock tạm (do MCP tạo) đã quá hạn. Chạy định kỳ (cron/CI), ví dụ mỗi đêm:
 *   WIREMOCK_URL=http://wiremock-sit:9999 npx sit-mock-cleanup --max-age-hours 24
 * Mock dùng chung (không có metadata.source = "mcp") không bị đụng tới.
 */
import { WireMockClient, isTemp, summarize } from "./wiremock.js";

const url = process.env.WIREMOCK_URL;
if (!url) {
  console.error("Thiếu WIREMOCK_URL");
  process.exit(1);
}

const idx = process.argv.indexOf("--max-age-hours");
const maxAgeHours = idx > 0 ? Number(process.argv[idx + 1]) : 24;
if (!Number.isFinite(maxAgeHours) || maxAgeHours < 0) {
  console.error("--max-age-hours phải là số >= 0");
  process.exit(1);
}
const dryRun = process.argv.includes("--dry-run");

const wm = new WireMockClient(url, process.env.WIREMOCK_ADMIN_USER, process.env.WIREMOCK_ADMIN_PASS);
const cutoff = Date.now() - maxAgeHours * 3600_000;

const { mappings } = await wm.listMappings();
const expired = mappings.filter((m) => {
  if (!isTemp(m)) return false;
  const created = Date.parse(String(m.metadata?.["createdAt"] ?? ""));
  return !Number.isFinite(created) || created < cutoff;
});

for (const m of expired) {
  const s = summarize(m);
  console.log(`${dryRun ? "[dry-run] " : ""}xóa ${s.scenario} (owner ${s.owner}, tạo lúc ${s.createdAt}) id ${s.id}`);
  if (!dryRun) await wm.deleteMapping(m.id!);
}
console.log(`${dryRun ? "Sẽ xóa" : "Đã xóa"} ${expired.length} mock tạm quá ${maxAgeHours} giờ.`);
