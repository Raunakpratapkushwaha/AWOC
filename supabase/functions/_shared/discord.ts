// Discord: participant and track roles via the bot, and leaderboard posts via a channel webhook.
// Every value is optional; without them these calls do nothing.

export async function grantRoles(discordId: string, tracks: string[]): Promise<boolean> {
  const token = Deno.env.get("DISCORD_BOT_TOKEN"), guild = Deno.env.get("DISCORD_GUILD_ID");
  if (!token || !guild) return false;
  const roles = [
    Deno.env.get("DISCORD_ROLE_PARTICIPANT"),
    tracks.includes("A") ? Deno.env.get("DISCORD_ROLE_TRACK_A") : undefined,
    tracks.includes("B") ? Deno.env.get("DISCORD_ROLE_TRACK_B") : undefined,
  ].filter(Boolean);
  for (const role of roles) {
    const r = await fetch(`https://discord.com/api/v10/guilds/${guild}/members/${discordId}/roles/${role}`, {
      method: "PUT", headers: { Authorization: `Bot ${token}`, "X-Audit-Log-Reason": "AWoC account linked" },
    });
    if (!r.ok) return false; // usually: they haven't joined the server yet
  }
  return true;
}

export async function postToLeaderboardChannel(content: string): Promise<boolean> {
  const url = Deno.env.get("DISCORD_LEADERBOARD_WEBHOOK");
  if (!url) return false;
  const r = await fetch(url, {
    method: "POST", headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ content, allowed_mentions: { parse: [] } }),
  });
  return r.ok;
}
