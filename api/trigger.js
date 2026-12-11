import { getContext } from "../lib/clients.js";
import { targetFromRequest } from "../lib/choices.js";
import { createHandler } from "../lib/handler.js";
import { MESSAGES, buildPrKeyboard, buildTargetKeyboard } from "../lib/messages.js";
import { checkTriggerSecret } from "../lib/security.js";

// 단축어용: 텔레그램으로 배포 메뉴를 보내요 (/deploy와 같은 메뉴).
// target을 보내면 그 저장소의 PR 목록부터, 없으면 프론트/서버 선택부터 보내요.
export default createHandler("trigger", {
  methods: ["POST"],
  async handle(req, res, { tag }) {
    const { config, githubFor, telegram } = getContext();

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

    const hasTarget = req.body?.target ?? req.query?.target;
    if (!hasTarget) {
      await broadcast(MESSAGES.chooseTarget, { reply_markup: buildTargetKeyboard(config.targets) });
      console.log(`${tag} Target menu sent to ${chatIds.length} chat(s)`);
      return res.status(200).json({ ok: true });
    }

    const { target, error } = targetFromRequest(req, config.targets);
    if (error) return res.status(400).json({ error });

    try {
      const prs = await githubFor(target).listOpenPullRequests();
      if (prs.length === 0) {
        await broadcast(MESSAGES.noOpenPrs);
        return res.status(200).json({ ok: true, message: "No open PRs" });
      }

      await broadcast(`[${config.targets[target].label}] ${MESSAGES.choosePr}`, {
        reply_markup: buildPrKeyboard(prs, target),
      });
      console.log(`${tag} PR selection menu (${target}) sent to ${chatIds.length} chat(s)`);
      return res.status(200).json({ ok: true, pr_count: prs.length });
    } catch (error) {
      console.error(`${tag} Error:`, error.message);
      await broadcast(MESSAGES.prListFailed);
      return res.status(500).json({ error: error.message });
    }
  },
});
