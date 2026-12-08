import { getEnv, getWindowConfig } from "./config.js";
import { isMarkedRepo, loadMarkedRepoConfig } from "./markedRepos.js";
import { saveUserActivityCache } from "./store.js";

async function ghFetch(path, token) {
  const headers = {
    Accept: "application/vnd.github+json",
    "X-GitHub-Api-Version": "2022-11-28",
    "User-Agent": "awoc-2027-node-tracker",
  };
  if (token) headers.Authorization = `Bearer ${token}`;
  const res = await fetch(`https://api.github.com${path}`, { headers });
  if (res.status === 404) return null;
  if (!res.ok) {
    const txt = await res.text();
    throw new Error(`GitHub API ${res.status} on ${path}: ${txt.slice(0, 200)}`);
  }
  return res.json();
}

async function ghWithFallback(path, providerToken) {
  const serverToken = getEnv("GITHUB_TOKEN");
  if (providerToken) {
    try {
      return await ghFetch(path, providerToken);
    } catch (_) {
      if (serverToken) return await ghFetch(path, serverToken);
      throw _;
    }
  }
  return await ghFetch(path, serverToken);
}

async function fetchPublicRepos(login, providerToken) {
  const repos = [];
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

async function resolveForkParents(repos, markedConfig, providerToken) {
  const parentByFullName = new Map();
  const markedRepoNames = new Set(markedConfig.repos.map((r) => r.split("/")[1]));
  const forks = repos.filter((r) => r.fork);
  // Prioritize forks whose repo name matches a marked repo when not scanning all GSoC orgs
  const prioritized = markedConfig.includeGSoCOrgs
    ? forks.slice(0, 30)
    : [...forks.filter((r) => markedRepoNames.has(String(r.name).toLowerCase())), ...forks.filter((r) => !markedRepoNames.has(String(r.name).toLowerCase()))].slice(0, 30);

  for (let i = 0; i < prioritized.length; i += 6) {
    const chunk = prioritized.slice(i, i + 6);
    await Promise.all(
      chunk.map(async (r) => {
        try {
          const detail = await ghWithFallback(`/repos/${r.full_name}`, providerToken);
          const parent = detail?.parent?.full_name ?? detail?.source?.full_name;
          if (parent) parentByFullName.set(String(r.full_name).toLowerCase(), String(parent).toLowerCase());
        } catch (_) {
          // Ignore single fork lookup failures
        }
      }),
    );
  }
  return parentByFullName;
}

async function searchPrs(query, providerToken) {
  const items = [];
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

async function upsertStatsRow(db, row) {
  const { error } = await db.from("participant_github_stats").upsert(row, { onConflict: "user_id" });
  if (!error) return;
  // Backward-compatible fallback if migration 000400 hasn't been applied yet
  if (/matched_repos/i.test(error.message)) {
    const { matched_repos_count: _c, matched_repos: _r, ...legacy } = row;
    const { error: err2 } = await db.from("participant_github_stats").upsert(legacy, { onConflict: "user_id" });
    if (err2) throw err2;
    return;
  }
  throw error;
}

async function insertChunked(db, table, rows, stripKeys = []) {
  for (let i = 0; i < rows.length; i += 200) {
    const chunk = rows.slice(i, i + 200);
    const { error } = await db.from(table).insert(chunk);
    if (error) {
      if (stripKeys.length && stripKeys.some((k) => error.message.includes(k))) {
        const clean = chunk.map((r) => {
          const copy = { ...r };
          for (const k of stripKeys) delete copy[k];
          return copy;
        });
        const { error: err2 } = await db.from(table).insert(clean);
        if (err2) throw err2;
      } else {
        throw error;
      }
    }
  }
}

export async function syncParticipantGitHub(db, participant, opts = {}) {
  const providerToken = opts.providerToken ?? null;
  const markedConfig = opts.markedConfig ?? (await loadMarkedRepoConfig(db));
  const win = getWindowConfig();
  const login = participant.github_login;

  const createdQual = win.enabled ? ` created:${win.searchRange}` : "";
  const mergedQual = win.enabled ? ` created:${win.searchRange} merged:${win.searchRange}` : "";

  const [repos, raisedItems, mergedItems] = await Promise.all([
    fetchPublicRepos(login, providerToken),
    searchPrs(`type:pr is:public author:${login}${createdQual}`, providerToken),
    searchPrs(`type:pr is:public is:merged author:${login}${mergedQual}`, providerToken),
  ]);

  const forkParents = await resolveForkParents(repos, markedConfig, providerToken);

  const mergedUrls = new Set(mergedItems.map((m) => String(m.html_url)));
  const mergedAtByUrl = new Map();
  for (const m of mergedItems) {
    mergedAtByUrl.set(String(m.html_url), m.pull_request?.merged_at ?? m.closed_at ?? null);
  }

  const prByUrl = new Map();
  for (const it of [...raisedItems, ...mergedItems]) {
    if (it?.html_url) prByUrl.set(String(it.html_url), it);
  }

  const matchedRepoSet = new Set();
  const repoRows = repos.map((r) => {
    const fullName = String(r.full_name).toLowerCase();
    const forkedFrom = forkParents.get(fullName) ?? null;
    const directMatch = isMarkedRepo(fullName, markedConfig);
    const parentMatch = forkedFrom ? isMarkedRepo(forkedFrom, markedConfig) : false;
    const marked = directMatch || parentMatch;
    if (directMatch) matchedRepoSet.add(fullName);
    if (parentMatch) matchedRepoSet.add(forkedFrom);

    return {
      user_id: participant.user_id,
      repo_id: r.id,
      full_name: fullName,
      name: String(r.name),
      description: r.description ?? null,
      html_url: String(r.html_url),
      language: r.language ?? null,
      stargazers_count: r.stargazers_count ?? 0,
      forks_count: r.forks_count ?? 0,
      is_fork: !!r.fork,
      forked_from: forkedFrom,
      is_marked: marked,
      pushed_at: r.pushed_at ?? null,
      updated_at: r.updated_at ?? null,
    };
  });

  const allPrRows = [];
  for (const it of prByUrl.values()) {
    const url = String(it.html_url);
    const repoFull = String(it.repository_url ?? "").replace("https://api.github.com/repos/", "").toLowerCase();
    if (!win.inWindow(it.created_at)) continue;

    const rawMergedAt = mergedAtByUrl.get(url) ?? it.pull_request?.merged_at ?? null;
    const rawMergedFlag = mergedUrls.has(url) || !!rawMergedAt;
    const isMerged = rawMergedFlag && (!win.enabled || win.inWindow(rawMergedAt ?? it.closed_at));
    const marked = isMarkedRepo(repoFull, markedConfig);
    if (marked) matchedRepoSet.add(repoFull);

    allPrRows.push({
      user_id: participant.user_id,
      pr_url: url,
      repo_full_name: repoFull,
      pr_number: Number(it.number),
      title: it.title ?? null,
      state: isMerged ? "merged" : (it.state === "open" ? "open" : "closed"),
      is_merged: isMerged,
      is_marked: marked,
      created_at_gh: it.created_at,
      closed_at_gh: it.closed_at ?? null,
      merged_at_gh: isMerged ? (rawMergedAt ?? it.closed_at ?? null) : null,
    });
  }

  // Leaderboard strictly counts PRs raised and merged in the marked repo list
  const markedPrs = allPrRows.filter((p) => p.is_marked);
  const matchedRepos = [...matchedRepoSet].sort();
  const nowIso = new Date().toISOString();

  const statsRow = {
    user_id: participant.user_id,
    github_id: participant.github_id,
    github_login: login,
    name: participant.name ?? null,
    avatar_url: participant.avatar_url ?? null,
    public_repos_count: repoRows.length,
    matched_repos_count: matchedRepos.length,
    matched_repos: matchedRepos,
    prs_raised_count: markedPrs.length,
    prs_merged_count: markedPrs.filter((p) => p.is_merged).length,
    last_synced_at: nowIso,
  };

  // Always persist to local cache so leaderboard & Excel work even before DB migrations/service key
  if (opts.persistCache !== false) {
    saveUserActivityCache(participant.user_id, {
      participant,
      stats: statsRow,
      repos: repoRows,
      prs: allPrRows,
    });
  }

  if (db) {
    try {
      await upsertStatsRow(db, statsRow);
      const { error: delRepoErr } = await db.from("participant_public_repos").delete().eq("user_id", participant.user_id);
      if (delRepoErr) throw delRepoErr;
      await insertChunked(db, "participant_public_repos", repoRows, ["forked_from", "is_marked"]);

      const { error: delPrErr } = await db.from("participant_github_prs").delete().eq("user_id", participant.user_id);
      if (delPrErr) throw delPrErr;
      await insertChunked(db, "participant_github_prs", allPrRows, ["is_marked"]);
    } catch (e) {
      // Do not fail sync if Supabase tables haven't been migrated yet
      if (!/schema cache|does not exist/i.test(String(e?.message ?? ""))) throw e;
    }
  }

  return {
    stats: statsRow,
    repos: repoRows,
    prs: allPrRows,
    markedPrs,
  };
}
