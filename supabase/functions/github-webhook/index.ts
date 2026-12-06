// The AWoC GitHub App's webhook: Track A merges, the /assign bot, and which repos are tracked.
// GitHub signs every delivery; anything without a valid signature is refused.
import { admin, ist, SITE } from "../_shared/util.ts";
import { ghApp } from "../_shared/github.ts";
import { LABEL_LEVEL } from "../_shared/rules.ts";
import { recordTrackA } from "../_shared/tracka.ts";

const db = admin();
const app = ghApp();

async function isTracked(fullName: string) {
  const { data } = await db.from("tracked_repos").select("active").eq("full_name", fullName.toLowerCase()).maybeSingle();
  return !!data?.active;
}

// ---- repos join and leave Track A when the App is installed or removed ----
async function track(installationId: number, repos: any[] = [], active = true) {
  for (const r of repos) {
    await db.from("tracked_repos").upsert({ full_name: r.full_name.toLowerCase(), repo_id: r.id, installation_id: installationId, active });
  }
}
app.webhooks.on("installation.created", ({ payload }) => track(payload.installation.id, payload.repositories));
app.webhooks.on("installation_repositories.added", ({ payload }) => track(payload.installation.id, payload.repositories_added));
app.webhooks.on("installation_repositories.removed", ({ payload }) => track(payload.installation.id, payload.repositories_removed, false));
app.webhooks.on("installation.deleted", ({ payload }) => track(payload.installation.id, payload.repositories, false));

// ---- /assign: claim an issue for 48 hours ----
app.webhooks.on("issue_comment.created", async ({ octokit, payload }) => {
  const { comment, issue, repository } = payload;
  const author = comment.user;
  if (!author || issue.pull_request || !/^\/assign\b/i.test(comment.body.trim()) || !(await isTracked(repository.full_name))) return;
  const [owner, repo] = repository.full_name.split("/");
  const who = author.login;
  const reply = (body: string) =>
    octokit.request("POST /repos/{owner}/{repo}/issues/{issue_number}/comments", { owner, repo, issue_number: issue.number, body });

  if (issue.state !== "open") return reply(`@${who} this issue is closed, so it can't be claimed.`);
  const labels = issue.labels.map((l: any) => (typeof l === "string" ? l : l.name).toLowerCase());
  if (!labels.some((l: string) => l in LABEL_LEVEL)) return reply(`@${who} this issue isn't labelled \`easy\` or \`hard\` yet, so it isn't an AWoC issue. Pick one that is, or ask a mentor.`);

  const { data: p } = await db.from("participants").select("unstop_id").eq("github_id", author.id).maybeSingle();
  if (!p?.unstop_id) return reply(`@${who} sign in at ${SITE()}/login with GitHub and link your Unstop registration first, then comment \`/assign\` again.`);

  const fullName = repository.full_name.toLowerCase();
  const { data: active } = await db.from("issue_claims").select("github_id,github_login,expires_at").eq("repo", fullName)
    .eq("issue_number", issue.number).is("released_at", null).maybeSingle();
  if (active) {
    return reply(active.github_id === author.id
      ? `@${who} it's already yours until ${ist(active.expires_at)}.`
      : `@${who} this issue is claimed by @${active.github_login} until ${ist(active.expires_at)}. If they don't open a PR by then, it's freed.`);
  }
  if (issue.assignees?.length) return reply(`@${who} this issue is already assigned, so it can't be claimed.`);

  const { data: claim, error } = await db.from("issue_claims")
    .insert({ repo: fullName, issue_number: issue.number, github_id: author.id, github_login: who }).select().single();
  if (error) return; // someone claimed it a moment earlier; their reply covers it
  await octokit.request("POST /repos/{owner}/{repo}/issues/{issue_number}/assignees", { owner, repo, issue_number: issue.number, assignees: [who] });
  await reply(`Assigned to @${who} until ${ist(claim.expires_at)}. Open a pull request that says “Closes #${issue.number}” before then, or the issue is freed for others.`);
});

// ---- a PR that closes a claimed issue keeps the claim ----
app.webhooks.on(["pull_request.opened", "pull_request.edited", "pull_request.reopened"], async ({ payload }) => {
  const pr = payload.pull_request;
  if (!(await isTracked(payload.repository.full_name))) return;
  const nums = [...(pr.body ?? "").matchAll(/\b(?:close[sd]?|fix(?:e[sd])?|resolve[sd]?)\s+#(\d+)/gi)].map((m) => Number(m[1]));
  for (const n of new Set(nums)) {
    await db.from("issue_claims").update({ pr_url: pr.html_url }).eq("repo", payload.repository.full_name.toLowerCase())
      .eq("issue_number", n).eq("github_id", pr.user.id).is("released_at", null);
  }
});

// ---- merged: score it ----
app.webhooks.on("pull_request.closed", async ({ octokit, payload }) => {
  if (!payload.pull_request.merged || !(await isTracked(payload.repository.full_name))) return;
  console.log(payload.pull_request.html_url, await recordTrackA(db, octokit, payload.pull_request, "webhook"));
});

Deno.serve(async (req) => {
  if (req.method !== "POST") return new Response("AWoC GitHub App webhook", { status: 200 });
  const payload = await req.text();
  try {
    await app.webhooks.verifyAndReceive({
      id: req.headers.get("x-github-delivery") ?? "",
      name: (req.headers.get("x-github-event") ?? "") as any,
      signature: req.headers.get("x-hub-signature-256") ?? "",
      payload,
    });
    return new Response("ok");
  } catch (e) {
    const bad = /signature/i.test(String(e));
    if (!bad) console.error(e);
    return new Response(bad ? "bad signature" : "error", { status: bad ? 401 : 500 });
  }
});
