// Integration test: chạy MCP server thật (stdio) với WireMock thật.
// Cần WireMock đang chạy với examples/wiremock/mappings:
//   WIREMOCK_URL=http://localhost:8080 npm test
import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StdioClientTransport } from "@modelcontextprotocol/sdk/client/stdio.js";

const WM = process.env.WIREMOCK_URL;
const skip = !WM && "WIREMOCK_URL chưa được đặt";

async function connect(owner) {
  const client = new Client({ name: "test", version: "0" });
  await client.connect(new StdioClientTransport({
    command: "node",
    args: ["dist/index.js"],
    env: { ...process.env, WIREMOCK_URL: WM, ...(owner ? { MOCK_OWNER: owner } : {}) },
    stderr: "ignore",
  }));
  const call = async (name, args = {}) => {
    const r = await client.callTool({ name, arguments: args });
    return { text: r.content.map((c) => c.text).join("\n"), isError: !!r.isError };
  };
  return { client, call };
}

let an, binh, anon;
before(async () => {
  if (skip) return;
  [an, binh, anon] = await Promise.all([connect("an"), connect("binh"), connect(null)]);
  await an.call("delete_my_scenarios");
  await binh.call("delete_my_scenarios");
});
after(async () => {
  if (skip) return;
  await an.call("delete_my_scenarios");
  await binh.call("delete_my_scenarios");
  await Promise.all([an.client.close(), binh.client.close(), anon.client.close()]);
});

const idOf = (t) => /id ([0-9a-f-]{36})/.exec(t)?.[1];

test("liệt kê đủ 10 tool", { skip }, async () => {
  const { tools } = await an.client.listTools();
  assert.deepEqual(tools.map((t) => t.name).sort(), [
    "create_scenario", "delete_my_scenarios", "delete_scenario", "get_scenario", "get_test_headers",
    "list_apis", "list_scenarios", "recent_requests", "unmatched_requests", "update_scenario",
  ]);
});

test("list_apis / list_scenarios thấy mock dùng chung", { skip }, async () => {
  assert.match((await an.call("list_apis")).text, /api\.payment\.com {2}POST \/v1\/payments/);
  const s = await an.call("list_scenarios", { host: "api.payment.com" });
  assert.match(s.text, /\[dùng chung\].*X-Mock-Scenario: declined.*status 402/);
});

test("tạo, trùng, sửa, xem header, xóa kịch bản của mình", { skip }, async () => {
  const c = await an.call("create_scenario", {
    host: "api.payment.com", method: "POST", path: "/v1/payments",
    scenario: "fraud", status: 403, body: { code: "FRAUD_SUSPECTED" },
  });
  assert.equal(c.isError, false, c.text);
  assert.match(c.text, /X-Mock: api\.payment\.com\nX-Mock-Scenario: an\.fraud/);
  const id = idOf(c.text);

  // WireMock trả đúng mock khi có header
  const res = await fetch(`${WM}/api.payment.com/v1/payments`, { method: "POST", headers: { "X-Mock-Scenario": "an.fraud" }, body: "{}" });
  assert.equal(res.status, 403);
  assert.deepEqual(await res.json(), { code: "FRAUD_SUSPECTED" });

  const dup = await an.call("create_scenario", { host: "api.payment.com", method: "POST", path: "/v1/payments", scenario: "fraud", status: 403 });
  assert.equal(dup.isError, true);

  const u = await an.call("update_scenario", { id, status: 409, delay_ms: 50 });
  assert.equal(u.isError, false, u.text);
  assert.equal((await fetch(`${WM}/api.payment.com/v1/payments`, { method: "POST", headers: { "X-Mock-Scenario": "an.fraud" }, body: "{}" })).status, 409);

  const h = await an.call("get_test_headers", { hosts: ["api.payment.com"], scenario: "an.fraud" });
  assert.doesNotMatch(h.text, /Cảnh báo/);

  const d = await an.call("delete_scenario", { id });
  assert.equal(d.isError, false, d.text);
});

test("không sửa/xóa được mock của người khác hoặc mock dùng chung", { skip }, async () => {
  const c = await binh.call("create_scenario", { host: "api.sms.com", method: "POST", path: "/v1/send", scenario: "error", status: 500 });
  const binhId = idOf(c.text);

  const r1 = await an.call("delete_scenario", { id: binhId });
  assert.equal(r1.isError, true);
  assert.match(r1.text, /thuộc về "binh"/);

  const shared = (await an.call("list_scenarios", { host: "api.payment.com" })).text
    .split("\n").find((l) => l.includes("dùng chung") && l.includes("declined"));
  const r2 = await an.call("update_scenario", { id: idOf(shared), status: 200 });
  assert.equal(r2.isError, true);
  assert.match(r2.text, /DÙNG CHUNG/);

  const r3 = await anon.call("create_scenario", { host: "api.sms.com", method: "POST", path: "/v1/send", scenario: "x", status: 500 });
  assert.equal(r3.isError, true);
  assert.match(r3.text, /MOCK_OWNER/);
});

test("delete_my_scenarios chỉ xóa mock của mình", { skip }, async () => {
  await an.call("create_scenario", { host: "api.payment.com", method: "POST", path: "/v1/payments", scenario: "a1", status: 500 });
  await an.call("create_scenario", { host: "api.sms.com", method: "POST", path: "/v1/send", scenario: "a2", fault: "CONNECTION_RESET_BY_PEER" });
  const d = await an.call("delete_my_scenarios");
  assert.match(d.text, /Đã xóa 2 mock tạm của "an"/);

  const all = (await an.call("list_scenarios")).text;
  assert.match(all, /tạm: binh/);           // mock của Bình còn
  assert.match(all, /dùng chung.*declined/); // mock dùng chung còn
  assert.doesNotMatch(all, /tạm: an/);
});

test("validate đầu vào", { skip }, async () => {
  const r = await an.call("create_scenario", { host: "https://api.payment.com", method: "POST", path: "/v1/payments", scenario: "x" });
  assert.equal(r.isError, true);
});

test("unmatched_requests chỉ ra path gõ sai", { skip }, async () => {
  await fetch(`${WM}/api.payment.com/v1/payment`, { method: "POST", body: "{}" }); // thiếu chữ s
  const u = await an.call("unmatched_requests");
  assert.match(u.text, /\/api\.payment\.com\/v1\/payment \|/);
  assert.match(u.text, /gần nhất: POST \/api\.payment\.com\/v1\/payments/);
  assert.match((await an.call("recent_requests", { host: "api.payment.com", limit: 5 })).text, /KHÔNG KHỚP/);
});
