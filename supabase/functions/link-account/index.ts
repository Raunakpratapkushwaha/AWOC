// Called by the dashboard after every sign-in or account link.
// Saves the participant (by numeric GitHub id), links Unstop by verified email or a typed Unstop ID,
// picks up linked GitLab/Discord identities and gives Discord roles.
import { admin, caller, handler, HttpError, json } from "../_shared/util.ts";
import { gh } from "../_shared/github.ts";
import { grantRoles } from "../_shared/discord.ts";
import { syncParticipantGitHub } from "../_shared/github_sync.ts";
import { syncGoogleSheet } from "../_shared/sheets.ts";

Deno.serve(handler(async (req) => {
  const db = admin();
  const user = await caller(req, db);
  const body = await req.json().catch(() => ({}));

  const ids = user.identities ?? [];
  const github = ids.find((i) => i.provider === "github");
  if (!github) throw new HttpError(400, "Sign in with GitHub first");
  const gd: any = github.identity_data ?? {};
  const githubId = Number(gd.provider_id ?? gd.sub ?? github.id);
  const gitlab = ids.find((i) => i.provider === "gitlab");
  const discord = ids.find((i) => i.provider === "discord");

  // verified emails straight from GitHub, while we still hold the sign-in token
  let emails = [user.email].filter(Boolean).map((e) => e!.toLowerCase());
  if (typeof body.provider_token === "string" && body.provider_token) {
    const list = await gh("/user/emails", body.provider_token).catch(() => null);
    if (Array.isArray(list)) emails = list.filter((e: any) => e.verified).map((e: any) => e.email.toLowerCase());
  }
  // the username can change mid-event: always refresh it from the id
  const profile = await gh(`/user/${githubId}`).catch(() => null);

  const { data: before } = await db.from("participants").select("*").eq("user_id", user.id).maybeSingle();
  const row = {
    user_id: user.id,
    github_id: githubId,
    github_login: profile?.login ?? gd.user_name ?? gd.preferred_username,
    name: profile?.name ?? gd.full_name ?? gd.name ?? null,
    avatar_url: profile?.avatar_url ?? gd.avatar_url ?? null,
    email: emails[0] ?? before?.email ?? null,
    emails: [...new Set([...(before?.emails ?? []), ...emails])],
    gitlab_id: gitlab ? Number((gitlab.identity_data as any)?.provider_id ?? gitlab.id) : null,
    gitlab_login: gitlab ? ((gitlab.identity_data as any)?.user_name ?? (gitlab.identity_data as any)?.preferred_username ?? null) : null,
    discord_id: discord ? String((discord.identity_data as any)?.provider_id ?? discord.id) : null,
    updated_at: new Date().toISOString(),
  };
  const up = await db.from("participants").upsert(row).select().single();
  if (up.error) {
    if (up.error.code === "23505") throw new HttpError(409, "That GitHub, GitLab or Discord account is already linked to another participant. Contact the organisers.");
    throw up.error;
  }
  let p = up.data;
  let message: string | null = null;

  // Unstop: one registration per GitHub account, and one GitHub account per registration
  if (!p.unstop_id) {
    const typed = typeof body.unstop_id === "string" ? body.unstop_id.trim() : "";
    let candidates: string[] = [];
    if (typed) {
      const { data: reg } = await db.from("unstop_registrations").select("unstop_id").eq("unstop_id", typed).maybeSingle();
      if (!reg) message = "We can't find that Unstop ID yet. Registrations are imported once a day, so try again tomorrow, and check the ID on your Unstop registration.";
      else candidates = [reg.unstop_id];
    } else if (p.emails.length) {
      const { data: regs } = await db.from("unstop_registrations").select("unstop_id").in("email", p.emails);
      candidates = (regs ?? []).map((r) => r.unstop_id);
    }
    for (const id of candidates) {
      const { data: holder } = await db.from("participants").select("user_id").eq("unstop_id", id).maybeSingle();
      if (!holder) {
        const linked = await db.from("participants").update({ unstop_id: id }).eq("user_id", user.id).select().single();
        if (!linked.error) { p = linked.data; message = null; break; }
      } else if (holder.user_id !== user.id) {
        const { data: open } = await db.from("link_conflicts").select("id").eq("user_id", user.id).eq("unstop_id", id).is("resolved_at", null).maybeSingle();
        if (!open) {
          await db.from("link_conflicts").insert({ user_id: user.id, unstop_id: id, held_by: holder.user_id,
            reason: typed ? "Typed an Unstop ID already linked to another GitHub account" : "Verified email matches a registration already linked to another GitHub account" });
        }
        message = "That Unstop registration is already linked to another GitHub account, so we've sent it to the organisers to check.";
      }
    }
  }

  // Discord roles, once per change of tracks
  let discordNote: string | null = null;
  if (p.discord_id && !p.discord_synced) {
    if (await grantRoles(p.discord_id, p.tracks ?? [])) {
      await db.from("participants").update({ discord_synced: true }).eq("user_id", user.id);
      p.discord_synced = true;
    } else discordNote = "Join the AWoC Discord server first, then press Sync roles.";
  }

  const { data: conflict } = await db.from("link_conflicts").select("id").eq("user_id", user.id).is("resolved_at", null).limit(1).maybeSingle();

  // Sync participant's public GitHub repos & coding-window PRs on sign-in (throttled to every 5 mins unless forced)
  let { data: githubStats } = await db.from("participant_github_stats").select("*").eq("user_id", user.id).maybeSingle();
  const stale = !githubStats || (Date.now() - Date.parse(githubStats.last_synced_at) > 5 * 60 * 1000);
  if (stale || body.force_github_sync) {
    try {
      const token = typeof body.provider_token === "string" && body.provider_token ? body.provider_token : null;
      githubStats = await syncParticipantGitHub(db, p, token);
      await syncGoogleSheet(db).catch((e) => console.error("Google Sheet sync failed:", e));
    } catch (e) {
      console.error("GitHub activity sync failed:", e);
    }
  }

  return json({ participant: p, message, discordNote, conflictPending: !!conflict, githubStats });
}));
