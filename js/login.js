// /login: Sign in with GitHub, as a participant (from 25 Jan; ?early for the dry run) or as staff (any time).
import { sb, configured, $, $$, say, loginOpen, header, C } from './app.js';

if (new URLSearchParams(location.search).has('early')) localStorage.setItem('awoc-early', '1');
$$('.js-register').forEach(a => { a.href = C.registerUrl; a.target = '_blank'; a.rel = 'noopener'; });

const session = await header();
const msg = $('#msg'), btn = $('#ghBtn');
let mode = location.hash === '#admin' ? 'admin' : 'participant';
const dest = () => mode === 'admin' ? '/admin' : '/dashboard';

function show() {
  $$('.tabs button').forEach(b => b.setAttribute('aria-selected', b.dataset.mode === mode));
  for (const [id, m] of [['ledeP', 'participant'], ['ticksP', 'participant'], ['regP', 'participant'], ['ledeA', 'admin'], ['ticksA', 'admin']])
    $('#' + id).classList.toggle('hide', mode !== m);
  history.replaceState(null, '', location.pathname + location.search + (mode === 'admin' ? '#admin' : ''));
  if (!configured) { btn.disabled = true; return say(msg, 'Sign-in isn’t switched on yet. It opens with onboarding on <b>25 Jan 2027</b>.', 'warn'); }
  if (mode === 'participant' && !loginOpen()) { btn.disabled = true; return say(msg, 'Sign-in opens with onboarding on <b>25 Jan 2027</b>. Register on Unstop now and come back then.', 'warn'); }
  btn.disabled = false; say(msg, '');
}

if (session) location.replace(dest());
else {
  $$('.tabs button').forEach(b => b.addEventListener('click', () => { mode = b.dataset.mode; show(); }));
  show();
  btn.addEventListener('click', async () => {
    btn.disabled = true;
    // GitHub returns everyone to /dashboard (the allowed redirect); staff are then sent on to /admin
    if (mode === 'admin') localStorage.setItem('awoc-next', '/admin'); else localStorage.removeItem('awoc-next');
    const { error } = await sb.auth.signInWithOAuth({
      provider: 'github',
      options: { redirectTo: location.origin + '/dashboard', scopes: 'read:user user:email' },
    });
    if (error) { say(msg, error.message, 'err'); btn.disabled = false; }
  });
}
