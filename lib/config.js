// 환경 변수를 한곳에서 읽어요. 호출할 때마다 읽어서 테스트에서 바꾸기 쉽게 했어요.

export function parseAllowedUserIds(raw) {
  if (!raw) return [];
  return raw
    .split(",")
    .map((id) => Number(id.trim()))
    .filter((id) => Number.isFinite(id) && id !== 0);
}

// "owner/name"이 아니라 이름만 있으면 기준 저장소의 owner를 붙여요.
export function resolveRepo(raw, fallbackRepo) {
  const value = (raw || "").trim();
  if (!value) return null;
  if (value.includes("/")) return value;
  const owner = (fallbackRepo || "").split("/")[0];
  return owner ? `${owner}/${value}` : null;
}

export const DEFAULT_SERVER_REPO_NAME = "emr-server-main";

// 배포할 수 있는 저장소. key는 단축어·버튼에서 주고받는 값이에요.
export function getTargets(env = process.env) {
  const frontendRepo = (env.FRONTEND_REPO || env.GITHUB_REPO || "").trim() || null;
  const serverRepo = resolveRepo(env.SERVER_REPO || DEFAULT_SERVER_REPO_NAME, frontendRepo);
  return {
    frontend: {
      key: "frontend",
      label: "프론트",
      repo: frontendRepo,
      token: env.FRONTEND_GITHUB_TOKEN || env.GITHUB_TOKEN,
    },
    server: {
      key: "server",
      label: "서버",
      repo: serverRepo,
      token: env.SERVER_GITHUB_TOKEN || env.GITHUB_TOKEN,
    },
  };
}

export function getConfig(env = process.env) {
  const targets = getTargets(env);
  return {
    telegramToken: env.TELEGRAM_TOKEN,
    // 없으면 TELEGRAM_TOKEN에서 만든 값을 씀 (lib/security.js 참고)
    telegramWebhookSecret: env.TELEGRAM_WEBHOOK_SECRET,
    githubToken: env.GITHUB_TOKEN,
    repo: targets.frontend.repo,
    targets,
    allowedUserIds: parseAllowedUserIds(env.ALLOWED_USER_ID),
    ciLogUrl: env.CI_LOG_URL || "",
    triggerSecret: env.TRIGGER_SECRET,
    githubWebhookSecret: env.WEBHOOK_SECRET,
    telegramWebhookUrl: getTelegramWebhookUrl(env),
  };
}

// 웹훅이 비어 있을 때 등록할 주소.
// TELEGRAM_WEBHOOK_URL이 있으면 그 값을, 없으면 Vercel 프로덕션 도메인을 써요.
// 프리뷰 배포에서는 등록하지 않아요. 프리뷰 주소로 웹훅을 옮기면 안 되니까요.
export function getTelegramWebhookUrl(env = process.env) {
  if (env.TELEGRAM_WEBHOOK_URL) return env.TELEGRAM_WEBHOOK_URL;
  if (env.VERCEL_ENV !== "production") return null;
  const host = env.VERCEL_PROJECT_PRODUCTION_URL;
  if (!host) return null;
  return `https://${host.replace(/^https?:\/\//, "").replace(/\/+$/, "")}/api/telegram`;
}
