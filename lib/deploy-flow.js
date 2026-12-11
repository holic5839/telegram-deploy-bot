// PR 하나를 머지하고, main 대상 PR이면 main → release까지 합치는 흐름.
// 텔레그램 버튼(api/telegram.js)과 애플워치 단축어(api/deploy.js)가 같이 써요.

export const RELEASE_SOURCE_BRANCH = "main";

function apiMessage(error) {
  return error?.response?.data?.message || error?.message || String(error);
}

export async function deployPullRequest(
  github,
  prNumber,
  { onProgress = async () => {}, log = console } = {},
) {
  const number = Number(prNumber);
  if (!Number.isInteger(number) || number <= 0) {
    return { ok: false, stage: "input", message: "PR 번호가 올바르지 않습니다." };
  }

  // 1) PR 정보 확인
  let pr;
  try {
    pr = await github.getPullRequest(number);
  } catch (error) {
    return {
      ok: false,
      stage: "lookup",
      message: `PR #${number} 정보를 가져올 수 없습니다: ${apiMessage(error)}`,
    };
  }
  const title = pr.title || `PR #${number}`;
  const baseRef = pr.base?.ref;
  const headSha = pr.head?.sha;

  if (pr.state !== "open") {
    return {
      ok: false,
      stage: "lookup",
      title,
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
        ok: false,
        stage: "ci",
        title,
        message: `PR #${number}의 CI가 실패했습니다: ${ci.failed.join(", ")}`,
      };
    }
    if (ci.state === "pending") {
      return {
        ok: false,
        stage: "ci",
        title,
        message: `PR #${number}의 CI가 아직 진행 중입니다: ${ci.pending.join(", ")}\n끝난 뒤 다시 시도해 주세요.`,
      };
    }
  } catch (error) {
    // 토큰에 checks/statuses 읽기 권한이 없을 때 배포 자체가 막히지 않도록 경고만 남겨요.
    log.warn(`[DEPLOY] Could not read CI status: ${apiMessage(error)}`);
    ciWarning = "CI 상태를 읽을 수 없어 확인 없이 진행했습니다.";
  }

  // 3) PR 머지 (확인한 커밋 그대로만 머지)
  await onProgress("merging", { number, title });
  try {
    await github.mergePullRequest(number, title, headSha);
  } catch (error) {
    const status = error?.response?.status;
    return {
      ok: false,
      stage: "merge",
      title,
      conflict: status === 409,
      message:
        status === 409 && /head branch was modified/i.test(apiMessage(error))
          ? `PR #${number}에 새 커밋이 올라왔습니다. 다시 시도해 주세요.`
          : apiMessage(error),
    };
  }

  // 4) main 대상 PR일 때만 release 반영
  if (baseRef !== RELEASE_SOURCE_BRANCH) {
    return {
      ok: true,
      title,
      baseRef,
      releaseMerged: false,
      releaseSkippedReason: `PR이 ${baseRef} 브랜치 대상이라 main → release 머지는 하지 않았습니다.`,
      ciWarning,
    };
  }

  await onProgress("releasing", { number, title });
  try {
    const { upToDate } = await github.mergeMainIntoRelease();
    return { ok: true, title, baseRef, releaseMerged: true, upToDate, ciWarning };
  } catch (error) {
    const msg = apiMessage(error);
    if (
      error?.response?.status === 409 &&
      /already up to date|up-to-date/i.test(msg)
    ) {
      return { ok: true, title, baseRef, releaseMerged: true, upToDate: true, ciWarning };
    }
    return {
      ok: false,
      stage: "release",
      title,
      prMerged: true,
      conflict: error?.response?.status === 409,
      message: msg,
    };
  }
}
