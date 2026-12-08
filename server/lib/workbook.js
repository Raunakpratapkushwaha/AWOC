export function formatIst(iso) {
  if (!iso) return "";
  return (
    new Date(iso).toLocaleString("en-IN", {
      timeZone: "Asia/Kolkata",
      dateStyle: "medium",
      timeStyle: "short",
    }) + " IST"
  );
}

export async function buildActivitySheets(db) {
  const [{ data: stats, error: stErr }, { data: parts, error: pErr }, { data: repos, error: rErr }, { data: prs, error: prErr }] =
    await Promise.all([
      db.from("participant_github_stats").select("*"),
      db.from("participants").select("user_id,github_login,unstop_id,email,tracks"),
      db.from("participant_public_repos").select("*").order("stargazers_count", { ascending: false }),
      db.from("participant_github_prs").select("*").order("is_merged", { ascending: false }).order("created_at_gh", { ascending: false }),
    ]);

  if (stErr) throw stErr;
  if (pErr) throw pErr;
  if (rErr) throw rErr;
  if (prErr) throw prErr;

  const sorted = [...(stats ?? [])].sort((a, b) => {
    return (
      (b.prs_merged_count ?? 0) - (a.prs_merged_count ?? 0) ||
      (b.prs_raised_count ?? 0) - (a.prs_raised_count ?? 0) ||
      (b.matched_repos_count ?? 0) - (a.matched_repos_count ?? 0) ||
      (b.public_repos_count ?? 0) - (a.public_repos_count ?? 0) ||
      String(a.last_synced_at).localeCompare(String(b.last_synced_at))
    );
  });

  const partByUser = new Map();
  for (const p of parts ?? []) partByUser.set(p.user_id, p);

  const leaderboardRows = [
    [
      "Rank",
      "GitHub Username",
      "GitHub ID",
      "Name",
      "Email",
      "Unstop ID",
      "Tracks",
      "Public Repos",
      "Marked Repos Matched",
      "Matched Repo List",
      "PRs Raised (Marked Repos)",
      "PRs Merged (Marked Repos)",
      "Last Synced (IST)",
    ],
    ...sorted.map((r, idx) => {
      const p = partByUser.get(r.user_id);
      return [
        idx + 1,
        r.github_login,
        r.github_id,
        r.name ?? "",
        p?.email ?? "",
        p?.unstop_id ?? "",
        (p?.tracks ?? []).join(", "),
        r.public_repos_count ?? 0,
        r.matched_repos_count ?? 0,
        Array.isArray(r.matched_repos) ? r.matched_repos.join(", ") : "",
        r.prs_raised_count ?? 0,
        r.prs_merged_count ?? 0,
        formatIst(r.last_synced_at),
      ];
    }),
  ];

  const repoRows = [
    ["GitHub Username", "Repo", "Marked?", "Forked From", "Language", "Stars", "Forks", "Is Fork", "Updated (IST)", "URL"],
    ...(repos ?? []).map((r) => [
      partByUser.get(r.user_id)?.github_login ?? "",
      r.full_name,
      r.is_marked ? "Yes" : "No",
      r.forked_from ?? "",
      r.language ?? "",
      r.stargazers_count ?? 0,
      r.forks_count ?? 0,
      r.is_fork ? "Yes" : "No",
      formatIst(r.updated_at),
      r.html_url,
    ]),
  ];

  const prRows = [
    ["GitHub Username", "Repository", "Marked?", "PR #", "Title", "State", "Merged?", "Raised At (IST)", "Merged At (IST)", "URL"],
    ...(prs ?? []).map((pr) => [
      partByUser.get(pr.user_id)?.github_login ?? "",
      pr.repo_full_name,
      pr.is_marked ? "Yes" : "No",
      pr.pr_number,
      pr.title ?? "",
      pr.state,
      pr.is_merged ? "Yes" : "No",
      formatIst(pr.created_at_gh),
      formatIst(pr.merged_at_gh),
      pr.pr_url,
    ]),
  ];

  return [
    { title: "Leaderboard", rows: leaderboardRows },
    { title: "Public Repos", rows: repoRows },
    { title: "Pull Requests", rows: prRows },
  ];
}
