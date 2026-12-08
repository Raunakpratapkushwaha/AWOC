// CLI sync runner:
//   npm run sync                        -> syncs all participants in Supabase + writes Excel + updates Google Sheet
//   npm run sync -- --user <gh_login>   -> dry-run / test sync for one GitHub username against marked repos
import { getSupabaseAdmin, getWindowConfig } from "./lib/config.js";
import { writeExcelToDisk } from "./lib/excel.js";
import { syncParticipantGitHub } from "./lib/githubSync.js";
import { loadMarkedRepoConfig } from "./lib/markedRepos.js";
import { syncGoogleSheet } from "./lib/sheets.js";

const args = process.argv.slice(2);
const userFlag = args.indexOf("--user");
const singleUser = userFlag >= 0 ? args[userFlag + 1] : null;
const saveFlag = args.includes("--save");

async function main() {
  const db = getSupabaseAdmin();
  const marked = await loadMarkedRepoConfig(db);
  const win = getWindowConfig();

  console.log(`Marked repos (${marked.repos.length}):`, marked.repos.join(", ") || "(none)");
  console.log(`Include GSoC orgs: ${marked.includeGSoCOrgs}`);
  console.log(`PR date window: ${win.enabled ? `${win.startIso} .. ${win.endIso}` : "DISABLED (all-time)"}`);

  if (singleUser) {
    const res = await syncParticipantGitHub(
      null,
      { user_id: `cli-${singleUser.toLowerCase()}`, github_id: 0, github_login: singleUser },
      { markedConfig: marked, persistCache: saveFlag },
    );
    console.log("\nResult for @" + singleUser + ":");
    console.log(JSON.stringify(res.stats, null, 2));
    console.log(`Matched marked PRs (${res.markedPrs.length}):`);
    for (const pr of res.markedPrs) {
      console.log(`  - [${pr.state}] ${pr.repo_full_name} #${pr.pr_number}: ${pr.title} (${pr.pr_url})`);
    }
    if (saveFlag) {
      const excel = await writeExcelToDisk(null);
      console.log("\nSaved to cache & Excel:", excel.path, excel.rows);
    }
    return;
  }

  if (!db) {
    throw new Error("SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY must be set in .env to sync all participants.");
  }

  const { data: participants, error } = await db
    .from("participants")
    .select("user_id,github_id,github_login,name,avatar_url")
    .order("created_at", { ascending: true });
  if (error) throw error;

  console.log(`\nSyncing ${participants.length} participant(s)...`);
  for (const p of participants) {
    const r = await syncParticipantGitHub(db, p, { markedConfig: marked });
    console.log(
      `  @${p.github_login}: ${r.stats.public_repos_count} public repos, ${r.stats.matched_repos_count} marked matched, ${r.stats.prs_raised_count} PRs raised, ${r.stats.prs_merged_count} PRs merged`,
    );
  }

  const excel = await writeExcelToDisk(db);
  console.log("\nExcel written:", excel.path, excel.rows);

  const sheet = await syncGoogleSheet(db);
  console.log("Google Sheet:", sheet);
}

main().catch((err) => {
  console.error("Sync failed:", err.message);
  process.exit(1);
});
