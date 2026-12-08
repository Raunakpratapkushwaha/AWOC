import express from "express";
import { getEnv, getSupabaseAdmin, getSupabaseForToken, getSupabasePublic, getWindowConfig } from "./lib/config.js";
import { generateExcelBuffer, writeExcelToDisk } from "./lib/excel.js";
import { syncParticipantGitHub } from "./lib/githubSync.js";
import {
  loadMarkedRepoConfig,
  normalizeRepo,
  readLocalMarkedFile,
  writeLocalMarkedFile,
} from "./lib/markedRepos.js";
import { syncGoogleSheet } from "./lib/sheets.js";
import { deleteUserActivityCache, getUserActivityCache, loadActivitySnapshot, loadAllGitHubStats, saveUserActivityCache } from "./lib/store.js";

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
  return { user: data.user, token };
}

async function requireUser(req) {
  const res = await getOptionalUser(req);
  if (!res) {
    const err = new Error("Please sign in again.");
    err.status = 401;
    throw err;
  }
  return res;
}

async function requireStaff(req, allowedRoles = ["mentor", "lead", "organiser"]) {
  const { user, token } = await requireUser(req);
  const db = getSupabaseAdmin() || getSupabaseForToken(token) || getReadClient();
  const { data, error } = await db.from("staff").select("role").eq("user_id", user.id).maybeSingle();
  if (error) throw error;
  if (!data || !allowedRoles.includes(data.role)) {
    const err = new Error("Only authorised mentors or organisers can perform this action.");
    err.status = 403;
    throw err;
  }
  return { user, token, role: data.role };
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
    const { user, token } = await requireStaff(req, ["lead", "organiser"]);
    const db = getSupabaseAdmin() || getSupabaseForToken(token);

    const repo = req.body?.repo ? normalizeRepo(req.body.repo) : "";
    if (req.body?.repo && !repo.includes("/")) {
      return res.status(400).json({ error: "Enter a repository as owner/repo or a GitHub URL." });
    }

    const fileCfg = readLocalMarkedFile();
    if (typeof req.body?.includeGSoCOrgs === "boolean") {
      fileCfg.includeGSoCOrgs = req.body.includeGSoCOrgs;
    }
    if (typeof req.body?.includeSupabaseTrackedRepos === "boolean") {
      fileCfg.includeSupabaseTrackedRepos = req.body.includeSupabaseTrackedRepos;
    }
    if (repo) {
      if (!fileCfg.repos.includes(repo)) fileCfg.repos.push(repo);
      if (db) {
        const { error } = await db
          .from("marked_repos")
          .upsert({ full_name: repo, label: req.body?.label || null, active: true, added_by: user.id });
        if (error && !/schema cache|does not exist/i.test(error.message)) throw error;
      }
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
    const { token } = await requireStaff(req, ["lead", "organiser"]);
    const db = getSupabaseAdmin() || getSupabaseForToken(token);

    const repo = normalizeRepo(req.body?.repo || req.query?.repo);
    if (!repo.includes("/")) return res.status(400).json({ error: "Missing owner/repo." });

    const fileCfg = readLocalMarkedFile();
    fileCfg.repos = fileCfg.repos.filter((r) => r !== repo);
    try {
      writeLocalMarkedFile(fileCfg);
    } catch (_) {
      // Ignore on read-only serverless fs
    }

    if (db) {
      const { error } = await db.from("marked_repos").update({ active: false }).eq("full_name", repo);
      if (error && !/schema cache|does not exist/i.test(error.message)) throw error;
    }

    const updated = await loadMarkedRepoConfig(db);
    res.json({ ok: true, ...updated });
  } catch (err) {
    next(err);
  }
});

/* ---------- Admin participant monitoring & editing ---------- */
app.get("/api/admin/participants", async (req, res, next) => {
  try {
    const { token } = await requireStaff(req, ["mentor", "lead", "organiser"]);
    const db = getSupabaseAdmin() || getSupabaseForToken(token);
    const [snap, marked] = await Promise.all([loadActivitySnapshot(db), loadMarkedRepoConfig(db)]);

    const statsByUser = new Map(snap.stats.map((s) => [s.user_id, s]));
    const partByUser = new Map(snap.participants.map((p) => [p.user_id, p]));
    const allIds = new Set([...statsByUser.keys(), ...partByUser.keys()]);

    const rankedStats = rankStats(snap.stats);
    const rankByUser = new Map(rankedStats.map((r) => [r.user_id, r.rank]));

    const participants = [...allIds].map((uid) => {
      const p = partByUser.get(uid) || {};
      const s = statsByUser.get(uid) || {};
      return {
        user_id: uid,
        rank: rankByUser.get(uid) ?? null,
        github_id: p.github_id ?? s.github_id ?? null,
        github_login: p.github_login ?? s.github_login ?? "",
        name: p.name ?? s.name ?? null,
        avatar_url: p.avatar_url ?? s.avatar_url ?? null,
        email: p.email ?? null,
        unstop_id: p.unstop_id ?? null,
        tracks: Array.isArray(p.tracks) ? p.tracks : [],
        public_repos_count: s.public_repos_count ?? 0,
        matched_repos_count: s.matched_repos_count ?? 0,
        matched_repos: Array.isArray(s.matched_repos) ? s.matched_repos : [],
        prs_raised_count: s.prs_raised_count ?? 0,
        prs_merged_count: s.prs_merged_count ?? 0,
        last_synced_at: s.last_synced_at ?? null,
        created_at: p.created_at ?? null,
      };
    });

    participants.sort((a, b) => {
      if (a.rank != null && b.rank != null) return a.rank - b.rank;
      if (a.rank != null) return -1;
      if (b.rank != null) return 1;
      return String(a.github_login).localeCompare(String(b.github_login));
    });

    res.json({ participants, markedRepos: marked.repos });
  } catch (err) {
    next(err);
  }
});

app.get("/api/admin/participants/:userId", async (req, res, next) => {
  try {
    const { token } = await requireStaff(req, ["mentor", "lead", "organiser"]);
    const db = getSupabaseAdmin() || getSupabaseForToken(token);
    const uid = req.params.userId;
    const cached = getUserActivityCache(uid);

    let participant = cached.participant;
    let stats = cached.stats;
    let repos = cached.repos;
    let prs = cached.prs;
    let contributions = [];

    if (db) {
      const [pRes, sRes, rRes, prRes, cRes] = await Promise.all([
        db.from("participants").select("*").eq("user_id", uid).maybeSingle(),
        db.from("participant_github_stats").select("*").eq("user_id", uid).maybeSingle(),
        db.from("participant_public_repos").select("*").eq("user_id", uid).order("stargazers_count", { ascending: false }),
        db.from("participant_github_prs").select("*").eq("user_id", uid).order("is_merged", { ascending: false }).order("created_at_gh", { ascending: false }),
        db.from("contributions").select("id,track,url,title,repo,stage,points,created_at").eq("user_id", uid).order("created_at", { ascending: false }),
      ]);
      if (!pRes.error && pRes.data) participant = pRes.data;
      if (!sRes.error && sRes.data) stats = sRes.data;
      if (!rRes.error && Array.isArray(rRes.data)) repos = rRes.data;
      if (!prRes.error && Array.isArray(prRes.data)) prs = prRes.data;
      if (!cRes.error && Array.isArray(cRes.data)) contributions = cRes.data;
    }

    if (!participant && !stats) return res.status(404).json({ error: "Participant not found." });
    res.json({ participant, stats, repos, prs, contributions });
  } catch (err) {
    next(err);
  }
});

app.patch("/api/admin/participants/:userId", async (req, res, next) => {
  try {
    const { token } = await requireStaff(req, ["lead", "organiser"]);
    const db = getSupabaseAdmin() || getSupabaseForToken(token);
    const uid = req.params.userId;
    const body = req.body || {};
    const cached = getUserActivityCache(uid);

    let currentP = cached.participant;
    let currentS = cached.stats;
    if (db) {
      const [pRes, sRes] = await Promise.all([
        db.from("participants").select("*").eq("user_id", uid).maybeSingle(),
        db.from("participant_github_stats").select("*").eq("user_id", uid).maybeSingle(),
      ]);
      if (!pRes.error && pRes.data) currentP = pRes.data;
      if (!sRes.error && sRes.data) currentS = sRes.data;
    }

    if (!currentP && !currentS) return res.status(404).json({ error: "Participant not found." });

    const cleanInt = (v, fallback) => {
      if (v === undefined || v === null || v === "") return fallback;
      const n = Number(v);
      if (!Number.isFinite(n) || n < 0) throw Object.assign(new Error("Counts must be non-negative numbers."), { status: 400 });
      return Math.floor(n);
    };

    const nextTracks = Array.isArray(body.tracks)
      ? [...new Set(body.tracks.filter((t) => t === "A" || t === "B"))]
      : (currentP?.tracks ?? []);
    const nextName = body.name !== undefined ? (String(body.name).trim() || null) : (currentP?.name ?? currentS?.name ?? null);
    const nextEmail = body.email !== undefined ? (String(body.email).trim().toLowerCase() || null) : (currentP?.email ?? null);
    const nextUnstop = body.unstop_id !== undefined ? (String(body.unstop_id).trim() || null) : (currentP?.unstop_id ?? null);

    const nextMatchedRepos = Array.isArray(body.matched_repos)
      ? [...new Set(body.matched_repos.map(normalizeRepo).filter((r) => r.includes("/")))]
      : typeof body.matched_repos === "string"
        ? [...new Set(body.matched_repos.split(",").map(normalizeRepo).filter((r) => r.includes("/")))]
        : (currentS?.matched_repos ?? []);

    const nextStats = {
      user_id: uid,
      github_id: currentP?.github_id ?? currentS?.github_id ?? 0,
      github_login: currentP?.github_login ?? currentS?.github_login ?? "",
      name: nextName,
      avatar_url: currentP?.avatar_url ?? currentS?.avatar_url ?? null,
      public_repos_count: cleanInt(body.public_repos_count, currentS?.public_repos_count ?? 0),
      matched_repos_count: body.matched_repos_count !== undefined
        ? cleanInt(body.matched_repos_count, nextMatchedRepos.length)
        : (body.matched_repos !== undefined ? nextMatchedRepos.length : (currentS?.matched_repos_count ?? 0)),
      matched_repos: nextMatchedRepos,
      prs_raised_count: cleanInt(body.prs_raised_count, currentS?.prs_raised_count ?? 0),
      prs_merged_count: cleanInt(body.prs_merged_count, currentS?.prs_merged_count ?? 0),
      last_synced_at: currentS?.last_synced_at ?? new Date().toISOString(),
    };

    const nextParticipant = {
      ...(currentP || {}),
      user_id: uid,
      github_id: nextStats.github_id,
      github_login: nextStats.github_login,
      name: nextName,
      email: nextEmail,
      unstop_id: nextUnstop,
      tracks: nextTracks,
      updated_at: new Date().toISOString(),
    };

    if (db && currentP) {
      const { error: pErr } = await db
        .from("participants")
        .update({ name: nextName, email: nextEmail, unstop_id: nextUnstop, tracks: nextTracks, updated_at: nextParticipant.updated_at })
        .eq("user_id", uid);
      if (pErr) {
        if (pErr.code === "23505") return res.status(409).json({ error: "That Unstop ID is already linked to another participant." });
        throw pErr;
      }
    }

    if (db) {
      const { error: sErr } = await db.from("participant_github_stats").upsert(nextStats, { onConflict: "user_id" });
      if (sErr && /matched_repos/i.test(sErr.message)) {
        const { matched_repos_count: _c, matched_repos: _r, ...legacy } = nextStats;
        const { error: sErr2 } = await db.from("participant_github_stats").upsert(legacy, { onConflict: "user_id" });
        if (sErr2 && !/schema cache|does not exist/i.test(sErr2.message)) throw sErr2;
      } else if (sErr && !/schema cache|does not exist/i.test(sErr.message)) {
        throw sErr;
      }
    }

    saveUserActivityCache(uid, { participant: nextParticipant, stats: nextStats });
    const [excel, sheet] = await Promise.all([
      writeExcelToDisk(db).catch((e) => ({ error: e.message })),
      syncGoogleSheet(db).catch((e) => ({ synced: false, reason: e.message })),
    ]);

    res.json({ ok: true, participant: nextParticipant, stats: nextStats, excel, sheet });
  } catch (err) {
    next(err);
  }
});

app.post("/api/admin/participants/:userId/sync", async (req, res, next) => {
  try {
    const { token } = await requireStaff(req, ["lead", "organiser"]);
    const db = getSupabaseAdmin() || getSupabaseForToken(token);
    const uid = req.params.userId;
    const cached = getUserActivityCache(uid);

    let participant = cached.participant;
    if (db) {
      const { data } = await db.from("participants").select("*").eq("user_id", uid).maybeSingle();
      if (data) participant = data;
      else if (!participant) {
        const { data: st } = await db.from("participant_github_stats").select("*").eq("user_id", uid).maybeSingle();
        if (st) participant = st;
      }
    }
    if (!participant?.github_login) return res.status(404).json({ error: "Participant GitHub login not found." });

    const result = await syncParticipantGitHub(db, participant);
    const [excel, sheet] = await Promise.all([
      writeExcelToDisk(db).catch((e) => ({ error: e.message })),
      syncGoogleSheet(db).catch((e) => ({ synced: false, reason: e.message })),
    ]);

    res.json({ ok: true, stats: result.stats, repos: result.repos, prs: result.prs, excel, sheet });
  } catch (err) {
    next(err);
  }
});

app.delete("/api/admin/participants/:userId", async (req, res, next) => {
  try {
    const { token } = await requireStaff(req, ["lead", "organiser"]);
    const db = getSupabaseAdmin() || getSupabaseForToken(token);
    const uid = req.params.userId;

    if (db) {
      for (const tbl of ["participant_github_prs", "participant_public_repos", "participant_github_stats"]) {
        const { error } = await db.from(tbl).delete().eq("user_id", uid);
        if (error && !/schema cache|does not exist/i.test(error.message)) throw error;
      }
    }
    deleteUserActivityCache(uid);

    const [excel, sheet] = await Promise.all([
      writeExcelToDisk(db).catch((e) => ({ error: e.message })),
      syncGoogleSheet(db).catch((e) => ({ synced: false, reason: e.message })),
    ]);

    res.json({ ok: true, excel, sheet });
  } catch (err) {
    next(err);
  }
});

app.get("/api/leaderboard", async (req, res, next) => {
  try {
    const db = getReadClient();
    const [authRes, marked, statsRows, lbRes, pubRes] = await Promise.all([
      getOptionalUser(req),
      loadMarkedRepoConfig(db),
      loadAllGitHubStats(db),
      db ? db.from("leaderboard").select("*").order("rank") : Promise.resolve({ data: [] }),
      db ? db.from("publishes").select("published_at").order("published_at", { ascending: false }).limit(1) : Promise.resolve({ data: [] }),
    ]);

    const user = authRes?.user ?? null;
    const ranked = rankStats(statsRows ?? []);
    const mineGithub = user ? ranked.find((r) => r.user_id === user.id) ?? null : null;

    const lbRows = !lbRes.error && Array.isArray(lbRes.data) ? lbRes.data : [];
    const trackA = lbRows.filter((r) => r.track === "A");
    const trackB = lbRows.filter((r) => r.track === "B");

    res.json({
      github: {
        top10: ranked.slice(0, 10),
        total: ranked.length,
        mine: mineGithub,
        statsByUser: Object.fromEntries(ranked.map((r) => [r.user_id, r])),
      },
      tracks: {
        A: { top10: trackA.slice(0, 10), rows: trackA, total: trackA.length, mine: user ? trackA.find((r) => r.user_id === user.id) ?? null : null },
        B: { top10: trackB.slice(0, 10), rows: trackB, total: trackB.length, mine: user ? trackB.find((r) => r.user_id === user.id) ?? null : null },
        publishedAt: !pubRes.error ? (pubRes.data?.[0]?.published_at ?? null) : null,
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
    const { user, token } = await requireUser(req);
    const adminDb = getSupabaseAdmin();
    const readDb = adminDb || getSupabaseForToken(token);

    let participant = null;
    if (readDb) {
      const { data } = await readDb
        .from("participants")
        .select("user_id,github_id,github_login,name,avatar_url,unstop_id,email,tracks")
        .eq("user_id", user.id)
        .maybeSingle();
      participant = data;
    }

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
      if (adminDb) {
        const { error: upErr } = await adminDb.from("participants").upsert(newRow, { onConflict: "user_id" });
        if (upErr) throw upErr;
      }
      participant = newRow;
    }

    const result = await syncParticipantGitHub(adminDb, participant, {
      providerToken: typeof req.body?.provider_token === "string" ? req.body.provider_token : null,
    });

    const [excel, sheet] = await Promise.all([
      writeExcelToDisk(adminDb).catch((e) => ({ error: e.message })),
      syncGoogleSheet(adminDb).catch((e) => ({ synced: false, reason: e.message })),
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
    const staffAuth = hasCron ? null : await requireStaff(req, ["lead", "organiser"]);

    const db = getSupabaseAdmin() || (staffAuth ? getSupabaseForToken(staffAuth.token) : null);
    const markedConfig = await loadMarkedRepoConfig(db);

    const snap = await loadActivitySnapshot(db);
    const byUser = new Map();
    for (const s of snap.stats) {
      if (s.github_login) byUser.set(s.user_id, { user_id: s.user_id, github_id: s.github_id, github_login: s.github_login, name: s.name, avatar_url: s.avatar_url });
    }
    for (const p of snap.participants) {
      if (p.github_login) byUser.set(p.user_id, { ...(byUser.get(p.user_id) || {}), ...p });
    }
    const allParticipants = [...byUser.values()];

    let syncedCount = 0;
    const errors = [];
    for (const p of allParticipants) {
      try {
        await syncParticipantGitHub(db, p, { markedConfig });
        syncedCount++;
      } catch (e) {
        errors.push({ login: p.github_login, error: e.message });
      }
      if (allParticipants.length > 5) await sleep(2200);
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
    const { token } = await requireStaff(req, ["lead", "organiser"]);
    const db = getSupabaseAdmin() || getSupabaseForToken(token);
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
    const { token } = await requireStaff(req, ["mentor", "lead", "organiser"]);
    const db = getSupabaseAdmin() || getSupabaseForToken(token);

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
