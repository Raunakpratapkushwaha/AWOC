// /dashboard: account links, Track B submission, contributions with their stage, reminders and disputes.
import { sb, configured, $, $$, esc, ist, short, say, call, api, header, T, C } from './app.js';

const STEPS = ['Detected', 'Auto-checked', 'Awaiting review', 'Decided', 'Published'];
const STAGE_TEXT = { awaiting_review: 'Awaiting review', awaiting_second: 'Awaiting a second mentor (L3)', approved: 'Approved', rejected: 'Rejected', bad_faith: 'Marked bad faith' };
let me = null;

function renderAccount(res) {
  const p = me = res.participant;
  $('#hello').innerHTML = `Signed in as <b>@${esc(p.github_login)}</b>.`;
  $('#acGithub').innerHTML = `<a href="https://github.com/${esc(p.github_login)}" target="_blank" rel="noopener">@${esc(p.github_login)}</a>`;

  if (p.unstop_id) {
    $('#acUnstop').innerHTML = `<span class="mono">${esc(p.unstop_id)}</span>`;
    $('#acUnstopChip').innerHTML = '<span class="chip ok">Linked</span>';
    $('#unstopForm').classList.add('hide');
  } else {
    $('#acUnstop').textContent = res.conflictPending ? 'Sent to the organisers to check' : 'Waiting for your Unstop registration to appear';
    $('#acUnstopChip').innerHTML = `<span class="chip warn">${res.conflictPending ? 'With organisers' : 'Not linked'}</span>`;
    $('#unstopForm').classList.toggle('hide', !!res.conflictPending);
  }
  say($('#topMsg'), res.message ? esc(res.message) : '', 'warn');

  $('#acGitlab').innerHTML = p.gitlab_id ? `<span class="chip ok">@${esc(p.gitlab_login || p.gitlab_id)}</span>` : '<button class="btn btn-ghost btn-sm" id="linkGitlab" type="button">Link GitLab</button>';
  $('#linkGitlab')?.addEventListener('click', () => sb.auth.linkIdentity({ provider: 'gitlab', options: { redirectTo: location.href } }));

  const join = C.discordUrl && C.discordUrl !== '#' ? ` <a href="${esc(C.discordUrl)}" target="_blank" rel="noopener">Join the server</a>.` : '';
  if (!p.discord_id) {
    $('#acDiscord').innerHTML = '<button class="btn btn-ghost btn-sm" id="linkDiscord" type="button">Link Discord</button>';
    $('#linkDiscord').addEventListener('click', () => sb.auth.linkIdentity({ provider: 'discord', options: { redirectTo: location.href } }));
  } else if (p.discord_synced) {
    $('#acDiscord').innerHTML = '<span class="chip ok">Roles given</span>';
  } else {
    $('#acDiscord').innerHTML = '<button class="btn btn-ghost btn-sm" id="syncDiscord" type="button">Sync roles</button>';
    $('#acDiscordNote').innerHTML = esc(res.discordNote || 'Linked. Press Sync roles after joining the server.') + join;
    $('#syncDiscord').addEventListener('click', async () => renderAccount(await call('link-account')));
  }

  $$('#tracksBox input').forEach(i => { i.checked = (p.tracks || []).includes(i.value); });
  const canScore = !!p.unstop_id;
  $('#submitBtn').disabled = !canScore || Date.now() >= T('freeze');
  if (!canScore) say($('#submitMsg'), 'Link your Unstop registration to submit: only registered participants score.', 'warn');
  else if (Date.now() >= T('freeze')) say($('#submitMsg'), 'Submissions closed when the leaderboard froze on 1 Mar 2027.', 'warn');
  else say($('#submitMsg'), '');
}

function checksHtml(checks) {
  return checks.map(c => `<li><i class="${c.ok === true ? 'y' : c.ok === false ? 'n' : 'i'}">${c.ok === true ? '✓' : c.ok === false ? '✗' : 'i'}</i>
    <span><b>${esc(c.label)}</b><br><span class="small">${esc(c.detail)}</span></span></li>`).join('');
}

async function loadContributions() {
  const { data, error } = await sb.from('contributions')
    .select('id,track,url,title,repo,stage,points,suggested_points,hand_applied,published_at,created_at,decisions(outcome,note,created_at)')
    .order('created_at', { ascending: false });
  if (error) return say($('#topMsg'), esc(error.message), 'err');
  const list = $('#contribs');
  if (!data.length) { list.innerHTML = '<li class="small">Nothing yet. Track A merges appear here on their own; Track B links appear once you submit them.</li>'; }
  else list.innerHTML = data.map(c => {
    const decided = ['approved', 'rejected', 'bad_faith'].includes(c.stage);
    const at = c.published_at ? 4 : decided ? 3 : 2;
    const steps = STEPS.map((s, i) => `<span class="${i < at ? 'done' : i === at ? 'now' : ''}">${s}</span>`).join('');
    const last = (c.decisions || []).sort((a, b) => b.created_at.localeCompare(a.created_at))[0];
    const pts = decided ? `<b>${c.points > 0 ? '+' : ''}${c.points}</b> points` : `suggested ${c.suggested_points ?? '–'} points`;
    const why = last && ['reject', 'bad_faith'].includes(last.outcome) && last.note ? `<span class="small">Mentor’s reason: ${esc(last.note)}</span>` : '';
    return `<li><span class="row"><span class="chip">Track ${c.track}</span><a href="${esc(c.url)}" target="_blank" rel="noopener">${esc(c.title || short(c.url))}</a>
      ${c.hand_applied ? '<span class="chip">Applied by maintainer</span>' : ''}</span>
      <span class="small">${esc(c.repo)} · ${esc(STAGE_TEXT[c.stage])} · ${pts}</span>
      <span class="stages" aria-label="Stage">${steps}</span>${why}</li>`;
  }).join('');
  $('#dContrib').innerHTML = '<option value="">Not about one contribution</option>' + data.map(c => `<option value="${c.id}">${esc(short(c.url))}</option>`).join('');
}

async function loadNotices() {
  const { data } = await sb.from('notices').select('*').eq('dismissed', false).order('created_at', { ascending: false });
  $('#noticesBox').classList.toggle('hide', !data?.length);
  $('#notices').innerHTML = (data || []).map(n => `<li data-id="${n.id}"><span>${esc(n.message)} <a href="${esc(n.url)}" target="_blank" rel="noopener">${esc(short(n.url))}</a></span>
    <span class="row"><button class="btn btn-sm js-use" data-url="${esc(n.url)}" type="button">Submit it</button><button class="btn btn-ghost btn-sm js-dismiss" type="button">Dismiss</button></span></li>`).join('');
  $$('.js-use').forEach(b => b.addEventListener('click', () => { $('#prUrl').value = b.dataset.url; $('#prUrl').focus(); $('#prUrl').scrollIntoView({ block: 'center' }); }));
  $$('.js-dismiss').forEach(b => b.addEventListener('click', async () => {
    const li = b.closest('li'); await sb.from('notices').update({ dismissed: true }).eq('id', li.dataset.id); li.remove();
  }));
}

async function loadDisputes() {
  const open = Date.now() <= T('disputesClose');
  $('#disputeForm').classList.toggle('hide', !open);
  if (!open) say($('#dOut'), 'The dispute window closed on 7 Mar 2027.', 'warn');
  const { data } = await sb.from('disputes').select('*').order('created_at', { ascending: false });
  $('#disputes').innerHTML = (data || []).map(d => `<li><span class="row"><span class="chip ${d.status === 'open' ? 'warn' : d.status === 'upheld' ? 'ok' : 'err'}">${esc(d.status)}</span><span class="small">${ist(d.created_at)}</span></span>
    <span>${esc(d.message)}</span>${d.resolution ? `<span class="small">Organisers: ${esc(d.resolution)}</span>` : ''}</li>`).join('');
}

async function loadGitHubActivity(userId, syncPayload = null) {
  let rankRow = null, repos = [], prs = [];
  if (syncPayload?.stats) {
    rankRow = syncPayload.stats;
    repos = syncPayload.repos || [];
    prs = syncPayload.prs || [];
    // Fetch live rank from /api/leaderboard if available
    try {
      const lbRes = await api('/api/leaderboard');
      if (!lbRes.unavailable && lbRes.data?.github?.mine) {
        rankRow = { ...rankRow, rank: lbRes.data.github.mine.rank };
      }
    } catch (_) {}
  } else {
    try {
      const lbRes = await api('/api/leaderboard');
      if (!lbRes.unavailable && lbRes.data?.github?.mine) {
        rankRow = lbRes.data.github.mine;
      }
    } catch (_) {}
    const [rRes, repoRes, prRes] = await Promise.all([
      rankRow ? Promise.resolve({ data: rankRow }) : sb.from('github_leaderboard').select('*').eq('user_id', userId).maybeSingle(),
      sb.from('participant_public_repos').select('*').order('stargazers_count', { ascending: false }).limit(30),
      sb.from('participant_github_prs').select('*').order('is_merged', { ascending: false }).order('created_at_gh', { ascending: false }).limit(30),
    ]);
    if (!rankRow && !rRes.error) rankRow = rRes.data;
    if (!repoRes.error) repos = repoRes.data || [];
    if (!prRes.error) prs = prRes.data || [];
  }

  $('#ghRank').textContent = rankRow?.rank ? `#${rankRow.rank}` : '–';
  $('#ghMatchedCount').textContent = rankRow ? (rankRow.matched_repos_count ?? 0) : '0';
  $('#ghReposCount').textContent = rankRow ? (rankRow.public_repos_count ?? 0) : '0';
  $('#ghRaisedCount').textContent = rankRow ? (rankRow.prs_raised_count ?? 0) : '0';
  $('#ghMergedCount').textContent = rankRow ? (rankRow.prs_merged_count ?? 0) : '0';
  $('#ghSyncTime').textContent = rankRow?.last_synced_at ? `Last synced ${ist(rankRow.last_synced_at)}.` : 'Not synced yet.';

  $('#ghRepoList').innerHTML = repos?.length
    ? repos.map(r => `<li><span class="row">${r.is_marked ? '<span class="chip ok">Marked</span>' : ''}<a href="${esc(r.html_url)}" target="_blank" rel="noopener">${esc(r.full_name)}</a></span><span class="small">${r.language ? esc(r.language) + ' · ' : ''}${r.stargazers_count} ★${r.forked_from ? ` · forked from ${esc(r.forked_from)}` : r.is_fork ? ' · fork' : ''}</span></li>`).join('')
    : '<li class="small">No public repositories found.</li>';

  $('#ghPrList').innerHTML = prs?.length
    ? prs.map(pr => `<li><span class="row">${pr.is_marked ? '<span class="chip ok">Marked</span>' : ''}<span class="chip ${pr.is_merged ? 'ok' : pr.state === 'open' ? 'warn' : ''}">${esc(pr.state)}</span><a href="${esc(pr.pr_url)}" target="_blank" rel="noopener">${esc(pr.title || short(pr.pr_url))}</a></span><span class="small">${esc(pr.repo_full_name)} #${pr.pr_number}</span></li>`).join('')
    : '<li class="small">No PRs found in the tracked window yet.</li>';
}

async function syncMyGitHub(providerToken) {
  const body = providerToken ? { provider_token: providerToken } : {};
  const res = await api('/api/sync-github', { method: 'POST', body });
  if (!res.unavailable) return res.data;
  return await call('sync-github', body);
}

async function main() {
  const session = await header();
  if (!configured || !session) { location.replace('/login'); return; }
  let accountRes = null;
  let linkFailed = false;
  try {
    accountRes = await call('link-account', session.provider_token ? { provider_token: session.provider_token } : {});
    renderAccount(accountRes);
  } catch (e) {
    linkFailed = true;
    const ghMeta = session.user?.user_metadata || {};
    const ghLogin = ghMeta.user_name || ghMeta.preferred_username || session.user?.email || 'participant';
    $('#hello').innerHTML = `Signed in as <b>@${esc(ghLogin)}</b>.`;
    $('#acGithub').innerHTML = `<a href="https://github.com/${esc(ghLogin)}" target="_blank" rel="noopener">@${esc(ghLogin)}</a>`;
    say($('#topMsg'), `Account linking note: ${esc(e.message)}`, 'warn');
  }

  // Sync against marked repo list on Node.js backend if stats are missing/stale (> 5 min) or link-account failed
  const lastAt = accountRes?.githubStats?.last_synced_at ? Date.parse(accountRes.githubStats.last_synced_at) : 0;
  if (linkFailed || !lastAt || Date.now() - lastAt > 5 * 60 * 1000) {
    api('/api/sync-github', { method: 'POST', body: session.provider_token ? { provider_token: session.provider_token } : {} })
      .then(r => { if (!r.unavailable && r.data) loadGitHubActivity(session.user.id, r.data); })
      .catch(() => {});
  }

  $('#refreshGhBtn').addEventListener('click', async () => {
    const b = $('#refreshGhBtn'); b.disabled = true;
    say($('#ghSyncMsg'), 'Checking your repos against the marked repo list and counting PRs…');
    try {
      const r = await syncMyGitHub(session.provider_token);
      say($('#ghSyncMsg'), `Synced: ${r.stats.matched_repos_count ?? 0} marked repos matched (${r.stats.public_repos_count} public repos), ${r.stats.prs_raised_count} PRs raised, ${r.stats.prs_merged_count} PRs merged.`, 'ok');
      await loadGitHubActivity(session.user.id, r);
    } catch (err) {
      say($('#ghSyncMsg'), esc(err.message), 'err');
    }
    b.disabled = false;
  });

  $('#unstopForm').addEventListener('submit', async e => {
    e.preventDefault();
    try { renderAccount(await call('link-account', { unstop_id: $('#unstopId').value.trim() })); }
    catch (err) { say($('#topMsg'), esc(err.message), 'err'); }
  });

  $$('#tracksBox input').forEach(i => i.addEventListener('change', async () => {
    const t = $$('#tracksBox input').filter(x => x.checked).map(x => x.value);
    const { error } = await sb.rpc('set_tracks', { t });
    if (error) return say($('#topMsg'), esc(error.message), 'err');
    renderAccount(await call('link-account'));
  }));

  $('#handApplied').addEventListener('change', e => { $('#proofField').classList.toggle('hide', !e.target.checked); $('#proofUrl').required = e.target.checked; });
  $('#submitForm').addEventListener('submit', async e => {
    e.preventDefault();
    const b = $('#submitBtn'); b.disabled = true; $('#checks').innerHTML = ''; say($('#submitMsg'), 'Checking…');
    try {
      const r = await call('submit-track-b', { url: $('#prUrl').value, hand_applied: $('#handApplied').checked, proof_url: $('#proofUrl').value });
      $('#checks').innerHTML = checksHtml(r.checks);
      if (r.ok) { say($('#submitMsg'), 'Submitted. It’s in the mentor queue now.', 'ok'); $('#submitForm').reset(); $('#proofField').classList.add('hide'); loadContributions(); loadNotices(); }
      else say($('#submitMsg'), 'Not submitted: fix the items marked ✗.', 'err');
    } catch (err) { say($('#submitMsg'), esc(err.message), 'err'); }
    b.disabled = !me.unstop_id || Date.now() >= T('freeze');
  });

  $('#disputeForm').addEventListener('submit', async e => {
    e.preventDefault();
    const { error } = await sb.from('disputes').insert({ contribution_id: $('#dContrib').value ? Number($('#dContrib').value) : null,
      message: $('#dText').value.trim(), evidence: $('#dEvidence').value.trim() || null });
    if (error) return say($('#dOut'), esc(error.message), 'err');
    say($('#dOut'), 'Sent. Mentors will review it against the decision log.', 'ok'); e.target.reset(); loadDisputes();
  });

  loadContributions(); loadNotices(); loadDisputes(); loadGitHubActivity(session.user.id);
}
main();
