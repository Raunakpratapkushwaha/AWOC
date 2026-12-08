// /admin: review queue, publish, Unstop import, blocked links, disputes and the decision log.
// The database enforces every rule (roles, reasons, two mentors for L3); this page only presents it.
import { sb, configured, $, $$, esc, ist, short, say, call, api, header, C } from './app.js';

const POINTS_B = [[5, 10, 18], [8, 15, 25], [12, 22, 35]];
const OUTCOME = { approve: 'Approved', approve_hand_applied: 'Approved (hand-applied)', reject: 'Rejected', bad_faith: 'Bad faith', reopen: 'Reopened' };
const FLAG = { no_linked_issue: 'No linked issue', issue_not_labelled: 'Issue not labelled', tiny_diff: 'Tiny diff', many_prs_one_repo_day: 'Many PRs to one repo in a day',
  similar_diff: 'Diff looks like another participant’s', applied_by_maintainer: 'Applied by maintainer', repo_is_a_fork: 'Repo is a fork', issue_claimed_by_someone_else: 'Issue was claimed by someone else' };
let me, staff = {}, lead = false;

const name = id => staff[id]?.name || 'a mentor';

/* ---------- review queue ---------- */
function levelOptions(c) {
  if (c.track === 'A') return [[1, 'Easy · 4'], [2, 'Hard · 8']];
  return [1, 2, 3].map(l => [l, `L${l} ${['Minor', 'Standard', 'Substantial'][l - 1]} · ${POINTS_B[(c.org_level || 1) - 1][l - 1]}`]);
}
function card(c) {
  const flags = [...c.flags];
  const first = c.stage === 'awaiting_second' ? (c.decisions || []).sort((a, b) => b.created_at.localeCompare(a.created_at))[0] : null;
  const lvl = c.level || c.suggested_level;
  return `<article class="card-r ${flags.length || first ? 'flagged' : ''}" data-id="${c.id}" data-user="${c.user_id}">
    <div class="row"><span class="chip">Track ${c.track}</span>${flags.map(f => `<span class="chip warn">${esc(FLAG[f] || f)}</span>`).join('')}</div>
    <h3 style="margin-top:8px"><a href="${esc(c.url)}" target="_blank" rel="noopener">${esc(c.title || short(c.url))}</a></h3>
    <div class="facts-r">
      <span>${esc(c.repo)}</span><span>by <a href="https://github.com/${esc(c.participants?.github_login)}" target="_blank" rel="noopener">@${esc(c.participants?.github_login)}</a></span>
      ${c.track === 'B' ? `<span>${esc(c.orgs?.name || c.org_slug)} · ${(c.stars ?? 0).toLocaleString('en-IN')} ★ · org L${c.org_level}</span>` : `<span>Issue: ${c.issue_url ? `<a href="${esc(c.issue_url)}" target="_blank" rel="noopener">${esc(c.issue_label || 'no label')}</a>` : 'none linked'}</span>`}
      <span>${c.lines_changed ?? '?'} lines · ${c.files_changed ?? '?'} files</span>
      <span>Suggested: ${c.track === 'A' ? (c.suggested_level === 2 ? 'Hard' : 'Easy') : 'L' + c.suggested_level} · ${c.suggested_points} pts</span>
      <span>Opened ${ist(c.opened_at)} · ${c.hand_applied ? 'closed' : 'merged'} ${ist(c.merged_at)}</span>
      ${c.proof_url ? `<span>Proof: <a href="${esc(c.proof_url)}" target="_blank" rel="noopener">${esc(short(c.proof_url))}</a></span>` : ''}
    </div>
    ${first ? `<p class="note warn">First approval at L3 by ${esc(name(first.mentor_id))}. A different mentor gives the second.</p>` : ''}
    <button class="btn btn-ghost btn-sm js-others" type="button">Their other contributions</button><ul class="contribs small js-others-list"></ul>
    <form class="decide">
      <select class="input" name="o" aria-label="Outcome">
        <option value="approve">Approve</option>${c.proof_url ? '<option value="approve_hand_applied">Approve as hand-applied</option>' : ''}
        <option value="reject">Reject · 0</option><option value="bad_faith">Bad faith · −5</option></select>
      <select class="input" name="lvl" aria-label="Level">${levelOptions(c).map(([v, t]) => `<option value="${v}" ${v === lvl ? 'selected' : ''}>${t}</option>`).join('')}</select>
      <textarea class="input" name="note" placeholder="Reason the participant can see (required to reject or mark bad faith)"></textarea>
      <div class="row"><button class="btn btn-sm" type="submit">Save decision</button><span class="small js-out"></span></div>
    </form></article>`;
}
async function loadQueue() {
  const { data, error } = await sb.from('contributions')
    .select('*, participants(github_login,name), orgs(name), decisions(mentor_id,outcome,created_at)')
    .in('stage', ['awaiting_review', 'awaiting_second']).order('created_at');
  if (error) return say($('#gate'), esc(error.message), 'err');
  let list = data;
  const assigned = me.assigned || [];
  if ($('#mineOnly').checked && assigned.length) list = list.filter(c => assigned.includes(c.org_slug) || assigned.includes(c.repo));
  list.sort((a, b) => (b.flags.length > 0 || b.stage === 'awaiting_second') - (a.flags.length > 0 || a.stage === 'awaiting_second'));
  $('#qCount').textContent = `(${data.length})`;
  $('#queue').innerHTML = list.length ? list.map(card).join('') : '<p class="small">The queue is empty.</p>';

  $$('#queue .js-others').forEach(b => b.addEventListener('click', async () => {
    const art = b.closest('article');
    const { data: o } = await sb.from('contributions').select('url,title,track,stage,points').eq('user_id', art.dataset.user).neq('id', art.dataset.id).order('created_at');
    art.querySelector('.js-others-list').innerHTML = o?.length ? o.map(x => `<li><a href="${esc(x.url)}" target="_blank" rel="noopener">${esc(x.title || short(x.url))}</a> · Track ${x.track} · ${esc(x.stage)}${x.points != null ? ' · ' + x.points + ' pts' : ''}</li>`).join('') : '<li>No other contributions.</li>';
  }));
  $$('#queue form').forEach(f => f.addEventListener('submit', async e => {
    e.preventDefault();
    const art = f.closest('article'), out = f.querySelector('.js-out');
    const { data: c, error } = await sb.rpc('decide', { cid: Number(art.dataset.id), o: f.o.value, lvl: Number(f.lvl.value), note: f.note.value || null });
    if (error) { out.textContent = error.message; out.style.color = '#ff9b9b'; return; }
    out.style.color = ''; out.textContent = c.stage === 'awaiting_second' ? 'First approval saved; waiting for a second mentor.' : `Saved: ${c.stage.replace('_', ' ')}, ${c.points} points.`;
    setTimeout(loadQueue, 900);
  }));
}

/* ---------- publish ---------- */
async function loadPublish() {
  const [{ count }, { data: pub }] = await Promise.all([
    sb.from('contributions').select('id', { count: 'exact', head: true }).is('published_at', null).in('stage', ['approved', 'rejected', 'bad_faith']),
    sb.from('publishes').select('published_at,rows').order('published_at', { ascending: false }).limit(1),
  ]);
  $('#pubState').textContent = `${count ?? 0} decided contributions are waiting to be published.` + (pub?.length ? ` Last published ${ist(pub[0].published_at)}.` : ' Nothing published yet.');
  $('#pubBtn').disabled = !lead;
  if (!lead) say($('#pubOut'), 'Only a mentor lead or organiser can publish.', 'warn');
}
$('#pubBtn').addEventListener('click', async () => {
  if (!confirm('Publish the leaderboard for everyone and post it to Discord?')) return;
  $('#pubBtn').disabled = true;
  try { const r = await call('publish'); say($('#pubOut'), `Published: ${r.rows} leaderboard rows. Discord post: ${r.posted ? 'sent' : 'not sent (the #leaderboard webhook isn’t set up)'}.`, 'ok'); }
  catch (e) { say($('#pubOut'), esc(e.message), 'err'); }
  $('#pubBtn').disabled = false; loadPublish();
});

/* ---------- Unstop import ---------- */
async function loadImport() {
  const { count, error } = await sb.from('unstop_registrations').select('unstop_id', { count: 'exact', head: true });
  $('#regCount').textContent = error ? '' : `${count ?? 0} registrations imported so far.`;
  $('#csvBtn').disabled = !lead;
  if (!lead) say($('#csvOut'), 'Only a mentor lead or organiser can import.', 'warn');
}
$('#csvBtn').addEventListener('click', async () => {
  const file = $('#csvFile').files[0];
  if (!file) return say($('#csvOut'), 'Choose the CSV exported from Unstop first.', 'warn');
  say($('#csvOut'), 'Importing…');
  try {
    const r = await call('unstop-import', { csv: await file.text() });
    say($('#csvOut'), `Imported ${r.imported} registrations; ${r.newlyLinked} waiting participants linked. Columns used: ID “${esc(r.columns.id)}”, email “${esc(r.columns.email)}”.`, 'ok');
    loadImport(); loadLinks();
  } catch (e) { say($('#csvOut'), esc(e.message), 'err'); }
});

/* ---------- blocked links ---------- */
async function loadLinks() {
  const { data } = await sb.from('link_conflicts')
    .select('*, claimant:participants!link_conflicts_user_id_fkey(github_login,email), holder:participants!link_conflicts_held_by_fkey(github_login,email)')
    .is('resolved_at', null).order('created_at');
  $('#conflicts').innerHTML = data?.length ? data.map(k => `<div class="card-r" data-id="${k.id}">
      <p><b>@${esc(k.claimant?.github_login)}</b> (${esc(k.claimant?.email)}) wants Unstop <span class="mono">${esc(k.unstop_id)}</span>, already linked to <b>@${esc(k.holder?.github_login || 'nobody now')}</b>.</p>
      <p class="small">${esc(k.reason)} · ${ist(k.created_at)}</p>
      <div class="row"><button class="btn btn-sm js-give" type="button" ${lead ? '' : 'disabled'}>Give it to @${esc(k.claimant?.github_login)}</button>
      <button class="btn btn-ghost btn-sm js-dismiss" type="button" ${lead ? '' : 'disabled'}>Dismiss</button><span class="small js-out"></span></div></div>`).join('')
    : '<p class="small">None.</p>';
  $$('#conflicts .js-give, #conflicts .js-dismiss').forEach(b => b.addEventListener('click', async () => {
    const box = b.closest('.card-r');
    const { error } = await sb.rpc('resolve_conflict', { conflict_id: Number(box.dataset.id), give: b.classList.contains('js-give') });
    if (error) box.querySelector('.js-out').textContent = error.message; else loadLinks();
  }));
  const { data: w } = await sb.from('participants').select('github_login,email,created_at').is('unstop_id', null).order('created_at');
  $('#waiting').innerHTML = w?.length ? w.map(p => `<tr><td>@${esc(p.github_login)}</td><td>${esc(p.email)}</td><td class="small">${ist(p.created_at)}</td></tr>`).join('') : '<tr><td colspan="3" class="small">Nobody is waiting.</td></tr>';
}

/* ---------- disputes ---------- */
async function loadDisputes() {
  const { data } = await sb.from('disputes').select('*, participants(github_login), contributions(id,url,title,stage)').order('created_at', { ascending: false });
  $('#disputeList').innerHTML = data?.length ? data.map(d => `<div class="card-r" data-id="${d.id}" data-cid="${d.contributions?.id ?? ''}">
      <div class="row"><span class="chip ${d.status === 'open' ? 'warn' : ''}">${esc(d.status)}</span><b>@${esc(d.participants?.github_login)}</b><span class="small">${ist(d.created_at)}</span></div>
      ${d.contributions ? `<p class="small">About <a href="${esc(d.contributions.url)}" target="_blank" rel="noopener">${esc(d.contributions.title || short(d.contributions.url))}</a> (${esc(d.contributions.stage)})</p>` : ''}
      <p>${esc(d.message)}</p>${d.evidence ? `<p class="small">Evidence: ${esc(d.evidence)}</p>` : ''}
      ${d.status === 'open' ? `<textarea class="input" placeholder="Decision the participant will see"></textarea>
        <div class="row" style="margin-top:10px"><button class="btn btn-sm js-res" data-s="upheld" type="button">Uphold</button><button class="btn btn-ghost btn-sm js-res" data-s="declined" type="button">Decline</button>
        ${d.contributions && ['approved', 'rejected', 'bad_faith'].includes(d.contributions.stage) ? `<button class="btn btn-ghost btn-sm js-reopen" type="button" ${lead ? '' : 'disabled'}>Reopen the contribution for review</button>` : ''}<span class="small js-out"></span></div>`
        : `<p class="small">Decision: ${esc(d.resolution || '')}</p>`}</div>`).join('') : '<p class="small">No disputes.</p>';
  $$('#disputeList .js-res').forEach(b => b.addEventListener('click', async () => {
    const box = b.closest('.card-r'), text = box.querySelector('textarea').value.trim();
    if (!text) return box.querySelector('.js-out').textContent = 'Write the decision first.';
    const { error } = await sb.from('disputes').update({ status: b.dataset.s, resolution: text, resolved_by: me.user_id, resolved_at: new Date().toISOString() }).eq('id', box.dataset.id);
    if (error) box.querySelector('.js-out').textContent = error.message; else loadDisputes();
  }));
  $$('#disputeList .js-reopen').forEach(b => b.addEventListener('click', async () => {
    const box = b.closest('.card-r'), text = box.querySelector('textarea').value.trim();
    const { error } = await sb.rpc('reopen', { cid: Number(box.dataset.cid), note: text || 'Reopened after a dispute' });
    box.querySelector('.js-out').textContent = error ? error.message : 'Back in the review queue.';
    if (!error) { loadQueue(); loadLog(); }
  }));
}

/* ---------- decision log ---------- */
async function loadLog() {
  const { data } = await sb.from('decisions').select('*, contributions(url,title,track)').order('created_at', { ascending: false }).limit(200);
  $('#log').innerHTML = data?.length ? data.map(d => `<tr><td class="small">${ist(d.created_at)}</td><td>${esc(name(d.mentor_id))}</td>
      <td><a href="${esc(d.contributions?.url)}" target="_blank" rel="noopener">${esc(short(d.contributions?.url || ''))}</a></td>
      <td>${esc(OUTCOME[d.outcome] || d.outcome)}${d.level ? ' · L' + d.level : ''}</td><td class="num">${d.points ?? ''}</td><td class="small">${esc(d.note || '')}</td></tr>`).join('')
    : '<tr><td colspan="6" class="small">No decisions yet.</td></tr>';
}

/* ---------- Participants monitoring & editing ---------- */
let allParticipants = [];
let activeParticipantId = null;

function renderParticipantsTable() {
  const q = ($('#pSearch').value || '').trim().toLowerCase().replace(/^@/, '');
  const f = $('#pFilter').value || 'all';
  const filtered = allParticipants.filter(p => {
    if (f === 'linked' && !p.unstop_id) return false;
    if (f === 'unlinked' && p.unstop_id) return false;
    if (f === 'merged' && !(p.prs_merged_count > 0)) return false;
    if (!q) return true;
    return [p.github_login, p.name, p.email, p.unstop_id].some(v => String(v || '').toLowerCase().includes(q));
  });

  $('#pRows').innerHTML = filtered.length ? filtered.map(p => `<tr>
      <td><span class="rank">${p.rank ?? '–'}</span></td>
      <td><a href="https://github.com/${esc(p.github_login)}" target="_blank" rel="noopener">@${esc(p.github_login)}</a>${p.name ? `<br><span class="small">${esc(p.name)}</span>` : ''}</td>
      <td class="small">${esc(p.email || '–')}<br>${p.unstop_id ? `<span class="chip ok">${esc(p.unstop_id)}</span>` : '<span class="chip warn">No Unstop</span>'}</td>
      <td class="small">${(p.tracks || []).length ? esc(p.tracks.join(', ')) : '–'}</td>
      <td class="num">${p.matched_repos_count ?? 0}</td>
      <td class="num">${p.public_repos_count ?? 0}</td>
      <td class="num">${p.prs_raised_count ?? 0}</td>
      <td class="num"><b>${p.prs_merged_count ?? 0}</b></td>
      <td><span class="row">
        <button class="btn btn-ghost btn-sm js-p-edit" data-uid="${esc(p.user_id)}" type="button">Inspect / Edit</button>
        <button class="btn btn-ghost btn-sm js-p-sync" data-uid="${esc(p.user_id)}" type="button" ${lead ? '' : 'disabled'}>Sync</button>
      </span></td>
    </tr>`).join('')
    : '<tr><td colspan="9" class="small">No participants match.</td></tr>';

  $$('.js-p-edit').forEach(b => b.addEventListener('click', () => openParticipantEditor(b.dataset.uid)));
  $$('.js-p-sync').forEach(b => b.addEventListener('click', async () => {
    b.disabled = true;
    say($('#pOut'), 'Syncing participant from GitHub…');
    try {
      const res = await api(`/api/admin/participants/${encodeURIComponent(b.dataset.uid)}/sync`, { method: 'POST' });
      if (res.unavailable) throw new Error('Start the Node.js server (npm start) to sync individual participants.');
      say($('#pOut'), `Synced: ${res.data.stats.matched_repos_count ?? 0} allowed repos matched, ${res.data.stats.prs_raised_count} PRs raised, ${res.data.stats.prs_merged_count} PRs merged.`, 'ok');
      await loadParticipantsAdmin();
      if (activeParticipantId === b.dataset.uid) await openParticipantEditor(b.dataset.uid);
    } catch (e) {
      say($('#pOut'), esc(e.message), 'err');
    }
    b.disabled = !lead;
  }));
}

async function openParticipantEditor(uid) {
  activeParticipantId = uid;
  $('#pEditor').classList.remove('hide');
  say($('#peOut'), '');
  $('#peReposList').innerHTML = '<li class="small">Loading…</li>';
  $('#pePrsList').innerHTML = '<li class="small">Loading…</li>';

  let detail = null;
  try {
    const res = await api(`/api/admin/participants/${encodeURIComponent(uid)}`);
    if (!res.unavailable) detail = res.data;
  } catch (e) {
    say($('#peOut'), esc(e.message), 'err');
  }
  if (!detail) {
    const [{ data: p }, { data: s }, { data: r }, { data: pr }] = await Promise.all([
      sb.from('participants').select('*').eq('user_id', uid).maybeSingle(),
      sb.from('participant_github_stats').select('*').eq('user_id', uid).maybeSingle(),
      sb.from('participant_public_repos').select('*').eq('user_id', uid).order('stargazers_count', { ascending: false }),
      sb.from('participant_github_prs').select('*').eq('user_id', uid).order('is_merged', { ascending: false }),
    ]);
    detail = { participant: p, stats: s, repos: r || [], prs: pr || [] };
  }

  const p = detail.participant || allParticipants.find(x => x.user_id === uid) || {};
  const s = detail.stats || p;
  $('#peTitle').textContent = `@${p.github_login || s.github_login || 'participant'}`;
  $('#peMeta').textContent = `User ID: ${uid} · GitHub ID: ${p.github_id ?? s.github_id ?? '–'}${s.last_synced_at ? ' · Last synced ' + ist(s.last_synced_at) : ''}`;
  $('#peName').value = p.name ?? s.name ?? '';
  $('#peEmail').value = p.email ?? '';
  $('#peUnstop').value = p.unstop_id ?? '';
  $('#peTrackA').checked = (p.tracks || []).includes('A');
  $('#peTrackB').checked = (p.tracks || []).includes('B');
  $('#peMatchedCount').value = s.matched_repos_count ?? 0;
  $('#pePublicRepos').value = s.public_repos_count ?? 0;
  $('#peRaised').value = s.prs_raised_count ?? 0;
  $('#peMerged').value = s.prs_merged_count ?? 0;
  $('#peMatchedRepos').value = (s.matched_repos || []).join(', ');

  for (const el of ['#peName', '#peEmail', '#peUnstop', '#peTrackA', '#peTrackB', '#peMatchedCount', '#pePublicRepos', '#peRaised', '#peMerged', '#peMatchedRepos']) {
    $(el).disabled = !lead;
  }
  $('#peSaveBtn').disabled = !lead;
  $('#peSyncBtn').disabled = !lead;
  $('#peDeleteBtn').disabled = !lead;

  $('#peReposList').innerHTML = (detail.repos || []).length
    ? detail.repos.map(r => `<li><span class="row">${r.is_marked ? '<span class="chip ok">Allowed</span>' : ''}<a href="${esc(r.html_url)}" target="_blank" rel="noopener">${esc(r.full_name)}</a></span><span class="small">${r.stargazers_count ?? 0} ★${r.forked_from ? ` · forked from ${esc(r.forked_from)}` : ''}</span></li>`).join('')
    : '<li class="small">No public repos synced.</li>';
  $('#pePrsList').innerHTML = (detail.prs || []).length
    ? detail.prs.map(pr => `<li><span class="row">${pr.is_marked ? '<span class="chip ok">Allowed</span>' : ''}<span class="chip ${pr.is_merged ? 'ok' : pr.state === 'open' ? 'warn' : ''}">${esc(pr.state)}</span><a href="${esc(pr.pr_url)}" target="_blank" rel="noopener">${esc(pr.title || short(pr.pr_url))}</a></span><span class="small">${esc(pr.repo_full_name)} #${pr.pr_number}</span></li>`).join('')
    : '<li class="small">No PRs synced.</li>';
  $('#pEditor').scrollIntoView({ behavior: 'smooth', block: 'nearest' });
}

async function loadParticipantsAdmin() {
  try {
    const res = await api('/api/admin/participants');
    if (!res.unavailable && res.data) {
      allParticipants = res.data.participants || [];
    } else {
      const [{ data: ps }, { data: gs }] = await Promise.all([
        sb.from('participants').select('*').order('created_at'),
        sb.from('participant_github_stats').select('*'),
      ]);
      const byU = new Map((gs || []).map(g => [g.user_id, g]));
      allParticipants = (ps || []).map(p => ({ ...p, ...(byU.get(p.user_id) || {}), rank: null }));
    }
    const linked = allParticipants.filter(p => p.unstop_id).length;
    const raised = allParticipants.reduce((a, p) => a + (p.prs_raised_count || 0), 0);
    const merged = allParticipants.reduce((a, p) => a + (p.prs_merged_count || 0), 0);
    $('#pCount').textContent = `(${allParticipants.length})`;
    $('#pSummary').textContent = `${allParticipants.length} participants · ${linked} Unstop linked · ${raised} PRs raised · ${merged} PRs merged in allowed repos.`;
    renderParticipantsTable();
  } catch (e) {
    say($('#pOut'), esc(e.message), 'err');
  }
}

$('#pSearch').addEventListener('input', renderParticipantsTable);
$('#pFilter').addEventListener('change', renderParticipantsTable);
$('#pRefreshBtn').addEventListener('click', loadParticipantsAdmin);
$('#pCloseEdit').addEventListener('click', () => { activeParticipantId = null; $('#pEditor').classList.add('hide'); });

$('#pEditForm').addEventListener('submit', async e => {
  e.preventDefault();
  if (!activeParticipantId) return;
  $('#peSaveBtn').disabled = true;
  say($('#peOut'), 'Saving changes…');
  try {
    const tracks = [...($('#peTrackA').checked ? ['A'] : []), ...($('#peTrackB').checked ? ['B'] : [])];
    const body = {
      name: $('#peName').value.trim() || null,
      email: $('#peEmail').value.trim() || null,
      unstop_id: $('#peUnstop').value.trim() || null,
      tracks,
      matched_repos_count: Number($('#peMatchedCount').value || 0),
      public_repos_count: Number($('#pePublicRepos').value || 0),
      prs_raised_count: Number($('#peRaised').value || 0),
      prs_merged_count: Number($('#peMerged').value || 0),
      matched_repos: $('#peMatchedRepos').value.split(',').map(s => s.trim()).filter(Boolean),
    };
    const res = await api(`/api/admin/participants/${encodeURIComponent(activeParticipantId)}`, { method: 'PATCH', body });
    if (res.unavailable) throw new Error('Start the Node.js server (npm start) to edit participant records.');
    say($('#peOut'), 'Participant data updated (saved to DB, Excel, and Google Sheet).', 'ok');
    await loadParticipantsAdmin();
    await loadGitHubAdmin();
  } catch (err) {
    say($('#peOut'), esc(err.message), 'err');
  }
  $('#peSaveBtn').disabled = !lead;
});

$('#peSyncBtn').addEventListener('click', async () => {
  if (!activeParticipantId) return;
  $('#peSyncBtn').disabled = true;
  say($('#peOut'), 'Re-syncing from GitHub against allowed repos…');
  try {
    const res = await api(`/api/admin/participants/${encodeURIComponent(activeParticipantId)}/sync`, { method: 'POST' });
    if (res.unavailable) throw new Error('Start the Node.js server (npm start) to sync participants.');
    say($('#peOut'), 'Re-synced from GitHub.', 'ok');
    await loadParticipantsAdmin();
    await openParticipantEditor(activeParticipantId);
    await loadGitHubAdmin();
  } catch (err) {
    say($('#peOut'), esc(err.message), 'err');
  }
  $('#peSyncBtn').disabled = !lead;
});

$('#peDeleteBtn').addEventListener('click', async () => {
  if (!activeParticipantId) return;
  if (!confirm('Remove this participant’s GitHub stats from the leaderboard and exports?')) return;
  $('#peDeleteBtn').disabled = true;
  try {
    const res = await api(`/api/admin/participants/${encodeURIComponent(activeParticipantId)}`, { method: 'DELETE' });
    if (res.unavailable) throw new Error('Start the Node.js server (npm start) to remove participant stats.');
    activeParticipantId = null;
    $('#pEditor').classList.add('hide');
    say($('#pOut'), 'Removed participant from leaderboard and exports.', 'ok');
    await loadParticipantsAdmin();
    await loadGitHubAdmin();
  } catch (err) {
    say($('#peOut'), esc(err.message), 'err');
    $('#peDeleteBtn').disabled = !lead;
  }
});

/* ---------- Allowed repos, Excel & Google Sheet ---------- */
function renderMarkedReposList(repos = []) {
  $('#addRepoBtn').disabled = !lead;
  $('#markedRepoList').innerHTML = repos.length
    ? repos.map(r => `<li class="row" style="justify-content:space-between">
        <a href="https://github.com/${esc(r)}" target="_blank" rel="noopener" class="mono">${esc(r)}</a>
        <button class="btn btn-ghost btn-sm js-rm-repo" data-repo="${esc(r)}" type="button" ${lead ? '' : 'disabled'}>Remove</button>
      </li>`).join('')
    : '<li class="small">No allowed repos added yet. Only repos added here are calculated on the leaderboard.</li>';

  $$('.js-rm-repo').forEach(btn => btn.addEventListener('click', async () => {
    const repo = btn.dataset.repo;
    btn.disabled = true;
    try {
      const res = await api(`/api/repos?repo=${encodeURIComponent(repo)}`, { method: 'DELETE' });
      if (!res.unavailable) {
        renderMarkedReposList(res.data.repos);
        say($('#repoAdminOut'), `Removed ${esc(repo)}. Click “Recalculate all participants & Sheet” to update counts.`, 'ok');
      } else {
        const { error } = await sb.from('marked_repos').update({ active: false }).eq('full_name', repo);
        if (error) throw error;
        await loadMarkedReposAdmin();
        say($('#repoAdminOut'), `Removed ${esc(repo)}.`, 'ok');
      }
    } catch (e) {
      say($('#repoAdminOut'), esc(e.message), 'err');
      btn.disabled = false;
    }
  }));
}

async function loadMarkedReposAdmin() {
  try {
    const res = await api('/api/repos');
    if (!res.unavailable && res.data) {
      renderMarkedReposList(res.data.repos);
      return;
    }
  } catch (_) {}
  const [{ data: marked }, localCfg] = await Promise.all([
    sb.from('marked_repos').select('full_name').eq('active', true),
    fetch('/data/tracked-repos.json').then(r => r.ok ? r.json() : null).catch(() => null),
  ]);
  const set = new Set([
    ...(localCfg?.repos || []),
    ...(marked || []).map(x => x.full_name),
  ]);
  renderMarkedReposList([...set].sort());
}

$('#addRepoForm').addEventListener('submit', async e => {
  e.preventDefault();
  const repo = $('#newRepoInput').value.trim();
  const label = $('#newRepoLabel').value.trim() || null;
  if (!repo) return;
  $('#addRepoBtn').disabled = true;
  try {
    const res = await api('/api/repos', { method: 'POST', body: { repo, label } });
    if (!res.unavailable) {
      renderMarkedReposList(res.data.repos);
    } else {
      const clean = repo.replace(/^https?:\/\/(?:www\.)?github\.com\//i, '').replace(/\.git$/i, '').split('/').slice(0, 2).join('/').toLowerCase();
      const { error } = await sb.from('marked_repos').upsert({ full_name: clean, label, active: true, added_by: me.user_id });
      if (error) throw error;
      await loadMarkedReposAdmin();
    }
    $('#newRepoInput').value = '';
    $('#newRepoLabel').value = '';
    say($('#repoAdminOut'), 'Allowed repo added. Click “Recalculate all participants & Sheet” to refresh scores.', 'ok');
  } catch (err) {
    say($('#repoAdminOut'), esc(err.message), 'err');
  }
  $('#addRepoBtn').disabled = !lead;
});

async function loadGitHubAdmin() {
  let rows = [];
  try {
    const res = await api('/api/admin/participants');
    if (!res.unavailable && res.data) rows = res.data.participants || [];
  } catch (_) {}
  if (!rows.length) {
    const { data } = await sb.from('participant_github_stats').select('*');
    rows = data || [];
  }
  const repos = rows.reduce((a, r) => a + (r.public_repos_count || 0), 0);
  const matched = rows.reduce((a, r) => a + (r.matched_repos_count || 0), 0);
  const raised = rows.reduce((a, r) => a + (r.prs_raised_count || 0), 0);
  const merged = rows.reduce((a, r) => a + (r.prs_merged_count || 0), 0);
  $('#ghSummary').textContent = `${rows.length} participants · ${matched} allowed repos matched (${repos} public repos) · ${raised} PRs raised · ${merged} PRs merged.`;
  $('#sheetSyncBtn').disabled = !lead;
  $('#syncAllGhBtn').disabled = !lead;
  if (C.googleSheetUrl && C.googleSheetUrl !== '#') {
    $('#openSheetLink').href = C.googleSheetUrl;
    $('#openSheetLink').classList.remove('hide');
  }
  loadMarkedReposAdmin();
}

$('#xlsxBtn').addEventListener('click', async () => {
  const b = $('#xlsxBtn'); b.disabled = true;
  say($('#ghAdminOut'), 'Building Excel (.xlsx) workbook…');
  try {
    let resObj = await api('/api/export-excel', { method: 'GET', raw: true });
    let blob;
    if (!resObj.unavailable) {
      blob = await resObj.data.blob();
    } else {
      const { data: { session } } = await sb.auth.getSession();
      const res = await fetch(`${C.supabaseUrl}/functions/v1/export-github-excel`, {
        method: 'POST',
        headers: { Authorization: `Bearer ${session.access_token}`, apikey: C.supabaseAnonKey },
      });
      if (!res.ok) {
        let msg = `Export failed (${res.status})`;
        try { const j = await res.json(); msg = j.error || msg; } catch (_) {}
        throw new Error(msg);
      }
      blob = await res.blob();
    }
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url; a.download = 'awoc-2027-github-activity.xlsx';
    document.body.append(a); a.click(); a.remove();
    URL.revokeObjectURL(url);
    say($('#ghAdminOut'), 'Downloaded awoc-2027-github-activity.xlsx.', 'ok');
  } catch (e) {
    say($('#ghAdminOut'), esc(e.message), 'err');
  }
  b.disabled = false;
});

$('#sheetSyncBtn').addEventListener('click', async () => {
  const b = $('#sheetSyncBtn'); b.disabled = true;
  say($('#ghAdminOut'), 'Syncing live Google Sheet…');
  try {
    const res = await api('/api/sync-sheet', { method: 'POST' });
    const r = res.unavailable ? await call('sync-github', { sheet_only: true }) : res.data;
    say($('#ghAdminOut'), r.sheet?.synced
      ? `Google Sheet updated (Leaderboard: ${r.sheet.rows?.Leaderboard ?? 0}, Repos: ${r.sheet.rows?.['Public Repos'] ?? 0}, PRs: ${r.sheet.rows?.['Pull Requests'] ?? 0}).`
      : esc(r.sheet?.reason || 'Google Sheet sync skipped.'), r.sheet?.synced ? 'ok' : 'warn');
  } catch (e) {
    say($('#ghAdminOut'), esc(e.message), 'err');
  }
  b.disabled = !lead;
});

$('#syncAllGhBtn').addEventListener('click', async () => {
  if (!confirm('Re-sync GitHub repos and PRs for all participants against the marked repo list and update Excel + Google Sheet?')) return;
  const b = $('#syncAllGhBtn'); b.disabled = true;
  say($('#ghAdminOut'), 'Syncing all participants from GitHub… this may take a minute.');
  try {
    const res = await api('/api/sync-all', { method: 'POST' });
    const r = res.unavailable ? await call('sync-github', { all: true }) : res.data;
    say($('#ghAdminOut'), `Synced ${r.syncedCount} participants. Google Sheet: ${r.sheet?.synced ? 'updated' : esc(r.sheet?.reason || 'skipped')}.`, 'ok');
    loadGitHubAdmin();
    loadParticipantsAdmin();
  } catch (e) {
    say($('#ghAdminOut'), esc(e.message), 'err');
  }
  b.disabled = !lead;
});

/* ---------- start ---------- */
async function main() {
  const session = await header();
  if (!configured || !session) { location.replace('/login'); return; }
  const { data: mine } = await sb.from('staff').select('*').eq('user_id', session.user.id).maybeSingle();
  if (!mine) { $('#who').textContent = 'This page is for mentors and organisers.'; say($('#gate'), 'Roles are set by the organisers in the database. If you’re a mentor, ask the mentor coordinator to add you.', 'warn'); return; }
  me = mine; lead = me.role !== 'mentor';
  const { data: all } = await sb.from('staff').select('user_id,name,role');
  for (const s of all || []) staff[s.user_id] = s;
  $('#who').textContent = `Signed in as ${me.name || 'staff'} · ${me.role === 'mentor' ? 'Mentor' : me.role === 'lead' ? 'Mentor lead' : 'Organiser'}.`;
  $('#tools').classList.remove('hide');
  $('#mineOnly').checked = (me.assigned || []).length > 0;
  $('#mineOnly').addEventListener('change', loadQueue);
  $$('.tabs button').forEach(b => b.addEventListener('click', () => {
    $$('.tabs button').forEach(x => x.setAttribute('aria-selected', x === b));
    $$('[data-panel]').forEach(p => p.classList.toggle('hide', p.dataset.panel !== b.dataset.p));
  }));
  loadQueue(); loadParticipantsAdmin(); loadPublish(); loadImport(); loadLinks(); loadDisputes(); loadLog(); loadGitHubAdmin();
}
main();
