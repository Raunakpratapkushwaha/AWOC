// /leaderboard: Top 10 + pinned signed-in participant's own rank & stats.
// Live GitHub PRs tab ranks strictly by merged PRs (1–28 Feb 2027 IST) and updates live on sync.
import { sb, configured, $, $$, esc, ist, say, call, header } from './app.js';

const session = await header();
const rows = $('#rows'), thead = $('#thead'), when = $('#when'), title = $('#boardTitle');
const myBody = $('#myRankBody'), myMsg = $('#myRankMsg'), refreshBtn = $('#refreshBtn');

let trackData = { A: [], B: [] };
let ghList = [];
let ghByUser = new Map();
let pubAt = null;
let activeTab = location.hash === '#track-a' ? 'A' : location.hash === '#track-b' ? 'B' : 'G';

const personCell = r => `<a href="https://github.com/${esc(r.login)}" target="_blank" rel="noopener">${r.avatar_url ? `<img src="${esc(r.avatar_url)}&s=56" alt="" loading="lazy">` : ''}${esc(r.name || r.login)}</a> <span class="small">@${esc(r.login)}</span>`;

function renderMine(t) {
  refreshBtn.classList.toggle('hide', !session || !configured);
  if (!configured) {
    myBody.innerHTML = '<p class="small">Sign-in and live tracking open with onboarding on 25 Jan 2027.</p>';
    return;
  }
  if (!session) {
    myBody.innerHTML = '<p class="small"><a href="/login">Sign in with GitHub</a> to see your own rank, public repos, and PR counts pinned here.</p>';
    return;
  }
  const uid = session.user.id;
  const g = ghByUser.get(uid);
  if (t === 'G') {
    if (!g) {
      myBody.innerHTML = '<p class="small">Your GitHub activity hasn’t been synced yet. Press <b>Refresh my stats</b> or open your <a href="/dashboard">dashboard</a>.</p>';
      return;
    }
    myBody.innerHTML = `<div class="stat-strip">
      <div class="stat-card gold"><span>Your Live Rank</span><b>#${g.rank}</b></div>
      <div class="stat-card"><span>Public Repos</span><b>${g.public_repos_count}</b></div>
      <div class="stat-card"><span>PRs Raised</span><b>${g.prs_raised_count}</b></div>
      <div class="stat-card"><span>PRs Merged</span><b>${g.prs_merged_count}</b></div>
    </div>
    <p class="small">Signed in as <b>@${esc(g.login)}</b> · Last synced ${ist(g.last_synced_at)} · Out of ${ghList.length} synced participant${ghList.length === 1 ? '' : 's'}.</p>`;
    return;
  }

  const r = trackData[t].find(x => x.user_id === uid);
  if (!r) {
    myBody.innerHTML = `<p class="small">You don’t have published points on Track ${t} yet.${g ? ` Your live GitHub stats: <b>${g.public_repos_count}</b> public repos · <b>${g.prs_raised_count}</b> PRs raised · <b>${g.prs_merged_count}</b> PRs merged.` : ''}</p>`;
    return;
  }
  myBody.innerHTML = `<div class="stat-strip">
    <div class="stat-card gold"><span>Your Track ${t} Rank</span><b>#${r.rank}</b></div>
    <div class="stat-card"><span>Points</span><b>${r.points}</b></div>
    <div class="stat-card"><span>Approved PRs</span><b>${r.approved}</b></div>
    <div class="stat-card"><span>GitHub Merged / Repos</span><b>${g ? `${g.prs_merged_count} / ${g.public_repos_count}` : '–'}</b></div>
  </div>`;
}

function show(t) {
  activeTab = t;
  $$('.tabs button').forEach(b => b.setAttribute('aria-selected', b.dataset.t === t));
  history.replaceState(null, '', t === 'A' ? '#track-a' : t === 'B' ? '#track-b' : '#github');

  if (t === 'G') {
    title.textContent = 'Top 10 · Live GitHub PRs';
    thead.innerHTML = '<tr><th scope="col">Rank</th><th scope="col">Participant</th><th scope="col" class="num">Public Repos</th><th scope="col" class="num">PRs Raised</th><th scope="col" class="num">PRs Merged</th></tr>';
    const top10 = ghList.slice(0, 10);
    when.textContent = ghList.length ? `${ghList.length} synced · Ranked by merged PRs (1–28 Feb 2027)` : '';
    rows.innerHTML = top10.length ? top10.map(r => `<tr class="${session?.user?.id === r.user_id ? 'me-row' : ''}">
        <td><span class="rank">${r.rank}</span></td>
        <td>${personCell(r)}</td>
        <td class="num">${r.public_repos_count}</td>
        <td class="num">${r.prs_raised_count}</td>
        <td class="num"><b>${r.prs_merged_count}</b></td></tr>`).join('')
      : `<tr><td colspan="5" class="small">${configured ? 'No participants synced yet. Sign in with GitHub to appear here.' : 'Live GitHub tracking opens with onboarding on 25 Jan 2027.'}</td></tr>`;
  } else {
    title.textContent = `Top 10 · Track ${t}`;
    thead.innerHTML = '<tr><th scope="col">Rank</th><th scope="col">Participant</th><th scope="col" class="num">Public Repos</th><th scope="col" class="num">PRs Raised</th><th scope="col" class="num">PRs Merged</th><th scope="col" class="num">Approved</th><th scope="col" class="num">Points</th></tr>';
    const top10 = trackData[t].slice(0, 10);
    when.textContent = pubAt ? `Last published ${ist(pubAt)}` : '';
    rows.innerHTML = top10.length ? top10.map(r => {
      const g = ghByUser.get(r.user_id);
      return `<tr class="${session?.user?.id === r.user_id ? 'me-row' : ''}">
        <td><span class="rank">${r.rank}</span></td>
        <td>${personCell(r)}</td>
        <td class="num">${g ? g.public_repos_count : '–'}</td>
        <td class="num">${g ? g.prs_raised_count : '–'}</td>
        <td class="num">${g ? g.prs_merged_count : '–'}</td>
        <td class="num">${r.approved}</td>
        <td class="num"><b>${r.points}</b></td></tr>`;
    }).join('')
      : `<tr><td colspan="7" class="small">${configured ? 'No approved contributions published yet. Standings appear after the first review pass in February.' : 'The leaderboard goes live during the coding period, 1–28 Feb 2027.'}</td></tr>`;
  }
  renderMine(t);
}

async function loadAll() {
  if (!configured) return show(activeTab);
  const [{ data: gh, error: ghErr }, { data: lb, error: lbErr }, { data: pub }] = await Promise.all([
    sb.from('github_leaderboard').select('*').order('rank'),
    sb.from('leaderboard').select('*').order('rank'),
    sb.from('publishes').select('published_at').order('published_at', { ascending: false }).limit(1),
  ]);
  if (ghErr || lbErr) {
    when.textContent = 'Couldn’t load the leaderboard: ' + (ghErr?.message || lbErr?.message);
  } else {
    ghList = gh || [];
    ghByUser = new Map(ghList.map(r => [r.user_id, r]));
    trackData = { A: [], B: [] };
    for (const r of lb || []) trackData[r.track].push(r);
    pubAt = pub?.[0]?.published_at ?? null;
  }
  show(activeTab);
}

$$('.tabs button').forEach(b => b.addEventListener('click', () => show(b.dataset.t)));

refreshBtn.addEventListener('click', async () => {
  if (!session) return;
  refreshBtn.disabled = true;
  say(myMsg, 'Syncing your public repos and PRs from GitHub…');
  try {
    const res = await call('sync-github', session.provider_token ? { provider_token: session.provider_token } : {});
    say(myMsg, `Synced: ${res.stats.public_repos_count} public repos · ${res.stats.prs_raised_count} PRs raised · ${res.stats.prs_merged_count} PRs merged.`, 'ok');
    await loadAll();
  } catch (e) {
    say(myMsg, esc(e.message), 'err');
  }
  refreshBtn.disabled = false;
});

loadAll();
