/* ------------------------------------------------------------------
   AWoC 2027 — page behaviour
   • drives the fixed scene from scroll (time of day, computer position,
     screen channel, wind gusts)
   • nav, countdown, timeline, points calculator, scroll reveals
   ------------------------------------------------------------------ */
(function () {
  const C = window.AWOC;
  const $ = (s, r = document) => r.querySelector(s);
  const $$ = (s, r = document) => [...r.querySelectorAll(s)];
  const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
  const smooth = (a, b, x) => { const t = clamp((x - a) / (b - a), 0, 1); return t * t * (3 - 2 * t); };
  const reduce = matchMedia('(prefers-reduced-motion: reduce)').matches;

  /* ---------- links from config ---------- */
  $$('.js-register').forEach(a => { a.href = C.registerUrl; a.target = '_blank'; a.rel = 'noopener'; });
  $$('.js-discord').forEach(a => { a.href = C.discordUrl; });
  const sponsorHref = 'mailto:' + C.sponsorEmail + '?subject=' + encodeURIComponent('Sponsoring ABES Winter of Code 2027');
  $$('.js-sponsor, #sponsorBtn').forEach(a => { a.href = sponsorHref; });
  $$('[data-social]').forEach(a => {
    const url = C.social[a.dataset.social];
    if (!url || url === '#') { if (a.closest('li')) a.closest('li').hidden = true; return; }
    a.href = url; a.target = '_blank'; a.rel = 'noopener';
  });

  /* =================================================================
     SCROLL → SCENE
     ================================================================= */
  const stages = $$('.stage');
  let anchors = [];
  function measure() {
    anchors = stages.map(el => {
      const r = el.getBoundingClientRect(), top = r.top + scrollY;
      // the computer sits in the middle of the free space beside the section's panel
      let x = +el.dataset.x, free = innerWidth;
      const panel = el.querySelector('.panel');
      if (panel && innerWidth > 900) {
        const pl = panel.offsetLeft, pr = pl + panel.offsetWidth;
        const left = el.classList.contains('left');            // panel on the left → computer on the right
        const a = left ? pr : 0, b = left ? innerWidth : pl;
        free = Math.max(0, b - a); x = (a + b) / 2 / innerWidth;
      }
      return { el, top, bottom: top + r.height, mid: top + r.height / 2, x, free,
        zoom: +el.dataset.zoom, mzoom: +(el.dataset.mzoom || 1), screen: el.dataset.screen };
    });
  }
  measure();
  addEventListener('resize', measure);
  addEventListener('load', measure);
  new ResizeObserver(measure).observe(document.body);

  // time of day across the page: morning at the top → day → sunset → dusk → night at the footer
  const todAt = p => p;
  let lastY = scrollY, vel = 0;
  const state = { tod: 0, x: .5, zoom: 1, screen: 'term', vel: 0, p: 0 };
  function computeState() {
    const vh = innerHeight, docH = document.documentElement.scrollHeight - vh;
    const p = docH > 0 ? clamp(scrollY / docH, 0, 1) : 0;
    const narrow = innerWidth / innerHeight < 1 || innerWidth <= 700;
    const vc = scrollY + vh * .5;
    // which two stages are we between? hold still while reading, glide in between
    let i = 0; while (i < anchors.length - 1 && vc > anchors[i + 1].mid) i++;
    const a = anchors[i], b = anchors[Math.min(i + 1, anchors.length - 1)];
    const f = a === b ? 0 : smooth(.3, .7, (vc - a.mid) / (b.mid - a.mid));
    const ax = narrow ? .5 : a.x, bx = narrow ? .5 : b.x;
    const az = narrow ? a.mzoom : a.zoom, bz = narrow ? b.mzoom : b.zoom;
    state.x = ax + (bx - ax) * f;
    // the computer may use up to ~70% of the free width beside the panel
    const af = narrow ? innerWidth : a.free, bf = narrow ? innerWidth : b.free;
    state.maxW = (af + (bf - af) * f) * .7;
    state.zoom = az + (bz - az) * f;
    // the screen shows the channel of the stage under the middle of the viewport
    const cur = anchors.find(s => vc >= s.top && vc < s.bottom) || a;
    state.screen = cur.screen;
    state.p = p; state.tod = todAt(p);
    vel = vel * .85 + (scrollY - lastY) * .15; lastY = scrollY; state.vel = vel;
    return state;
  }

  if (window.createScene) createScene($('#scene'), computeState);

  /* ---------- HUD: progress bar, clock, panel parallax ---------- */
  const bar = $('#progressBar'), clock = $('#clock'), clockTime = $('#clockTime');
  const panels = $$('.panel');
  function hud() {
    const p = state.p;
    bar.style.transform = `scaleX(${p})`;
    // the day across the page, from 07:00 to 23:30
    const mins = Math.round(420 + p * (1410 - 420));
    clockTime.textContent = `${String(Math.floor(mins / 60)).padStart(2, '0')}:${String(mins % 60).padStart(2, '0')}`;
    clock.classList.toggle('day', mins <= 1110);
    // reveal any panel that has come into view (backup for the IntersectionObserver)
    for (const el of panels) if (!el.classList.contains('in')) {
      const r = el.getBoundingClientRect();
      if (r.top < innerHeight * .88 && r.bottom > 0) { el.classList.add('in'); if (!reduce) $$('[data-count]', el).forEach(countUp); }
    }
    // panels drift a little slower than the page
    if (!reduce) {
      const vh = innerHeight;
      for (const el of panels) {
        const r = el.getBoundingClientRect();
        if (r.bottom < -200 || r.top > vh + 200) continue;
        const d = (r.top + r.height / 2 - vh / 2) / vh;
        el.style.setProperty('--py', `${(d * -40).toFixed(1)}px`);
      }
    }
    requestAnimationFrame(hud);
  }
  requestAnimationFrame(hud);

  /* ---------- nav ---------- */
  const nav = $('#nav'), menuBtn = $('#menuBtn'), links = $('.links');
  const onScroll = () => nav.classList.toggle('scrolled', scrollY > 40);
  addEventListener('scroll', onScroll, { passive: true }); onScroll();
  menuBtn.addEventListener('click', () => {
    const open = links.classList.toggle('open');
    menuBtn.setAttribute('aria-expanded', open);
    menuBtn.setAttribute('aria-label', open ? 'Close menu' : 'Open menu');
  });
  links.addEventListener('click', e => { if (e.target.tagName === 'A') { links.classList.remove('open'); menuBtn.setAttribute('aria-expanded', 'false'); } });
  const secObs = new IntersectionObserver(es => {
    es.forEach(e => { if (e.isIntersecting) $$('.links a').forEach(a => a.classList.toggle('on', a.getAttribute('href') === '#' + e.target.id)); });
  }, { rootMargin: '-45% 0px -50% 0px' });
  $$('main section[id]').forEach(s => secObs.observe(s));

  /* ---------- dates ---------- */
  const T = k => new Date(C.dates[k]).getTime();
  const istToday = () => new Date(Date.now() + 5.5 * 3600e3).toISOString().slice(0, 10);
  const status = $('#regStatus'), now0 = Date.now();
  if (now0 < T('registrationOpens')) status.textContent = 'Registrations open 12 Dec 2026';
  else if (now0 <= T('registrationCloses')) { status.textContent = 'Registrations are open · close 31 Jan 2027'; status.classList.add('live'); }
  else if (now0 <= T('codingEnds')) { status.textContent = 'Coding period is live'; status.classList.add('live'); }
  else status.textContent = 'AWoC 2027 has wrapped. See you next winter.';

  // signed in: Sign in links become Dashboard (and Admin for staff); from onboarding the Register button does too
  const signedIn = C.supabaseUrl && Object.keys(localStorage).some(k => /^sb-.+-auth-token$/.test(k));
  if (signedIn) {
    const staff = localStorage.getItem('awoc-staff');
    document.querySelectorAll('a[href="/login"]').forEach(a => {
      const li = a.closest('li');
      if (li && li.parentElement.querySelector('a[href="/dashboard"]')) li.hidden = true;
      else { a.textContent = 'Dashboard'; a.href = '/dashboard'; }
    });
    document.querySelectorAll('a[href="/login#admin"]').forEach(a => {
      if (staff) { a.textContent = 'Admin'; a.href = '/admin'; } else if (a.closest('li')) a.closest('li').hidden = true;
    });
    const navLinks = document.querySelector('#nav nav, .nav nav');
    if (staff && navLinks) { const a = document.createElement('a'); a.href = '/admin'; a.textContent = 'Admin'; navLinks.append(a); }
    if (now0 >= T('loginOpens')) {
      const b = $('.nav .js-register');
      if (b) { b.textContent = 'Dashboard'; b.href = '/dashboard'; b.removeAttribute('target'); b.removeAttribute('rel'); b.classList.remove('js-register'); }
    }
  }

  const cd = $('#countdown'), cdLabel = $('#cdLabel'), prev = {};
  function tick() {
    const n = Date.now();
    let target, label;
    if (n < T('codingStarts')) { target = T('codingStarts'); label = 'Coding starts in'; }
    else if (n <= T('codingEnds')) { target = T('codingEnds'); label = 'Coding period ends in'; }
    else { cd.parentElement.hidden = true; return; }
    cdLabel.textContent = label;
    const s = Math.max(0, Math.floor((target - n) / 1000));
    const v = { d: Math.floor(s / 86400), h: Math.floor(s % 86400 / 3600), m: Math.floor(s % 3600 / 60), s: s % 60 };
    $$('b', cd).forEach(b => {
      const t = String(v[b.dataset.u]).padStart(2, '0');
      if (prev[b.dataset.u] !== t) { b.textContent = t; b.classList.remove('tick'); void b.offsetWidth; b.classList.add('tick'); prev[b.dataset.u] = t; }
    });
  }
  tick(); setInterval(tick, 1000);

  // timeline
  const today = istToday(), tl = $('#tl');
  tl.innerHTML = C.phases.map((p, i) => {
    const state = today > p.end ? 'done' : (today >= p.start ? 'now' : '');
    return `<li class="${state}"><span class="when">${p.when}</span>
      <h3>${i}. ${p.name}${state === 'now' ? '<span class="badge">Now</span>' : ''}</h3><p>${p.what}</p></li>`;
  }).join('');
  // the timeline line fills as you scroll past it
  addEventListener('scroll', () => {
    const r = tl.getBoundingClientRect();
    tl.style.setProperty('--fill', `${clamp((innerHeight * .6 - r.top) / r.height, 0, 1) * 100}%`);
  }, { passive: true });

  /* ---------- points calculator ---------- */
  const M = [[5, 10, 18], [8, 15, 25], [12, 22, 35]];
  const stars = $('#stars'), pts = $('#pts'), note = $('#ptsNote'), rows = $$('#matrix tbody tr');
  function calc() {
    const s = Math.max(0, Number(stars.value) || 0);
    const org = s < 2000 ? 0 : s <= 15000 ? 1 : 2;
    const lvl = Number(($('input[name="lvl"]:checked') || {}).value || 0);
    pts.textContent = M[org][lvl];
    pts.classList.remove('pop'); void pts.offsetWidth; pts.classList.add('pop');
    note.textContent = `Org L${org + 1} · PR L${lvl + 1}`;
    rows.forEach((tr, r) => $$('td', tr).forEach((td, c) => td.classList.toggle('hit', r === org && c === lvl)));
  }
  $('#calc').addEventListener('input', calc);
  $('#calc').addEventListener('submit', e => e.preventDefault());
  calc();

  /* ---------- reveals + counters ---------- */
  panels.forEach(p => { p.classList.add('reveal'); [...p.children].forEach((c, i) => c.style.setProperty('--i', i)); });
  function countUp(el) {
    if (el.dataset.done) return; el.dataset.done = 1;
    const to = +el.dataset.count, t0 = performance.now();
    const step = now => { const k = clamp((now - t0) / 1200, 0, 1); el.textContent = Math.round(to * (1 - Math.pow(1 - k, 3))); if (k < 1) requestAnimationFrame(step); };
    requestAnimationFrame(step);
  }
  const rv = new IntersectionObserver(es => es.forEach(e => {
    if (!e.isIntersecting) return;
    e.target.classList.add('in'); rv.unobserve(e.target);
    if (!reduce) $$('[data-count]', e.target).forEach(countUp);
  }), { threshold: .12 });
  panels.forEach(p => rv.observe(p));
})();
