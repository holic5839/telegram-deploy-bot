// 환경 변수를 한곳에서 읽어요. 호출할 때마다 읽어서 테스트에서 바꾸기 쉽게 했어요.

export function parseAllowedUserIds(raw) {
  if (!raw) return [];
  return raw
    .split(",")
    .map((id) => Number(id.trim()))
    .filter((id) => Number.isFinite(id) && id !== 0);
}

export function getConfig(env = process.env) {
  return {
    telegramToken: env.TELEGRAM_TOKEN,
    // 없으면 TELEGRAM_TOKEN에서 만든 값을 씀 (lib/security.js 참고)
    telegramWebhookSecret: env.TELEGRAM_WEBHOOK_SECRET,
    githubToken: env.GITHUB_TOKEN,
    repo: env.GITHUB_REPO,
    allowedUserIds: parseAllowedUserIds(env.ALLOWED_USER_ID),
    ciLogUrl: env.CI_LOG_URL || "",
    triggerSecret: env.TRIGGER_SECRET,
    githubWebhookSecret: env.WEBHOOK_SECRET,
  };
}
