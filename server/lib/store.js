import fs from "node:fs";
import path from "node:path";
import { ROOT } from "./config.js";

const CACHE_PATH = path.join(ROOT, "data", "github-activity-cache.json");

function readCache() {
  if (!fs.existsSync(CACHE_PATH)) {
    return { stats: {}, repos: {}, prs: {}, participants: {} };
  }
  try {
    const raw = JSON.parse(fs.readFileSync(CACHE_PATH, "utf8"));
    return {
      stats: raw.stats ?? {},
      repos: raw.repos ?? {},
      prs: raw.prs ?? {},
      participants: raw.participants ?? {},
    };
  } catch (_) {
    return { stats: {}, repos: {}, prs: {}, participants: {} };
  }
}

function writeCache(cache) {
  try {
    fs.mkdirSync(path.dirname(CACHE_PATH), { recursive: true });
    fs.writeFileSync(CACHE_PATH, JSON.stringify(cache, null, 2), "utf8");
  } catch (_) {
    // Ignore on read-only serverless filesystems
  }
}

export function saveUserActivityCache(userId, { participant, stats, repos, prs }) {
  const cache = readCache();
  if (participant) {
    const prev = cache.participants[userId] || {};
    cache.participants[userId] = {
      ...prev,
      user_id: userId,
      github_id: participant.github_id ?? prev.github_id ?? null,
      github_login: participant.github_login ?? prev.github_login ?? null,
      name: participant.name !== undefined ? participant.name : (prev.name ?? null),
      avatar_url: participant.avatar_url ?? prev.avatar_url ?? null,
      unstop_id: participant.unstop_id !== undefined ? participant.unstop_id : (prev.unstop_id ?? null),
      email: participant.email !== undefined ? participant.email : (prev.email ?? null),
      tracks: participant.tracks !== undefined ? participant.tracks : (prev.tracks ?? []),
      created_at: participant.created_at ?? prev.created_at ?? new Date().toISOString(),
    };
  }
  if (stats) cache.stats[userId] = stats;
  if (repos) cache.repos[userId] = repos;
  if (prs) cache.prs[userId] = prs;
  writeCache(cache);
}

export function getUserActivityCache(userId) {
  const cache = readCache();
  return {
    participant: cache.participants[userId] ?? null,
    stats: cache.stats[userId] ?? null,
    repos: cache.repos[userId] ?? [],
    prs: cache.prs[userId] ?? [],
  };
}

export function deleteUserActivityCache(userId) {
  const cache = readCache();
  delete cache.stats[userId];
  delete cache.repos[userId];
  delete cache.prs[userId];
  writeCache(cache);
}

export async function loadAllGitHubStats(db) {
  const byUser = new Map();
  const cache = readCache();
  for (const [uid, row] of Object.entries(cache.stats)) {
    byUser.set(uid, row);
  }

  if (db) {
    const { data, error } = await db.from("participant_github_stats").select("*");
    if (!error && Array.isArray(data)) {
      for (const row of data) {
        const cached = byUser.get(row.user_id);
        if (!cached || String(row.last_synced_at ?? "") >= String(cached.last_synced_at ?? "")) {
          byUser.set(row.user_id, row);
        }
      }
    }
  }
  return [...byUser.values()];
}

export async function loadActivitySnapshot(db) {
  const cache = readCache();
  const statsMap = new Map(Object.entries(cache.stats));
  const partsMap = new Map(Object.entries(cache.participants));
  let repos = Object.values(cache.repos).flat();
  let prs = Object.values(cache.prs).flat();

  if (db) {
    const [stRes, pRes, rRes, prRes] = await Promise.all([
      db.from("participant_github_stats").select("*"),
      db.from("participants").select("user_id,github_id,github_login,name,avatar_url,unstop_id,email,tracks,created_at"),
      db.from("participant_public_repos").select("*").order("stargazers_count", { ascending: false }),
      db.from("participant_github_prs").select("*").order("is_merged", { ascending: false }).order("created_at_gh", { ascending: false }),
    ]);

    if (!stRes.error && Array.isArray(stRes.data)) {
      for (const row of stRes.data) {
        const cached = statsMap.get(row.user_id);
        if (!cached || String(row.last_synced_at ?? "") >= String(cached.last_synced_at ?? "")) {
          statsMap.set(row.user_id, row);
        }
      }
    }
    if (!pRes.error && Array.isArray(pRes.data)) {
      for (const row of pRes.data) partsMap.set(row.user_id, row);
    }
    if (!rRes.error && Array.isArray(rRes.data) && rRes.data.length) {
      const dbUsers = new Set(rRes.data.map((r) => r.user_id));
      repos = [...rRes.data, ...repos.filter((r) => !dbUsers.has(r.user_id))];
    }
    if (!prRes.error && Array.isArray(prRes.data) && prRes.data.length) {
      const dbUsers = new Set(prRes.data.map((r) => r.user_id));
      prs = [...prRes.data, ...prs.filter((r) => !dbUsers.has(r.user_id))];
    }
  }

  return {
    stats: [...statsMap.values()],
    participants: [...partsMap.values()],
    repos,
    prs,
  };
}
