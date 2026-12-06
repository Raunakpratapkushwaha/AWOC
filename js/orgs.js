// /orgs: the Track B eligible-org list, built from Google's official GSoC 2024-2026 lists (scripts/build_orgs.py).
import { $, esc, header } from './app.js';

header();
const { orgs } = await (await fetch('/data/orgs.json')).json();
const rows = $('#orgRows'), q = $('#q');
const auto = orgs.filter(o => !o.needs_review).length;
$('#summary').textContent = `${orgs.length} organisations. ${auto} are checked automatically on GitHub or gitlab.com; the other ${orgs.length - auto} host their code elsewhere and are being confirmed by the mentor team.`;

const where = o => {
  const links = [...o.github.map(g => `<a href="https://github.com/${esc(g)}" target="_blank" rel="noopener">github.com/${esc(g)}</a>`),
                 ...o.gitlab.map(g => `<a href="https://gitlab.com/${esc(g)}" target="_blank" rel="noopener">gitlab.com/${esc(g)}</a>`)];
  return links.length ? links.join('<br>') : `<span class="chip warn">Being confirmed</span>${o.source_code ? ` <a class="small" href="${esc(o.source_code)}" target="_blank" rel="noopener">source</a>` : ''}`;
};
function render() {
  const term = q.value.trim().toLowerCase();
  const list = term ? orgs.filter(o => o.name.toLowerCase().includes(term) || o.github.some(g => g.includes(term)) || o.gitlab.some(g => g.includes(term))) : orgs;
  rows.innerHTML = list.map(o => `<tr><td>${o.website ? `<a href="${esc(o.website)}" target="_blank" rel="noopener">${esc(o.name)}</a>` : esc(o.name)}</td>
    <td class="small">${o.years.join(', ')}</td><td>${where(o)}</td></tr>`).join('') || '<tr><td colspan="3" class="small">No organisation matches.</td></tr>';
}
q.addEventListener('input', render);
render();
