import { getConfig } from "../lib/config.js";
import { createGithub, formatPrLabel } from "../lib/github.js";
import { checkTriggerSecret } from "../lib/security.js";
import { createTelegram } from "../lib/telegram.js";

// 애플워치 단축어용: 텔레그램으로 PR 선택 버튼을 보내요 (/deploy와 같은 메뉴).
export default async function handler(req, res) {
  console.log(`[TRIGGER] ${new Date().toISOString()} - trigger.js 실행됨`);

  if (req.method !== "POST") {
    return res.status(405).json({ error: "Method not allowed" });
  }

  const config = getConfig();
  if (!checkTriggerSecret(req, config.triggerSecret).ok) {
    console.warn(`[TRIGGER] Unauthorized request - invalid secret`);
    return res.status(401).json({ error: "Unauthorized" });
  }

  const targetChatIds = req.body?.chat_id
    ? [Number(req.body.chat_id)]
    : config.allowedUserIds;

  if (targetChatIds.length === 0) {
    return res.status(400).json({ error: "No target chat IDs" });
  }

  const telegram = createTelegram(config.telegramToken);
  const broadcast = (text, extra) =>
    Promise.all(targetChatIds.map((chatId) => telegram.sendMessage(chatId, text, extra)));

  try {
    const github = createGithub(config.githubToken, config.repo);
    const prs = await github.listOpenPullRequests();

    if (prs.length === 0) {
      await broadcast("ℹ️ 현재 열려있는 Pull Request가 없습니다.");
      return res.status(200).json({ ok: true, message: "No open PRs" });
    }

    const buttons = prs.map((pr) => [
      { text: formatPrLabel(pr), callback_data: `pr_${pr.number}` },
    ]);
    await broadcast("🔽 머지할 Pull Request를 선택하세요:", {
      reply_markup: { inline_keyboard: buttons },
    });

    console.log(`[TRIGGER] PR selection menu sent to ${targetChatIds.length} chat(s)`);
    return res.status(200).json({ ok: true, pr_count: prs.length });
  } catch (error) {
    console.error(`[TRIGGER] Error:`, error.message);
    await broadcast("❌ PR 목록을 가져오는데 실패했습니다.");
    return res.status(500).json({ error: error.message });
  }
}
