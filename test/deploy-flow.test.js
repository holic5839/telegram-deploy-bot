import { test } from "node:test";
import assert from "node:assert/strict";
import { deployPullRequest } from "../lib/deploy-flow.js";
import { evaluateCi } from "../lib/github.js";

const quiet = { log() {}, warn() {}, error() {} };

function fakeGithub({ pr, ci = { state: "success", failed: [], pending: [] }, ciError, mergeError, branchErrors = {} }) {
  const calls = [];
  return {
    calls,
    async getPullRequest(n) {
      calls.push(["get", n]);
      return pr;
    },
    async getCiStatus(sha) {
      calls.push(["ci", sha]);
      if (ciError) throw ciError;
      return ci;
    },
    async mergePullRequest(n, title, sha) {
      calls.push(["merge", n, sha]);
      if (mergeError) throw mergeError;
    },
    async mergeIntoBranch(base, head) {
      calls.push(["branch", base, head]);
      if (branchErrors[base]) throw branchErrors[base];
      return { upToDate: false };
    },
  };
}

const openPr = (base = "main") => ({
  number: 7,
  title: "Fix",
  state: "open",
  base: { ref: base },
  head: { sha: "abc123", ref: "feature" },
});

test("main PR with green CI merges and releases", async () => {
  const gh = fakeGithub({ pr: openPr() });
  const r = await deployPullRequest(gh, "7", { log: quiet });
  assert.equal(r.ok, true);
  assert.equal(r.prMerged, true);
  assert.deepEqual(r.merges, [{ branch: "release", from: "main", upToDate: false }]);
  assert.deepEqual(gh.calls.map((c) => c[0]), ["get", "ci", "merge", "branch"]);
  assert.equal(gh.calls[2][2], "abc123");
  assert.deepEqual(gh.calls[3], ["branch", "release", "main"]);
});

test("PR to another branch does not merge main into release", async () => {
  const gh = fakeGithub({ pr: openPr("develop") });
  const r = await deployPullRequest(gh, 7, { log: quiet });
  assert.equal(r.ok, true);
  assert.equal(r.prMerged, true);
  assert.ok(r.skippedReason);
  assert.ok(!gh.calls.some((c) => c[0] === "branch"));
});

test("failing or pending CI blocks the merge", async () => {
  for (const state of ["failure", "pending"]) {
    const gh = fakeGithub({ pr: openPr(), ci: { state, failed: ["test"], pending: ["test"] } });
    const r = await deployPullRequest(gh, 7, { log: quiet });
    assert.equal(r.ok, false);
    assert.equal(r.stage, "ci");
    assert.ok(!gh.calls.some((c) => c[0] === "merge"));
  }
});

test("unreadable CI status warns but continues", async () => {
  const gh = fakeGithub({ pr: openPr(), ciError: new Error("403") });
  const r = await deployPullRequest(gh, 7, { log: quiet });
  assert.equal(r.ok, true);
  assert.ok(r.ciWarning);
});

test("closed PR and bad numbers are rejected", async () => {
  const gh = fakeGithub({ pr: { ...openPr(), state: "closed", merged: true } });
  assert.equal((await deployPullRequest(gh, 7, { log: quiet })).ok, false);
  assert.equal((await deployPullRequest(gh, "abc", { log: quiet })).stage, "input");
});

test("merge conflict is reported", async () => {
  const err = Object.assign(new Error("conflict"), {
    response: { status: 409, data: { message: "Merge conflict" } },
  });
  const gh = fakeGithub({ pr: openPr(), mergeError: err });
  const r = await deployPullRequest(gh, 7, { log: quiet });
  assert.equal(r.ok, false);
  assert.equal(r.conflict, true);
});

test("evaluateCi", () => {
  assert.equal(evaluateCi({}).state, "none");
  assert.equal(
    evaluateCi({ checkRuns: [{ name: "a", status: "completed", conclusion: "success" }] }).state,
    "success",
  );
  assert.equal(
    evaluateCi({ checkRuns: [{ name: "a", status: "completed", conclusion: "skipped" }] }).state,
    "success",
  );
  assert.equal(evaluateCi({ checkRuns: [{ name: "a", status: "in_progress" }] }).state, "pending");
  assert.equal(evaluateCi({ statuses: [{ context: "v", state: "failure" }] }).state, "failure");
});

test("dev keeps the PR open and merges its checked commit into dev", async () => {
  const gh = fakeGithub({ pr: openPr() });
  const r = await deployPullRequest(gh, 7, { mode: "dev", log: quiet });
  assert.equal(r.ok, true);
  assert.equal(r.prMerged, false);
  assert.ok(!gh.calls.some((c) => c[0] === "merge"));
  assert.deepEqual(gh.calls.at(-1), ["branch", "dev", "abc123"]);
  assert.deepEqual(r.merges, [{ branch: "dev", from: "feature", upToDate: false }]);
});

test("dev works for PRs to any base branch", async () => {
  const gh = fakeGithub({ pr: openPr("develop") });
  const r = await deployPullRequest(gh, 7, { mode: "dev", log: quiet });
  assert.equal(r.ok, true);
  assert.deepEqual(gh.calls.at(-1), ["branch", "dev", "abc123"]);
});

test("both merges the PR, then main into dev and release", async () => {
  const gh = fakeGithub({ pr: openPr() });
  const r = await deployPullRequest(gh, 7, { mode: "both", log: quiet });
  assert.equal(r.ok, true);
  assert.deepEqual(
    gh.calls.filter((c) => c[0] !== "get" && c[0] !== "ci"),
    [["merge", 7, "abc123"], ["branch", "dev", "main"], ["branch", "release", "main"]],
  );
});

test("both stops at the failing branch and says the PR was merged", async () => {
  const err = Object.assign(new Error("conflict"), {
    response: { status: 409, data: { message: "Merge conflict" } },
  });
  const gh = fakeGithub({ pr: openPr(), branchErrors: { release: err } });
  const r = await deployPullRequest(gh, 7, { mode: "both", log: quiet });
  assert.equal(r.ok, false);
  assert.equal(r.stage, "branch");
  assert.equal(r.branch, "release");
  assert.equal(r.prMerged, true);
  assert.equal(r.conflict, true);
  assert.deepEqual(r.merges, [{ branch: "dev", from: "main", upToDate: false }]);
});

test("already up to date is not a failure", async () => {
  const err = Object.assign(new Error("x"), {
    response: { status: 409, data: { message: "Already up to date" } },
  });
  const gh = fakeGithub({ pr: openPr(), branchErrors: { dev: err } });
  const r = await deployPullRequest(gh, 7, { mode: "dev", log: quiet });
  assert.equal(r.ok, true);
  assert.equal(r.merges[0].upToDate, true);
});

test("dev with failing CI does not touch dev", async () => {
  const gh = fakeGithub({ pr: openPr(), ci: { state: "failure", failed: ["t"], pending: [] } });
  const r = await deployPullRequest(gh, 7, { mode: "dev", log: quiet });
  assert.equal(r.ok, false);
  assert.ok(!gh.calls.some((c) => c[0] === "branch"));
});

test("unknown mode is rejected before any GitHub call", async () => {
  const gh = fakeGithub({ pr: openPr() });
  const r = await deployPullRequest(gh, 7, { mode: "prod", log: quiet });
  assert.equal(r.stage, "input");
  assert.equal(gh.calls.length, 0);
});
