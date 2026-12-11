import { test } from "node:test";
import assert from "node:assert/strict";
import {
  buildModeKeyboard,
  buildPrKeyboard,
  buildTargetKeyboard,
  formatDeployApiResult,
  formatNotifyMessage,
  formatPrListItem,
  formatTelegramResult,
  parseCallback,
  parsePrNumber,
} from "../lib/messages.js";

const pr = { number: 12, title: "Add thing", head: { ref: "feat" }, base: { ref: "main" } };

test("PR list item keeps the old format", () => {
  assert.equal(formatPrListItem(pr), "12 | #12 Add thing (feat → main)");
});

test("keyboards round-trip through parseCallback and fit 64 bytes", () => {
  const targets = { frontend: { label: "프론트", repo: "a/b" }, server: { label: "서버", repo: "a/c" } };
  const tk = buildTargetKeyboard(targets).inline_keyboard[0];
  assert.deepEqual(tk.map((b) => b.text), ["프론트", "서버"]);
  assert.deepEqual(parseCallback(tk[1].callback_data), { step: "target", target: "server" });

  const pk = buildPrKeyboard([pr], "server").inline_keyboard[0][0];
  assert.deepEqual(parseCallback(pk.callback_data), { step: "pr", target: "server", prNumber: 12 });

  const mk = buildModeKeyboard("server", 99999).inline_keyboard[0];
  assert.deepEqual(mk.map((b) => b.text), ["dev", "release", "둘 다"]);
  for (const b of mk) assert.ok(Buffer.byteLength(b.callback_data) <= 64);
  assert.deepEqual(parseCallback(mk[2].callback_data), {
    step: "deploy", target: "server", prNumber: 99999, mode: "both",
  });

  // 예전 메시지의 버튼은 프론트 PR 선택으로 취급
  assert.deepEqual(parseCallback("pr_12"), { step: "pr", target: "frontend", prNumber: 12 });
  assert.equal(parseCallback("d_f_1_prod"), null);
  assert.equal(parseCallback("other"), null);
});

test("server target hidden from menu when not configured", () => {
  const tk = buildTargetKeyboard({ frontend: { label: "프론트", repo: "a/b" }, server: { label: "서버", repo: null } });
  assert.equal(tk.inline_keyboard[0].length, 1);
});

test("parsePrNumber reads pr_number or pr_label", () => {
  assert.equal(parsePrNumber({ pr_number: 5 }), 5);
  assert.equal(parsePrNumber({ pr_label: "12 | #12 Add thing (feat → main)" }), 12);
  assert.equal(parsePrNumber({ pr_label: "abc" }), null);
  assert.equal(parsePrNumber({}), null);
});

test("result messages", () => {
  const ok = {
    ok: true, mode: "release", title: "Add thing", prMerged: true,
    merges: [{ branch: "release", from: "main", upToDate: false }],
  };
  assert.match(
    formatTelegramResult(12, ok, { ciLogUrl: "https://ci", targetLabel: "서버" }),
    /\[서버\] PR #12[\s\S]*main → release 머지 및 푸시 완료[\s\S]*CI 로그/,
  );
  const skipped = { ok: true, title: "X", prMerged: true, merges: [], skippedReason: "skip" };
  assert.match(formatTelegramResult(12, skipped, {}), /ℹ️ skip/);
  assert.equal(
    formatDeployApiResult(12, ok, { targetLabel: "프론트" }),
    "✅ [프론트] PR #12 (Add thing)\nPR #12 머지됨\nmain → release 머지 및 푸시 완료",
  );
  const dev = { ok: true, mode: "dev", title: "T", prMerged: false, merges: [{ branch: "dev", from: "feat", upToDate: true }] };
  assert.match(formatDeployApiResult(12, dev), /열어 둔 채[\s\S]*dev 브랜치가 이미 최신/);
  const failed = {
    ok: false, stage: "branch", branch: "release", from: "main", conflict: true, prMerged: true,
    merges: [{ branch: "dev", from: "main", upToDate: false }], message: "m",
  };
  const text = formatDeployApiResult(12, failed);
  assert.match(text, /main → release 머지 충돌/);
  assert.match(text, /PR #12 머지됨/);
  assert.match(text, /main → dev 머지 및 푸시 완료/);
  assert.match(formatDeployApiResult(12, { ok: false, stage: "merge", conflict: true, message: "m" }), /머지 충돌/);
});

test("notify message escapes HTML", () => {
  const text = formatNotifyMessage({ conclusion: "success", workflowName: "<x>", branch: "release" });
  assert.match(text, /&lt;x&gt;/);
  assert.match(text, /배포 성공/);
  assert.match(formatNotifyMessage({ conclusion: "success", workflowName: "w", branch: "dev", repo: "a/b" }), /a\/b/);
});
