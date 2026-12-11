// 사용자에게 보이는 문구를 한곳에 모았어요.
import { MODES, MODE_KEYS, TARGET_KEYS } from "./choices.js";

export const MESSAGES = {
  unauthorized: "⚠️ 권한이 없습니다.",
  noOpenPrs: "ℹ️ 현재 열려있는 Pull Request가 없습니다.",
  noOpenPrsShort: "열려있는 PR이 없습니다.",
  chooseTarget: "🔽 어느 저장소를 배포할까요?",
  choosePr: "🔽 배포할 Pull Request를 선택하세요:",
  chooseMode: "🔽 어디로 배포할까요?\n• dev: PR은 열어 둔 채 PR 코드를 dev에 반영\n• release: PR 머지 후 main → release\n• 둘 다: PR 머지 후 main → dev, release",
  prListFailed: "❌ PR 목록을 가져오는데 실패했습니다.",
  unknownTarget: "⚠️ 설정되지 않은 저장소입니다.",
};

export function formatPrLabel(pr) {
  return `#${pr.number} ${pr.title} (${pr.head.ref} → ${pr.base.ref})`;
}

// 텔레그램 인라인 버튼. callback_data는 64바이트 제한이라 짧은 코드만 담아요.
//   t_<target>                 저장소 고르기 (frontend/server)
//   p_<f|s>_<PR번호>            PR 고르기
//   d_<f|s>_<PR번호>_<mode>     배포 대상 고르기 (dev/release/both)
//   pr_<PR번호>                 예전 메시지의 버튼 (프론트로 취급)
const TARGET_CODE = { frontend: "f", server: "s" };
const CODE_TARGET = { f: "frontend", s: "server" };

export function buildTargetKeyboard(targets) {
  return {
    inline_keyboard: [
      TARGET_KEYS.filter((key) => targets?.[key]?.repo).map((key) => ({
        text: targets[key].label,
        callback_data: `t_${key}`,
      })),
    ],
  };
}

export function buildPrKeyboard(prs, target = "frontend") {
  const code = TARGET_CODE[target] || "f";
  return {
    inline_keyboard: prs.map((pr) => [
      { text: formatPrLabel(pr), callback_data: `p_${code}_${pr.number}` },
    ]),
  };
}

export function buildModeKeyboard(target, prNumber) {
  const code = TARGET_CODE[target] || "f";
  return {
    inline_keyboard: [
      MODE_KEYS.map((mode) => ({
        text: MODES[mode].label,
        callback_data: `d_${code}_${prNumber}_${mode}`,
      })),
    ],
  };
}

// 버튼 값을 { step, target, prNumber, mode }로 바꿔요. 모르는 값이면 null.
export function parseCallback(data) {
  if (typeof data !== "string") return null;
  let m;
  if ((m = /^t_(frontend|server)$/.exec(data))) {
    return { step: "target", target: m[1] };
  }
  if ((m = /^p_([fs])_(\d+)$/.exec(data))) {
    return { step: "pr", target: CODE_TARGET[m[1]], prNumber: Number(m[2]) };
  }
  if ((m = /^d_([fs])_(\d+)_(dev|release|both)$/.exec(data))) {
    return { step: "deploy", target: CODE_TARGET[m[1]], prNumber: Number(m[2]), mode: m[3] };
  }
  if ((m = /^pr_(\d+)$/.exec(data))) {
    return { step: "pr", target: "frontend", prNumber: Number(m[1]) };
  }
  return null;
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

export function progressMessage(stage, { number, branch, from } = {}) {
  if (stage === "merging") return `⏳ PR #${number} 머지 중입니다...`;
  if (stage === "branch") return `⏳ ${from} → ${branch} 머지 중입니다...`;
  return `⏳ 진행 중입니다...`;
}

function mergeLine(m) {
  return m.upToDate
    ? `${m.branch} 브랜치가 이미 최신 상태입니다 (${m.from})`
    : `${m.from} → ${m.branch} 머지 및 푸시 완료`;
}

function header(targetLabel, prNumber, result) {
  const who = targetLabel ? `[${targetLabel}] ` : "";
  return `${who}PR #${prNumber}${result.title ? ` (${result.title})` : ""}`;
}

// 결과를 줄 단위로 정리해요. 텔레그램과 단축어가 같이 써요.
function resultLines(prNumber, result) {
  const lines = [];
  if (result.prMerged) lines.push(`PR #${prNumber} 머지됨`);
  else if (result.mode === "dev") lines.push(`PR #${prNumber}은(는) 열어 둔 채로 dev에 반영`);
  for (const m of result.merges || []) lines.push(mergeLine(m));
  if (result.skippedReason) lines.push(`ℹ️ ${result.skippedReason}`);
  if (result.ciWarning) lines.push(`⚠️ ${result.ciWarning}`);
  return lines;
}

function failureText(prNumber, result) {
  if (result.stage === "branch") {
    const what = `${result.from} → ${result.branch}`;
    const head = result.conflict
      ? `❌ ${what} 머지 충돌 발생! 수동 해결이 필요합니다.`
      : `❌ ${what} 머지 실패`;
    const done = resultLines(prNumber, { ...result, ciWarning: null });
    return [head, ...done.map((l) => `• ${l}`), `오류: ${result.message}`].join("\n");
  }
  if (result.stage === "merge" && result.conflict) {
    return `❌ PR #${prNumber} 머지 충돌 발생!\n수동 해결이 필요합니다.\n오류: ${result.message}`;
  }
  return `❌ PR #${prNumber} 배포 실패\n오류: ${result.message}`;
}

// 텔레그램 버튼으로 배포한 결과 메시지
export function formatTelegramResult(prNumber, result, { ciLogUrl, targetLabel } = {}) {
  if (!result.ok) return failureText(prNumber, result);
  const lines = [`🚀 PUSH 완료! ${header(targetLabel, prNumber, result)}`, ``];
  for (const l of resultLines(prNumber, result)) lines.push(`• ${l}`);
  const pushed = (result.merges || []).some((m) => !m.upToDate);
  if (ciLogUrl && pushed) lines.push(`🔗 CI 로그: ${ciLogUrl}`);
  return lines.join("\n");
}

// 단축어(/api/deploy)로 배포한 결과 메시지
export function formatDeployApiResult(prNumber, result, { targetLabel } = {}) {
  if (!result.ok) return failureText(prNumber, result);
  return [`✅ ${header(targetLabel, prNumber, result)}`, ...resultLines(prNumber, result)].join("\n");
}

function escapeHtml(value) {
  return String(value)
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

// GitHub Actions 완료 알림 (HTML)
export function formatNotifyMessage({ conclusion, workflowName, branch, runUrl, repo }) {
  const statuses = {
    success: ["✅", "배포 성공"],
    failure: ["❌", "배포 실패"],
    cancelled: ["⚠️", "배포 취소됨"],
  };
  const [emoji, text] = statuses[conclusion] || ["ℹ️", `배포 ${conclusion}`];

  return (
    `${emoji} <b>${escapeHtml(text)}</b>\n\n` +
    (repo ? `📦 저장소: <code>${escapeHtml(repo)}</code>\n` : "") +
    `📋 워크플로우: <code>${escapeHtml(workflowName)}</code>\n` +
    `🌿 브랜치: <code>${escapeHtml(branch)}</code>\n` +
    (runUrl ? `\n🔗 <a href="${escapeHtml(runUrl)}">GitHub Actions 로그 보기</a>` : "")
  );
}
