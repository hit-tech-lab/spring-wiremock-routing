/**
 * Client mỏng cho Admin API của WireMock + các quy ước của dự án:
 *  - Path trên mock server: /{host}{path gốc}
 *  - Chọn kịch bản bằng header X-Mock-Scenario
 *  - Mock tạm do MCP tạo có metadata { source: "mcp", owner, createdAt }
 *  - Mock không có metadata.source = "mcp" được coi là mock DÙNG CHUNG (quản lý trong Git)
 */

export const SCENARIO_HEADER = "X-Mock-Scenario";
export const MOCK_HEADER = "X-Mock";
export const MCP_SOURCE = "mcp";

export interface Mapping {
  id?: string;
  name?: string;
  priority?: number;
  metadata?: Record<string, unknown>;
  request: {
    method?: string;
    url?: string;
    urlPath?: string;
    urlPattern?: string;
    urlPathPattern?: string;
    headers?: Record<string, Record<string, unknown>>;
    [k: string]: unknown;
  };
  response: {
    status?: number;
    fixedDelayMilliseconds?: number;
    jsonBody?: unknown;
    body?: string;
    fault?: string;
    headers?: Record<string, string>;
    proxyBaseUrl?: string;
    [k: string]: unknown;
  };
  [k: string]: unknown;
}

export interface ScenarioSummary {
  id: string;
  kind: "shared" | "temp";
  owner: string | null;
  host: string | null;
  method: string;
  path: string;
  scenario: string | null;
  status: number | null;
  delayMs: number | null;
  fault: string | null;
  createdAt: string | null;
  name: string | null;
}

export class WireMockClient {
  private readonly baseUrl: string;
  private readonly authHeader?: string;

  constructor(baseUrl: string, user?: string, password?: string) {
    this.baseUrl = baseUrl.replace(/\/+$/, "");
    if (user && password) {
      this.authHeader = "Basic " + Buffer.from(`${user}:${password}`).toString("base64");
    }
  }

  private async call<T>(method: string, path: string, body?: unknown): Promise<T> {
    const headers: Record<string, string> = { Accept: "application/json" };
    if (body !== undefined) headers["Content-Type"] = "application/json";
    if (this.authHeader) headers["Authorization"] = this.authHeader;

    let res: Response;
    try {
      res = await fetch(this.baseUrl + path, {
        method,
        headers,
        body: body === undefined ? undefined : JSON.stringify(body),
        signal: AbortSignal.timeout(10_000),
      });
    } catch (e) {
      throw new Error(`Không kết nối được WireMock tại ${this.baseUrl}: ${(e as Error).message}`);
    }
    const text = await res.text();
    if (!res.ok) {
      throw new Error(`WireMock trả ${res.status} cho ${method} ${path}: ${text.slice(0, 500)}`);
    }
    return (text ? JSON.parse(text) : {}) as T;
  }

  listMappings(): Promise<{ mappings: Mapping[] }> {
    return this.call("GET", "/__admin/mappings?limit=10000");
  }

  getMapping(id: string): Promise<Mapping> {
    return this.call("GET", `/__admin/mappings/${encodeURIComponent(id)}`);
  }

  createMapping(m: Mapping): Promise<Mapping> {
    return this.call("POST", "/__admin/mappings", m);
  }

  updateMapping(id: string, m: Mapping): Promise<Mapping> {
    return this.call("PUT", `/__admin/mappings/${encodeURIComponent(id)}`, m);
  }

  deleteMapping(id: string): Promise<unknown> {
    return this.call("DELETE", `/__admin/mappings/${encodeURIComponent(id)}`);
  }

  recentRequests(limit: number): Promise<{ requests: any[] }> {
    return this.call("GET", `/__admin/requests?limit=${limit}`);
  }

  nearMissesForUnmatched(): Promise<{ nearMisses: any[] }> {
    return this.call("GET", "/__admin/requests/unmatched/near-misses");
  }
}

/** "/api.payment.com/v1/payments" → { host: "api.payment.com", path: "/v1/payments" } */
export function splitMockPath(fullPath: string | undefined): { host: string | null; path: string } {
  if (!fullPath) return { host: null, path: "(mọi path)" };
  const m = /^\/([^/]+)(\/.*)?$/.exec(fullPath);
  if (!m || !m[1].includes(".")) return { host: null, path: fullPath };
  return { host: m[1], path: m[2] ?? "/" };
}

export function isTemp(m: Mapping): boolean {
  return m.metadata?.["source"] === MCP_SOURCE;
}

export function summarize(m: Mapping): ScenarioSummary {
  const r = m.request;
  const rawPath = r.urlPath ?? r.urlPathPattern ?? r.url ?? r.urlPattern;
  const { host, path } = splitMockPath(rawPath);
  const scenarioMatcher = r.headers?.[SCENARIO_HEADER];
  const scenario = (scenarioMatcher?.["equalTo"] as string | undefined) ?? null;
  return {
    id: m.id ?? "",
    kind: isTemp(m) ? "temp" : "shared",
    owner: (m.metadata?.["owner"] as string | undefined) ?? null,
    host,
    method: r.method ?? "ANY",
    path,
    scenario,
    status: m.response.status ?? (m.response.fault || m.response.proxyBaseUrl ? null : 200),
    delayMs: m.response.fixedDelayMilliseconds ?? null,
    fault: m.response.fault ?? null,
    createdAt: (m.metadata?.["createdAt"] as string | undefined) ?? null,
    name: m.name ?? null,
  };
}
