import { getContext } from "../lib/clients.js";
import { deployPullRequest } from "../lib/deploy-flow.js";
import { createHandler } from "../lib/handler.js";
import { formatDeployApiResult, parsePrNumber } from "../lib/messages.js";
import { checkTriggerSecret } from "../lib/security.js";

// 애플워치 단축어용: 고른 PR을 머지하고 main → release까지 반영해요.
export default createHandler("deploy", {
  methods: ["POST"],
  async handle(req, res, { tag }) {
    const { config, github } = getContext();

    if (!checkTriggerSecret(req, config.triggerSecret).ok) {
      console.warn(`${tag} Unauthorized request - invalid secret`);
      return res.status(401).json({ error: "Unauthorized" });
    }

    const prNumber = parsePrNumber(req.body || {});
    if (!prNumber) {
      return res.status(400).json({ error: "pr_number or pr_label is required" });
    }

    console.log(`${tag} Starting deploy for PR #${prNumber}`);
    const result = await deployPullRequest(github, prNumber);
    const message = formatDeployApiResult(prNumber, result);

    if (!result.ok) {
      console.error(`${tag} Failed at ${result.stage}: ${result.message}`);
      return res.status(500).json({ ok: false, message });
    }

    console.log(`${tag} Deploy complete for PR #${prNumber}`);
    return res.status(200).json({ ok: true, message });
  },
});
