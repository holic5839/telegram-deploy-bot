import { getContext } from "../lib/clients.js";
import { createHandler } from "../lib/handler.js";
import { readRawBody } from "../lib/http.js";
import { formatNotifyMessage } from "../lib/messages.js";
import { verifyGithubSignature } from "../lib/security.js";
import { DEV_BRANCH, RELEASE_BRANCH } from "../lib/choices.js";

const NOTIFY_BRANCHES = new Set([DEV_BRANCH, RELEASE_BRANCH]);

// GitHub Actions workflow_run 완료 알림을 텔레그램으로 보내요 (dev, release 브랜치).
// 프론트와 서버 저장소 모두 같은 주소와 WEBHOOK_SECRET으로 Webhook을 걸면 돼요.
export default createHandler("notify", {
  methods: ["POST"],
  async handle(req, res, { tag }) {
    const { config, telegram } = getContext();

    // 서명은 받은 원문 그대로 검증해야 해요 (다시 직렬화한 JSON은 원문과 다를 수 있음).
    let rawBody;
    try {
      rawBody = await readRawBody(req);
    } catch (error) {
      console.warn(`${tag} Could not read raw body: ${error.message}`);
      return res.status(400).json({ error: "Bad request" });
    }

    const signature = req.headers["x-hub-signature-256"];
    if (!verifyGithubSignature(rawBody, signature, config.githubWebhookSecret)) {
      console.warn(`${tag} Unauthorized request - invalid signature (bodyBytes=${rawBody.length})`);
      return res.status(401).json({ error: "Unauthorized" });
    }

    let payload;
    try {
      payload = JSON.parse(rawBody.toString("utf8"));
    } catch {
      return res.status(400).json({ error: "Invalid JSON" });
    }

    const { action, workflow_run: run } = payload;
    if (action !== "completed") {
      console.log(`${tag} Ignoring action: ${action}`);
      return res.status(200).json({ ok: true, message: "Not a completed event" });
    }

    const branch = run?.head_branch;
    if (!NOTIFY_BRANCHES.has(branch)) {
      console.log(`${tag} Ignoring branch: ${branch}`);
      return res.status(200).json({ ok: true, message: "Not a deploy branch" });
    }

    const details = {
      conclusion: run?.conclusion,
      workflowName: run?.name || "Unknown Workflow",
      branch,
      runUrl: run?.html_url,
      repo: payload.repository?.full_name,
    };
    console.log(`${tag} ${branch} 배포 완료 - conclusion=${details.conclusion}, workflow=${details.workflowName}`);

    const text = formatNotifyMessage(details);
    await Promise.all(
      config.allowedUserIds.map((chatId) =>
        telegram.sendMessage(chatId, text, { parse_mode: "HTML" }),
      ),
    );
    return res.status(200).json({ ok: true });
  },
});
