// Syncs GitHub public repos & coding-window PRs (1–28 Feb 2027 IST) and updates the live Google Sheet.
// Participants can refresh their own stats; mentor leads and organisers can sync all participants or just the sheet.
import { admin, caller, handler, HttpError, json, sleep, staffRole } from "../_shared/util.ts";
import { syncParticipantGitHub } from "../_shared/github_sync.ts";
import { syncGoogleSheet } from "../_shared/sheets.ts";

Deno.serve(handler(async (req) => {
  const db = admin();
  const user = await caller(req, db);
  const body = await req.json().catch(() => ({}));

  if (body.all || body.sheet_only) {
    const role = await staffRole(db, user.id);
    if (role !== "lead" && role !== "organiser") {
      throw new HttpError(403, "Only a mentor lead or organiser can run a full sync.");
    }
    let syncedCount = 0;
    if (body.all) {
      const { data: allParticipants, error } = await db
        .from("participants")
        .select("user_id,github_id,github_login,name,avatar_url")
        .order("created_at", { ascending: true });
      if (error) throw error;
      for (const p of allParticipants ?? []) {
        await syncParticipantGitHub(db, p);
        syncedCount++;
        await sleep(4100); // stay within GitHub's 30 search requests/min limit
      }
    }
    const sheet = await syncGoogleSheet(db);
    return json({ ok: true, syncedCount, sheet });
  }

  const { data: p } = await db
    .from("participants")
    .select("user_id,github_id,github_login,name,avatar_url")
    .eq("user_id", user.id)
    .maybeSingle();
  if (!p) throw new HttpError(400, "Sign in and open your dashboard first.");

  const token = typeof body.provider_token === "string" && body.provider_token ? body.provider_token : null;
  const stats = await syncParticipantGitHub(db, p, token);
  const sheet = await syncGoogleSheet(db).catch((e) => ({ synced: false, reason: String(e) }));
  return json({ ok: true, stats, sheet });
}));
