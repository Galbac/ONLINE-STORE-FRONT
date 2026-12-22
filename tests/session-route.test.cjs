const assert = require("node:assert/strict");
const { readFileSync } = require("node:fs");
const path = require("node:path");
const test = require("node:test");
const vm = require("node:vm");
const ts = require("typescript");
const { NextRequest } = require("next/server");

function handler(changeStatus = 200) {
  const calls = [];
  const exports = {};
  const code = ts.transpileModule(readFileSync(path.join(__dirname, "../src/app/api/session/[action]/route.ts"), "utf8"), {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2020 },
  });
  vm.runInNewContext(code.outputText, {
    exports, require, URL, AbortSignal,
    process: { env: { API_INTERNAL_URL: "http://localhost:8000" } },
    fetch: async (url, init) => {
      calls.push({ url, body: JSON.parse(init.body) });
      if (url.endsWith("/change-password")) {
        calls.at(-1).authorization = init.headers.Authorization;
        return Response.json(changeStatus === 200 ? { message: "done" } : { detail: "error" }, { status: changeStatus });
      }
      return Response.json(url.endsWith("/logout") ? {} : { access_token: "test-access", refresh_token: "test-refresh" });
    },
  });
  const post = (action, body, headers = {}) => exports.POST(new NextRequest("https://localhost/api/session/" + action, {
    method: "POST", headers: { host: "localhost", origin: "https://localhost", "content-type": "application/json", ...headers },
    body,
  }), { params: Promise.resolve({ action }) });
  return { calls, post };
}

test("all session handlers reject malformed request data locally with a readable error", async () => {
  const { calls, post } = handler();
  for (const action of ["login", "register", "access-confirm", "access-complete", "refresh", "logout", "change-password"]) {
    for (const input of ["", "{", "null", "[]", "false", '{"remember":"false"}']) {
      const response = await post(action, input);
      assert.equal(response.status, 400);
      assert.ok((await response.json()).detail);
    }
    assert.equal((await post(action, "{}", { origin: "null" })).status, 403);
  }
  assert.equal(calls.length, 0);
});

test("verified OTP and profile completion store refresh tokens only in HttpOnly cookies", async () => {
  for (const action of ["access-confirm", "access-complete"]) {
    const { post } = handler();
    const response = await post(action, "{}");
    assert.equal(response.status, 200);
    assert.equal((await response.json()).refresh_token, "");
    assert.equal(response.cookies.get("grocery_refresh_token").httpOnly, true);
  }
});

for (const remember of [true, false]) {
  test("session renewal keeps the chosen persistence, remember=" + remember, async () => {
    const { calls, post } = handler();
    const login = await post("login", JSON.stringify({ login: "test", remember }));
    assert.equal(login.status, 200);
    assert.deepEqual(calls[0].body, { login: "test" });
    assert.equal((await login.json()).refresh_token, "");
    assert.equal(login.cookies.get("grocery_remember").value, remember ? "1" : "0");
    const headers = { cookie: login.cookies.getAll().map(c => c.name + "=" + c.value).join("; ") };
    const refresh = await post("refresh", "{}", headers);
    assert.equal(refresh.status, 200);
    for (const response of [login, refresh]) {
      const token = response.cookies.get("grocery_refresh_token");
      assert.equal(token.httpOnly, true);
      assert.equal(token.path, "/api/session");
      assert.equal(!!token.expires, remember);
      assert.equal(!!response.cookies.get("grocery_remember").expires, remember);
    }
    const logout = await post("logout", "{}", headers);
    for (const key of ["grocery_refresh_token", "grocery_session", "grocery_remember"]) {
      assert.equal(logout.cookies.get(key).value, "");
    }
  });
}

for (const status of [200, 400, 401, 403, 503]) {
  test("password change clears the HttpOnly cookie only on success, status=" + status, async () => {
    const { calls, post } = handler(status);
    const body = { current_password: "Test1234", new_password: "Test4567", new_password_confirm: "Test4567" };
    const response = await post("change-password", JSON.stringify(body), {
      authorization: "Bearer test-access",
      cookie: "grocery_refresh_token=test-refresh; grocery_session=1; grocery_remember=1",
    });
    assert.equal(response.status, status);
    assert.deepEqual(calls, [{ url: "http://localhost:8000/api/auth/change-password", body, authorization: "Bearer test-access" }]);
    assert.equal(response.headers.get("cache-control"), "no-store");
    if (status === 200) {
      const token = response.cookies.get("grocery_refresh_token");
      assert.equal(token.httpOnly, true);
      assert.equal(token.path, "/api/session");
      assert.equal(token.maxAge, 0);
      assert.equal(response.cookies.get("grocery_session").value, "");
      assert.equal(response.cookies.get("grocery_remember").value, "");
    } else {
      assert.equal(response.cookies.getAll().length, 0);
    }
  });
}
