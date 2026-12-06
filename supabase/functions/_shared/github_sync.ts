// Sync a participant's public GitHub repos and coding-window PRs (1–28 Feb 2027 IST).
import type { SupabaseClient } from "npm:@supabase/supabase-js@2";
import { gh } from "./github.ts";
import { WINDOW_UTC } from "./rules.ts";

export type GitHubSyncResult = {
  user_id: string;
  github_login: string;
  public_repos_count: number;
  prs_raised_count: number;
  prs_merged_count: number;
  last_synced_at: string;
};

async function ghWithFallback(path: string, providerToken?: string | null) {
  if (providerToken) {
    try {
      return await gh(path, providerToken);
    } catch (_) {
      // Fall back to server GITHUB_TOKEN if user token expired or hit a scope limit
    }
  }
  return await gh(path);
}

async function fetchPublicRepos(login: string, providerToken?: string | null) {
  const repos: any[] = [];
  for (let page = 1; page <= 5; page++) {
    const batch = await ghWithFallback(
      `/users/${encodeURIComponent(login)}/repos?type=owner&sort=updated&per_page=100&page=${page}`,
      providerToken,
    );
    if (!Array.isArray(batch) || !batch.length) break;
    repos.push(...batch.filter((r) => !r.private));
    if (batch.length < 100) break;
  }
  return repos;
}

async function searchPrs(query: string, providerToken?: string | null) {
  const items: any[] = [];
  for (let page = 1; page <= 3; page++) {
    const res = await ghWithFallback(
      `/search/issues?q=${encodeURIComponent(query)}&sort=created&order=desc&per_page=100&page=${page}`,
      providerToken,
    );
    const batch = res?.items;
    if (!Array.isArray(batch) || !batch.length) break;
    items.push(...batch);
    if (batch.length < 100) break;
  }
  return items;
}

export async function syncParticipantGitHub(
  db: SupabaseClient,
  participant: {
    user_id: string;
    github_id: number;
    github_login: string;
    name?: string | null;
    avatar_url?: string | null;
  },
  providerToken?: string | null,
): Promise<GitHubSyncResult> {
  const login = participant.github_login;
  const [repos, raisedItems, mergedItems] = await Promise.all([
    fetchPublicRepos(login, providerToken),
    searchPrs(`type:pr is:public author:${login} created:${WINDOW_UTC}`, providerToken),
    searchPrs(`type:pr is:public is:merged author:${login} created:${WINDOW_UTC} merged:${WINDOW_UTC}`, providerToken),
  ]);

  const mergedUrls = new Set(mergedItems.map((m) => String(m.html_url)));
  const mergedAtByUrl = new Map<string, string | null>();
  for (const m of mergedItems) {
    mergedAtByUrl.set(String(m.html_url), m.pull_request?.merged_at ?? m.closed_at ?? null);
  }

  // Deduplicate PRs by URL (include any merged PRs in case search pagination diverged)
  const prByUrl = new Map<string, any>();
  for (const it of [...raisedItems, ...mergedItems]) {
    if (it?.html_url) prByUrl.set(String(it.html_url), it);
  }

  const nowIso = new Date().toISOString();
  const repoRows = repos.map((r) => ({
    user_id: participant.user_id,
    repo_id: r.id,
    full_name: String(r.full_name).toLowerCase(),
    name: String(r.name),
    description: r.description ?? null,
    html_url: String(r.html_url),
    language: r.language ?? null,
    stargazers_count: r.stargazers_count ?? 0,
    forks_count: r.forks_count ?? 0,
    is_fork: !!r.fork,
    pushed_at: r.pushed_at ?? null,
    updated_at: r.updated_at ?? null,
  }));

  const prRows = [...prByUrl.values()].map((it) => {
    const url = String(it.html_url);
    const isMerged = mergedUrls.has(url) || !!it.pull_request?.merged_at;
    const repoFull = String(it.repository_url ?? "").replace("https://api.github.com/repos/", "").toLowerCase();
    return {
      user_id: participant.user_id,
      pr_url: url,
      repo_full_name: repoFull,
      pr_number: Number(it.number),
      title: it.title ?? null,
      state: isMerged ? "merged" : (it.state === "open" ? "open" : "closed"),
      is_merged: isMerged,
      created_at_gh: it.created_at,
      closed_at_gh: it.closed_at ?? null,
      merged_at_gh: mergedAtByUrl.get(url) ?? it.pull_request?.merged_at ?? (isMerged ? (it.closed_at ?? null) : null),
    };
  });

  const statsRow = {
    user_id: participant.user_id,
    github_id: participant.github_id,
    github_login: login,
    name: participant.name ?? null,
    avatar_url: participant.avatar_url ?? null,
    public_repos_count: repoRows.length,
    prs_raised_count: prRows.length,
    prs_merged_count: prRows.filter((p) => p.is_merged).length,
    last_synced_at: nowIso,
  };

  const { error: stErr } = await db.from("participant_github_stats").upsert(statsRow, { onConflict: "user_id" });
  if (stErr) throw stErr;

  // Replace repos and PRs cleanly so closed/deleted/renamed items don't linger
  const { error: delRepoErr } = await db.from("participant_public_repos").delete().eq("user_id", participant.user_id);
  if (delRepoErr) throw delRepoErr;
  for (let i = 0; i < repoRows.length; i += 200) {
    const { error } = await db.from("participant_public_repos").insert(repoRows.slice(i, i + 200));
    if (error) throw error;
  }

  const { error: delPrErr } = await db.from("participant_github_prs").delete().eq("user_id", participant.user_id);
  if (delPrErr) throw delPrErr;
  for (let i = 0; i < prRows.length; i += 200) {
    const { error } = await db.from("participant_github_prs").insert(prRows.slice(i, i + 200));
    if (error) throw error;
  }

  return {
    user_id: participant.user_id,
    github_login: login,
    public_repos_count: statsRow.public_repos_count,
    prs_raised_count: statsRow.prs_raised_count,
    prs_merged_count: statsRow.prs_merged_count,
    last_synced_at: nowIso,
  };
}
