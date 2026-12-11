// 사용자에게 보이는 문구를 한곳에 모았어요.

export const MESSAGES = {
  unauthorized: "⚠️ 권한이 없습니다.",
  noOpenPrs: "ℹ️ 현재 열려있는 Pull Request가 없습니다.",
  noOpenPrsShort: "열려있는 PR이 없습니다.",
  choosePr: "🔽 머지할 Pull Request를 선택하세요:",
  prListFailed: "❌ PR 목록을 가져오는데 실패했습니다.",
  releaseUpToDate: "release 브랜치가 이미 최신 상태입니다.",
};

export function formatPrLabel(pr) {
  return `#${pr.number} ${pr.title} (${pr.head.ref} → ${pr.base.ref})`;
}

// 텔레그램 인라인 버튼. callback_data는 64바이트 제한이라 PR 번호만 담아요.
export const PR_CALLBACK_PREFIX = "pr_";

export function buildPrKeyboard(prs) {
  return {
    inline_keyboard: prs.map((pr) => [
      { text: formatPrLabel(pr), callback_data: `${PR_CALLBACK_PREFIX}${pr.number}` },
    ]),
  };
}

export function parsePrCallback(data) {
  if (typeof data !== "string" || !data.startsWith(PR_CALLBACK_PREFIX)) return null;
  return data.slice(PR_CALLBACK_PREFIX.length);
}

// 단축어용 PR 목록 항목: "123 | #123 PR제목 (head → base)"
export function formatPrListItem(pr) {
  return `${pr.number} | ${formatPrLabel(pr)}`;
}

// pr_number(숫자) 또는 pr_label("123 | #123 제목 ...")에서 PR 번호를 꺼내요.
export function parsePrNumber({ pr_number, pr_label } = {}) {
  const raw = pr_number ?? (pr_label ? String(pr_label).split("|")[0].trim() : null);
  const number = Number(raw);
  return Number.isInteger(number) && number > 0 ? number : null;
}

export const progressMessage = {
  merging: (n) => `⏳ PR #${n} 머지 중입니다...`,
  releasing: (n) => `✅ PR #${n} 머지 완료!\n⏳ main → release 브랜치 머지 중입니다...`,
};

// 텔레그램 버튼으로 배포한 결과 메시지
export function formatTelegramResult(prNumber, result, { ciLogUrl } = {}) {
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
  if (!result.releaseMerged) lines.push(`• ℹ️ ${result.releaseSkippedReason}`);
  else if (result.upToDate) lines.push(`• ℹ️ ${MESSAGES.releaseUpToDate}`);
  else lines.push(`• ✅ main → release 머지 및 푸시 완료!`);
  if (result.ciWarning) lines.push(`• ⚠️ ${result.ciWarning}`);
  if (ciLogUrl && result.releaseMerged) lines.push(`🔗 CI 로그: ${ciLogUrl}`);
  return lines.join("\n");
}

// 단축어(/api/deploy)로 배포한 결과 메시지
export function formatDeployApiResult(prNumber, result) {
  if (!result.ok) {
    return result.conflict
      ? `❌ 머지 충돌 발생 - 수동 해결 필요\n${result.message}`
      : `❌ 배포 실패: ${result.message}`;
  }
  let message = result.releaseMerged
    ? `✅ PR #${prNumber} 머지 완료\nmain → release 배포 시작됨`
    : `✅ PR #${prNumber} 머지 완료\n${result.releaseSkippedReason}`;
  if (result.ciWarning) message += `\n⚠️ ${result.ciWarning}`;
  return message;
}

function escapeHtml(value) {
  return String(value)
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

// GitHub Actions 완료 알림 (HTML)
export function formatNotifyMessage({ conclusion, workflowName, branch, runUrl }) {
  const statuses = {
    success: ["✅", "배포 성공"],
    failure: ["❌", "배포 실패"],
    cancelled: ["⚠️", "배포 취소됨"],
  };
  const [emoji, text] = statuses[conclusion] || ["ℹ️", `배포 ${conclusion}`];

  return (
    `${emoji} <b>${escapeHtml(text)}</b>\n\n` +
    `📋 워크플로우: <code>${escapeHtml(workflowName)}</code>\n` +
    `🌿 브랜치: <code>${escapeHtml(branch)}</code>\n` +
    (runUrl ? `\n🔗 <a href="${escapeHtml(runUrl)}">GitHub Actions 로그 보기</a>` : "")
  );
}
