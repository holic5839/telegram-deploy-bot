import { getContext } from "../lib/clients.js";
import { modeFromRequest, targetFromRequest } from "../lib/choices.js";
import { deployPullRequest } from "../lib/deploy-flow.js";
import { createHandler } from "../lib/handler.js";
import { formatDeployApiResult, parsePrNumber } from "../lib/messages.js";
import { checkTriggerSecret } from "../lib/security.js";

// 단축어용: 고른 저장소(target)의 PR을 고른 곳(mode)으로 배포해요.
//   target: frontend(기본) | server
//   mode:   dev | release(기본) | both
//   pr_number 또는 pr_label
export default createHandler("deploy", {
  methods: ["POST"],
  async handle(req, res, { tag }) {
    const { config, githubFor } = getContext();

    if (!checkTriggerSecret(req, config.triggerSecret).ok) {
      console.warn(`${tag} Unauthorized request - invalid secret`);
      return res.status(401).json({ error: "Unauthorized" });
    }

    const prNumber = parsePrNumber(req.body || {});
    if (!prNumber) {
      return res.status(400).json({ error: "pr_number or pr_label is required" });
    }
    const t = targetFromRequest(req, config.targets);
    if (t.error) return res.status(400).json({ error: t.error });
    const m = modeFromRequest(req);
    if (m.error) return res.status(400).json({ error: m.error });

    const { target } = t;
    const { mode } = m;
    const targetLabel = config.targets[target].label;

    console.log(`${tag} Starting deploy: target=${target} mode=${mode} PR #${prNumber}`);
    const result = await deployPullRequest(githubFor(target), prNumber, { mode });
    const message = formatDeployApiResult(prNumber, result, { targetLabel });

    if (!result.ok) {
      console.error(`${tag} Failed at ${result.stage}: ${result.message}`);
      return res.status(500).json({ ok: false, target, mode, message });
    }

    console.log(`${tag} Deploy complete: target=${target} mode=${mode} PR #${prNumber}`);
    return res.status(200).json({ ok: true, target, mode, message });
  },
});
