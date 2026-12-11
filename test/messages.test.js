import { test } from "node:test";
import assert from "node:assert/strict";
import {
  buildPrKeyboard,
  formatDeployApiResult,
  formatNotifyMessage,
  formatPrListItem,
  formatTelegramResult,
  parsePrCallback,
  parsePrNumber,
} from "../lib/messages.js";

const pr = { number: 12, title: "Add thing", head: { ref: "feat" }, base: { ref: "main" } };

test("PR list item and keyboard keep the old formats", () => {
  assert.equal(formatPrListItem(pr), "12 | #12 Add thing (feat → main)");
  assert.deepEqual(buildPrKeyboard([pr]), {
    inline_keyboard: [[{ text: "#12 Add thing (feat → main)", callback_data: "pr_12" }]],
  });
  assert.equal(parsePrCallback("pr_12"), "12");
  assert.equal(parsePrCallback("other"), null);
});

test("parsePrNumber reads pr_number or pr_label", () => {
  assert.equal(parsePrNumber({ pr_number: 5 }), 5);
  assert.equal(parsePrNumber({ pr_label: "12 | #12 Add thing (feat → main)" }), 12);
  assert.equal(parsePrNumber({ pr_label: "abc" }), null);
  assert.equal(parsePrNumber({}), null);
});

test("result messages", () => {
  const ok = { ok: true, title: "Add thing", releaseMerged: true, upToDate: false };
  assert.match(formatTelegramResult(12, ok, { ciLogUrl: "https://ci" }), /main → release 머지 및 푸시 완료[\s\S]*CI 로그/);
  const skipped = { ok: true, title: "X", releaseMerged: false, releaseSkippedReason: "skip" };
  assert.match(formatTelegramResult(12, skipped, {}), /ℹ️ skip/);
  assert.equal(formatDeployApiResult(12, ok), "✅ PR #12 머지 완료\nmain → release 배포 시작됨");
  assert.match(formatDeployApiResult(12, { ok: false, conflict: true, message: "m" }), /머지 충돌/);
});

test("notify message escapes HTML", () => {
  const text = formatNotifyMessage({ conclusion: "success", workflowName: "<x>", branch: "release" });
  assert.match(text, /&lt;x&gt;/);
  assert.match(text, /배포 성공/);
});
