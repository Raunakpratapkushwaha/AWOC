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
    cache.participants[userId] = {
      user_id: userId,
      github_login: participant.github_login,
      unstop_id: participant.unstop_id ?? null,
      email: participant.email ?? null,
      tracks: participant.tracks ?? [],
    };
  }
  if (stats) cache.stats[userId] = stats;
  if (repos) cache.repos[userId] = repos;
  if (prs) cache.prs[userId] = prs;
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
      db.from("participants").select("user_id,github_login,unstop_id,email,tracks"),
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
