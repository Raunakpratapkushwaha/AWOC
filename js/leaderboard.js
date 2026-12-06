// /leaderboard: published totals per track. Public read; nothing here is live until a mentor lead publishes.
import { sb, configured, $, $$, esc, ist, header } from './app.js';

await header();
const rows = $('#rows'), when = $('#when');
let data = { A: [], B: [] };

function show(t) {
  $$('.tabs button').forEach(b => b.setAttribute('aria-selected', b.dataset.t === t));
  const list = data[t];
  rows.innerHTML = list.length ? list.map(r => `<tr>
      <td><span class="rank">${r.rank}</span></td>
      <td><a href="https://github.com/${esc(r.login)}" target="_blank" rel="noopener">${r.avatar_url ? `<img src="${esc(r.avatar_url)}&s=56" alt="" loading="lazy">` : ''}${esc(r.name || r.login)}</a> <span class="small">@${esc(r.login)}</span></td>
      <td class="num">${r.approved}</td><td class="num"><b>${r.points}</b></td></tr>`).join('')
    : `<tr><td colspan="4" class="small">${configured ? 'No approved contributions published yet. Standings appear after the first review pass in February.' : 'The leaderboard goes live during the coding period, 1–28 Feb 2027.'}</td></tr>`;
  history.replaceState(null, '', t === 'B' ? '#track-b' : '#track-a');
}
$$('.tabs button').forEach(b => b.addEventListener('click', () => show(b.dataset.t)));

if (configured) {
  const [{ data: lb, error }, { data: pub }] = await Promise.all([
    sb.from('leaderboard').select('*').order('rank'),
    sb.from('publishes').select('published_at').order('published_at', { ascending: false }).limit(1),
  ]);
  if (error) when.textContent = 'Couldn’t load the leaderboard: ' + error.message;
  else {
    for (const r of lb) data[r.track].push(r);
    when.textContent = pub?.length ? `Last updated ${ist(pub[0].published_at)}.` : '';
  }
}
show(location.hash === '#track-b' ? 'B' : 'A');
