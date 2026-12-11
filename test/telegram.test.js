import { test, beforeEach } from "node:test";
import assert from "node:assert/strict";
import { ensureWebhookSecret, resetWebhookSecretCache } from "../lib/telegram.js";
import { getTelegramWebhookSecret } from "../lib/security.js";
import { getTelegramWebhookUrl } from "../lib/config.js";

const quiet = { log() {}, warn() {}, error() {} };
const config = { telegramToken: "123:ABC" };

function fakeTelegram(info) {
  const calls = [];
  return {
    calls,
    async call(method, payload) {
      calls.push([method, payload]);
      return method === "getWebhookInfo" ? info : true;
    },
  };
}

beforeEach(() => resetWebhookSecretCache());

test("registers secret_token on the existing webhook URL, once per instance", async () => {
  const tg = fakeTelegram({
    url: "https://bot.example.com/api/telegram",
    allowed_updates: ["message", "callback_query"],
    max_connections: 40,
  });
  const r = await ensureWebhookSecret(config, { telegram: tg, log: quiet });
  assert.equal(r.ok, true);
  const [, payload] = tg.calls.find((c) => c[0] === "setWebhook");
  assert.equal(payload.url, "https://bot.example.com/api/telegram");
  assert.equal(payload.secret_token, getTelegramWebhookSecret(config));
  assert.deepEqual(payload.allowed_updates, ["message", "callback_query"]);

  await ensureWebhookSecret(config, { telegram: tg, log: quiet });
  assert.equal(tg.calls.filter((c) => c[0] === "setWebhook").length, 1);
});

test("does not touch a webhook that points elsewhere", async () => {
  const tg = fakeTelegram({ url: "https://other.example.com/hook" });
  const r = await ensureWebhookSecret(config, { telegram: tg, log: quiet });
  assert.equal(r.ok, false);
  assert.ok(!tg.calls.some((c) => c[0] === "setWebhook"));
});

test("skips when no webhook is set and no production URL is known", async () => {
  const tg = fakeTelegram({ url: "" });
  assert.equal((await ensureWebhookSecret(config, { telegram: tg, log: quiet })).reason, "no-webhook");
  assert.ok(!tg.calls.some((c) => c[0] === "setWebhook"));
});

test("registers the production webhook with secret_token when none is set", async () => {
  const tg = fakeTelegram({ url: "" });
  const cfg = { ...config, telegramWebhookUrl: "https://bot.example.com/api/telegram" };
  const r = await ensureWebhookSecret(cfg, { telegram: tg, log: quiet });
  assert.equal(r.ok, true);
  assert.equal(r.registered, true);
  const [, payload] = tg.calls.find((c) => c[0] === "setWebhook");
  assert.equal(payload.url, "https://bot.example.com/api/telegram");
  assert.equal(payload.secret_token, getTelegramWebhookSecret(cfg));
  assert.deepEqual(payload.allowed_updates, ["message", "callback_query"]);
});

test("refuses to register a non-https or wrong-path webhook URL", async () => {
  for (const telegramWebhookUrl of ["http://bot.example.com/api/telegram", "https://bot.example.com/hook"]) {
    resetWebhookSecretCache();
    const tg = fakeTelegram({ url: "" });
    const r = await ensureWebhookSecret({ ...config, telegramWebhookUrl }, { telegram: tg, log: quiet });
    assert.equal(r.ok, false);
    assert.ok(!tg.calls.some((c) => c[0] === "setWebhook"));
  }
});

test("webhook URL comes from production env only", () => {
  assert.equal(getTelegramWebhookUrl({ VERCEL_ENV: "preview", VERCEL_PROJECT_PRODUCTION_URL: "bot.vercel.app" }), null);
  assert.equal(getTelegramWebhookUrl({ VERCEL_ENV: "production" }), null);
  assert.equal(
    getTelegramWebhookUrl({ VERCEL_ENV: "production", VERCEL_PROJECT_PRODUCTION_URL: "bot.vercel.app" }),
    "https://bot.vercel.app/api/telegram",
  );
  assert.equal(
    getTelegramWebhookUrl({ TELEGRAM_WEBHOOK_URL: "https://x.example.com/api/telegram" }),
    "https://x.example.com/api/telegram",
  );
});
