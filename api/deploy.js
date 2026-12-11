import { getConfig } from "../lib/config.js";
import { deployPullRequest } from "../lib/deploy-flow.js";
import { createGithub } from "../lib/github.js";
import { checkTriggerSecret } from "../lib/security.js";

// 애플워치 단축어용: 고른 PR을 머지하고 main → release까지 반영해요.
export default async function handler(req, res) {
  console.log(`[DEPLOY] ${new Date().toISOString()} - deploy.js 실행됨`);

  if (req.method !== "POST") {
    return res.status(405).json({ error: "Method not allowed" });
  }

  const config = getConfig();
  if (!checkTriggerSecret(req, config.triggerSecret).ok) {
    console.warn(`[DEPLOY] Unauthorized request - invalid secret`);
    return res.status(401).json({ error: "Unauthorized" });
  }

  const prNumber = parsePrNumber(req.body || {});
  if (!prNumber) {
    return res.status(400).json({ error: "pr_number or pr_label is required" });
  }

  console.log(`[DEPLOY] Starting deploy for PR #${prNumber}`);
  const github = createGithub(config.githubToken, config.repo);
  const result = await deployPullRequest(github, prNumber);

  if (!result.ok) {
    console.error(`[DEPLOY] Failed at ${result.stage}: ${result.message}`);
    const message =
      result.conflict
        ? `❌ 머지 충돌 발생 - 수동 해결 필요\n${result.message}`
        : `❌ 배포 실패: ${result.message}`;
    return res.status(500).json({ ok: false, message });
  }

  console.log(`[DEPLOY] Deploy complete for PR #${prNumber}`);
  let message = result.releaseMerged
    ? `✅ PR #${prNumber} 머지 완료\nmain → release 배포 시작됨`
    : `✅ PR #${prNumber} 머지 완료\n${result.releaseSkippedReason}`;
  if (result.ciWarning) message += `\n⚠️ ${result.ciWarning}`;
  return res.status(200).json({ ok: true, message });
}

// pr_number(숫자) 또는 pr_label("123 | #123 제목 ...")에서 PR 번호를 꺼내요.
export function parsePrNumber({ pr_number, pr_label }) {
  const raw = pr_number ?? (pr_label ? String(pr_label).split("|")[0].trim() : null);
  const number = Number(raw);
  return Number.isInteger(number) && number > 0 ? number : null;
}
