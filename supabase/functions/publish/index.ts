// "Publish leaderboard": a mentor lead makes every decided contribution public, rebuilds both
// leaderboards and posts the standings to #leaderboard on Discord.
import { admin, caller, handler, HttpError, json, SITE, staffRole } from "../_shared/util.ts";
import { postToLeaderboardChannel } from "../_shared/discord.ts";

Deno.serve(handler(async (req) => {
  const db = admin();
  const user = await caller(req, db);
  const role = await staffRole(db, user.id);
  if (role !== "lead" && role !== "organiser") throw new HttpError(403, "Only a mentor lead or organiser can publish.");
  const { data: rows, error } = await db.rpc("publish_leaderboard", { by_user: user.id });
  if (error) throw error;

  const lines: string[] = ["**AWoC 2027 leaderboard updated**"];
  for (const [t, title] of [["A", "Track A · Sponsor & Campus"], ["B", "Track B · GSoC"]]) {
    const { data } = await db.from("leaderboard").select("rank,login,points").eq("track", t).order("rank").limit(10);
    lines.push("", `__${title}__`, ...(data?.length ? data.map((r) => `${r.rank}. ${r.login} — ${r.points}`) : ["No approved contributions yet."]));
  }
  lines.push("", `Full standings: ${SITE()}/leaderboard`);
  const posted = await postToLeaderboardChannel(lines.join("\n"));
  return json({ rows, posted });
}));
