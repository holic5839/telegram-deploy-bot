import crypto from "crypto";

// 길이가 달라도 예외 없이, 시간 차이 없이 비교해요.
export function safeEqual(a, b) {
  if (typeof a !== "string" || typeof b !== "string") return false;
  const ha = crypto.createHash("sha256").update(a).digest();
  const hb = crypto.createHash("sha256").update(b).digest();
  return crypto.timingSafeEqual(ha, hb) && a.length === b.length;
}

// GitHub Webhook 서명 검증. rawBody는 받은 그대로의 바이트(Buffer 또는 문자열)여야 해요.
export function verifyGithubSignature(rawBody, signature, secret) {
  if (!secret || typeof signature !== "string" || rawBody == null) {
    return false;
  }
  const digest =
    "sha256=" +
    crypto.createHmac("sha256", secret).update(rawBody).digest("hex");
  return safeEqual(signature, digest);
}

// Telegram Webhook secret_token.
// TELEGRAM_WEBHOOK_SECRET이 있으면 그 값을, 없으면 봇 토큰에서 만든 값을 써요.
// 텔레그램이 허용하는 글자(A-Z a-z 0-9 _ -)만 쓰도록 base64url로 만들어요.
export function getTelegramWebhookSecret({ telegramToken, telegramWebhookSecret }) {
  if (telegramWebhookSecret) return telegramWebhookSecret;
  if (!telegramToken) return null;
  return crypto
    .createHmac("sha256", telegramToken)
    .update("telegram-deploy-bot:webhook-secret")
    .digest("base64url");
}

export function isValidTelegramRequest(req, config) {
  const expected = getTelegramWebhookSecret(config);
  if (!expected) return false;
  return safeEqual(req.headers?.["x-telegram-bot-api-secret-token"], expected);
}

// 단축어 등에서 보내는 TRIGGER_SECRET 확인.
// allowQuery는 예전 단축어 호환용이에요. URL에 비밀값이 남으므로 헤더 사용을 권장해요.
export function checkTriggerSecret(req, triggerSecret, { allowQuery = false } = {}) {
  const fromHeader = req.headers?.["x-trigger-secret"];
  const fromBody =
    req.body && typeof req.body === "object" ? req.body.secret : undefined;
  const fromQuery = allowQuery ? req.query?.secret : undefined;

  const candidates = [
    ["header", fromHeader],
    ["body", fromBody],
    ["query", fromQuery],
  ];
  for (const [source, value] of candidates) {
    if (value !== undefined && value !== null && value !== "") {
      return { ok: Boolean(triggerSecret) && safeEqual(String(value), triggerSecret), source };
    }
  }
  return { ok: false, source: null };
}
