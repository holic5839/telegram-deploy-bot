import { getContext } from "../lib/clients.js";
import { createHandler } from "../lib/handler.js";
import { MESSAGES, formatPrListItem } from "../lib/messages.js";
import { checkTriggerSecret } from "../lib/security.js";

// 애플워치 단축어용: 열린 PR 목록을 "번호 | 라벨" 문자열 배열로 돌려줘요.
export default createHandler("prs", {
  methods: ["GET", "POST"],
  async handle(req, res, { tag }) {
    const { config, github } = getContext();

    // ?secret= 은 예전 단축어 호환을 위해 남겨 두었어요. URL은 로그에 남을 수 있어 헤더를 권장해요.
    const auth = checkTriggerSecret(req, config.triggerSecret, { allowQuery: true });
    if (!auth.ok) {
      console.warn(`${tag} Unauthorized request - invalid secret`);
      return res.status(401).json({ error: "Unauthorized" });
    }
    if (auth.source === "query") {
      console.warn(
        `${tag} Deprecated: secret sent in URL query. Use the X-Trigger-Secret header instead.`,
      );
    }

    try {
      const prs = await github.listOpenPullRequests();
      if (prs.length === 0) {
        return res.status(200).json({ prs: [], message: MESSAGES.noOpenPrsShort });
      }
      const items = prs.map(formatPrListItem);
      console.log(`${tag} Returning ${items.length} PRs`);
      return res.status(200).json(items);
    } catch (error) {
      console.error(`${tag} Error:`, error.message);
      return res.status(500).json({ error: error.message });
    }
  },
});
