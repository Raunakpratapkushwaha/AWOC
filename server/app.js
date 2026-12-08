import express from "express";
import { getEnv, getSupabaseAdmin, getSupabasePublic, getWindowConfig } from "./lib/config.js";
import { generateExcelBuffer, writeExcelToDisk } from "./lib/excel.js";
import { syncParticipantGitHub } from "./lib/githubSync.js";
import {
  loadMarkedRepoConfig,
  normalizeRepo,
  readLocalMarkedFile,
  writeLocalMarkedFile,
} from "./lib/markedRepos.js";
import { syncGoogleSheet } from "./lib/sheets.js";

const app = express();
app.use(express.json({ limit: "2mb" }));

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

function getReadClient() {
  return getSupabaseAdmin() || getSupabasePublic();
}

async function getOptionalUser(req) {
  const auth = req.headers.authorization || "";
  const token = auth.replace(/^Bearer\s+/i, "").trim();
  if (!token) return null;
  const client = getReadClient();
  if (!client) return null;
  const { data, error } = await client.auth.getUser(token);
  if (error || !data?.user) return null;
  return data.user;
}

async function requireUser(req) {
  const user = await getOptionalUser(req);
  if (!user) {
    const err = new Error("Please sign in again.");
    err.status = 401;
    throw err;
  }
  return user;
}

async function requireStaff(req, allowedRoles = ["mentor", "lead", "organiser"]) {
  const user = await requireUser(req);
  const db = getSupabaseAdmin() || getReadClient();
  const { data, error } = await db.from("staff").select("role").eq("user_id", user.id).maybeSingle();
  if (error) throw error;
  if (!data || !allowedRoles.includes(data.role)) {
    const err = new Error("Only authorised mentors or organisers can perform this action.");
    err.status = 403;
    throw err;
  }
  return { user, role: data.role };
}

function rankStats(rows) {
  const sorted = [...rows].sort((a, b) => {
    return (
      (b.prs_merged_count ?? 0) - (a.prs_merged_count ?? 0) ||
      (b.prs_raised_count ?? 0) - (a.prs_raised_count ?? 0) ||
      (b.matched_repos_count ?? 0) - (a.matched_repos_count ?? 0) ||
      (b.public_repos_count ?? 0) - (a.public_repos_count ?? 0) ||
      String(a.last_synced_at ?? "").localeCompare(String(b.last_synced_at ?? ""))
    );
  });
  return sorted.map((r, i) => ({
    rank: i + 1,
    user_id: r.user_id,
    github_id: r.github_id,
    login: r.github_login ?? r.login,
    name: r.name,
    avatar_url: r.avatar_url,
    public_repos_count: r.public_repos_count ?? 0,
    matched_repos_count: r.matched_repos_count ?? 0,
    matched_repos: Array.isArray(r.matched_repos) ? r.matched_repos : [],
    prs_raised_count: r.prs_raised_count ?? 0,
    prs_merged_count: r.prs_merged_count ?? 0,
    last_synced_at: r.last_synced_at,
  }));
}

app.get("/api/health", async (_req, res, next) => {
  try {
    const db = getReadClient();
    const marked = await loadMarkedRepoConfig(db);
    res.json({
      ok: true,
      supabaseAdminConfigured: !!getSupabaseAdmin(),
      githubTokenConfigured: !!getEnv("GITHUB_TOKEN"),
      googleSheetConfigured: !!getEnv("GOOGLE_SHEET_ID"),
      window: getWindowConfig(),
      markedReposCount: marked.repos.length,
      includeGSoCOrgs: marked.includeGSoCOrgs,
    });
  } catch (err) {
    next(err);
  }
});

app.get("/api/repos", async (_req, res, next) => {
  try {
    const db = getReadClient();
    const cfg = await loadMarkedRepoConfig(db);
    res.json({
      repos: cfg.repos,
      includeSupabaseTrackedRepos: cfg.includeSupabaseTrackedRepos,
      includeGSoCOrgs: cfg.includeGSoCOrgs,
      window: getWindowConfig(),
    });
  } catch (err) {
    next(err);
  }
});

app.post("/api/repos", async (req, res, next) => {
  try {
    const { user } = await requireStaff(req, ["lead", "organiser"]);
    const db = getSupabaseAdmin();
    if (!db) return res.status(500).json({ error: "SUPABASE_SERVICE_ROLE_KEY is not set in .env" });

    const repo = req.body?.repo ? normalizeRepo(req.body.repo) : "";
    if (req.body?.repo && !repo.includes("/")) {
      return res.status(400).json({ error: "Enter a repository as owner/repo or a GitHub URL." });
    }

    const fileCfg = readLocalMarkedFile();
    if (typeof req.body?.includeGSoCOrgs === "boolean") {
      fileCfg.includeGSoCOrgs = req.body.includeGSoCOrgs;
    }
    if (repo) {
      if (!fileCfg.repos.includes(repo)) fileCfg.repos.push(repo);
      const { error } = await db
        .from("marked_repos")
        .upsert({ full_name: repo, label: req.body?.label || null, active: true, added_by: user.id });
      if (error && !/does not exist/i.test(error.message)) throw error;
    }
    try {
      writeLocalMarkedFile(fileCfg);
    } catch (_) {
      // Read-only filesystem in serverless environments; Supabase marked_repos still persists it
    }

    const updated = await loadMarkedRepoConfig(db);
    res.json({ ok: true, ...updated });
  } catch (err) {
    next(err);
  }
});

app.delete("/api/repos", async (req, res, next) => {
  try {
    await requireStaff(req, ["lead", "organiser"]);
    const db = getSupabaseAdmin();
    if (!db) return res.status(500).json({ error: "SUPABASE_SERVICE_ROLE_KEY is not set in .env" });

    const repo = normalizeRepo(req.body?.repo || req.query?.repo);
    if (!repo.includes("/")) return res.status(400).json({ error: "Missing owner/repo." });

    const fileCfg = readLocalMarkedFile();
    fileCfg.repos = fileCfg.repos.filter((r) => r !== repo);
    try {
      writeLocalMarkedFile(fileCfg);
    } catch (_) {
      // Ignore on read-only serverless fs
    }

    const { error } = await db.from("marked_repos").update({ active: false }).eq("full_name", repo);
    if (error && !/does not exist/i.test(error.message)) throw error;

    const updated = await loadMarkedRepoConfig(db);
    res.json({ ok: true, ...updated });
  } catch (err) {
    next(err);
  }
});

app.get("/api/leaderboard", async (req, res, next) => {
  try {
    const db = getReadClient();
    if (!db) return res.status(500).json({ error: "Supabase credentials are not configured in .env" });

    const [user, marked, statsRes, lbRes, pubRes] = await Promise.all([
      getOptionalUser(req),
      loadMarkedRepoConfig(db),
      db.from("participant_github_stats").select("*"),
      db.from("leaderboard").select("*").order("rank"),
      db.from("publishes").select("published_at").order("published_at", { ascending: false }).limit(1),
    ]);

    if (statsRes.error) throw statsRes.error;
    if (lbRes.error) throw lbRes.error;

    const ranked = rankStats(statsRes.data ?? []);
    const mineGithub = user ? ranked.find((r) => r.user_id === user.id) ?? null : null;

    const trackA = (lbRes.data ?? []).filter((r) => r.track === "A");
    const trackB = (lbRes.data ?? []).filter((r) => r.track === "B");

    res.json({
      github: {
        top10: ranked.slice(0, 10),
        total: ranked.length,
        mine: mineGithub,
        statsByUser: Object.fromEntries(ranked.map((r) => [r.user_id, r])),
      },
      tracks: {
        A: { top10: trackA.slice(0, 10), total: trackA.length, mine: user ? trackA.find((r) => r.user_id === user.id) ?? null : null },
        B: { top10: trackB.slice(0, 10), total: trackB.length, mine: user ? trackB.find((r) => r.user_id === user.id) ?? null : null },
        publishedAt: pubRes.data?.[0]?.published_at ?? null,
      },
      markedRepos: marked.repos,
      includeGSoCOrgs: marked.includeGSoCOrgs,
      window: getWindowConfig(),
    });
  } catch (err) {
    next(err);
  }
});

app.post("/api/sync-github", async (req, res, next) => {
  try {
    const user = await requireUser(req);
    const db = getSupabaseAdmin();
    if (!db) return res.status(500).json({ error: "SUPABASE_SERVICE_ROLE_KEY is not set in .env" });

    let { data: participant } = await db
      .from("participants")
      .select("user_id,github_id,github_login,name,avatar_url")
      .eq("user_id", user.id)
      .maybeSingle();

    if (!participant) {
      const ghId = (user.identities ?? []).find((i) => i.provider === "github");
      const gd = ghId?.identity_data ?? {};
      const githubId = Number(gd.provider_id ?? gd.sub ?? ghId?.id);
      const githubLogin = gd.user_name ?? gd.preferred_username;
      if (!githubId || !githubLogin) {
        return res.status(400).json({ error: "Sign in with GitHub and open your dashboard first." });
      }
      const newRow = {
        user_id: user.id,
        github_id: githubId,
        github_login: githubLogin,
        name: gd.full_name ?? gd.name ?? null,
        avatar_url: gd.avatar_url ?? null,
        email: user.email ? user.email.toLowerCase() : null,
      };
      const { error: upErr } = await db.from("participants").upsert(newRow, { onConflict: "user_id" });
      if (upErr) throw upErr;
      participant = newRow;
    }

    const result = await syncParticipantGitHub(db, participant, {
      providerToken: typeof req.body?.provider_token === "string" ? req.body.provider_token : null,
    });

    const [excel, sheet] = await Promise.all([
      writeExcelToDisk(db).catch((e) => ({ error: e.message })),
      syncGoogleSheet(db).catch((e) => ({ synced: false, reason: e.message })),
    ]);

    res.json({ ok: true, stats: result.stats, repos: result.repos, prs: result.prs, excel, sheet });
  } catch (err) {
    next(err);
  }
});

app.post("/api/sync-all", async (req, res, next) => {
  try {
    const cronSecret = getEnv("CRON_SECRET");
    const hasCron = cronSecret && req.headers["x-cron-secret"] === cronSecret;
    if (!hasCron) await requireStaff(req, ["lead", "organiser"]);

    const db = getSupabaseAdmin();
    if (!db) return res.status(500).json({ error: "SUPABASE_SERVICE_ROLE_KEY is not set in .env" });

    const markedConfig = await loadMarkedRepoConfig(db);
    const { data: allParticipants, error } = await db
      .from("participants")
      .select("user_id,github_id,github_login,name,avatar_url")
      .order("created_at", { ascending: true });
    if (error) throw error;

    let syncedCount = 0;
    const errors = [];
    for (const p of allParticipants ?? []) {
      try {
        await syncParticipantGitHub(db, p, { markedConfig });
        syncedCount++;
      } catch (e) {
        errors.push({ login: p.github_login, error: e.message });
      }
      if ((allParticipants ?? []).length > 5) await sleep(2200);
    }

    const [excel, sheet] = await Promise.all([
      writeExcelToDisk(db).catch((e) => ({ error: e.message })),
      syncGoogleSheet(db).catch((e) => ({ synced: false, reason: e.message })),
    ]);

    res.json({ ok: true, syncedCount, errors, markedRepos: markedConfig.repos, excel, sheet });
  } catch (err) {
    next(err);
  }
});

app.post("/api/sync-sheet", async (req, res, next) => {
  try {
    await requireStaff(req, ["lead", "organiser"]);
    const db = getSupabaseAdmin();
    if (!db) return res.status(500).json({ error: "SUPABASE_SERVICE_ROLE_KEY is not set in .env" });
    const [excel, sheet] = await Promise.all([
      writeExcelToDisk(db).catch((e) => ({ error: e.message })),
      syncGoogleSheet(db),
    ]);
    res.json({ ok: true, excel, sheet });
  } catch (err) {
    next(err);
  }
});

app.all("/api/export-excel", async (req, res, next) => {
  try {
    if (req.method !== "GET" && req.method !== "POST") return res.status(405).json({ error: "Method not allowed" });
    await requireStaff(req, ["mentor", "lead", "organiser"]);
    const db = getSupabaseAdmin();
    if (!db) return res.status(500).json({ error: "SUPABASE_SERVICE_ROLE_KEY is not set in .env" });

    const buf = await generateExcelBuffer(db);
    res.setHeader("Content-Type", "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet");
    res.setHeader("Content-Disposition", 'attachment; filename="awoc-2027-github-activity.xlsx"');
    res.send(buf);
  } catch (err) {
    next(err);
  }
});

app.use((err, _req, res, _next) => {
  const status = err.status || 500;
  if (status >= 500) console.error(err);
  res.status(status).json({ error: err.message || "Internal server error" });
});

export default app;
