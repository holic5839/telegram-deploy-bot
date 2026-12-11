import { getContext } from "../lib/clients.js";
import { deployPullRequest } from "../lib/deploy-flow.js";
import { createHandler } from "../lib/handler.js";
import { MODES } from "../lib/choices.js";
import {
  MESSAGES,
  buildModeKeyboard,
  buildPrKeyboard,
  buildTargetKeyboard,
  formatTelegramResult,
  parseCallback,
  progressMessage,
} from "../lib/messages.js";
import { isValidTelegramRequest } from "../lib/security.js";
import { ensureWebhookSecret } from "../lib/telegram.js";

// 텔레그램 봇 Webhook. /deploy 명령과 저장소 → PR → 배포 대상 버튼을 처리해요.
export default createHandler("telegram", {
  methods: ["GET", "POST"],
  async handle(req, res) {
    const ctx = getContext();

    // 상태 확인용. 텔레그램에 secret_token이 등록돼 있도록 함께 맞춰요.
    if (req.method === "GET") {
      await Promise.all([
        ensureWebhookSecret(ctx.config, { telegram: ctx.telegram }),
        logRepoAccess(ctx),
      ]);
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

// 상태 확인 때 저장소마다 토큰으로 읽을 수 있는지 로그에만 남겨요 (응답에는 넣지 않아요).
async function logRepoAccess({ config, githubFor }) {
  await Promise.all(
    Object.values(config.targets).map(async (t) => {
      const gh = githubFor(t.key);
      const ok = gh ? await gh.canAccessRepo() : false;
      console.log(`[HEALTH] ${t.key} repo ${t.repo ? "configured" : "missing"}, access=${ok}`);
    }),
  );
}

function updateType(update) {
  if (update.callback_query) return "callback_query";
  if (update.message) return "message";
  return "other";
}

async function handleDeployCommand(message, { config, telegram }) {
  const chatId = message.chat.id;

  if (!config.allowedUserIds.includes(chatId)) {
    console.log(`[AUTH] Unauthorized /deploy from chat ${chatId}`);
    await telegram.sendMessage(chatId, MESSAGES.unauthorized);
    return;
  }

  await telegram.sendMessage(chatId, MESSAGES.chooseTarget, {
    reply_markup: buildTargetKeyboard(config.targets),
  });
}

async function handleCallback(callback, { config, githubFor, telegram }) {
  const chatId = callback.message?.chat?.id ?? callback.from?.id;

  if (!config.allowedUserIds.includes(chatId)) {
    console.log(`[AUTH] Unauthorized callback from chat ${chatId}`);
    await telegram.answerCallbackQuery(callback.id, MESSAGES.unauthorized);
    return;
  }

  const choice = parseCallback(callback.data);
  const target = choice && config.targets[choice.target];
  if (!choice || !target?.repo) {
    console.log(`[WORKFLOW] Unknown or unconfigured callback data`);
    await telegram.answerCallbackQuery(callback.id, choice ? MESSAGES.unknownTarget : undefined);
    return;
  }
  const github = githubFor(choice.target);

  // 1) 저장소를 골랐으면 그 저장소의 PR 목록
  if (choice.step === "target") {
    await telegram.answerCallbackQuery(callback.id);
    try {
      const prs = await github.listOpenPullRequests();
      if (prs.length === 0) {
        await telegram.sendMessage(chatId, `[${target.label}] ${MESSAGES.noOpenPrs}`);
        return;
      }
      await telegram.sendMessage(chatId, `[${target.label}] ${MESSAGES.choosePr}`, {
        reply_markup: buildPrKeyboard(prs, choice.target),
      });
    } catch (error) {
      console.error(`[WORKFLOW] Error fetching PRs (${choice.target}):`, error.message);
      await telegram.sendMessage(chatId, MESSAGES.prListFailed);
    }
    return;
  }

  // 2) PR을 골랐으면 배포 대상(dev/release/둘 다)
  if (choice.step === "pr") {
    await telegram.answerCallbackQuery(callback.id);
    await telegram.sendMessage(
      chatId,
      `[${target.label}] PR #${choice.prNumber}\n${MESSAGES.chooseMode}`,
      { reply_markup: buildModeKeyboard(choice.target, choice.prNumber) },
    );
    return;
  }

  // 3) 배포 대상까지 골랐으면 실행
  const { prNumber, mode } = choice;
  // 버튼 로딩 표시를 바로 멈춰요.
  await telegram.answerCallbackQuery(
    callback.id,
    `[${target.label}] PR #${prNumber} → ${MODES[mode].label} 시작합니다`,
  );

  const result = await deployPullRequest(github, prNumber, {
    mode,
    onProgress: (stage, info) => telegram.sendMessage(chatId, progressMessage(stage, info)),
  });

  await telegram.sendMessage(
    chatId,
    formatTelegramResult(prNumber, result, { ...config, targetLabel: target.label }),
  );
}
