// PR 하나로 배포하는 흐름. 텔레그램 버튼(api/telegram.js)과 단축어(api/deploy.js)가 같이 써요.
//
// mode
//   dev     : PR은 머지하지 않고 열어 둔 채, PR의 최신 커밋을 dev에 합쳐요.
//   release : PR을 머지하고, main 대상 PR이면 main → release를 합쳐요.
//   both    : PR을 머지하고, main 대상 PR이면 main → dev, main → release를 합쳐요.
// 실제 배포는 각 브랜치의 GitHub Actions가 해요.

import { MODES, SOURCE_BRANCH } from "./choices.js";

export { SOURCE_BRANCH as RELEASE_SOURCE_BRANCH };

function apiMessage(error) {
  return error?.response?.data?.message || error?.message || String(error);
}

function isUpToDateError(error) {
  return (
    error?.response?.status === 409 && /already up to date|up-to-date/i.test(apiMessage(error))
  );
}

export async function deployPullRequest(
  github,
  prNumber,
  { mode = "release", onProgress = async () => {}, log = console } = {},
) {
  const plan = MODES[mode];
  if (!plan) {
    return { ok: false, stage: "input", mode, message: `알 수 없는 배포 대상입니다: ${mode}` };
  }

  const number = Number(prNumber);
  if (!Number.isInteger(number) || number <= 0) {
    return { ok: false, stage: "input", mode, message: "PR 번호가 올바르지 않습니다." };
  }

  // 1) PR 정보 확인
  let pr;
  try {
    pr = await github.getPullRequest(number);
  } catch (error) {
    return {
      ok: false,
      stage: "lookup",
      mode,
      message: `PR #${number} 정보를 가져올 수 없습니다: ${apiMessage(error)}`,
    };
  }
  const title = pr.title || `PR #${number}`;
  const baseRef = pr.base?.ref;
  const headRef = pr.head?.ref;
  const headSha = pr.head?.sha;
  const base = { mode, title, baseRef, headRef };

  if (pr.state !== "open") {
    return {
      ...base,
      ok: false,
      stage: "lookup",
      message: `PR #${number}은(는) 열려 있지 않습니다 (${pr.merged ? "이미 머지됨" : pr.state}).`,
    };
  }

  // 2) CI 확인
  let ciWarning = null;
  try {
    const ci = await github.getCiStatus(headSha);
    log.log(`[DEPLOY] PR #${number} CI state: ${ci.state}`);
    if (ci.state === "failure") {
      return {
        ...base,
        ok: false,
        stage: "ci",
        message: `PR #${number}의 CI가 실패했습니다: ${ci.failed.join(", ")}`,
      };
    }
    if (ci.state === "pending") {
      return {
        ...base,
        ok: false,
        stage: "ci",
        message: `PR #${number}의 CI가 아직 진행 중입니다: ${ci.pending.join(", ")}\n끝난 뒤 다시 시도해 주세요.`,
      };
    }
  } catch (error) {
    // 토큰에 checks/statuses 읽기 권한이 없을 때 배포 자체가 막히지 않도록 경고만 남겨요.
    log.warn(`[DEPLOY] Could not read CI status: ${apiMessage(error)}`);
    ciWarning = "CI 상태를 읽을 수 없어 확인 없이 진행했습니다.";
  }

  const merges = [];

  // 3-a) dev만: PR은 그대로 두고, 확인한 커밋을 dev에 합쳐요.
  if (!plan.mergesPr) {
    const [branch] = plan.branches;
    await onProgress("branch", { number, title, branch, from: headRef });
    try {
      const { upToDate } = await github.mergeIntoBranch(
        branch,
        headSha,
        `Merge PR #${number} (${headRef}) into ${branch} via deploy bot`,
      );
      merges.push({ branch, from: headRef, upToDate });
    } catch (error) {
      if (isUpToDateError(error)) {
        merges.push({ branch, from: headRef, upToDate: true });
      } else {
        return {
          ...base,
          ok: false,
          stage: "branch",
          branch,
          from: headRef,
          prMerged: false,
          merges,
          conflict: error?.response?.status === 409,
          message: apiMessage(error),
        };
      }
    }
    return { ...base, ok: true, prMerged: false, merges, ciWarning };
  }

  // 3-b) PR 머지 (확인한 커밋 그대로만 머지)
  await onProgress("merging", { number, title });
  try {
    await github.mergePullRequest(number, title, headSha);
  } catch (error) {
    const status = error?.response?.status;
    return {
      ...base,
      ok: false,
      stage: "merge",
      prMerged: false,
      merges,
      conflict: status === 409,
      message:
        status === 409 && /head branch was modified/i.test(apiMessage(error))
          ? `PR #${number}에 새 커밋이 올라왔습니다. 다시 시도해 주세요.`
          : apiMessage(error),
    };
  }

  // 4) main 대상 PR일 때만 main → dev/release 반영
  if (baseRef !== SOURCE_BRANCH) {
    return {
      ...base,
      ok: true,
      prMerged: true,
      merges,
      skippedReason: `PR이 ${baseRef} 브랜치 대상이라 main → ${plan.branches.join(", ")} 머지는 하지 않았습니다.`,
      ciWarning,
    };
  }

  for (const branch of plan.branches) {
    await onProgress("branch", { number, title, branch, from: SOURCE_BRANCH });
    try {
      const { upToDate } = await github.mergeIntoBranch(
        branch,
        SOURCE_BRANCH,
        `Merge ${SOURCE_BRANCH} into ${branch} via deploy bot`,
      );
      merges.push({ branch, from: SOURCE_BRANCH, upToDate });
    } catch (error) {
      if (isUpToDateError(error)) {
        merges.push({ branch, from: SOURCE_BRANCH, upToDate: true });
        continue;
      }
      return {
        ...base,
        ok: false,
        stage: "branch",
        branch,
        from: SOURCE_BRANCH,
        prMerged: true,
        merges,
        conflict: error?.response?.status === 409,
        message: apiMessage(error),
      };
    }
  }

  return { ...base, ok: true, prMerged: true, merges, ciWarning };
}
