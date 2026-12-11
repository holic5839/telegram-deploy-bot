import { test } from "node:test";
import assert from "node:assert/strict";
import { modeFromRequest, parseMode, parseTarget, targetFromRequest } from "../lib/choices.js";
import { getConfig, resolveRepo } from "../lib/config.js";

test("targets accept Korean and English, default to frontend", () => {
  assert.equal(parseTarget("프론트"), "frontend");
  assert.equal(parseTarget(" Server "), "server");
  assert.equal(parseTarget("서버"), "server");
  assert.equal(parseTarget(undefined), "frontend");
  assert.equal(parseTarget("db"), null);
});

test("modes accept Korean and English, default to release", () => {
  assert.equal(parseMode("dev"), "dev");
  assert.equal(parseMode("데브"), "dev");
  assert.equal(parseMode("RELEASE"), "release");
  assert.equal(parseMode("둘 다"), "both");
  assert.equal(parseMode("둘다"), "both");
  assert.equal(parseMode(""), "release");
  assert.equal(parseMode("staging"), null);
});

test("server repo defaults to emr-server-main under the frontend owner", () => {
  const c = getConfig({ GITHUB_REPO: "acme/web", GITHUB_TOKEN: "t" });
  assert.equal(c.targets.frontend.repo, "acme/web");
  assert.equal(c.targets.server.repo, "acme/emr-server-main");
  assert.equal(c.targets.server.token, "t");
  const c2 = getConfig({ GITHUB_REPO: "acme/web", SERVER_REPO: "other/api", SERVER_GITHUB_TOKEN: "s" });
  assert.equal(c2.targets.server.repo, "other/api");
  assert.equal(c2.targets.server.token, "s");
  assert.equal(resolveRepo("api", ""), null);
});

test("request helpers read body or query and check configuration", () => {
  const targets = getConfig({ GITHUB_REPO: "acme/web" }).targets;
  assert.deepEqual(targetFromRequest({ body: { target: "서버" } }, targets), { target: "server" });
  assert.deepEqual(targetFromRequest({ query: { target: "frontend" } }, targets), { target: "frontend" });
  assert.ok(targetFromRequest({ body: { target: "x" } }, targets).error);
  assert.ok(targetFromRequest({ body: {} }, getConfig({}).targets).error);
  assert.deepEqual(modeFromRequest({ body: { mode: "both" } }), { mode: "both" });
  assert.ok(modeFromRequest({ body: { mode: "x" } }).error);
});
