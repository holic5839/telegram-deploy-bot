import { test, before } from "node:test";
import assert from "node:assert/strict";
import { PassThrough } from "stream";

// 네트워크를 쓰지 않는 경로만 확인해요 (메서드, 인증, 입력 검증).
before(() => {
  process.env.TRIGGER_SECRET = "trigger-secret";
  process.env.WEBHOOK_SECRET = "webhook-secret";
  delete process.env.TELEGRAM_TOKEN;
});

function fakeRes() {
  return {
    statusCode: 200,
    body: undefined,
    status(code) {
      this.statusCode = code;
      return this;
    },
    json(body) {
      this.body = body;
      return this;
    },
  };
}

const quietConsole = () => {
  const saved = { log: console.log, warn: console.warn, error: console.error };
  console.log = console.warn = console.error = () => {};
  return () => Object.assign(console, saved);
};

async function call(path, req) {
  const restore = quietConsole();
  try {
    const { default: handler } = await import(`../api/${path}.js`);
    const res = fakeRes();
    await handler(req instanceof PassThrough ? req : { headers: {}, query: {}, ...req }, res);
    return res;
  } finally {
    restore();
  }
}

test("wrong methods get 405", async () => {
  assert.equal((await call("deploy", { method: "GET" })).statusCode, 405);
  assert.equal((await call("telegram", { method: "PUT" })).statusCode, 405);
  assert.equal((await call("notify", { method: "GET" })).statusCode, 405);
});

test("missing secrets get 401", async () => {
  assert.equal((await call("prs", { method: "GET" })).statusCode, 401);
  assert.equal((await call("trigger", { method: "POST", body: {} })).statusCode, 401);
  assert.equal((await call("deploy", { method: "POST", body: {} })).statusCode, 401);
  assert.equal(
    (await call("telegram", { method: "POST", body: { update_id: 1 } })).statusCode,
    401,
  );
});

test("deploy without a PR number gets 400", async () => {
  const res = await call("deploy", {
    method: "POST",
    headers: { "x-trigger-secret": "trigger-secret" },
    body: {},
  });
  assert.equal(res.statusCode, 400);
});

test("notify with a bad signature gets 401, not 500", async () => {
  const req = new PassThrough();
  req.method = "POST";
  req.headers = { "x-hub-signature-256": "sha256=short" };
  req.end('{"action":"completed"}');
  const res = await call("notify", req);
  assert.equal(res.statusCode, 401);
});

test("deploy and prs reject unknown target or mode with 400", async () => {
  process.env.GITHUB_REPO = "acme/web";
  const headers = { "x-trigger-secret": "trigger-secret" };
  assert.equal(
    (await call("deploy", { method: "POST", headers, body: { pr_number: 1, target: "db" } })).statusCode,
    400,
  );
  assert.equal(
    (await call("deploy", { method: "POST", headers, body: { pr_number: 1, mode: "staging" } })).statusCode,
    400,
  );
  assert.equal((await call("prs", { method: "GET", headers, query: { target: "x" } })).statusCode, 400);
});
