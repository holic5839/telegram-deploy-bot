import { getConfig } from "../lib/config.js";
import { readRawBody } from "../lib/http.js";
import { verifyGithubSignature } from "../lib/security.js";
import { createTelegram } from "../lib/telegram.js";

// GitHub Actions workflow_run 완료 알림을 텔레그램으로 보내요 (release 브랜치만).
export default async function handler(req, res) {
  console.log(`[NOTIFY] ${new Date().toISOString()} - GitHub Webhook received`);

  if (req.method !== "POST") {
    return res.status(405).json({ error: "Method not allowed" });
  }

  const config = getConfig();
  const signature = req.headers["x-hub-signature-256"];

  // 서명은 받은 원문 그대로 검증해야 해요 (다시 직렬화한 JSON은 원문과 다를 수 있음).
  let rawBody;
  try {
    rawBody = await readRawBody(req);
  } catch (error) {
    console.warn(`[NOTIFY] Could not read raw body: ${error.message}`);
    return res.status(400).json({ error: "Bad request" });
  }

  if (!verifyGithubSignature(rawBody, signature, config.githubWebhookSecret)) {
    console.warn(
      `[NOTIFY] Unauthorized request - invalid signature (bodyBytes=${rawBody.length})`,
    );
    return res.status(401).json({ error: "Unauthorized" });
  }

  let payload;
  try {
    payload = JSON.parse(rawBody.toString("utf8"));
  } catch {
    return res.status(400).json({ error: "Invalid JSON" });
  }

  const { action, workflow_run } = payload;

  if (action !== "completed") {
    console.log(`[NOTIFY] Ignoring action: ${action}`);
    return res.status(200).json({ ok: true, message: "Not a completed event" });
  }

  const branch = workflow_run?.head_branch;
  if (branch !== "release") {
    console.log(`[NOTIFY] Ignoring branch: ${branch}`);
    return res.status(200).json({ ok: true, message: "Not release branch" });
  }

  const conclusion = workflow_run?.conclusion;
  const workflowName = workflow_run?.name || "Unknown Workflow";
  const runUrl = workflow_run?.html_url;

  console.log(
    `[NOTIFY] release 배포 완료 - conclusion=${conclusion}, workflow=${workflowName}`,
  );

  const text = formatNotifyMessage({ conclusion, workflowName, branch, runUrl });
  const telegram = createTelegram(config.telegramToken);
  await Promise.all(
    config.allowedUserIds.map((chatId) =>
      telegram.sendMessage(chatId, text, { parse_mode: "HTML" }),
    ),
  );

  return res.status(200).json({ ok: true });
}

function escapeHtml(value) {
  return String(value)
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

export function formatNotifyMessage({ conclusion, workflowName, branch, runUrl }) {
  const statuses = {
    success: ["✅", "배포 성공"],
    failure: ["❌", "배포 실패"],
    cancelled: ["⚠️", "배포 취소됨"],
  };
  const [statusEmoji, statusText] = statuses[conclusion] || [
    "ℹ️",
    `배포 ${conclusion}`,
  ];

  return (
    `${statusEmoji} <b>${escapeHtml(statusText)}</b>\n\n` +
    `📋 워크플로우: <code>${escapeHtml(workflowName)}</code>\n` +
    `🌿 브랜치: <code>${escapeHtml(branch)}</code>\n` +
    (runUrl
      ? `\n🔗 <a href="${escapeHtml(runUrl)}">GitHub Actions 로그 보기</a>`
      : "")
  );
}
