// /login: one button, Sign in with GitHub. Opens with onboarding on 25 Jan 2027 (?early for the dry run).
import { sb, configured, $, $$, say, loginOpen, header, C } from './app.js';

if (new URLSearchParams(location.search).has('early')) localStorage.setItem('awoc-early', '1');
$$('.js-register').forEach(a => { a.href = C.registerUrl; a.target = '_blank'; a.rel = 'noopener'; });

const session = await header();
const msg = $('#msg'), btn = $('#ghBtn');
if (!configured) {
  say(msg, 'Sign-in isn’t switched on yet. It opens with onboarding on <b>25 Jan 2027</b>.', 'warn');
} else if (session) {
  location.replace('/dashboard');
} else if (!loginOpen()) {
  say(msg, 'Sign-in opens with onboarding on <b>25 Jan 2027</b>. Register on Unstop now and come back then.', 'warn');
} else {
  btn.disabled = false;
  btn.addEventListener('click', async () => {
    btn.disabled = true;
    const { error } = await sb.auth.signInWithOAuth({
      provider: 'github',
      options: { redirectTo: location.origin + '/dashboard', scopes: 'read:user user:email' },
    });
    if (error) { say(msg, error.message, 'err'); btn.disabled = false; }
  });
}
