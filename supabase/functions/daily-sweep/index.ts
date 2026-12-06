// The sweep. Scheduled hourly (see BACKEND.md); each run:
//  1. frees /assign claims that passed 48 hours without a PR
//  2. catches merged Track A PRs the webhook missed
//  3. checks the next batch of participants for eligible Track B PRs they haven't submitted, and reminds them
//  4. refreshes the warning flags mentors see
// Hourly batches of 25 cover 600 participants a day while staying under GitHub's search limit (30 a minute).
import { admin, handler, HttpError, json, sleep } from "../_shared/util.ts";
import { ghApp } from "../_shared/github.ts";
import { gl } from "../_shared/gitlab.ts";
import { inWindow, WINDOW } from "../_shared/rules.ts";
import { recordTrackA } from "../_shared/tracka.ts";
import { syncParticipantGitHub } from "../_shared/github_sync.ts";
import { syncGoogleSheet } from "../_shared/sheets.ts";

const BATCH = 14; // 14 * 2 search requests + 4.1s sleep stays safely under GitHub's 30 search/min limit

Deno.serve(handler(async (req) => {
  if (req.headers.get("x-cron-secret") !== Deno.env.get("CRON_SECRET") || !Deno.env.get("CRON_SECRET")) throw new HttpError(401, "Not allowed");
  const db = admin();
  const app = ghApp();
  const out = { released: 0, trackA: 0, reminders: 0, checked: 0, githubSynced: 0, sheetSynced: false };
  const now = Date.now();

  // 1. free expired claims
  const { data: expired } = await db.from("issue_claims").select("*").is("released_at", null).is("pr_url", null).lt("expires_at", new Date().toISOString());
  for (const c of expired ?? []) {
    const { data: repo } = await db.from("tracked_repos").select("installation_id").eq("full_name", c.repo).maybeSingle();
    if (repo) {
      const octokit = await app.getInstallationOctokit(repo.installation_id);
      const [owner, name] = c.repo.split("/");
      await octokit.request("DELETE /repos/{owner}/{repo}/issues/{issue_number}/assignees", { owner, repo: name, issue_number: c.issue_number, assignees: [c.github_login] }).catch(() => {});
      await octokit.request("POST /repos/{owner}/{repo}/issues/{issue_number}/comments", { owner, repo: name, issue_number: c.issue_number,
        body: `No pull request from @${c.github_login} within 48 hours, so this issue is free again. Comment \`/assign\` to claim it.` }).catch(() => {});
    }
    await db.from("issue_claims").update({ released_at: new Date().toISOString() }).eq("id", c.id);
    out.released++;
  }

  if (now < WINDOW.opens || now > WINDOW.freeze + 86400e3) return json({ ...out, note: "Outside the coding period: only claims were checked." });

  // 2. Track A catch-up, repo by repo
  const { data: repos } = await db.from("tracked_repos").select("*").eq("active", true);
  for (const r of repos ?? []) {
    const octokit = await app.getInstallationOctokit(r.installation_id);
    const [owner, name] = r.full_name.split("/");
    for (let page = 1; page <= 5; page++) {
      const { data: prs } = await octokit.request("GET /repos/{owner}/{repo}/pulls", { owner, repo: name, state: "closed", sort: "updated", direction: "desc", per_page: 100, page });
      for (const pr of prs as any[]) {
        if (pr.merged_at && inWindow(pr.created_at) && inWindow(pr.merged_at)) {
          const { data: full } = await octokit.request("GET /repos/{owner}/{repo}/pulls/{pull_number}", { owner, repo: name, pull_number: pr.number });
          if ((await recordTrackA(db, octokit, full, "sweep")) === "recorded") out.trackA++;
        }
      }
      if ((prs as any[]).length < 100 || Date.parse((prs as any[]).at(-1).updated_at) < WINDOW.opens) break;
    }
  }

  // 3. GitHub activity sync + Track B reminders for the next batch of participants
  const { data: state } = await db.from("sweep_state").select("*").eq("id", 1).single();
  let q = db.from("participants").select("user_id,github_id,github_login,name,avatar_url,gitlab_id,unstop_id").order("user_id").limit(BATCH);
  if (state?.cursor_user) q = q.gt("user_id", state.cursor_user);
  const { data: batch } = await q;
  const { data: orgRows } = await db.from("orgs").select("github_owners,gitlab_owners");
  const ghOwners = new Set((orgRows ?? []).flatMap((o) => o.github_owners));
  const glOwners = new Set((orgRows ?? []).flatMap((o) => o.gitlab_owners));
  const tracked = new Set((repos ?? []).map((r) => r.full_name));

  const remind = async (userId: string, url: string, repo: string) => {
    const { data: known } = await db.from("contributions").select("id").eq("url", url).maybeSingle();
    if (known) return;
    const { error } = await db.from("notices").insert({ user_id: userId, kind: "unsubmitted_track_b", url,
      message: `Your merged PR in ${repo} looks eligible for Track B but isn't submitted yet.` });
    if (!error) out.reminders++;
  };

  for (const p of batch ?? []) {
    out.checked++;
    try {
      await syncParticipantGitHub(db, p);
      out.githubSynced++;
    } catch (e) {
      console.error("sweep github sync failed", p.github_login, e);
    }
    if (p.unstop_id) {
      const { data: mergedPrs } = await db.from("participant_github_prs")
        .select("pr_url,repo_full_name").eq("user_id", p.user_id).eq("is_merged", true);
      for (const pr of mergedPrs ?? []) {
        const repo = pr.repo_full_name.toLowerCase();
        if (ghOwners.has(repo.split("/")[0]) && !tracked.has(repo)) await remind(p.user_id, pr.pr_url, repo);
      }
      if (p.gitlab_id && Deno.env.get("GITLAB_TOKEN")) {
        const mrs = await gl(`/merge_requests?scope=all&state=merged&author_id=${p.gitlab_id}&created_after=2027-01-31T18:30:00Z&created_before=2027-02-28T18:29:59Z&per_page=100`).catch(() => null);
        for (const mr of mrs ?? []) {
          if (!inWindow(mr.merged_at)) continue;
          const path = mr.web_url.replace("https://gitlab.com/", "").split("/-/")[0].toLowerCase();
          if (glOwners.has(path.split("/")[0])) await remind(p.user_id, mr.web_url, path);
        }
      }
    }
    await sleep(4100);
  }
  const done = (batch ?? []).length < BATCH;
  await db.from("sweep_state").update({ cursor_user: done ? null : batch!.at(-1)!.user_id, last_run: new Date().toISOString() }).eq("id", 1);

  // 4. flags & live Google Sheet sync
  await db.rpc("refresh_flags");
  const sheet = await syncGoogleSheet(db).catch((e) => { console.error("sweep sheet sync failed", e); return { synced: false }; });
  out.sheetSynced = !!sheet.synced;
  return json(out);
}));
