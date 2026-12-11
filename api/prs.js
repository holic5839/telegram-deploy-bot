import { getConfig } from "../lib/config.js";
import { createGithub, formatPrLabel } from "../lib/github.js";
import { checkTriggerSecret } from "../lib/security.js";

// 애플워치 단축어용: 열린 PR 목록을 "번호 | 라벨" 문자열 배열로 돌려줘요.
export default async function handler(req, res) {
  console.log(`[PRS] ${new Date().toISOString()} - prs.js 실행됨`);

  if (req.method !== "GET" && req.method !== "POST") {
    return res.status(405).json({ error: "Method not allowed" });
  }

  const config = getConfig();
  // ?secret= 은 예전 단축어 호환을 위해 남겨 두었어요. URL은 로그에 남을 수 있어 헤더를 권장해요.
  const auth = checkTriggerSecret(req, config.triggerSecret, { allowQuery: true });
  if (!auth.ok) {
    console.warn(`[PRS] Unauthorized request - invalid secret`);
    return res.status(401).json({ error: "Unauthorized" });
  }
  if (auth.source === "query") {
    console.warn(
      `[PRS] Deprecated: secret sent in URL query. Use the X-Trigger-Secret header instead.`,
    );
  }

  try {
    const github = createGithub(config.githubToken, config.repo);
    const prs = await github.listOpenPullRequests();

    if (prs.length === 0) {
      return res.status(200).json({ prs: [], message: "열려있는 PR이 없습니다." });
    }

    // 형식: "123 | #123 PR제목 (head → base)" — deploy.js가 | 앞 숫자로 PR 번호를 읽어요.
    const items = prs.map((pr) => `${pr.number} | ${formatPrLabel(pr)}`);
    console.log(`[PRS] Returning ${items.length} PRs`);
    return res.status(200).json(items);
  } catch (error) {
    console.error(`[PRS] Error:`, error.message);
    return res.status(500).json({ error: error.message });
  }
}
