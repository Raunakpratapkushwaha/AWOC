import fs from "node:fs";
import path from "node:path";
import { ROOT, getEnv } from "./config.js";

const CONFIG_PATH = path.join(ROOT, "data", "tracked-repos.json");
const ORGS_PATH = path.join(ROOT, "data", "orgs.json");

export function normalizeRepo(name) {
  return String(name ?? "")
    .trim()
    .replace(/^https?:\/\/(?:www\.)?github\.com\//i, "")
    .replace(/\.git$/i, "")
    .replace(/^\/+|\/+$/g, "")
    .split("/")
    .slice(0, 2)
    .join("/")
    .toLowerCase();
}

export function readLocalMarkedFile() {
  if (!fs.existsSync(CONFIG_PATH)) {
    return { includeSupabaseTrackedRepos: true, includeGSoCOrgs: false, repos: [] };
  }
  const raw = JSON.parse(fs.readFileSync(CONFIG_PATH, "utf8"));
  return {
    includeSupabaseTrackedRepos: raw.includeSupabaseTrackedRepos !== false,
    includeGSoCOrgs: !!raw.includeGSoCOrgs,
    repos: Array.isArray(raw.repos) ? raw.repos.map(normalizeRepo).filter((r) => r.includes("/")) : [],
  };
}

export function writeLocalMarkedFile(next) {
  const clean = {
    includeSupabaseTrackedRepos: next.includeSupabaseTrackedRepos !== false,
    includeGSoCOrgs: !!next.includeGSoCOrgs,
    repos: [...new Set((next.repos ?? []).map(normalizeRepo).filter((r) => r.includes("/")))].sort(),
  };
  fs.writeFileSync(CONFIG_PATH, JSON.stringify(clean, null, 2) + "\n", "utf8");
  return clean;
}

export async function loadMarkedRepoConfig(db) {
  const fileCfg = readLocalMarkedFile();
  const repoSet = new Set(fileCfg.repos);

  const envRepos = getEnv("MARKED_REPOS");
  if (envRepos) {
    for (const r of envRepos.split(",")) {
      const norm = normalizeRepo(r);
      if (norm.includes("/")) repoSet.add(norm);
    }
  }

  const envGSoC = getEnv("INCLUDE_GSOC_ORGS");
  const includeGSoCOrgs = envGSoC ? envGSoC.toLowerCase() === "true" : fileCfg.includeGSoCOrgs;

  if (db) {
    const { data: marked, error: mErr } = await db
      .from("marked_repos")
      .select("full_name")
      .eq("active", true);
    if (!mErr && Array.isArray(marked)) {
      for (const row of marked) {
        const norm = normalizeRepo(row.full_name);
        if (norm.includes("/")) repoSet.add(norm);
      }
    }

    if (fileCfg.includeSupabaseTrackedRepos) {
      const { data: tracked, error: tErr } = await db
        .from("tracked_repos")
        .select("full_name")
        .eq("active", true);
      if (!tErr && Array.isArray(tracked)) {
        for (const row of tracked) {
          const norm = normalizeRepo(row.full_name);
          if (norm.includes("/")) repoSet.add(norm);
        }
      }
    }
  }

  const orgOwners = new Set();
  if (includeGSoCOrgs && fs.existsSync(ORGS_PATH)) {
    const orgData = JSON.parse(fs.readFileSync(ORGS_PATH, "utf8"));
    for (const o of orgData.orgs ?? []) {
      for (const owner of o.github ?? []) orgOwners.add(String(owner).toLowerCase());
    }
  }

  return {
    repos: [...repoSet].sort(),
    repoSet,
    orgOwners,
    includeGSoCOrgs,
    includeSupabaseTrackedRepos: fileCfg.includeSupabaseTrackedRepos,
  };
}

export function isMarkedRepo(repoFullName, markedConfig) {
  const norm = normalizeRepo(repoFullName);
  if (!norm) return false;
  if (markedConfig.repoSet.has(norm)) return true;
  if (markedConfig.includeGSoCOrgs) {
    const owner = norm.split("/")[0];
    return markedConfig.orgOwners.has(owner);
  }
  return false;
}
