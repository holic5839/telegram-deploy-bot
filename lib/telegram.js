import axios from "axios";
import { getTelegramWebhookSecret } from "./security.js";

const WEBHOOK_PATH = "/api/telegram";

export function createTelegram(token, { http = axios, log = console } = {}) {
  async function call(method, payload) {
    const res = await http.post(
      `https://api.telegram.org/bot${token}/${method}`,
      payload,
    );
    return res.data?.result;
  }

  async function sendMessage(chatId, text, extra = {}) {
    try {
      await call("sendMessage", { chat_id: chatId, text, ...extra });
      log.log(`[TELEGRAM] Message sent to chat ${chatId}`);
      return { success: true };
    } catch (error) {
      log.error(
        `[TELEGRAM] sendMessage failed for chat ${chatId}:`,
        error.response?.data?.description || error.message,
      );
      return { success: false, error: error.message };
    }
  }

  // 버튼을 누른 뒤 로딩 표시가 계속 도는 것을 멈춰요.
  async function answerCallbackQuery(callbackQueryId, text) {
    if (!callbackQueryId) return;
    try {
      await call("answerCallbackQuery", {
        callback_query_id: callbackQueryId,
        ...(text ? { text } : {}),
      });
    } catch (error) {
      log.error(
        `[TELEGRAM] answerCallbackQuery failed:`,
        error.response?.data?.description || error.message,
      );
    }
  }

  return { call, sendMessage, answerCallbackQuery };
}

// 텔레그램에 등록된 웹훅 주소는 그대로 두고 secret_token만 붙여요.
// 같은 값으로 여러 번 불러도 결과가 같아요. 인스턴스마다 한 번만 실행돼요.
let ensurePromise = null;

export function ensureWebhookSecret(config, { telegram, log = console } = {}) {
  if (ensurePromise) return ensurePromise;
  ensurePromise = registerWebhookSecret(config, { telegram, log }).catch(
    (error) => {
      ensurePromise = null;
      log.error(
        `[WEBHOOK] secret registration failed:`,
        error.response?.data?.description || error.message,
      );
      return { ok: false, reason: "error" };
    },
  );
  return ensurePromise;
}

export function resetWebhookSecretCache() {
  ensurePromise = null;
}

async function registerWebhookSecret(config, { telegram, log }) {
  const secret = getTelegramWebhookSecret(config);
  if (!config.telegramToken || !secret) {
    return { ok: false, reason: "no-token" };
  }
  const tg = telegram || createTelegram(config.telegramToken, { log });

  const info = await tg.call("getWebhookInfo", {});
  if (!info?.url) {
    log.warn(`[WEBHOOK] No webhook URL registered; skipping`);
    return { ok: false, reason: "no-webhook" };
  }

  let pathname;
  try {
    pathname = new URL(info.url).pathname.replace(/\/+$/, "");
  } catch {
    return { ok: false, reason: "bad-url" };
  }
  if (pathname !== WEBHOOK_PATH) {
    log.warn(`[WEBHOOK] Webhook points to another path; skipping`);
    return { ok: false, reason: "other-path" };
  }

  const payload = { url: info.url, secret_token: secret };
  if (Array.isArray(info.allowed_updates)) {
    payload.allowed_updates = info.allowed_updates;
  }
  if (info.max_connections) payload.max_connections = info.max_connections;

  await tg.call("setWebhook", payload);
  log.log(
    `[WEBHOOK] secret_token registered (pending=${info.pending_update_count ?? 0})`,
  );
  return { ok: true };
}
