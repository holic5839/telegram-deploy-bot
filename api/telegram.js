import { getConfig } from "../lib/config.js";
import { deployPullRequest } from "../lib/deploy-flow.js";
import { createGithub, formatPrLabel } from "../lib/github.js";
import { isValidTelegramRequest } from "../lib/security.js";
import { createTelegram, ensureWebhookSecret } from "../lib/telegram.js";

// 텔레그램 봇 Webhook. /deploy 명령과 PR 선택 버튼을 처리해요.
export default async function handler(req, res) {
  console.log(`[HANDLER] ${new Date().toISOString()} - ${req.method} /api/telegram`);

  const config = getConfig();
  const telegram = createTelegram(config.telegramToken);

  try {
    // 상태 확인용. 텔레그램에 secret_token이 등록돼 있도록 함께 맞춰요.
    if (req.method === "GET") {
      await ensureWebhookSecret(config, { telegram });
      return res.status(200).json({
        status: "OK",
        message: "Telegram Deploy Bot is running",
        timestamp: new Date().toISOString(),
      });
    }

    if (req.method !== "POST") {
      return res.status(405).json({ error: "Method not allowed" });
    }

    // 텔레그램이 보낸 요청인지 확인 (X-Telegram-Bot-Api-Secret-Token)
    if (!isValidTelegramRequest(req, config)) {
      console.warn(`[AUTH] Rejected request without valid Telegram secret token`);
      await ensureWebhookSecret(config, { telegram });
      return res.status(401).json({ error: "Unauthorized" });
    }

    const update = req.body || {};
    console.log(
      `[HANDLER] update_id=${update.update_id} type=${
        update.callback_query ? "callback_query" : update.message ? "message" : "other"
      }`,
    );

    if (update.message?.text === "/deploy") {
      await handleDeployCommand(update.message, { config, telegram });
    } else if (update.callback_query) {
      await handleCallback(update.callback_query, { config, telegram });
    }

    return res.status(200).json({ ok: true });
  } catch (error) {
    console.error(`[HANDLER] Handler error:`, error.message);
    return res.status(500).json({ error: "Internal server error" });
  }
}

async function handleDeployCommand(message, { config, telegram }) {
  const chatId = message.chat.id;

  if (!config.allowedUserIds.includes(chatId)) {
    console.log(`[AUTH] Unauthorized /deploy from chat ${chatId}`);
    await telegram.sendMessage(chatId, "⚠️ 권한이 없습니다.");
    return;
  }

  try {
    const github = createGithub(config.githubToken, config.repo);
    const prs = await github.listOpenPullRequests();

    if (prs.length === 0) {
      await telegram.sendMessage(chatId, "ℹ️ 현재 열려있는 Pull Request가 없습니다.");
      return;
    }

    const buttons = prs.map((pr) => [
      { text: formatPrLabel(pr), callback_data: `pr_${pr.number}` },
    ]);
    await telegram.sendMessage(chatId, "🔽 머지할 Pull Request를 선택하세요:", {
      reply_markup: { inline_keyboard: buttons },
    });
  } catch (error) {
    console.error(`[WORKFLOW] Error fetching PRs:`, error.message);
    await telegram.sendMessage(chatId, "❌ PR 목록을 가져오는데 실패했습니다.");
  }
}

async function handleCallback(callback, { config, telegram }) {
  const chatId = callback.message?.chat?.id ?? callback.from?.id;
  const data = callback.data || "";

  if (!config.allowedUserIds.includes(chatId)) {
    console.log(`[AUTH] Unauthorized callback from chat ${chatId}`);
    await telegram.answerCallbackQuery(callback.id, "⚠️ 권한이 없습니다.");
    return;
  }

  if (!data.startsWith("pr_")) {
    console.log(`[WORKFLOW] Unknown callback data`);
    await telegram.answerCallbackQuery(callback.id);
    return;
  }

  const prNumber = data.slice("pr_".length);
  // 버튼 로딩 표시를 바로 멈춰요.
  await telegram.answerCallbackQuery(callback.id, `PR #${prNumber} 처리를 시작합니다`);

  const github = createGithub(config.githubToken, config.repo);
  const result = await deployPullRequest(github, prNumber, {
    onProgress: async (stage) => {
      if (stage === "merging") {
        await telegram.sendMessage(chatId, `⏳ PR #${prNumber} 머지 중입니다...`);
      } else if (stage === "releasing") {
        await telegram.sendMessage(
          chatId,
          `✅ PR #${prNumber} 머지 완료!\n⏳ main → release 브랜치 머지 중입니다...`,
        );
      }
    },
  });

  await telegram.sendMessage(chatId, formatTelegramResult(prNumber, result, config));
}

export function formatTelegramResult(prNumber, result, config) {
  if (!result.ok) {
    if (result.stage === "release") {
      return result.conflict
        ? `❌ main → release 머지 충돌 발생!\n수동 해결이 필요합니다.\n오류: ${result.message}`
        : `❌ main → release 머지 실패\n오류: ${result.message}`;
    }
    if (result.stage === "merge" && result.conflict) {
      return `❌ PR #${prNumber} 머지 충돌 발생!\n수동 해결이 필요합니다.\n오류: ${result.message}`;
    }
    return `❌ PR #${prNumber} 머지 실패\n오류: ${result.message}`;
  }

  const lines = [`🚀 PUSH 완료!`, ``, `• PR #${prNumber} (${result.title}) 머지됨`];
  if (!result.releaseMerged) {
    lines.push(`• ℹ️ ${result.releaseSkippedReason}`);
  } else if (result.upToDate) {
    lines.push(`• ℹ️ release 브랜치가 이미 최신 상태입니다.`);
  } else {
    lines.push(`• ✅ main → release 머지 및 푸시 완료!`);
  }
  if (result.ciWarning) lines.push(`• ⚠️ ${result.ciWarning}`);
  if (config.ciLogUrl && result.releaseMerged) lines.push(`🔗 CI 로그: ${config.ciLogUrl}`);
  return lines.join("\n");
}
