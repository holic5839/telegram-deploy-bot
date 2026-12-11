import { getContext } from "../lib/clients.js";
import { createHandler } from "../lib/handler.js";
import { MESSAGES, buildPrKeyboard } from "../lib/messages.js";
import { checkTriggerSecret } from "../lib/security.js";

// 애플워치 단축어용: 텔레그램으로 PR 선택 버튼을 보내요 (/deploy와 같은 메뉴).
export default createHandler("trigger", {
  methods: ["POST"],
  async handle(req, res, { tag }) {
    const { config, github, telegram } = getContext();

    if (!checkTriggerSecret(req, config.triggerSecret).ok) {
      console.warn(`${tag} Unauthorized request - invalid secret`);
      return res.status(401).json({ error: "Unauthorized" });
    }

    const chatIds = req.body?.chat_id ? [Number(req.body.chat_id)] : config.allowedUserIds;
    if (chatIds.length === 0) {
      return res.status(400).json({ error: "No target chat IDs" });
    }

    const broadcast = (text, extra) =>
      Promise.all(chatIds.map((chatId) => telegram.sendMessage(chatId, text, extra)));

    try {
      const prs = await github.listOpenPullRequests();
      if (prs.length === 0) {
        await broadcast(MESSAGES.noOpenPrs);
        return res.status(200).json({ ok: true, message: "No open PRs" });
      }

      await broadcast(MESSAGES.choosePr, { reply_markup: buildPrKeyboard(prs) });
      console.log(`${tag} PR selection menu sent to ${chatIds.length} chat(s)`);
      return res.status(200).json({ ok: true, pr_count: prs.length });
    } catch (error) {
      console.error(`${tag} Error:`, error.message);
      await broadcast(MESSAGES.prListFailed);
      return res.status(500).json({ error: error.message });
    }
  },
});
