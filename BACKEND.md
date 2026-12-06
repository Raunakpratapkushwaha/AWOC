# AWoC 2027 tracking system: setup

The tracking system from the plan: GitHub sign-in, Unstop linking, Track A webhook and `/assign` bot, Track B checks, the sweep, mentor review and the leaderboard. All the code is in this repo. The site works without it: until the placeholders below are filled in, `/login` says sign-in opens on 25 Jan and `/leaderboard` says it goes live in February.

**Owner:** Discord/tooling owner. **Deadline:** working end to end for the dry run, 16–24 Jan 2027.

## What's where

| Part | Files |
| --- | --- |
| Pages | `login.html`, `dashboard.html`, `leaderboard.html`, `admin.html`, `rules.html`, `orgs.html` with `js/*.js` and `css/app.css` |
| Database: tables, security rules, scoring, review actions | `supabase/migrations/20261207000000_awoc_tracking.sql`, `20261207000300_github_activity.sql` |
| Eligible GSoC orgs (253, from Google's official lists) | `supabase/seed/orgs.sql`, `data/orgs.json`, rebuilt by `scripts/build_orgs.py` |
| Server functions | `supabase/functions/`: `link-account`, `sync-github`, `export-github-excel`, `submit-track-b`, `github-webhook`, `daily-sweep`, `unstop-import`, `publish` |
| GitHub App definition | `github-app/manifest.json` |

## Setup, in order

1. **Supabase project.** Create one (the free tier is enough). Install the CLI, then from this folder:
   ```
   supabase link --project-ref <project-ref>
   supabase db push
   psql "<connection string>" -f supabase/seed/orgs.sql
   ```
   Put the project URL and anon key in `js/config.js` (`supabaseUrl`, `supabaseAnonKey`). The anon key is meant to be public.

2. **GitHub sign-in.** On GitHub, create an OAuth App with the callback `https://<project-ref>.supabase.co/auth/v1/callback`. In Supabase: Authentication → Providers → GitHub, paste its client ID and secret. Under Authentication → URL Configuration, set the site URL to `https://awoc-site.vercel.app` and add `https://awoc-site.vercel.app/dashboard` to the redirect URLs.

3. **GitLab and Discord linking.** Create a gitlab.com application (scope `read_user`) and a Discord application (OAuth2), both with the same Supabase callback, and enable both providers. Turn on **Allow manual linking** (Authentication → Settings) so participants can add them to their GitHub account.

4. **GitHub App** for Track A and `/assign`. Edit `github-app/manifest.json` and replace `PLACEHOLDER-PROJECT-REF`. Register it under the club's GitHub organisation (Settings → Developer settings → GitHub Apps; the permissions are in the manifest). Set a webhook secret, download a private key, then install the App on the club's Track A repos. They're added to the tracked list automatically. Install it on sponsor repos when a sponsor signs, then mark those as sponsor repos:
   `update tracked_repos set kind = 'sponsor', sponsor = '<name>' where full_name = 'owner/repo';`

5. **Server settings and functions.**
   ```
   cp supabase/functions/.env.example supabase/functions/.env   # fill it in; never commit it
   supabase secrets set --env-file supabase/functions/.env
   supabase functions deploy
   ```

6. **Hourly sweep.** In the SQL editor, enable the `pg_cron` and `pg_net` extensions, then:
   ```sql
   select cron.schedule('awoc-sweep', '15 * * * *', $$
     select net.http_post(url := 'https://<project-ref>.supabase.co/functions/v1/daily-sweep',
       headers := '{"Content-Type": "application/json", "x-cron-secret": "<CRON_SECRET>"}'::jsonb) $$);
   ```
   Each run frees expired `/assign` claims, catches missed Track A merges and checks 25 participants for unsubmitted Track B PRs. That covers 600 participants a day within GitHub's search limit.

7. **Staff roles.** Invite each mentor or organiser by GitHub username, before or after they sign in; they get the role on their next sign-in at `/login#admin`:
   `insert into staff_invites (login, role, name) values ('github-username', 'mentor', 'Name');`
   (lower-case username; role `mentor`, `lead` or `organiser`). For someone who has already signed in, `supabase/seed/staff.sql` sets the role straight away.

8. **Issues.** Label every Track A issue `easy` or `hard`. The bot ignores `/assign` on unlabelled issues.

9. **Dry run (16–24 Jan).** Use club members on throwaway repos, and test every path: sign-in, Unstop matching, `/assign`, a Track B submission, a hand-applied change, a mentor decision, an L3 second approval, a publish, a dispute and a reopen.

## Placeholders still to fill

| Placeholder | Where | Why it's empty | Who |
| --- | --- | --- | --- |
| `supabaseUrl`, `supabaseAnonKey` | `js/config.js` | No Supabase project exists yet | Tooling owner |
| GitHub, GitLab and Discord OAuth apps | Supabase dashboard | Need the club's accounts and the project's callback URL | Tooling owner |
| GitHub App ID, private key, webhook secret; webhook URL | `supabase/functions/.env`, `github-app/manifest.json` | The App must be registered under the club's GitHub organisation | Tooling owner |
| `GITHUB_TOKEN`, `GITLAB_TOKEN`, `CRON_SECRET` | `supabase/functions/.env` | Tokens belong to a club account, not a person | Tooling owner |
| Discord bot token, server ID, role IDs, #leaderboard webhook | `supabase/functions/.env` | The Discord server and its roles aren't set up yet | Tooling owner |
| Mentors and organisers | `supabase/seed/staff.sql` | Mentor recruitment is still under way | Mentor coordinator |
| 35 orgs marked "Being confirmed" | `data/orgs-overrides.json`, then `python3 scripts/build_orgs.py` | Their code isn't on github.com or gitlab.com (GNOME, KDE, Python, Debian, …), so the GitHub or GitLab owners that count must be chosen by hand. Final list before 1 Feb. | Mentor coordinator |
| Unstop CSV column names | `UNSTOP_ID_COLUMN`, `UNSTOP_EMAIL_COLUMN` in `.env`, only if needed | We haven't seen an export yet; the import guesses the columns and says which it used | Unstop/logistics owner |
| `registerUrl`, `discordUrl`, `sponsorEmail`, social links | `js/config.js` | Unstop listing and Discord invite go live on 12 Dec | Event lead |

## Decisions in this build worth knowing

- **Unstop is imported by hand.** Unstop has no API, so "import the CSV each day" is an upload on `/admin` (lead or organiser). Each upload links waiting participants straight away.
- **GitLab means gitlab.com.** Sign-in linking works with one GitLab server, so self-hosted GitLab orgs (GNOME, VideoLAN) are among the 35 to confirm. The coordinator can map them to GitHub mirrors or leave them out.
- **Submissions close at the freeze** (1 Mar 00:00 IST). Mentors keep reviewing and handling disputes until 7 Mar.
- **Points always go through a mentor.** The size check only suggests a level. Track A PRs with no linked, labelled issue arrive with 0 suggested points and a flag, so a mentor confirms the 0.
- **Reopen** (lead or organiser, from a dispute) sends a decided contribution back to the queue, and the decision log records it.
- **Live GitHub activity, Google Sheet & Excel export.** On sign-in (`link-account`), manual refresh (`sync-github`), and the hourly `daily-sweep`, each participant's public repos and coding-window PRs (1–28 Feb 2027 IST) are synced into Postgres (`participant_github_stats`, `participant_public_repos`, `participant_github_prs`) and ranked live by merged PRs on `/leaderboard` (`github_leaderboard`). To enable the live Google Sheet, create a Google Cloud Service Account with the Google Sheets API enabled, share a Google Sheet as Editor with that service account email, and set `GOOGLE_SHEET_ID`, `GOOGLE_SERVICE_ACCOUNT_EMAIL`, and `GOOGLE_PRIVATE_KEY` in `supabase/functions/.env` via `supabase secrets set --env-file supabase/functions/.env`. Staff can also download a 3-sheet `.xlsx` workbook anytime from `/admin` (`export-github-excel`).
