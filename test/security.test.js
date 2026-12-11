import { test } from "node:test";
import assert from "node:assert/strict";
import crypto from "crypto";
import {
  safeEqual,
  verifyGithubSignature,
  getTelegramWebhookSecret,
  isValidTelegramRequest,
  checkTriggerSecret,
} from "../lib/security.js";
import { parseAllowedUserIds } from "../lib/config.js";

test("safeEqual handles different lengths without throwing", () => {
  assert.equal(safeEqual("abc", "abc"), true);
  assert.equal(safeEqual("abc", "abcd"), false);
  assert.equal(safeEqual(undefined, "abc"), false);
});

test("verifyGithubSignature checks the raw body", () => {
  const raw = Buffer.from('{"action": "completed",\n "x": 1}');
  const sig = "sha256=" + crypto.createHmac("sha256", "s3cret").update(raw).digest("hex");
  assert.equal(verifyGithubSignature(raw, sig, "s3cret"), true);
  // 다시 직렬화한 JSON은 원문과 달라 통과하지 못해요.
  const reserialized = JSON.stringify(JSON.parse(raw.toString()));
  assert.equal(verifyGithubSignature(reserialized, sig, "s3cret"), false);
  assert.equal(verifyGithubSignature(raw, "sha256=short", "s3cret"), false);
  assert.equal(verifyGithubSignature(raw, sig, undefined), false);
});

test("telegram webhook secret is stable and uses allowed characters", () => {
  const a = getTelegramWebhookSecret({ telegramToken: "123:ABC" });
  const b = getTelegramWebhookSecret({ telegramToken: "123:ABC" });
  assert.equal(a, b);
  assert.match(a, /^[A-Za-z0-9_-]{1,256}$/);
  assert.equal(
    getTelegramWebhookSecret({ telegramToken: "123:ABC", telegramWebhookSecret: "override" }),
    "override",
  );
  assert.equal(getTelegramWebhookSecret({}), null);
});

test("isValidTelegramRequest requires the secret header", () => {
  const config = { telegramToken: "123:ABC" };
  const secret = getTelegramWebhookSecret(config);
  assert.equal(isValidTelegramRequest({ headers: {} }, config), false);
  assert.equal(
    isValidTelegramRequest({ headers: { "x-telegram-bot-api-secret-token": "nope" } }, config),
    false,
  );
  assert.equal(
    isValidTelegramRequest({ headers: { "x-telegram-bot-api-secret-token": secret } }, config),
    true,
  );
});

test("checkTriggerSecret accepts header/body and query only when allowed", () => {
  assert.deepEqual(checkTriggerSecret({ headers: { "x-trigger-secret": "t" } }, "t"), {
    ok: true,
    source: "header",
  });
  assert.equal(checkTriggerSecret({ headers: {}, body: { secret: "t" } }, "t").ok, true);
  assert.equal(checkTriggerSecret({ headers: {}, query: { secret: "t" } }, "t").ok, false);
  assert.deepEqual(
    checkTriggerSecret({ headers: {}, query: { secret: "t" } }, "t", { allowQuery: true }),
    { ok: true, source: "query" },
  );
  assert.equal(checkTriggerSecret({ headers: { "x-trigger-secret": "t" } }, undefined).ok, false);
});

test("parseAllowedUserIds", () => {
  assert.deepEqual(parseAllowedUserIds("1, 2,abc,"), [1, 2]);
  assert.deepEqual(parseAllowedUserIds(undefined), []);
});
