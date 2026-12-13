const assert = require("node:assert/strict");
const { readFileSync } = require("node:fs");
const path = require("node:path");
const test = require("node:test");
const vm = require("node:vm");
const ts = require("typescript");

class AdminApiError extends Error {
  constructor(status) {
    super("Internal details should stay out of the UI");
    this.status = status;
  }
}

function load(responses) {
  const calls = [];
  const exports = {};
  const code = ts.transpileModule(
    readFileSync(path.join(__dirname, "../src/entities/admin-system-health/api/adminSystemHealthApi.ts"), "utf8"),
    { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2020 } },
  );
  vm.runInNewContext(code.outputText, {
    exports,
    require(name) {
      assert.equal(name, "@/shared/api");
      return {
        AdminApiError,
        API_ENDPOINTS: { HEALTH: { API: "api", DB: "db", REDIS: "redis", ROOT: "root", STORAGE: "storage", ONE_C: "one_c" } },
        adminApiClient: {
          async get(url, params, headers) {
            calls.push([url, headers.Authorization]);
            if (responses[url] instanceof Error) throw responses[url];
            return responses[url] ?? { status: "ok" };
          },
        },
      };
    },
  });
  return { calls, api: exports.adminSystemHealthApi };
}

test("all six health checks run once and honor disabled or degraded services", async () => {
  const { calls, api } = load({
    root: { status: "error" },
    redis: { status: "healthy", service: "redis", latency_ms: 0.41 },
    storage: { status: "ok", writable: false },
    one_c: { status: "disabled", enabled: false, available: false },
  });
  const result = await api.getAll("staff");
  assert.deepEqual(calls.map(([url]) => url).sort(), ["api", "db", "one_c", "redis", "root", "storage"]);
  assert.ok(calls.every(([, header]) => header === "Bearer staff"));
  assert.equal(result.root.status, "down");
  assert.equal(result.redis.status, "ok");
  assert.equal(result.redis.data.latency_ms, 0.41);
  assert.equal(result.storage.status, "down");
  assert.equal(result.one_c.status, "disabled");
});

test("restricted probes are distinct from outages and exceptions never expose internal details", async () => {
  const { api } = load({
    db: new AdminApiError(401),
    redis: new AdminApiError(403),
    storage: new AdminApiError(503),
    one_c: new Error("Internal details"),
  });
  const result = await api.getAll("staff");
  assert.equal(result.api.status, "ok");
  assert.equal(result.database.status, "restricted");
  assert.equal(result.redis.status, "restricted");
  assert.equal(result.storage.status, "down");
  assert.match(result.storage.error, /503/);
  assert.equal(result.one_c.status, "down");
  assert.doesNotMatch(JSON.stringify(result), /Internal details/);
});
