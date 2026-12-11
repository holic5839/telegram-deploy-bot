import { getContext } from "../lib/clients.js";
import { deployPullRequest } from "../lib/deploy-flow.js";
import { createHandler } from "../lib/handler.js";
import {
  MESSAGES,
  buildPrKeyboard,
  formatTelegramResult,
  parsePrCallback,
  progressMessage,
} from "../lib/messages.js";
import { isValidTelegramRequest } from "../lib/security.js";
import { ensureWebhookSecret } from "../lib/telegram.js";

// 텔레그램 봇 Webhook. /deploy 명령과 PR 선택 버튼을 처리해요.
export default createHandler("telegram", {
  methods: ["GET", "POST"],
  async handle(req, res) {
    const ctx = getContext();

    // 상태 확인용. 텔레그램에 secret_token이 등록돼 있도록 함께 맞춰요.
    if (req.method === "GET") {
      await ensureWebhookSecret(ctx.config, { telegram: ctx.telegram });
      return res.status(200).json({
        status: "OK",
        message: "Telegram Deploy Bot is running",
        timestamp: new Date().toISOString(),
      });
    }

    // 텔레그램이 보낸 요청인지 확인 (X-Telegram-Bot-Api-Secret-Token)
    if (!isValidTelegramRequest(req, ctx.config)) {
      console.warn(`[AUTH] Rejected request without valid Telegram secret token`);
      await ensureWebhookSecret(ctx.config, { telegram: ctx.telegram });
      return res.status(401).json({ error: "Unauthorized" });
    }

    const update = req.body || {};
    console.log(`[TELEGRAM] update_id=${update.update_id} type=${updateType(update)}`);

    if (update.message?.text === "/deploy") {
      await handleDeployCommand(update.message, ctx);
    } else if (update.callback_query) {
      await handleCallback(update.callback_query, ctx);
    }

    return res.status(200).json({ ok: true });
  },
});

function updateType(update) {
  if (update.callback_query) return "callback_query";
  if (update.message) return "message";
  return "other";
}

async function handleDeployCommand(message, { config, github, telegram }) {
  const chatId = message.chat.id;

  if (!config.allowedUserIds.includes(chatId)) {
    console.log(`[AUTH] Unauthorized /deploy from chat ${chatId}`);
    await telegram.sendMessage(chatId, MESSAGES.unauthorized);
    return;
  }

  try {
    const prs = await github.listOpenPullRequests();
    if (prs.length === 0) {
      await telegram.sendMessage(chatId, MESSAGES.noOpenPrs);
      return;
    }
    await telegram.sendMessage(chatId, MESSAGES.choosePr, {
      reply_markup: buildPrKeyboard(prs),
    });
  } catch (error) {
    console.error(`[WORKFLOW] Error fetching PRs:`, error.message);
    await telegram.sendMessage(chatId, MESSAGES.prListFailed);
  }
}

async function handleCallback(callback, { config, github, telegram }) {
  const chatId = callback.message?.chat?.id ?? callback.from?.id;

  if (!config.allowedUserIds.includes(chatId)) {
    console.log(`[AUTH] Unauthorized callback from chat ${chatId}`);
    await telegram.answerCallbackQuery(callback.id, MESSAGES.unauthorized);
    return;
  }

  const prNumber = parsePrCallback(callback.data);
  if (!prNumber) {
    console.log(`[WORKFLOW] Unknown callback data`);
    await telegram.answerCallbackQuery(callback.id);
    return;
  }

  // 버튼 로딩 표시를 바로 멈춰요.
  await telegram.answerCallbackQuery(callback.id, `PR #${prNumber} 처리를 시작합니다`);

  const result = await deployPullRequest(github, prNumber, {
    onProgress: (stage) => telegram.sendMessage(chatId, progressMessage[stage](prNumber)),
  });

  await telegram.sendMessage(chatId, formatTelegramResult(prNumber, result, config));
}
