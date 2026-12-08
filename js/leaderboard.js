// /leaderboard: Top 10 (or Show all) + search + Live/Official mode + pinned signed-in participant's rank & stats.
// Prefers Node.js /api/leaderboard (with automatic fallback to Supabase if hosted statically).
import { sb, configured, $, $$, esc, ist, say, call, api, header } from './app.js';

const session = await header();
const rows = $('#rows'), thead = $('#thead'), when = $('#when'), title = $('#boardTitle');
const myBody = $('#myRankBody'), myMsg = $('#myRankMsg'), refreshBtn = $('#refreshBtn'), markedInfo = $('#markedInfo');
const modeSel = $('#modeSel'), searchInput = $('#searchInput'), limitBtn = $('#limitBtn');

let trackData = { A: [], B: [] };
let ghList = [];
let ghByUser = new Map();
let trackByUser = new Map();
let pubAt = null;
let markedRepos = [];
let includeGSoCOrgs = false;
let windowCfg = { enabled: true };
let activeTab = location.hash === '#track-a' ? 'A' : location.hash === '#track-b' ? 'B' : 'G';
let mode = modeSel?.value || 'live';
let showAll = false;
let searchTerm = '';

const personCell = r => `<a href="https://github.com/${esc(r.login)}" target="_blank" rel="noopener">${r.avatar_url ? `<img src="${esc(r.avatar_url)}&s=56" alt="" loading="lazy">` : ''}${esc(r.name || r.login)}</a> <span class="small">@${esc(r.login)}</span>`;

function indexTracks() {
  trackByUser = new Map();
  for (const t of ['A', 'B']) {
    for (const r of trackData[t]) {
      const prev = trackByUser.get(r.user_id) || { user_id: r.user_id, login: r.login, name: r.name, avatar_url: r.avatar_url, A: null, B: null, approved: 0 };
      prev[t] = r;
      prev.approved += r.approved || 0;
      trackByUser.set(r.user_id, prev);
    }
  }
}

function formatVerifiedPts(u) {
  if (!u) return '–';
  const parts = [];
  if (u.A) parts.push(`A:${u.A.points}`);
  if (u.B) parts.push(`B:${u.B.points}`);
  return parts.length ? parts.join(' · ') : '–';
}

function renderMarkedSummary() {
  if (activeTab !== 'G' || mode === 'verified') {
    markedInfo.textContent = '';
    return;
  }
  const winTxt = windowCfg?.enabled === false ? 'All-time PRs' : '1–28 Feb 2027 (IST)';
  const repoChips = markedRepos.slice(0, 6).map(r => `<a class="chip" href="https://github.com/${esc(r)}" target="_blank" rel="noopener">${esc(r)}</a>`).join(' ');
  const extra = markedRepos.length > 6 ? ` <span class="small">+${markedRepos.length - 6} more</span>` : '';
  const gsocNote = includeGSoCOrgs ? ' + eligible GSoC orgs' : '';
  markedInfo.innerHTML = markedRepos.length
    ? `Marked repo list (${markedRepos.length}${gsocNote}) · Window: ${winTxt}: ${repoChips}${extra}`
    : (includeGSoCOrgs ? `Tracking eligible GSoC orgs · Window: ${winTxt}.` : `No marked repos configured yet · Window: ${winTxt}.`);
}

function renderMine(t) {
  refreshBtn.classList.toggle('hide', !session || !configured);
  if (!configured) {
    myBody.innerHTML = '<p class="small">Sign-in and live tracking open with onboarding.</p>';
    return;
  }
  if (!session) {
    myBody.innerHTML = '<p class="small"><a href="/login">Sign in with GitHub</a> to see your own rank, matched marked repos, and PR counts pinned here.</p>';
    return;
  }
  const uid = session.user.id;
  const g = ghByUser.get(uid);
  const tr = trackByUser.get(uid);

  if (t === 'G' && mode === 'live') {
    if (!g) {
      myBody.innerHTML = '<p class="small">Your GitHub activity hasn’t been synced yet. Press <b>Refresh my stats</b> or open your <a href="/dashboard">dashboard</a>.</p>';
      return;
    }
    const matched = (g.matched_repos || []).length
      ? ` · Matched: ${(g.matched_repos || []).map(r => `<span class="mono">${esc(r)}</span>`).join(', ')}`
      : '';
    myBody.innerHTML = `<div class="stat-strip">
      <div class="stat-card gold"><span>Your Live Rank</span><b>#${g.rank}</b></div>
      <div class="stat-card"><span>Matched Repos</span><b>${g.matched_repos_count ?? 0}</b></div>
      <div class="stat-card"><span>Public Repos</span><b>${g.public_repos_count ?? 0}</b></div>
      <div class="stat-card"><span>PRs Raised</span><b>${g.prs_raised_count ?? 0}</b></div>
      <div class="stat-card"><span>PRs Merged</span><b>${g.prs_merged_count ?? 0}</b></div>
    </div>
    <p class="small">Signed in as <b>@${esc(g.login)}</b> · Last synced ${ist(g.last_synced_at)} · Out of ${ghList.length} synced participant${ghList.length === 1 ? '' : 's'}${matched}.</p>`;
    return;
  }

  if (t === 'G' && mode === 'verified') {
    if (!tr) {
      myBody.innerHTML = `<p class="small">You don’t have mentor-verified points published yet.${g ? ` Live GitHub PRs: <b>${g.prs_merged_count ?? 0}</b> merged / <b>${g.prs_raised_count ?? 0}</b> raised.` : ''}</p>`;
      return;
    }
    myBody.innerHTML = `<div class="stat-strip">
      <div class="stat-card gold"><span>Verified Approved PRs</span><b>${tr.approved}</b></div>
      <div class="stat-card"><span>Track A Points</span><b>${tr.A ? `${tr.A.points} (#${tr.A.rank})` : '–'}</b></div>
      <div class="stat-card"><span>Track B Points</span><b>${tr.B ? `${tr.B.points} (#${tr.B.rank})` : '–'}</b></div>
      <div class="stat-card"><span>GitHub Merged / Repos</span><b>${g ? `${g.prs_merged_count ?? 0} / ${g.public_repos_count ?? 0}` : '–'}</b></div>
    </div>`;
    return;
  }

  const r = trackData[t].find(x => x.user_id === uid);
  if (!r) {
    myBody.innerHTML = `<p class="small">You don’t have published points on Track ${t} yet.${g ? ` Live GitHub stats: <b>${g.matched_repos_count ?? 0}</b> matched repos · <b>${g.prs_raised_count ?? 0}</b> PRs raised · <b>${g.prs_merged_count ?? 0}</b> PRs merged.` : ''}</p>`;
    return;
  }
  myBody.innerHTML = `<div class="stat-strip">
    <div class="stat-card gold"><span>Your Track ${t} Rank</span><b>#${r.rank}</b></div>
    <div class="stat-card"><span>Points</span><b>${r.points}</b></div>
    <div class="stat-card"><span>Approved PRs</span><b>${r.approved}</b></div>
    <div class="stat-card"><span>Marked PRs Merged / Raised</span><b>${g ? `${g.prs_merged_count} / ${g.prs_raised_count}` : '–'}</b></div>
  </div>`;
}

function filterAndSlice(list) {
  const q = searchTerm.trim().toLowerCase().replace(/^@/, '');
  const filtered = q
    ? list.filter(r => String(r.login || '').toLowerCase().includes(q) || String(r.name || '').toLowerCase().includes(q))
    : list;
  const visible = (showAll || q) ? filtered : filtered.slice(0, 10);
  return { visible, total: list.length, filteredTotal: filtered.length, filtering: !!q };
}

function show(t) {
  activeTab = t;
  $$('.tabs button').forEach(b => b.setAttribute('aria-selected', b.dataset.t === t));
  history.replaceState(null, '', t === 'A' ? '#track-a' : t === 'B' ? '#track-b' : '#github');
  renderMarkedSummary();

  const prefix = showAll ? 'All' : 'Top 10';
  limitBtn.textContent = showAll ? 'Top 10' : 'Show all';

  if (t === 'G' && mode === 'live') {
    title.textContent = `${prefix} · Live GitHub PRs`;
    thead.innerHTML = '<tr><th scope="col">Rank</th><th scope="col">Participant</th><th scope="col" class="num">Matched Repos</th><th scope="col" class="num">Public Repos</th><th scope="col" class="num">PRs Raised</th><th scope="col" class="num">PRs Merged</th></tr>';
    const { visible, total, filtering } = filterAndSlice(ghList);
    limitBtn.classList.toggle('hide', total <= 10);
    when.textContent = total ? `${total} synced · Ranked by merged PRs` : '';
    rows.innerHTML = visible.length ? visible.map(r => `<tr class="${session?.user?.id === r.user_id ? 'me-row' : ''}">
        <td><span class="rank">${r.rank}</span></td>
        <td>${personCell(r)}</td>
        <td class="num">${r.matched_repos_count ?? 0}</td>
        <td class="num">${r.public_repos_count ?? 0}</td>
        <td class="num">${r.prs_raised_count ?? 0}</td>
        <td class="num"><b>${r.prs_merged_count ?? 0}</b></td></tr>`).join('')
      : `<tr><td colspan="6" class="small">${filtering ? 'No participant matches that search.' : configured ? 'No participants synced yet. Sign in with GitHub to appear here.' : 'Live GitHub tracking is not configured yet.'}</td></tr>`;
  } else if (t === 'G' && mode === 'verified') {
    title.textContent = `${prefix} · Official Verified Standings`;
    thead.innerHTML = '<tr><th scope="col">Rank</th><th scope="col">Participant</th><th scope="col" class="num">Matched Repos</th><th scope="col" class="num">PRs Raised</th><th scope="col" class="num">PRs Merged</th><th scope="col" class="num">Approved</th><th scope="col" class="num">Points (A / B)</th></tr>';
    const verifiedList = [...trackByUser.values()]
      .sort((a, b) => (b.approved - a.approved) || (((b.A?.points ?? 0) + (b.B?.points ?? 0)) - ((a.A?.points ?? 0) + (a.B?.points ?? 0))))
      .map((u, i) => ({ ...u, rank: i + 1 }));
    const { visible, total, filtering } = filterAndSlice(verifiedList);
    limitBtn.classList.toggle('hide', total <= 10);
    when.textContent = pubAt ? `Last published ${ist(pubAt)} · Track A & B points stay separate` : 'No published review pass yet';
    rows.innerHTML = visible.length ? visible.map(u => {
      const g = ghByUser.get(u.user_id);
      return `<tr class="${session?.user?.id === u.user_id ? 'me-row' : ''}">
        <td><span class="rank">${u.rank}</span></td>
        <td>${personCell(u)}</td>
        <td class="num">${g ? (g.matched_repos_count ?? 0) : '–'}</td>
        <td class="num">${g ? (g.prs_raised_count ?? 0) : '–'}</td>
        <td class="num">${g ? (g.prs_merged_count ?? 0) : '–'}</td>
        <td class="num">${u.approved}</td>
        <td class="num"><b>${esc(formatVerifiedPts(u))}</b></td></tr>`;
    }).join('')
      : `<tr><td colspan="7" class="small">${filtering ? 'No participant matches that search.' : 'No mentor-verified contributions published yet.'}</td></tr>`;
  } else {
    const showGitHubCols = mode === 'live';
    title.textContent = `${prefix} · Track ${t}${mode === 'verified' ? ' (Official)' : ''}`;
    thead.innerHTML = showGitHubCols
      ? '<tr><th scope="col">Rank</th><th scope="col">Participant</th><th scope="col" class="num">Matched Repos</th><th scope="col" class="num">PRs Raised</th><th scope="col" class="num">PRs Merged</th><th scope="col" class="num">Approved</th><th scope="col" class="num">Points</th></tr>'
      : '<tr><th scope="col">Rank</th><th scope="col">Participant</th><th scope="col" class="num">Approved</th><th scope="col" class="num">Points</th></tr>';
    const { visible, total, filtering } = filterAndSlice(trackData[t]);
    limitBtn.classList.toggle('hide', total <= 10);
    when.textContent = pubAt ? `Last published ${ist(pubAt)}` : '';
    const cols = showGitHubCols ? 7 : 4;
    rows.innerHTML = visible.length ? visible.map(r => {
      const g = ghByUser.get(r.user_id);
      return `<tr class="${session?.user?.id === r.user_id ? 'me-row' : ''}">
        <td><span class="rank">${r.rank}</span></td>
        <td>${personCell(r)}</td>
        ${showGitHubCols ? `<td class="num">${g ? (g.matched_repos_count ?? 0) : '–'}</td><td class="num">${g ? (g.prs_raised_count ?? 0) : '–'}</td><td class="num">${g ? (g.prs_merged_count ?? 0) : '–'}</td>` : ''}
        <td class="num">${r.approved}</td>
        <td class="num"><b>${r.points}</b></td></tr>`;
    }).join('')
      : `<tr><td colspan="${cols}" class="small">${filtering ? 'No participant matches that search.' : configured ? 'No approved contributions published yet. Standings appear after the first review pass in February.' : 'The leaderboard goes live during the coding period, 1–28 Feb 2027.'}</td></tr>`;
  }
  renderMine(t);
}

async function loadAll() {
  if (!configured) return show(activeTab);

  // 1. Prefer Node.js /api/leaderboard
  try {
    const res = await api('/api/leaderboard');
    if (!res.unavailable && res.data) {
      const d = res.data;
      ghByUser = new Map(Object.entries(d.github.statsByUser || {}));
      ghList = [...ghByUser.values()].sort((a, b) => a.rank - b.rank);
      trackData = {
        A: d.tracks.A.rows || d.tracks.A.top10 || [],
        B: d.tracks.B.rows || d.tracks.B.top10 || [],
      };
      if (d.tracks.A.mine && !trackData.A.some(x => x.user_id === d.tracks.A.mine.user_id)) trackData.A.push(d.tracks.A.mine);
      if (d.tracks.B.mine && !trackData.B.some(x => x.user_id === d.tracks.B.mine.user_id)) trackData.B.push(d.tracks.B.mine);
      indexTracks();
      pubAt = d.tracks.publishedAt ?? null;
      markedRepos = d.markedRepos || [];
      includeGSoCOrgs = !!d.includeGSoCOrgs;
      windowCfg = d.window || { enabled: true };
      return show(activeTab);
    }
  } catch (e) {
    when.textContent = 'Couldn’t load from server: ' + e.message;
  }

  // 2. Fallback: static Supabase direct read
  const [{ data: gh, error: ghErr }, { data: lb, error: lbErr }, { data: pub }, localCfg] = await Promise.all([
    sb.from('github_leaderboard').select('*').order('rank'),
    sb.from('leaderboard').select('*').order('rank'),
    sb.from('publishes').select('published_at').order('published_at', { ascending: false }).limit(1),
    fetch('/data/tracked-repos.json').then(r => r.ok ? r.json() : null).catch(() => null),
  ]);
  if (lbErr) {
    when.textContent = 'Couldn’t load the leaderboard: ' + lbErr.message;
  } else {
    ghList = (!ghErr && Array.isArray(gh)) ? gh : [];
    ghByUser = new Map(ghList.map(r => [r.user_id, r]));
    trackData = { A: [], B: [] };
    for (const r of lb || []) trackData[r.track].push(r);
    indexTracks();
    pubAt = pub?.[0]?.published_at ?? null;
    markedRepos = localCfg?.repos || [];
    includeGSoCOrgs = !!localCfg?.includeGSoCOrgs;
  }
  show(activeTab);
}

$$('.tabs button').forEach(b => b.addEventListener('click', () => show(b.dataset.t)));
modeSel?.addEventListener('change', () => { mode = modeSel.value; show(activeTab); });
searchInput?.addEventListener('input', () => { searchTerm = searchInput.value; show(activeTab); });
limitBtn?.addEventListener('click', () => { showAll = !showAll; show(activeTab); });

refreshBtn.addEventListener('click', async () => {
  if (!session) return;
  refreshBtn.disabled = true;
  say(myMsg, 'Checking your repos against the marked repo list and counting PRs…');
  try {
    const body = session.provider_token ? { provider_token: session.provider_token } : {};
    const res = await api('/api/sync-github', { method: 'POST', body });
    const stats = res.unavailable ? (await call('sync-github', body)).stats : res.data.stats;
    say(myMsg, `Synced: ${stats.matched_repos_count ?? 0} matched repos (${stats.public_repos_count} public repos) · ${stats.prs_raised_count} PRs raised · ${stats.prs_merged_count} PRs merged.`, 'ok');
    await loadAll();
  } catch (e) {
    say(myMsg, esc(e.message), 'err');
  }
  refreshBtn.disabled = false;
});

loadAll();
