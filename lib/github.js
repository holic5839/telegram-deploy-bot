import axios from "axios";

const FAILED_CONCLUSIONS = new Set([
  "failure",
  "cancelled",
  "timed_out",
  "action_required",
  "startup_failure",
  "stale",
]);

// check runs와 commit status를 합쳐 CI 상태를 판단해요.
// state: success | pending | failure | none(검사 없음)
export function evaluateCi({ checkRuns = [], statuses = [] } = {}) {
  const failed = [];
  const pending = [];

  for (const run of checkRuns) {
    if (run.status !== "completed") pending.push(run.name);
    else if (FAILED_CONCLUSIONS.has(run.conclusion)) failed.push(run.name);
  }
  for (const s of statuses) {
    if (s.state === "pending") pending.push(s.context);
    else if (s.state === "failure" || s.state === "error") failed.push(s.context);
  }

  let state = "success";
  if (failed.length) state = "failure";
  else if (pending.length) state = "pending";
  else if (checkRuns.length + statuses.length === 0) state = "none";

  return { state, failed, pending };
}

export function createGithub(token, repo, { http = axios, log = console } = {}) {
  const base = `https://api.github.com/repos/${repo}`;
  const headers = {
    Authorization: `token ${token}`,
    Accept: "application/vnd.github+json",
  };

  async function listOpenPullRequests() {
    let all = [];
    const perPage = 100;
    for (let page = 1; ; page++) {
      const res = await http.get(`${base}/pulls`, {
        headers,
        params: { state: "open", per_page: perPage, page },
      });
      all = all.concat(res.data);
      if (res.data.length < perPage) break;
    }
    log.log(`[GITHUB] Open PRs: ${all.length}`);
    return all;
  }

  async function getPullRequest(number) {
    const res = await http.get(`${base}/pulls/${number}`, { headers });
    return res.data;
  }

  async function getCiStatus(sha) {
    const [runsRes, statusRes] = await Promise.all([
      http.get(`${base}/commits/${sha}/check-runs`, {
        headers,
        params: { per_page: 100 },
      }),
      http.get(`${base}/commits/${sha}/status`, { headers }),
    ]);
    return evaluateCi({
      checkRuns: runsRes.data?.check_runs || [],
      statuses: statusRes.data?.statuses || [],
    });
  }

  async function mergePullRequest(number, title, sha) {
    const res = await http.put(
      `${base}/pulls/${number}/merge`,
      {
        commit_title: `Merge pull request #${number}: ${title}`,
        merge_method: "merge",
        ...(sha ? { sha } : {}),
      },
      { headers },
    );
    log.log(`[GITHUB] PR #${number} merged. SHA: ${res.data.sha}`);
    return res.data;
  }

  // head(브랜치 이름이나 커밋 SHA)를 base 브랜치에 합쳐요. 이미 최신이면 GitHub가 204를 돌려줘요.
  async function mergeIntoBranch(baseBranch, head, commitMessage) {
    const res = await http.post(
      `${base}/merges`,
      {
        base: baseBranch,
        head,
        commit_message: commitMessage || `Merge ${head} into ${baseBranch} via deploy bot`,
      },
      { headers },
    );
    const upToDate = res.status === 204;
    log.log(
      upToDate
        ? `[GITHUB] ${baseBranch} already up to date with ${head}`
        : `[GITHUB] Merged ${head} into ${baseBranch}. SHA: ${res.data?.sha}`,
    );
    return { upToDate, sha: res.data?.sha };
  }

  // 토큰으로 저장소를 읽을 수 있는지 확인해요 (상태 확인용).
  async function canAccessRepo() {
    try {
      await http.get(base, { headers });
      return true;
    } catch (error) {
      log.warn(`[GITHUB] Cannot access ${repo}: ${error.response?.status || error.message}`);
      return false;
    }
  }

  return {
    listOpenPullRequests,
    getPullRequest,
    getCiStatus,
    mergePullRequest,
    mergeIntoBranch,
    canAccessRepo,
  };
}
