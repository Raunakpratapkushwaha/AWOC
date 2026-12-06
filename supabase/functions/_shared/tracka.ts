// Record a merged Track A pull request (from the webhook or the sweep).
import type { SupabaseClient } from "npm:@supabase/supabase-js@2";
import { closingIssues } from "./github.ts";
import { inWindow, LABEL_LEVEL, pointsA, suggestLevel, TINY_DIFF } from "./rules.ts";
import { sha256 } from "./util.ts";

export async function recordTrackA(db: SupabaseClient, octokit: any, pr: any, source: "webhook" | "sweep") {
  if (!pr.merged_at || !inWindow(pr.created_at) || !inWindow(pr.merged_at)) return "outside window or not merged";
  const { data: p } = await db.from("participants").select("user_id").eq("github_id", pr.user.id).maybeSingle();
  if (!p) return "author is not a signed-in participant";
  const { data: dup } = await db.from("contributions").select("id").eq("url", pr.html_url).maybeSingle();
  if (dup) return "already recorded";

  const [owner, name] = pr.base.repo.full_name.split("/");
  const repo = pr.base.repo.full_name.toLowerCase();
  const issues = (await closingIssues(octokit, owner, name, pr.number, pr.body)).filter((i) => i.repo === repo);
  const issue = issues.find((i) => i.labels.some((l: string) => l in LABEL_LEVEL)) ?? issues[0];
  const label = issue?.labels.find((l: string) => l in LABEL_LEVEL) as "easy" | "hard" | undefined;

  const { data: files } = await octokit.request("GET /repos/{owner}/{repo}/pulls/{pull_number}/files", {
    owner, repo: name, pull_number: pr.number, per_page: 100 });
  const names = (files as any[]).map((f) => f.filename);
  const lines = (pr.additions ?? 0) + (pr.deletions ?? 0);

  const flags: string[] = [];
  if (!issue) flags.push("no_linked_issue");
  else if (!label) flags.push("issue_not_labelled");
  if (lines < TINY_DIFF) flags.push("tiny_diff");
  if (issue) {
    const { data: claim } = await db.from("issue_claims").select("github_id").eq("repo", repo).eq("issue_number", issue.number)
      .order("claimed_at", { ascending: false }).limit(1).maybeSingle();
    if (claim && claim.github_id !== pr.user.id) flags.push("issue_claimed_by_someone_else");
    await db.from("issue_claims").update({ pr_url: pr.html_url }).eq("repo", repo).eq("issue_number", issue.number)
      .eq("github_id", pr.user.id).is("released_at", null);
  }

  const level = label ? LABEL_LEVEL[label] : null;
  const { error } = await db.from("contributions").insert({
    track: "A", user_id: p.user_id, provider: "github", author_id: pr.user.id, url: pr.html_url, repo,
    title: pr.title, opened_at: pr.created_at, merged_at: pr.merged_at,
    lines_changed: lines, files_changed: pr.changed_files ?? names.length,
    diff_sig: await sha256(repo + "|" + [...names].sort().join(",") + "|" + lines),
    issue_url: issue?.url ?? null, issue_label: label ?? null,
    suggested_level: level ?? (suggestLevel(lines, names) === 3 ? 2 : 1),
    suggested_points: level ? pointsA(level) : 0, // a PR without a linked, labelled issue scores 0
    flags, source,
  });
  if (error && error.code !== "23505") throw error;
  await db.rpc("refresh_flags");
  return "recorded";
}
