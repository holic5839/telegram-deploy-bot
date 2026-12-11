// 단축어와 텔레그램 버튼에서 고르는 값: 어느 저장소(target)에, 어디로(mode) 배포할지.

export const SOURCE_BRANCH = "main";
export const DEV_BRANCH = "dev";
export const RELEASE_BRANCH = "release";

export const TARGET_KEYS = ["frontend", "server"];

export const MODES = {
  // PR은 열어 둔 채 PR 브랜치 코드를 dev에 합쳐요.
  dev: { key: "dev", label: "dev", mergesPr: false, branches: [DEV_BRANCH] },
  // PR을 머지하고 main을 release에 합쳐요 (예전 동작).
  release: { key: "release", label: "release", mergesPr: true, branches: [RELEASE_BRANCH] },
  // PR을 머지하고 main을 dev와 release 둘 다에 합쳐요.
  both: { key: "both", label: "둘 다", mergesPr: true, branches: [DEV_BRANCH, RELEASE_BRANCH] },
};

export const MODE_KEYS = Object.keys(MODES);

const TARGET_ALIASES = {
  frontend: "frontend",
  front: "frontend",
  fe: "frontend",
  web: "frontend",
  프론트: "frontend",
  프론트엔드: "frontend",
  server: "server",
  backend: "server",
  be: "server",
  서버: "server",
  백엔드: "server",
};

const MODE_ALIASES = {
  dev: "dev",
  develop: "dev",
  데브: "dev",
  release: "release",
  main: "release",
  릴리즈: "release",
  both: "both",
  all: "both",
  "둘 다": "both",
  둘다: "both",
  전체: "both",
};

function normalize(value) {
  return String(value ?? "")
    .trim()
    .toLowerCase();
}

// 값이 없으면 기본값, 알 수 없는 값이면 null.
export function parseTarget(value, fallback = "frontend") {
  const v = normalize(value);
  if (!v) return fallback;
  return TARGET_ALIASES[v] ?? null;
}

export function parseMode(value, fallback = "release") {
  const v = normalize(value);
  if (!v) return fallback;
  return MODE_ALIASES[v] ?? MODE_ALIASES[v.replace(/\s+/g, "")] ?? null;
}

// 요청 body나 query에서 값을 꺼내요 (단축어는 둘 중 아무거나 보낼 수 있어요).
function pick(req, name) {
  const fromBody = req?.body && typeof req.body === "object" ? req.body[name] : undefined;
  return fromBody ?? req?.query?.[name];
}

// { target, error } — 저장소가 설정되지 않았거나 모르는 값이면 error.
export function targetFromRequest(req, targets) {
  const raw = pick(req, "target");
  const target = parseTarget(raw);
  if (!target) return { error: `unknown target: ${raw}` };
  if (!targets?.[target]?.repo) return { error: `target not configured: ${target}` };
  return { target };
}

export function modeFromRequest(req) {
  const raw = pick(req, "mode");
  const mode = parseMode(raw);
  return mode ? { mode } : { error: `unknown mode: ${raw}` };
}
