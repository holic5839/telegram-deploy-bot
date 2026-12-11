import { test } from "node:test";
import assert from "node:assert/strict";
import { deployPullRequest } from "../lib/deploy-flow.js";
import { evaluateCi } from "../lib/github.js";

const quiet = { log() {}, warn() {}, error() {} };

function fakeGithub({ pr, ci = { state: "success", failed: [], pending: [] }, ciError, mergeError, releaseError }) {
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
    async mergeMainIntoRelease() {
      calls.push(["release"]);
      if (releaseError) throw releaseError;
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
  assert.equal(r.releaseMerged, true);
  assert.deepEqual(gh.calls.map((c) => c[0]), ["get", "ci", "merge", "release"]);
  assert.equal(gh.calls[2][2], "abc123");
});

test("PR to another branch does not merge main into release", async () => {
  const gh = fakeGithub({ pr: openPr("develop") });
  const r = await deployPullRequest(gh, 7, { log: quiet });
  assert.equal(r.ok, true);
  assert.equal(r.releaseMerged, false);
  assert.ok(!gh.calls.some((c) => c[0] === "release"));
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
