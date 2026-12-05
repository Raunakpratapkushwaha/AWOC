/* ------------------------------------------------------------------
   AWoC 2027 — the "Offline" hill scene, scroll-driven
   One fixed canvas behind the whole page. Every frame it asks the page
   for a state { sky, x, scale, screen, vel, p } and renders:
     • sky + stars + drifting dandelion seeds
     • the grassy hill
     • the retro computer, gliding to x/scale with a small lean,
       its screen switching "channels" per section
   Usage: createScene(canvas, () => state)
   ------------------------------------------------------------------ */
(function () {
  const hex = h => [1, 3, 5].map(i => parseInt(h.slice(i, i + 2), 16));
  const mix = (a, b, t) => a.map((v, i) => v + (b[i] - v) * t);
  const rgb = (c, a = 1) => `rgba(${c[0] | 0},${c[1] | 0},${c[2] | 0},${a})`;
  const shade = (c, k) => c.map(v => Math.max(0, Math.min(255, v * k)));
  const ease = t => (t < .5 ? 2 * t * t : 1 - Math.pow(-2 * t + 2, 2) / 2);
  const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
  const rnd = (a, b) => a + Math.random() * (b - a);
  const MONO = 'ui-monospace, "JetBrains Mono", Menlo, Consolas, monospace';
  const SERIF = '"Instrument Serif", Georgia, serif';

  /* ---------- times of day ---------- */
  const ENV = {
    night:  { sky: ['#060f27', '#0f2556', '#244687'], body: '#8e9396', stars: 1,   g: [1, 0, 0],     sun: 0,   ref: '#2a4a8a' },
    day:    { sky: ['#2c5fbb', '#5b91db', '#acccec'], body: '#ebdec1', stars: 0,   g: [0, 1, 0],     sun: 0,   ref: '#9cc2ea' },
    sunset: { sky: ['#3a5196', '#8088b4', '#efb57a'], body: '#e6c9a0', stars: .12, g: [0, 0, 1],     sun: 1,   ref: '#e9b27a' },
    dusk:   { sky: ['#0c1944', '#1e3677', '#55608f'], body: '#a3a0a6', stars: .7,  g: [.55, 0, .45], sun: .25, ref: '#4a5a8a' }
  };
  for (const k in ENV) { const e = ENV[k]; e.sky = e.sky.map(hex); e.body = hex(e.body); e.ref = hex(e.ref); }
  const KEYS = [[0, 'night'], [.16, 'night'], [.30, 'day'], [.56, 'day'], [.68, 'sunset'], [.80, 'dusk'], [.88, 'night'], [1, 'night']];
  function envAt(t) {
    t = clamp(t, 0, 1);
    let i = 0; while (i < KEYS.length - 2 && t > KEYS[i + 1][0]) i++;
    const [t0, a] = KEYS[i], [t1, b] = KEYS[i + 1], f = ease(t1 > t0 ? (t - t0) / (t1 - t0) : 0);
    const A = ENV[a], B = ENV[b];
    return { sky: A.sky.map((c, j) => mix(c, B.sky[j], f)), body: mix(A.body, B.body, f),
      stars: A.stars + (B.stars - A.stars) * f, g: mix(A.g, B.g, f), sun: A.sun + (B.sun - A.sun) * f,
      ref: mix(A.ref, B.ref, f), dark: 1 - (A.g[1] + (B.g[1] - A.g[1]) * f) };
  }

  const PAL = [ // grass: [ground, blade dark, blade light] — night, day, sunset
    ['#0d1712', '#17261f', '#5f8577'], ['#2c3b0c', '#3f5a12', '#c3d45a'], ['#2e2a0e', '#4d4a17', '#e0b04f']
  ].map(p => p.map(hex));
  const BARS = ['#c0c0c0', '#c0c000', '#00c0c0', '#00c000', '#c000c0', '#c00000', '#0000c0'];
  const GREEN = '#7cffa0', GOLD = '#f2c27e', DIM = 'rgba(160,255,190,.55)';

  function rr(ctx, x, y, w, h, r) {
    ctx.beginPath();
    if (ctx.roundRect) { ctx.roundRect(x, y, w, h, r); return; }
    ctx.moveTo(x + r, y); ctx.arcTo(x + w, y, x + w, y + h, r); ctx.arcTo(x + w, y + h, x, y + h, r);
    ctx.arcTo(x, y + h, x, y, r); ctx.arcTo(x, y, x + w, y, r); ctx.closePath();
  }

  /* =================================================================
     SCREEN CHANNELS — each draws into the screen rect (x, y, w, h)
     k = ms since this channel came on
     ================================================================= */
  const SCRIPT = ['$ git clone awoc/app', '$ git checkout -b fix', '$ git commit -m "docs"', '$ git push origin fix', '✓ PR merged · +10 pts'];
  const CH = {
    term(c, x, y, w, h, k, now) {
      bg(c, x, y, w, h, '#07130d');
      const pad = w * .08, fs = Math.max(5, w / 17), lh = fs * 1.45;
      c.fillStyle = 'rgba(124,255,160,.14)'; c.fillRect(x, y, w, lh * .95);
      c.font = `${fs * .82}px ${MONO}`; c.fillStyle = DIM; c.textBaseline = 'middle';
      c.fillText('awoc@winter: ~', x + pad, y + lh * .48);
      c.font = `${fs}px ${MONO}`;
      const total = SCRIPT.reduce((a, l) => a + l.length + 8, 0);
      const chars = Math.floor(k / 55) % (total + 40);
      let left = chars, yy = y + lh * 1.6, last = null;
      for (const line of SCRIPT) {
        if (left <= 0) break;
        const s = line.slice(0, Math.min(line.length, left));
        c.fillStyle = line.startsWith('✓') ? '#ffe27a' : GREEN; c.fillText(s, x + pad, yy);
        last = { x: x + pad + c.measureText(s).width, y: yy }; left -= line.length + 8; yy += lh;
      }
      if (!last) last = { x: x + pad, y: yy };
      blink(c, now) && (c.fillStyle = GREEN, c.fillRect(last.x + 2, last.y - fs * .45, fs * .55, fs * .9));
      const cols = 12, cs = (w - pad * 2) / cols, lit = Math.floor(chars / 9);
      for (let i = 0; i < cols; i++) {
        c.fillStyle = i < lit % (cols + 4) ? ['#1f6f3a', '#2ea44f', '#56d364'][i % 3] : 'rgba(124,255,160,.10)';
        c.fillRect(x + pad + i * cs, y + h - cs - pad * .6, cs * .78, cs * .78);
      }
    },
    cal(c, x, y, w, h, k, now) {             // About: February filling up
      bg(c, x, y, w, h, '#0a1226');
      const pad = w * .09, fs = w / 13;
      c.textBaseline = 'middle'; c.font = `${fs}px ${MONO}`; c.fillStyle = GOLD;
      c.fillText('FEB 2027', x + pad, y + pad + fs * .4);
      c.fillStyle = 'rgba(255,255,255,.5)'; c.textAlign = 'right';
      const day = Math.min(28, Math.floor(k / 140) % 36);
      c.fillText(`day ${String(Math.max(1, day)).padStart(2, '0')}`, x + w - pad, y + pad + fs * .4); c.textAlign = 'left';
      const gx = x + pad, gy = y + pad + fs * 1.4, gw = w - pad * 2, gh = h - (gy - y) - pad * .8;
      const cw = gw / 7, chh = gh / 4;
      for (let i = 0; i < 28; i++) {
        const cx = gx + (i % 7) * cw, cy = gy + Math.floor(i / 7) * chh;
        const on = i < day;
        c.fillStyle = on ? ['#1f6f3a', '#2ea44f', '#56d364', '#2ea44f'][i % 4] : 'rgba(255,255,255,.07)';
        rr(c, cx + cw * .1, cy + chh * .1, cw * .8, chh * .8, cw * .12); c.fill();
        if (i === day - 1) { c.strokeStyle = GOLD; c.lineWidth = Math.max(1, w / 120); c.stroke(); }
      }
    },
    tracks(c, x, y, w, h, k) {               // Tracks: A | B
      bg(c, x, y, w, h, '#0a1226');
      const side = Math.floor(k / 1300) % 2;
      [[0, 'A', 'CAMPUS', 'rgba(143,182,255,'], [1, 'B', 'GSoC', 'rgba(242,194,126,']].forEach(([i, L, lab, col]) => {
        const hx = x + i * w / 2, act = side === i;
        c.fillStyle = col + (act ? '.22)' : '.05)'); c.fillRect(hx, y, w / 2, h);
        c.textAlign = 'center'; c.textBaseline = 'middle';
        c.font = `${h * .46}px ${SERIF}`; c.fillStyle = act ? '#fff' : 'rgba(255,255,255,.35)';
        c.fillText(L, hx + w / 4, y + h * .44);
        c.font = `${w / 15}px ${MONO}`; c.fillStyle = act ? col + '1)' : 'rgba(255,255,255,.3)';
        c.fillText(lab, hx + w / 4, y + h * .8);
      });
      c.fillStyle = 'rgba(255,255,255,.25)'; c.fillRect(x + w / 2 - .5, y + h * .12, 1, h * .76);
      c.textAlign = 'left';
    },
    pipe(c, x, y, w, h, k) {                 // How it works: a PR travelling the pipeline
      bg(c, x, y, w, h, '#07130d');
      const names = ['REGISTER', 'PICK ISSUE', 'OPEN PR', 'MENTOR ✓', 'LEADERBOARD'];
      const pos = (k / 1100) % 5.6, idx = Math.min(4, Math.floor(pos));
      const pad = w * .12, cy = y + h * .42, step = (w - pad * 2) / 4;
      c.strokeStyle = 'rgba(124,255,160,.25)'; c.lineWidth = Math.max(1, w / 90);
      c.beginPath(); c.moveTo(x + pad, cy); c.lineTo(x + w - pad, cy); c.stroke();
      c.strokeStyle = GREEN; c.beginPath(); c.moveTo(x + pad, cy); c.lineTo(x + pad + Math.min(4, pos) * step, cy); c.stroke();
      for (let i = 0; i < 5; i++) {
        const nx = x + pad + i * step, on = pos >= i;
        c.fillStyle = on ? GREEN : '#0f2a1b'; c.strokeStyle = GREEN;
        c.beginPath(); c.arc(nx, cy, w * .035, 0, 6.3); c.fill(); c.stroke();
      }
      const px = x + pad + Math.min(4, pos) * step;
      c.fillStyle = 'rgba(124,255,160,.3)'; c.beginPath(); c.arc(px, cy, w * .07, 0, 6.3); c.fill();
      c.textAlign = 'center'; c.textBaseline = 'middle';
      c.font = `${w / 12}px ${MONO}`; c.fillStyle = idx === 4 ? '#ffe27a' : GREEN;
      c.fillText(names[idx], x + w / 2, y + h * .72);
      c.font = `${w / 18}px ${MONO}`; c.fillStyle = DIM; c.fillText(`step ${idx + 1}/5`, x + w / 2, y + h * .16);
      c.textAlign = 'left';
    },
    score(c, x, y, w, h, k) {                // Scoring: points ticking up
      bg(c, x, y, w, h, '#0a1226');
      const vals = [5, 10, 18, 8, 15, 25, 12, 22, 35], i = Math.floor(k / 1200) % vals.length;
      const f = clamp((k % 1200) / 500, 0, 1), v = Math.round(vals[i] * ease(f));
      c.textAlign = 'center'; c.textBaseline = 'middle';
      c.font = `${h * .48}px ${SERIF}`; c.fillStyle = GOLD; c.fillText(`+${v}`, x + w / 2, y + h * .42);
      c.font = `${w / 15}px ${MONO}`; c.fillStyle = 'rgba(255,255,255,.55)';
      c.fillText(`org L${Math.floor(i / 3) + 1} · PR L${i % 3 + 1}`, x + w / 2, y + h * .14);
      const bw = w * .72, bx = x + (w - bw) / 2, by = y + h * .76;
      c.fillStyle = 'rgba(255,255,255,.1)'; rr(c, bx, by, bw, h * .07, h * .035); c.fill();
      c.fillStyle = GOLD; rr(c, bx, by, Math.max(h * .07, bw * (v / 35)), h * .07, h * .035); c.fill();
      c.textAlign = 'left';
    },
    call(c, x, y, w, h, k, now) {            // Mentorship: a live call
      bg(c, x, y, w, h, '#0c1328');
      const pad = w * .06, tw = (w - pad * 3) / 2, th = h * .58, ty = y + h * .16;
      const speaker = Math.floor(k / 1500) % 2;
      [['#8fb6ff', '#2b4a8a', 'GUEST'], ['#7cffa0', '#1d5a38', 'MENTOR']].forEach(([fg, bgc, lab], i) => {
        const tx = x + pad + i * (tw + pad);
        c.fillStyle = bgc; rr(c, tx, ty, tw, th, w * .03); c.fill();
        if (i === speaker) { c.strokeStyle = fg; c.lineWidth = Math.max(1.2, w / 70); rr(c, tx, ty, tw, th, w * .03); c.stroke(); }
        const hx = tx + tw / 2, hy = ty + th * .4, r = tw * .17;
        c.fillStyle = fg; c.beginPath(); c.arc(hx, hy, r, 0, 6.3); c.fill();
        c.beginPath(); c.ellipse(hx, ty + th * .98, r * 2, r * 1.3, 0, Math.PI, 0); c.fill();
        if (i === speaker) {                // speaking ripple
          const p = (now % 900) / 900; c.strokeStyle = `rgba(255,255,255,${.6 * (1 - p)})`; c.lineWidth = 1;
          c.beginPath(); c.arc(hx, hy, r * (1.2 + p * .8), 0, 6.3); c.stroke();
        }
        c.font = `${w / 22}px ${MONO}`; c.fillStyle = 'rgba(255,255,255,.75)'; c.textBaseline = 'middle';
        c.fillText(lab, tx + tw * .06, ty + th * .1);
      });
      c.font = `${w / 18}px ${MONO}`; c.textBaseline = 'middle';
      if (blink(c, now)) { c.fillStyle = '#ff5a5a'; c.beginPath(); c.arc(x + pad + w * .02, y + h * .08, w * .02, 0, 6.3); c.fill(); }
      c.fillStyle = 'rgba(255,255,255,.8)'; c.fillText('LIVE · week ' + (Math.floor(k / 3000) % 4 + 1), x + pad + w * .06, y + h * .085);
      const bx = x + w / 2, byy = y + h * .87;
      [['rgba(255,255,255,.25)', -1], ['rgba(255,255,255,.25)', 0], ['#ff5a5a', 1]].forEach(([col, o]) => {
        c.fillStyle = col; c.beginPath(); c.arc(bx + o * w * .1, byy, w * .032, 0, 6.3); c.fill();
      });
    },
    timer(c, x, y, w, h, k) {                // Hackathon: 3-hour countdown, fast-forwarded
      bg(c, x, y, w, h, '#120d07');
      const total = 3 * 3600, left = Math.max(0, total - Math.floor(k * 1.6) % (total + 400));
      const hh = Math.floor(left / 3600), mm = Math.floor(left % 3600 / 60), ss = left % 60;
      c.textAlign = 'center'; c.textBaseline = 'middle';
      c.font = `${w / 17}px ${MONO}`; c.fillStyle = 'rgba(255,226,122,.6)'; c.fillText('MINI HACKATHON', x + w / 2, y + h * .17);
      c.font = `${w / 6.2}px ${MONO}`; c.fillStyle = left ? '#ffe27a' : GREEN;
      c.fillText(left ? `${hh}:${String(mm).padStart(2, '0')}:${String(ss).padStart(2, '0')}` : 'DEMO!', x + w / 2, y + h * .48);
      const bw = w * .74, bx = x + (w - bw) / 2, by = y + h * .74;
      c.fillStyle = 'rgba(255,255,255,.1)'; c.fillRect(bx, by, bw, h * .05);
      c.fillStyle = '#ffe27a'; c.fillRect(bx, by, bw * (1 - left / total), h * .05);
      c.textAlign = 'left';
    },
    prog(c, x, y, w, h, k) {                 // Timeline: phases loading
      bg(c, x, y, w, h, '#07130d');
      const ph = ['groundwork', 'launch', 'registration', 'onboarding', 'coding', 'evaluation', 'closing'];
      const f = (k / 7000) % 1.15, pc = Math.min(1, f), i = Math.min(6, Math.floor(pc * 7));
      const pad = w * .1;
      c.textBaseline = 'middle'; c.font = `${w / 16}px ${MONO}`; c.fillStyle = DIM;
      c.fillText('$ awoc --timeline', x + pad, y + h * .17);
      c.font = `${w / 11}px ${MONO}`; c.fillStyle = GREEN; c.fillText(`${i}. ${ph[i]}`, x + pad, y + h * .42);
      const bw = w - pad * 2, by = y + h * .62, seg = bw / 7;
      for (let s = 0; s < 7; s++) {
        c.fillStyle = s < i ? GREEN : s === i ? 'rgba(124,255,160,.55)' : 'rgba(124,255,160,.12)';
        c.fillRect(x + pad + s * seg + 1, by, seg - 3, h * .1);
      }
      c.font = `${w / 16}px ${MONO}`; c.fillStyle = 'rgba(255,255,255,.55)'; c.textAlign = 'right';
      c.fillText(`${Math.round(pc * 100)}%`, x + w - pad, y + h * .84); c.textAlign = 'left';
    },
    bars(c, x, y, w, h) {                    // Partners: the broadcast colour bars
      const bw = w / BARS.length;
      BARS.forEach((col, i) => { c.fillStyle = col; c.fillRect(x + i * bw, y, bw + 1, h); });
      c.fillStyle = 'rgba(255,255,255,.15)'; c.fillRect(x, y, w, h);
      const lw = w * .62, lh = h * .2, lx = x + (w - lw) / 2, ly = y + h * .4;
      c.fillStyle = 'rgba(10,18,40,.85)'; c.fillRect(lx, ly, lw, lh);
      c.textAlign = 'center'; c.textBaseline = 'middle'; c.font = `${w / 16}px ${MONO}`; c.fillStyle = '#fff';
      c.fillText('YOUR LOGO HERE', x + w / 2, ly + lh / 2); c.textAlign = 'left';
    },
    ask(c, x, y, w, h, k, now) {             // FAQ: a blinking question
      bg(c, x, y, w, h, '#0a1226');
      c.textAlign = 'center'; c.textBaseline = 'middle';
      c.globalAlpha = .65 + .35 * Math.sin(now / 400);
      c.font = `${h * .55}px ${SERIF}`; c.fillStyle = GOLD; c.fillText('?', x + w / 2, y + h * .4);
      c.globalAlpha = 1; c.textAlign = 'left';
      const q = '> ask anything', n = Math.floor(k / 80) % (q.length + 20), s = q.slice(0, n);
      c.font = `${w / 14}px ${MONO}`; c.fillStyle = GREEN;
      const tw = c.measureText(q).width, tx = x + (w - tw) / 2;
      c.fillText(s, tx, y + h * .8);
      if (blink(c, now)) c.fillRect(tx + c.measureText(s).width + 2, y + h * .8 - w / 30, w / 26, w / 15);
    },
    power(c, x, y, w, h, k, now) {           // Footer: the power symbol, breathing
      bg(c, x, y, w, h, '#060a16');
      const cx = x + w / 2, cy = y + h * .42, r = h * .2, pulse = .55 + .45 * Math.sin(now / 700);
      c.shadowColor = `rgba(143,182,255,${pulse})`; c.shadowBlur = w * .08;
      c.strokeStyle = `rgba(200,220,255,${.6 + pulse * .4})`; c.lineWidth = Math.max(2, w / 32); c.lineCap = 'round';
      c.beginPath(); c.arc(cx, cy, r, -Math.PI / 2 + .75, -Math.PI / 2 - .75 + Math.PI * 2); c.stroke();
      c.beginPath(); c.moveTo(cx, cy - r * 1.25); c.lineTo(cx, cy - r * .1); c.stroke();
      c.shadowBlur = 0; c.lineCap = 'butt';
      c.textAlign = 'center'; c.textBaseline = 'middle'; c.font = `${w / 14}px ${MONO}`; c.fillStyle = 'rgba(200,220,255,.8)';
      c.fillText('see you in feb', cx, y + h * .82); c.textAlign = 'left';
    }
  };
  function bg(c, x, y, w, h, col) { c.fillStyle = col; c.fillRect(x, y, w, h); }
  function blink(c, now) { return Math.floor(now / 450) % 2 === 0; }

  /* =================================================================
     SCENE
     ================================================================= */
  window.createScene = function (canvas, getState) {
    const ctx = canvas.getContext('2d');
    const reduce = matchMedia('(prefers-reduced-motion: reduce)').matches;
    let W = 0, H = 0, DPR = 1, grass = { back: [], front: [] }, stars = [], seeds = [];
    const cur = { x: null, scale: null, lean: 0 };
    let screen = { cur: null, prev: null, since: 0, switchAt: -1e9 }, bootAt = performance.now() + 500, last = performance.now();
    const hill = () => (W < 600 ? .82 : .78);
    const surf = x => H * (hill() + .115 - .115 * Math.exp(-Math.pow((x / W - .6) / .55, 2)));

    function buildGrass() {
      const n = Math.min(10000, Math.floor(W * H / 100));
      const s = Math.max(.7, Math.min(1.6, H / 800));
      const blades = [];
      for (let i = 0; i < n; i++) {
        const x = rnd(-10, W + 10), top = surf(x);
        const y = top - 2 + Math.pow(Math.random(), 1.3) * (H - top + 14);
        const depth = Math.min(1, (y - top) / (H - top + 1));
        blades.push({ x, y, top, len: (5 + rnd(0, 18)) * s * (.55 + depth * 1.1), lean: rnd(-.55, .55),
          w: (.7 + rnd(0, 1.2)) * (.6 + depth), b: Math.random(), depth });
      }
      blades.sort((a, b) => a.y - b.y);
      const GD = Math.min(DPR, 1.5);
      grass = { back: [], front: [] };
      PAL.forEach(([ground, dk, lt]) => {
        const mk = () => { const c = document.createElement('canvas'); c.width = W * GD; c.height = H * GD;
          const g = c.getContext('2d'); g.scale(GD, GD); g.lineCap = 'round'; return [c, g]; };
        const [bc, bg2] = mk(), [fc, fg] = mk();
        bg2.beginPath(); bg2.moveTo(0, H);
        for (let x = 0; x <= W + 8; x += 8) bg2.lineTo(x, surf(x) + 3);
        bg2.lineTo(W, H); bg2.closePath(); bg2.fillStyle = rgb(ground); bg2.fill();
        for (const bl of blades) {
          // blades rooted just below the rim are drawn in front of the computer's base
          const g = bl.y > bl.top + 3 * s ? fg : bg2;
          const col = mix(dk, lt, Math.min(1, bl.b * .75 + (1 - bl.depth) * .45));
          g.strokeStyle = rgb(col, .95); g.lineWidth = bl.w;
          g.beginPath(); g.moveTo(bl.x, bl.y);
          g.quadraticCurveTo(bl.x + bl.lean * bl.len * .2, bl.y - bl.len * .6, bl.x + bl.lean * bl.len, bl.y - bl.len); g.stroke();
        }
        const fade = fg.createLinearGradient(0, H * .8, 0, H);
        fade.addColorStop(0, 'rgba(0,0,0,0)'); fade.addColorStop(1, 'rgba(0,0,0,.35)');
        fg.globalCompositeOperation = 'source-atop'; fg.fillStyle = fade; fg.fillRect(0, 0, W, H);
        grass.back.push(bc); grass.front.push(fc);
      });
    }
    function buildSky() {
      stars = [];
      const n = Math.floor(W * H / 5200);
      for (let i = 0; i < n; i++) {
        const x = rnd(0, W), y = rnd(-60, surf(x) - 10);
        stars.push({ x, y, r: Math.random() < .08 ? rnd(1.4, 2.2) : rnd(.4, 1.3), p: rnd(0, 6.3), sp: rnd(.6, 2), cross: Math.random() < .05 });
      }
      seeds = [];
      const m = Math.max(14, Math.floor(W / 38));
      for (let i = 0; i < m; i++) seeds.push(newSeed(true));
    }
    function newSeed(anywhere) {
      const s = Math.max(.7, H / 900);
      return { x: anywhere ? rnd(0, W) : rnd(-60, -10), y: rnd(H * .08, H * .98), vx: rnd(.12, .45), vy: rnd(-.14, .02),
        size: rnd(3, 9) * s, rot: 0, ph: rnd(0, 6.3), front: Math.random() < .35, blur: Math.random() < .3 };
    }
    function drawSeed(sd, a) {
      ctx.save(); ctx.translate(sd.x, sd.y); ctx.rotate(sd.rot);
      ctx.globalAlpha = a * (sd.blur ? .45 : .85);
      ctx.strokeStyle = '#fff'; ctx.fillStyle = '#fff'; ctx.lineWidth = sd.blur ? 1.2 : .7;
      ctx.beginPath(); ctx.moveTo(0, 0); ctx.lineTo(0, sd.size * 1.3); ctx.stroke();
      ctx.beginPath(); ctx.arc(0, sd.size * 1.35, sd.size * .1, 0, 6.3); ctx.fill();
      ctx.lineWidth = .5;
      for (let k = 0; k < 11; k++) {
        const ang = -Math.PI / 2 + (k - 5) * .26;
        ctx.beginPath(); ctx.moveTo(0, 0); ctx.lineTo(Math.cos(ang) * sd.size, Math.sin(ang) * sd.size * .85); ctx.stroke();
      }
      ctx.restore();
    }

    function scanlines(x, y, w, h, now) {
      ctx.fillStyle = 'rgba(0,0,0,.16)';
      for (let yy = y; yy < y + h; yy += 3) ctx.fillRect(x, yy, w, 1);
      const band = y + ((now / 18) % (h * 1.4)) - h * .2;
      const g = ctx.createLinearGradient(0, band - h * .12, 0, band + h * .12);
      g.addColorStop(0, 'rgba(255,255,255,0)'); g.addColorStop(.5, 'rgba(255,255,255,.09)'); g.addColorStop(1, 'rgba(255,255,255,0)');
      ctx.fillStyle = g; ctx.fillRect(x, y, w, h);
    }
    function staticNoise(x, y, w, h, a) {
      const n = 160;
      for (let i = 0; i < n; i++) {
        const v = Math.random() * 255 | 0; ctx.fillStyle = `rgba(${v},${v},${v},${a})`;
        ctx.fillRect(x + Math.random() * w, y + Math.random() * h, rnd(1, w / 14), rnd(1, 2.5));
      }
    }
    // draw a channel squeezed vertically to `open` (0..1) — the CRT channel-switch look
    function channel(name, x, y, w, h, k, now, open) {
      if (open <= 0) return;
      const lh = Math.max(1.5, h * open);
      ctx.save(); ctx.beginPath(); ctx.rect(x, y + h / 2 - lh / 2, w, lh); ctx.clip();
      (CH[name] || CH.term)(ctx, x, y, w, h, k, now);
      ctx.restore();
    }

    function drawScreen(sx, sy, sw, sh, now) {
      const glass = ctx.createRadialGradient(sx + sw * .45, sy + sh * .45, 2, sx + sw / 2, sy + sh / 2, sw * .75);
      glass.addColorStop(0, '#1d2127'); glass.addColorStop(1, '#040506');
      ctx.fillStyle = glass; ctx.fillRect(sx, sy, sw, sh);
      // power-on boot: line → white → colour bars → first channel
      const b = now - bootAt;
      if (b < 0) return 0;
      if (b < 260) { const l = Math.max(2, sh * ease(b / 260)); ctx.fillStyle = '#fff'; ctx.fillRect(sx, sy + sh / 2 - l / 2, sw, l); return b / 260; }
      if (b < 1100) { CH.bars(ctx, sx, sy, sw, sh); ctx.fillStyle = `rgba(255,255,255,${Math.max(0, 1 - (b - 260) / 300)})`; ctx.fillRect(sx, sy, sw, sh); return .9; }
      const d = now - screen.switchAt;
      if (d < 220 && screen.prev) {
        channel(screen.prev, sx, sy, sw, sh, now - screen.prevSince, now, 1 - ease(d / 220));
        ctx.fillStyle = `rgba(255,255,255,${.5 * d / 220})`; ctx.fillRect(sx, sy + sh / 2 - 1, sw, 2);
        staticNoise(sx, sy, sw, sh, .35);
      } else if (d < 440) {
        channel(screen.cur, sx, sy, sw, sh, now - screen.since, now, ease((d - 220) / 220));
        staticNoise(sx, sy, sw, sh, .25 * (1 - (d - 220) / 220));
      } else channel(screen.cur, sx, sy, sw, sh, now - screen.since, now, 1);
      scanlines(sx, sy, sw, sh, now);
      return screen.cur === 'bars' ? .85 : .55;
    }

    function drawComputer(env, now, st) {
      const ch = Math.min(H * cur.scale, W * (W < 600 ? .42 : .55)), w = ch * .86, h = ch;
      const baseX = W * cur.x, x = baseX - w / 2, groundY = surf(baseX), y = groundY - h + h * .03, body = env.body;
      // shadow on the hill
      ctx.save(); ctx.beginPath(); ctx.moveTo(0, H);
      for (let xx = 0; xx <= W + 8; xx += 8) ctx.lineTo(xx, surf(xx) + 4);
      ctx.lineTo(W, H); ctx.closePath(); ctx.clip();
      const shd = ctx.createRadialGradient(baseX, y + h, 2, baseX, y + h, w * .75);
      shd.addColorStop(0, `rgba(0,0,0,${.45 - env.dark * .1})`); shd.addColorStop(1, 'rgba(0,0,0,0)');
      ctx.fillStyle = shd; ctx.beginPath(); ctx.ellipse(baseX, y + h, w * .75, h * .08, 0, 0, 6.3); ctx.fill();
      ctx.restore();
      // lean while gliding
      ctx.save(); ctx.translate(baseX, y + h); ctx.rotate(cur.lean); ctx.translate(-baseX, -(y + h));
      const g = ctx.createLinearGradient(x, y, x + w, y + h);
      g.addColorStop(0, rgb(shade(body, 1.07))); g.addColorStop(.55, rgb(body)); g.addColorStop(1, rgb(shade(body, .8)));
      rr(ctx, x, y, w, h, w * .045); ctx.fillStyle = g; ctx.fill();
      ctx.strokeStyle = rgb(shade(body, 1.18), .55); ctx.lineWidth = Math.max(1, w * .006);
      rr(ctx, x + 1, y + 1, w - 2, h - 2, w * .042); ctx.stroke();
      const sg = ctx.createLinearGradient(x + w * .94, 0, x + w, 0);
      sg.addColorStop(0, 'rgba(0,0,0,0)'); sg.addColorStop(1, 'rgba(0,0,0,.18)');
      ctx.fillStyle = sg; rr(ctx, x, y, w, h, w * .045); ctx.fill();
      ctx.fillStyle = rgb(shade(body, .78), .7); ctx.fillRect(x + w * .03, y + h * .9, w * .94, Math.max(1, h * .006));
      const bx = x + w * .11, by = y + h * .075, bw = w * .78, bh = h * .56;
      const bgr = ctx.createLinearGradient(0, by, 0, by + bh);
      bgr.addColorStop(0, rgb(shade(body, .72))); bgr.addColorStop(1, rgb(shade(body, .9)));
      rr(ctx, bx, by, bw, bh, w * .05); ctx.fillStyle = bgr; ctx.fill();
      const sx = bx + bw * .07, sy = by + bh * .08, sw = bw * .86, sh = bh * .84;
      ctx.save(); rr(ctx, sx, sy, sw, sh, w * .07); ctx.clip();
      const lum = drawScreen(sx, sy, sw, sh, now);
      const vg = ctx.createRadialGradient(sx + sw / 2, sy + sh / 2, sw * .25, sx + sw / 2, sy + sh / 2, sw * .75);
      vg.addColorStop(0, 'rgba(0,0,0,0)'); vg.addColorStop(1, 'rgba(0,0,0,.5)');
      ctx.fillStyle = vg; ctx.fillRect(sx, sy, sw, sh);
      const rf = ctx.createLinearGradient(sx, sy, sx + sw * .5, sy + sh * .6);
      rf.addColorStop(0, rgb(env.ref, .2 + env.dark * .08)); rf.addColorStop(1, rgb(env.ref, 0));
      ctx.fillStyle = rf; ctx.fillRect(sx, sy, sw, sh);
      ctx.fillStyle = 'rgba(255,255,255,.45)'; ctx.beginPath();
      ctx.ellipse(sx + sw * .16, sy + sh * .16, sw * .035, sh * .03, -.6, 0, 6.3); ctx.fill();
      ctx.restore();
      const fx = x + w * .5, fy = y + h * .735;
      rr(ctx, fx, fy, w * .36, h * .032, h * .01); ctx.fillStyle = rgb(shade(body, .35)); ctx.fill();
      rr(ctx, fx + w * .27, fy - h * .002, w * .09, h * .036, h * .008); ctx.fillStyle = rgb(shade(body, .9)); ctx.fill();
      rr(ctx, fx + w * .28, fy + h * .004, w * .07, h * .024, h * .006); ctx.fillStyle = rgb(shade(body, .6)); ctx.fill();
      ctx.restore();
      return { lum, gx: sx + sw / 2, gy: sy + sh / 2, w, sw, green: ['term', 'pipe', 'prog', 'ask'].includes(screen.cur) };
    }

    function layer(list, wts) {
      wts.forEach((wt, i) => { if (wt > .002) { ctx.globalAlpha = wt; ctx.drawImage(list[i], 0, 0, W, H); } });
      ctx.globalAlpha = 1;
    }

    function frame(now) {
      const st = getState();
      const dt = Math.min(.05, (now - last) / 1000); last = now;
      // glide toward the section's spot, leaning in the direction of travel
      if (cur.x === null) { cur.x = st.x; cur.scale = st.scale; }
      const k = reduce ? 1 : Math.min(1, dt * 4.5);
      const dx = (st.x - cur.x) * k;
      cur.x += dx; cur.scale += (st.scale - cur.scale) * k;
      cur.lean += (clamp(-dx * 9, -.12, .12) - cur.lean) * Math.min(1, dt * 8);
      if (st.screen !== screen.cur) {
        screen.prev = screen.cur; screen.prevSince = screen.since;
        screen.cur = st.screen; screen.since = now; screen.switchAt = screen.prev ? now : -1e9;
      }

      const env = envAt(st.sky), horizon = surf(W * .6);
      const sk = ctx.createLinearGradient(0, 0, 0, horizon);
      sk.addColorStop(0, rgb(env.sky[0])); sk.addColorStop(.55, rgb(env.sky[1])); sk.addColorStop(1, rgb(env.sky[2]));
      ctx.fillStyle = sk; ctx.fillRect(0, 0, W, H);
      if (env.sun > .01) {
        const sg = ctx.createRadialGradient(W * .8, horizon, 0, W * .8, horizon, W * .7);
        sg.addColorStop(0, `rgba(255,190,120,${.45 * env.sun})`); sg.addColorStop(1, 'rgba(255,190,120,0)');
        ctx.fillStyle = sg; ctx.fillRect(0, 0, W, H);
      }
      if (env.stars > .01) {
        ctx.fillStyle = '#fff';
        const off = st.p * 60;                       // stars drift slowly with scroll
        for (const s of stars) {
          const a = env.stars * (.45 + .55 * Math.sin(now / 1000 * s.sp + s.p) ** 2);
          const sy = s.y + off; if (sy > surf(s.x) - 6) continue;
          ctx.globalAlpha = a; ctx.beginPath(); ctx.arc(s.x, sy, s.r, 0, 6.3); ctx.fill();
          if (s.cross) { ctx.globalAlpha = a * .7; ctx.fillRect(s.x - s.r * 4, sy - .4, s.r * 8, .8); ctx.fillRect(s.x - .4, sy - s.r * 4, .8, s.r * 8); }
        }
        ctx.globalAlpha = 1;
      }
      for (const sd of seeds) if (!sd.front) drawSeed(sd, .55 + env.dark * .35);
      layer(grass.back, env.g);
      const c = drawComputer(env, now, st);
      layer(grass.front, env.g);
      if (c.lum > 0) {
        const tint = c.green ? '150,255,190' : '255,215,235';
        const gl = ctx.createRadialGradient(c.gx, c.gy, c.sw * .3, c.gx, c.gy, c.w * 2.2);
        gl.addColorStop(0, `rgba(${tint},${.3 * c.lum * (.25 + env.dark * .75)})`); gl.addColorStop(1, `rgba(${tint},0)`);
        ctx.globalCompositeOperation = 'screen'; ctx.fillStyle = gl; ctx.fillRect(0, 0, W, H);
        ctx.globalCompositeOperation = 'source-over';
      }
      for (const sd of seeds) if (sd.front) drawSeed(sd, .6 + env.dark * .35);
      const vg = ctx.createRadialGradient(W / 2, H * .55, Math.min(W, H) * .3, W / 2, H * .55, Math.max(W, H) * .85);
      vg.addColorStop(0, 'rgba(0,0,0,0)'); vg.addColorStop(1, 'rgba(0,0,10,.35)');
      ctx.fillStyle = vg; ctx.fillRect(0, 0, W, H);
      // seeds: a gust of wind when you scroll
      if (!reduce) {
        const gust = clamp(st.vel, -40, 40) * .12;
        for (let i = 0; i < seeds.length; i++) {
          const sd = seeds[i];
          sd.x += sd.vx + Math.abs(gust) * (sd.front ? 1.4 : .8);
          sd.y += sd.vy - gust * (sd.front ? .9 : .5) + Math.sin(now / 900 + sd.ph) * .12;
          sd.rot = Math.sin(now / 1400 + sd.ph) * .5 + gust * .05;
          if (sd.x > W + 40 || sd.y < -60 || sd.y > H + 60) seeds[i] = newSeed(false);
        }
      }
    }

    function resize() {
      const r = canvas.getBoundingClientRect();
      const nW = Math.max(1, Math.round(r.width)), nH = Math.max(1, Math.round(r.height));
      // mobile address bars change the height a little while scrolling: ignore small changes
      if (nW === W && Math.abs(nH - H) < 120 && grass.back.length) return;
      W = nW; H = nH; DPR = Math.min(2, window.devicePixelRatio || 1);
      canvas.width = W * DPR; canvas.height = H * DPR; ctx.setTransform(DPR, 0, 0, DPR, 0, 0);
      buildGrass(); buildSky();
    }

    let rt;
    const ro = new ResizeObserver(() => { clearTimeout(rt); rt = setTimeout(() => { resize(); frame(performance.now()); }, 120); });
    ro.observe(canvas);
    resize();
    if (reduce) bootAt = -1e9;
    function loop(now) { if (!document.hidden) frame(now); requestAnimationFrame(loop); }
    requestAnimationFrame(loop);
  };
})();
