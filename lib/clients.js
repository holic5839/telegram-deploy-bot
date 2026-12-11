import { getConfig } from "./config.js";
import { createGithub } from "./github.js";
import { createTelegram } from "./telegram.js";

// 요청마다 설정과 API 클라이언트를 만들어요.
export function getContext(env = process.env) {
  const config = getConfig(env);
  const cache = {};
  // target(frontend/server)마다 저장소와 토큰이 달라요.
  function githubFor(targetKey = "frontend") {
    const target = config.targets[targetKey];
    if (!target?.repo) return null;
    cache[targetKey] ??= createGithub(target.token, target.repo);
    return cache[targetKey];
  }
  return {
    config,
    githubFor,
    github: githubFor("frontend"),
    telegram: createTelegram(config.telegramToken),
  };
}
