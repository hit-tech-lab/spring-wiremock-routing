#!/usr/bin/env node
/**
 * sit-mock-mcp: MCP server để agent (Claude Code, Cursor, ...) quản lý kịch bản mock trên WireMock SIT.
 *
 * MCP này KHÔNG chứa mock nào: mọi tool chỉ gọi Admin API của WireMock,
 * kèm quy ước và giới hạn quyền của dự án:
 *   - Mock tạm luôn gắn owner = MOCK_OWNER (lấy từ cấu hình lúc cài, agent không tự điền)
 *   - Chỉ sửa/xóa được mock tạm của chính mình; mock dùng chung (từ Git) chỉ được xem
 *   - Không có tool reset toàn bộ
 *
 * Biến môi trường:
 *   WIREMOCK_URL              (bắt buộc) ví dụ http://wiremock-sit:8080
 *   MOCK_OWNER                (bắt buộc để tạo/sửa/xóa) ví dụ "an"
 *   WIREMOCK_ADMIN_USER/PASS  (tuỳ chọn) nếu WireMock bật --admin-api-basic-auth
 */
import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js";
import { z } from "zod";
import {
  MCP_SOURCE,
  MOCK_HEADER,
  Mapping,
  SCENARIO_HEADER,
  WireMockClient,
  isTemp,
  splitMockPath,
  summarize,
} from "./wiremock.js";

const WIREMOCK_URL = process.env.WIREMOCK_URL;
if (!WIREMOCK_URL) {
  console.error("Thiếu biến môi trường WIREMOCK_URL (ví dụ http://wiremock-sit:8080)");
  process.exit(1);
}
const OWNER = process.env.MOCK_OWNER?.trim().toLowerCase() || null;
if (OWNER && !/^[a-z0-9-]{1,40}$/.test(OWNER)) {
  console.error("MOCK_OWNER chỉ gồm chữ thường, số, dấu gạch ngang (tối đa 40 ký tự)");
  process.exit(1);
}

const wm = new WireMockClient(WIREMOCK_URL, process.env.WIREMOCK_ADMIN_USER, process.env.WIREMOCK_ADMIN_PASS);

// ---------- helpers ----------

const HOST = z
  .string()
  .regex(/^[a-z0-9.-]+\.[a-z]{2,}$/i, "host dạng api.payment.com (không kèm http://, không kèm path)")
  .transform((h) => h.toLowerCase());
const PATH = z.string().regex(/^\/[^\s?#]*$/, "path bắt đầu bằng /, không kèm query, ví dụ /v1/payments");
const METHOD = z.enum(["GET", "POST", "PUT", "PATCH", "DELETE"]);
const SCENARIO_NAME = z
  .string()
  .regex(/^[a-z0-9-]{1,40}$/, "tên kịch bản: chữ thường, số, dấu gạch ngang, ví dụ fraud hoặc slow-3s");
const STATUS = z.number().int().min(100).max(599);
const DELAY = z.number().int().min(0).max(60_000);
const FAULT = z.enum(["CONNECTION_RESET_BY_PEER", "EMPTY_RESPONSE", "MALFORMED_RESPONSE_CHUNK", "RANDOM_DATA_THEN_CLOSE"]);
const BODY = z
  .any()
  .refine((b) => JSON.stringify(b ?? null).length <= 64 * 1024, "body tối đa 64KB")
  .describe("JSON body của response");

function text(t: string) {
  return { content: [{ type: "text" as const, text: t }] };
}

function fail(t: string) {
  return { content: [{ type: "text" as const, text: t }], isError: true };
}

function requireOwner(): string {
  if (!OWNER) {
    throw new Error("MCP chưa được cấu hình MOCK_OWNER nên không thể tạo/sửa/xóa mock. Cài lại MCP với -e MOCK_OWNER=<tên của bạn>.");
  }
  return OWNER;
}

function fullScenarioName(owner: string, scenario: string) {
  return `${owner}.${scenario}`;
}

/** Lấy mapping và đảm bảo đó là mock tạm của chính mình. */
async function getOwnMapping(id: string): Promise<Mapping> {
  const owner = requireOwner();
  const m = await wm.getMapping(id);
  if (!isTemp(m)) {
    throw new Error("Đây là mock DÙNG CHUNG (quản lý trong Git). Muốn thay đổi hãy tạo PR vào thư mục mappings.");
  }
  if (m.metadata?.["owner"] !== owner) {
    throw new Error(`Mock này thuộc về "${m.metadata?.["owner"]}", bạn (${owner}) không được sửa/xóa.`);
  }
  return m;
}

function headerLines(host: string, scenario: string | null) {
  return [`${MOCK_HEADER}: ${host}`, ...(scenario ? [`${SCENARIO_HEADER}: ${scenario}`] : [])].join("\n");
}

function curlExample(host: string, scenario: string | null) {
  return (
    "curl -X <METHOD> 'http://<app-sit>/<endpoint-của-app>' \\\n" +
    `  -H '${MOCK_HEADER}: ${host}'` +
    (scenario ? ` \\\n  -H '${SCENARIO_HEADER}: ${scenario}'` : "")
  );
}

async function run(fn: () => Promise<ReturnType<typeof text>>) {
  try {
    return await fn();
  } catch (e) {
    return fail((e as Error).message);
  }
}

// ---------- server ----------

const server = new McpServer({ name: "sit-mock", version: "0.1.0" });

server.registerTool(
  "list_apis",
  {
    title: "Liệt kê API external đang có mock",
    description:
      "Liệt kê các API external (host, method, path) đang có mock trên WireMock SIT, kèm số kịch bản của mỗi API.",
    inputSchema: {},
  },
  async () =>
    run(async () => {
      const { mappings } = await wm.listMappings();
      const groups = new Map<string, { shared: number; temp: number }>();
      for (const s of mappings.map(summarize)) {
        if (!s.host) continue;
        const key = `${s.host}  ${s.method} ${s.path}`;
        const g = groups.get(key) ?? { shared: 0, temp: 0 };
        g[s.kind === "shared" ? "shared" : "temp"]++;
        groups.set(key, g);
      }
      if (groups.size === 0) return text("Chưa có API nào được mock.");
      const lines = [...groups.entries()]
        .sort(([a], [b]) => a.localeCompare(b))
        .map(([k, g]) => `- ${k}   (dùng chung: ${g.shared}, tạm: ${g.temp})`);
      return text(`API đang có mock:\n${lines.join("\n")}`);
    }),
);

server.registerTool(
  "list_scenarios",
  {
    title: "Liệt kê kịch bản mock",
    description:
      "Liệt kê kịch bản mock (có thể lọc theo host). Mỗi kịch bản cho biết là DÙNG CHUNG (từ Git) hay TẠM (của ai), " +
      "giá trị X-Mock-Scenario cần gửi, status, delay.",
    inputSchema: {
      host: HOST.optional().describe("Lọc theo host, ví dụ api.payment.com"),
      only_mine: z.boolean().optional().describe("Chỉ hiện mock tạm của chính mình"),
    },
  },
  async ({ host, only_mine }) =>
    run(async () => {
      const { mappings } = await wm.listMappings();
      let list = mappings.map(summarize).filter((s) => s.host);
      if (host) list = list.filter((s) => s.host === host);
      if (only_mine) list = list.filter((s) => s.kind === "temp" && s.owner === OWNER);
      if (list.length === 0) return text("Không có kịch bản nào khớp.");
      list.sort((a, b) => `${a.host}${a.path}${a.scenario}`.localeCompare(`${b.host}${b.path}${b.scenario}`));
      const lines = list.map(
        (s) =>
          `- [${s.kind === "shared" ? "dùng chung" : `tạm: ${s.owner}`}] ${s.host} ${s.method} ${s.path}` +
          ` | X-Mock-Scenario: ${s.scenario ?? "(không gửi = mặc định)"}` +
          ` | ${s.fault ? `fault ${s.fault}` : `status ${s.status}`}` +
          (s.delayMs ? ` | delay ${s.delayMs}ms` : "") +
          ` | id ${s.id}`,
      );
      return text(lines.join("\n"));
    }),
);

server.registerTool(
  "get_scenario",
  {
    title: "Xem chi tiết một kịch bản",
    description: "Xem đầy đủ điều kiện và response của một kịch bản mock theo id.",
    inputSchema: { id: z.string().uuid() },
  },
  async ({ id }) => run(async () => text(JSON.stringify(await wm.getMapping(id), null, 2))),
);

server.registerTool(
  "create_scenario",
  {
    title: "Tạo kịch bản mock tạm",
    description:
      "Tạo kịch bản mock TẠM cho một API external trên SIT. Kịch bản chỉ áp dụng cho request gửi kèm header " +
      "X-Mock: <host> và X-Mock-Scenario: <owner>.<scenario>, nên không ảnh hưởng người khác. " +
      "Truyền host và path của API THẬT (ví dụ api.payment.com và /v1/payments); MCP tự ghép path trên mock server.",
    inputSchema: {
      host: HOST.describe("Host của API thật, ví dụ api.payment.com"),
      method: METHOD,
      path: PATH.describe("Path của API thật, ví dụ /v1/payments"),
      scenario: SCENARIO_NAME.describe("Tên ngắn của kịch bản, ví dụ fraud. Tên đầy đủ sẽ là <owner>.<scenario>"),
      status: STATUS.default(200),
      body: BODY.optional(),
      response_headers: z.record(z.string()).optional().describe("Header của response, mặc định Content-Type: application/json"),
      delay_ms: DELAY.optional().describe("Trả chậm bao nhiêu ms (giả lập timeout)"),
      fault: FAULT.optional().describe("Giả lập lỗi mạng thay vì trả response"),
    },
  },
  async (a) =>
    run(async () => {
      const owner = requireOwner();
      const scenario = fullScenarioName(owner, a.scenario);
      const urlPath = `/${a.host}${a.path}`;

      const { mappings } = await wm.listMappings();
      const dup = mappings.map(summarize).find(
        (s) => s.kind === "temp" && s.owner === owner && s.host === a.host && s.path === a.path &&
          s.method === a.method && s.scenario === scenario,
      );
      if (dup) {
        return fail(`Đã có kịch bản "${scenario}" cho ${a.method} ${a.host}${a.path} (id ${dup.id}). Dùng update_scenario để sửa.`);
      }

      const created = await wm.createMapping({
        name: `${a.host} ${a.method} ${a.path} - ${scenario}`,
        priority: 1,
        metadata: { source: MCP_SOURCE, owner, createdAt: new Date().toISOString() },
        request: {
          method: a.method,
          urlPath,
          headers: { [SCENARIO_HEADER]: { equalTo: scenario } },
        },
        response: a.fault
          ? { fault: a.fault }
          : {
              status: a.status,
              headers: a.response_headers ?? { "Content-Type": "application/json" },
              ...(a.body !== undefined ? { jsonBody: a.body } : {}),
              ...(a.delay_ms ? { fixedDelayMilliseconds: a.delay_ms } : {}),
            },
      });
      return text(
        `Đã tạo kịch bản "${scenario}" (id ${created.id}) cho ${a.method} ${a.host}${a.path}.\n\n` +
          `Gửi kèm header khi gọi app trên SIT:\n${headerLines(a.host, scenario)}\n\n` +
          `Ví dụ:\n${curlExample(a.host, scenario)}`,
      );
    }),
);

server.registerTool(
  "update_scenario",
  {
    title: "Sửa kịch bản mock tạm của mình",
    description: "Sửa response (status, body, delay, fault) của một kịch bản TẠM do chính mình tạo.",
    inputSchema: {
      id: z.string().uuid(),
      status: STATUS.optional(),
      body: BODY.optional(),
      delay_ms: DELAY.optional().describe("0 để bỏ delay"),
      fault: FAULT.nullable().optional().describe("null để bỏ fault"),
    },
  },
  async (a) =>
    run(async () => {
      const m = await getOwnMapping(a.id);
      const response = { ...m.response };
      if (a.fault === null) delete response.fault;
      if (a.fault) {
        for (const k of Object.keys(response)) delete response[k];
        response.fault = a.fault;
      } else {
        if (a.status !== undefined) response.status = a.status;
        if (a.body !== undefined) {
          delete response.body;
          response.jsonBody = a.body;
          response.headers ??= { "Content-Type": "application/json" };
        }
        if (a.delay_ms !== undefined) {
          if (a.delay_ms === 0) delete response.fixedDelayMilliseconds;
          else response.fixedDelayMilliseconds = a.delay_ms;
        }
      }
      await wm.updateMapping(a.id, { ...m, response, metadata: { ...m.metadata, updatedAt: new Date().toISOString() } });
      const s = summarize({ ...m, response });
      return text(
        `Đã cập nhật kịch bản "${s.scenario}" (id ${a.id}): ` +
          (s.fault ? `fault ${s.fault}` : `status ${s.status}${s.delayMs ? `, delay ${s.delayMs}ms` : ""}`),
      );
    }),
);

server.registerTool(
  "delete_scenario",
  {
    title: "Xóa một kịch bản mock tạm của mình",
    description: "Xóa một kịch bản TẠM do chính mình tạo. Không xóa được mock dùng chung hoặc của người khác.",
    inputSchema: { id: z.string().uuid() },
  },
  async ({ id }) =>
    run(async () => {
      const m = await getOwnMapping(id);
      await wm.deleteMapping(id);
      return text(`Đã xóa kịch bản "${summarize(m).scenario}" (id ${id}).`);
    }),
);

server.registerTool(
  "delete_my_scenarios",
  {
    title: "Xóa toàn bộ mock tạm của mình",
    description:
      "Xóa toàn bộ kịch bản TẠM do chính mình (MOCK_OWNER) tạo, dùng sau khi test xong. " +
      "Mock dùng chung và mock của người khác giữ nguyên.",
    inputSchema: {},
  },
  async () =>
    run(async () => {
      const owner = requireOwner();
      const { mappings } = await wm.listMappings();
      const mine = mappings.filter((m) => isTemp(m) && m.metadata?.["owner"] === owner);
      for (const m of mine) await wm.deleteMapping(m.id!);
      if (mine.length === 0) return text(`Không có mock tạm nào của "${owner}".`);
      return text(
        `Đã xóa ${mine.length} mock tạm của "${owner}":\n` +
          mine.map((m) => `- ${summarize(m).scenario} (${summarize(m).host}${summarize(m).path})`).join("\n"),
      );
    }),
);

server.registerTool(
  "get_test_headers",
  {
    title: "Lấy header cần gửi để dùng mock",
    description:
      "Trả về header cần gửi vào app trên SIT để một API dùng mock (và chọn kịch bản nếu có). " +
      "scenario là giá trị X-Mock-Scenario đầy đủ (ví dụ declined hoặc an.fraud); bỏ trống để dùng response mặc định.",
    inputSchema: {
      hosts: z.array(HOST).min(1).describe("Các host cần mock, ví dụ [\"api.payment.com\"]"),
      scenario: z.string().optional(),
    },
  },
  async ({ hosts, scenario }) =>
    run(async () => {
      let warning = "";
      if (scenario) {
        const { mappings } = await wm.listMappings();
        const exists = mappings.map(summarize).some((s) => s.scenario === scenario && hosts.includes(s.host ?? ""));
        if (!exists) warning = `\n\nCảnh báo: chưa có kịch bản "${scenario}" cho ${hosts.join(", ")}. Dùng list_scenarios để xem các kịch bản có sẵn.`;
      }
      const host = hosts.join(",");
      return text(`${headerLines(host, scenario ?? null)}\n\nVí dụ:\n${curlExample(host, scenario ?? null)}${warning}`);
    }),
);

function describeRequest(r: any): string {
  const req = r.request ?? {};
  const { host, path } = splitMockPath((req.url as string | undefined)?.split("?")[0]);
  const scenario = req.headers?.[SCENARIO_HEADER] ?? "(không có)";
  const when = req.loggedDateString ?? "";
  const status = r.responseDefinition?.status ?? r.response?.status ?? "?";
  return `- ${when} ${req.method} ${host ?? ""}${path} | scenario: ${scenario} | ${r.wasMatched === false ? "KHÔNG KHỚP" : "khớp"} | status ${status}`;
}

server.registerTool(
  "recent_requests",
  {
    title: "Xem request gần đây vào mock",
    description: "Xem các request gần đây mà WireMock nhận (để debug), có thể lọc theo host.",
    inputSchema: {
      host: HOST.optional(),
      limit: z.number().int().min(1).max(200).default(20),
    },
  },
  async ({ host, limit }) =>
    run(async () => {
      const { requests } = await wm.recentRequests(host ? 500 : limit);
      let list = requests;
      if (host) list = list.filter((r) => splitMockPath(r.request?.url?.split("?")[0]).host === host).slice(0, limit);
      if (list.length === 0) return text("Chưa có request nào.");
      return text(list.map(describeRequest).join("\n"));
    }),
);

server.registerTool(
  "unmatched_requests",
  {
    title: "Xem request không khớp mock nào",
    description:
      "Liệt kê request vào WireMock nhưng không khớp kịch bản nào (đang thiếu mock), kèm kịch bản gần giống nhất và chỗ lệch.",
    inputSchema: {},
  },
  async () =>
    run(async () => {
      const { nearMisses } = await wm.nearMissesForUnmatched();
      if (!nearMisses?.length) return text("Không có request nào bị bỏ lỡ.");
      // Gom theo request, lấy kịch bản gần nhất
      const seen = new Map<string, any>();
      for (const nm of nearMisses) {
        const key = `${nm.request?.method} ${nm.request?.url} ${nm.request?.loggedDate}`;
        if (!seen.has(key) || nm.matchResult?.distance < seen.get(key).matchResult?.distance) seen.set(key, nm);
      }
      const lines = [...seen.values()].slice(0, 20).map((nm) => {
        const req = nm.request ?? {};
        const want = nm.stubMapping ? summarize(nm.stubMapping) : null;
        const scenario = req.headers?.[SCENARIO_HEADER] ?? "(không có)";
        return (
          `- ${req.method} ${req.url} | scenario gửi: ${scenario}\n` +
          (want
            ? `  gần nhất: ${want.method} /${want.host ?? ""}${want.path} | scenario: ${want.scenario ?? "(mặc định)"} | id ${want.id}`
            : "  không có kịch bản nào gần giống")
        );
      });
      return text(lines.join("\n"));
    }),
);

await server.connect(new StdioServerTransport());
console.error(`sit-mock MCP đang chạy (WireMock: ${WIREMOCK_URL}, owner: ${OWNER ?? "chưa cấu hình"})`);
