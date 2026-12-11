import { getConfig } from "./config.js";
import { createGithub } from "./github.js";
import { createTelegram } from "./telegram.js";

// 요청마다 설정과 API 클라이언트를 만들어요.
export function getContext(env = process.env) {
  const config = getConfig(env);
  return {
    config,
    github: createGithub(config.githubToken, config.repo),
    telegram: createTelegram(config.telegramToken),
  };
}
