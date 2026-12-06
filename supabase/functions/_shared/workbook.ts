// Shared 3-sheet dataset builder for both the live Google Sheet and the Excel (.xlsx) export.
import type { SupabaseClient } from "npm:@supabase/supabase-js@2";
import { ist } from "./util.ts";

export type SheetTab = { title: string; rows: (string | number)[][] };

export async function buildActivitySheets(db: SupabaseClient): Promise<SheetTab[]> {
  const [{ data: lb, error: lbErr }, { data: parts, error: pErr }, { data: repos, error: rErr }, { data: prs, error: prErr }] =
    await Promise.all([
      db.from("github_leaderboard").select("*").order("rank", { ascending: true }),
      db.from("participants").select("user_id,github_login,unstop_id,email,tracks"),
      db.from("participant_public_repos").select("*").order("stargazers_count", { ascending: false }),
      db.from("participant_github_prs").select("*").order("is_merged", { ascending: false }).order("created_at_gh", { ascending: false }),
    ]);

  if (lbErr) throw lbErr;
  if (pErr) throw pErr;
  if (rErr) throw rErr;
  if (prErr) throw prErr;

  const partByUser = new Map<string, any>();
  for (const p of parts ?? []) partByUser.set(p.user_id, p);

  const leaderboardRows: (string | number)[][] = [
    [
      "Rank",
      "GitHub Username",
      "GitHub ID",
      "Name",
      "Email",
      "Unstop ID",
      "Tracks",
      "Public Repos",
      "PRs Raised (1-28 Feb 2027)",
      "PRs Merged (1-28 Feb 2027)",
      "Last Synced (IST)",
    ],
    ...(lb ?? []).map((r: any) => {
      const p = partByUser.get(r.user_id);
      return [
        r.rank,
        r.login,
        r.github_id,
        r.name ?? "",
        p?.email ?? "",
        p?.unstop_id ?? "",
        (p?.tracks ?? []).join(", "),
        r.public_repos_count ?? 0,
        r.prs_raised_count ?? 0,
        r.prs_merged_count ?? 0,
        r.last_synced_at ? ist(r.last_synced_at) : "",
      ];
    }),
  ];

  const repoRows: (string | number)[][] = [
    ["GitHub Username", "Repo", "Description", "Language", "Stars", "Forks", "Is Fork", "Updated (IST)", "URL"],
    ...(repos ?? []).map((r: any) => [
      partByUser.get(r.user_id)?.github_login ?? "",
      r.full_name,
      r.description ?? "",
      r.language ?? "",
      r.stargazers_count ?? 0,
      r.forks_count ?? 0,
      r.is_fork ? "Yes" : "No",
      r.updated_at ? ist(r.updated_at) : "",
      r.html_url,
    ]),
  ];

  const prRows: (string | number)[][] = [
    ["GitHub Username", "Repository", "PR #", "Title", "State", "Merged?", "Raised At (IST)", "Merged At (IST)", "URL"],
    ...(prs ?? []).map((pr: any) => [
      partByUser.get(pr.user_id)?.github_login ?? "",
      pr.repo_full_name,
      pr.pr_number,
      pr.title ?? "",
      pr.state,
      pr.is_merged ? "Yes" : "No",
      pr.created_at_gh ? ist(pr.created_at_gh) : "",
      pr.merged_at_gh ? ist(pr.merged_at_gh) : "",
      pr.pr_url,
    ]),
  ];

  return [
    { title: "Leaderboard", rows: leaderboardRows },
    { title: "Public Repos", rows: repoRows },
    { title: "Pull Requests", rows: prRows },
  ];
}
