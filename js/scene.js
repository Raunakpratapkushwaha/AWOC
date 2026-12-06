/* ------------------------------------------------------------------
   AWoC 2027 — realistic meadow scene (photo-based), scroll-driven
   One fixed canvas behind the page. Every frame it asks the page for
   { tod, x, zoom, screen, vel, p } and renders:
     • the meadow photo through a moving "camera" (pan, zoom, slight roll)
     • time-of-day colour grading: morning → day → sunset → dusk → night
     • sun glow, fireflies at night, drifting dandelion seeds (wind on scroll)
     • the computer's screen, live, with a channel per section
   The photo and its screen/computer coordinates live in js/config.js.
   ------------------------------------------------------------------ */
(function () {
  const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
  const ease = t => (t < .5 ? 2 * t * t : 1 - Math.pow(-2 * t + 2, 2) / 2);
  const rnd = (a, b) => a + Math.random() * (b - a);
  const hex = h => [1, 3, 5].map(i => parseInt(h.slice(i, i + 2), 16));
  const mixc = (a, b, t) => a.map((v, i) => v + (b[i] - v) * t);
  const rgb = (c, a = 1) => `rgba(${c[0] | 0},${c[1] | 0},${c[2] | 0},${a})`;

  /* ---------- colour grades through the day ----------
     mul:  multiply tint over the photo (white = untouched)
     glow: warm/cool light added from the top-right ("screen" blend), with strength
     sat/bri: saturation and brightness (where the browser supports canvas filters)
     night: 0..1, drives fireflies, screen glow and vignette */
  const G = {
    morning: { mul: '#fff3df', glow: '#ffd9a0', gs: .22, sat: 1.05, bri: 1.02, night: 0 },
    day:     { mul: '#ffffff', glow: '#fff4dc', gs: .10, sat: 1.08, bri: 1.04, night: 0 },
    sunset:  { mul: '#ffbe86', glow: '#ff9a4a', gs: .42, sat: 1.18, bri: .95, night: .12 },
    dusk:    { mul: '#7d78b6', glow: '#ff9a7a', gs: .16, sat: .8,  bri: .78, night: .55 },
    night:   { mul: '#26376e', glow: '#6d8fd6', gs: .14, sat: .55, bri: .62, night: 1 }
  };
  for (const k in G) { G[k].mul = hex(G[k].mul); G[k].glow = hex(G[k].glow); }
  const KEYS = [[0, 'morning'], [.22, 'day'], [.58, 'day'], [.74, 'sunset'], [.86, 'dusk'], [.96, 'night'], [1, 'night']];
  function gradeAt(t) {
    t = clamp(t, 0, 1);
    let i = 0; while (i < KEYS.length - 2 && t > KEYS[i + 1][0]) i++;
    const [t0, a] = KEYS[i], [t1, b] = KEYS[i + 1], f = ease(t1 > t0 ? (t - t0) / (t1 - t0) : 0);
    const A = G[a], B = G[b], L = (x, y) => x + (y - x) * f;
    return { mul: mixc(A.mul, B.mul, f), glow: mixc(A.glow, B.glow, f), gs: L(A.gs, B.gs),
      sat: L(A.sat, B.sat), bri: L(A.bri, B.bri), night: L(A.night, B.night) };
  }

  window.createScene = function (canvas, getState) {
    const ctx = canvas.getContext('2d');
    const P = window.AWOC.photo, CH = window.AWOC_CHANNELS, rr = window.AWOC_rr;
    const reduce = matchMedia('(prefers-reduced-motion: reduce)').matches;
    let W = 0, H = 0, DPR = 1, seeds = [], flies = [], img = null, soft = null, feather = null, gray = null;
    const cam = { x: null, zoom: null, roll: 0 };
    const scr = { cur: null, prev: null, since: 0, prevSince: 0, switchAt: -1e9 };
    let bootAt = performance.now() + 700, last = performance.now();

    /* ---------- load the photo (+ a blurred copy for backdrops) ---------- */
    const im = new Image();
    im.onload = () => {
      img = im;
      // the file may be larger than P.w x P.h (the hi-res copy); everything is laid out in P.w x P.h units
      const k = im.width / P.w;
      // soft backdrop from a stretch of meadow left of the computer, so no ghost computer shows through
      const cw = Math.min(P.w, Math.max(200, P.focus[0] - P.computerWidth * 1.2));
      const s = document.createElement('canvas'); s.width = Math.round(cw / 12); s.height = Math.round(P.h / 12);
      s.getContext('2d').drawImage(im, 0, 0, cw * k, im.height, 0, 0, s.width, s.height); soft = s;
      // a copy whose top edge fades out, used when the photo doesn't reach the top (tall screens)
      const f = document.createElement('canvas'); f.width = im.width; f.height = im.height;
      const fc = f.getContext('2d'); fc.drawImage(im, 0, 0);
      fc.globalCompositeOperation = 'destination-in';
      const fade = (x0, y0, x1, y1) => { const g = fc.createLinearGradient(x0, y0, x1, y1);
        g.addColorStop(0, 'rgba(0,0,0,0)'); g.addColorStop(1, 'rgba(0,0,0,1)'); fc.fillStyle = g; fc.fillRect(0, 0, f.width, f.height); };
      fade(0, 0, 0, im.height * .28);                    // top
      fade(0, 0, im.width * .1, 0);                      // left
      fade(im.width, 0, im.width * .9, 0);               // right
      feather = f;
      // a grayscale copy, laid over the photo to drain colour at dusk and night (cheaper than a live filter);
      // kept at the base size, since it only shows in the dark
      const gc = document.createElement('canvas'); gc.width = P.w; gc.height = P.h;
      const gx = gc.getContext('2d'); gx.drawImage(im, 0, 0, P.w, P.h);
      try {
        const d = gx.getImageData(0, 0, gc.width, gc.height), a = d.data;
        for (let i = 0; i < a.length; i += 4) { const v = a[i] * .3 + a[i + 1] * .59 + a[i + 2] * .11; a[i] = a[i + 1] = a[i + 2] = v; }
        gx.putImageData(d, 0, 0); gray = gc;
      } catch (e) { gray = null; }   // e.g. opened from file:// in some browsers
    };
    // big or high-density screens get the hi-res copy; fall back to the base photo if it fails to load
    const px = Math.max(screen.width, screen.height) * (window.devicePixelRatio || 1);
    im.onerror = () => { if (im.src.indexOf(P.src) < 0) im.src = P.src; };
    im.src = P.hiSrc && px > 2200 && !matchMedia('(pointer: coarse)').matches ? P.hiSrc : P.src;

    function buildParticles() {
      seeds = [];
      const m = Math.max(16, Math.floor(W / 34));
      for (let i = 0; i < m; i++) seeds.push(newSeed(true));
      flies = [];
      for (let i = 0; i < Math.max(24, Math.floor(W / 30)); i++)
        flies.push({ x: rnd(0, W), y: rnd(H * .3, H), ph: rnd(0, 6.3), sp: rnd(.2, .6), r: rnd(1.2, 2.6) });
    }
    function newSeed(anywhere) {
      const s = Math.max(.8, H / 800);
      return { x: anywhere ? rnd(0, W) : rnd(-80, -10), y: rnd(H * .05, H * .95), vx: rnd(.15, .5), vy: rnd(-.16, .03),
        size: rnd(4, 11) * s, rot: 0, ph: rnd(0, 6.3), blur: Math.random() < .35, near: Math.random() < .25 };
    }
    function drawSeed(sd, a) {
      ctx.save(); ctx.translate(sd.x, sd.y); ctx.rotate(sd.rot);
      if (sd.blur) {                     // out-of-focus seed: a soft bokeh puff
        const r = sd.size * (sd.near ? 2.2 : 1.3);
        const g = ctx.createRadialGradient(0, 0, 0, 0, 0, r);
        g.addColorStop(0, `rgba(255,252,240,${.55 * a})`); g.addColorStop(1, 'rgba(255,252,240,0)');
        ctx.fillStyle = g; ctx.beginPath(); ctx.arc(0, 0, r, 0, 6.3); ctx.fill();
      } else {
        ctx.globalAlpha = a * .9; ctx.strokeStyle = '#fffdf6'; ctx.fillStyle = '#fffdf6';
        ctx.lineWidth = .8; ctx.beginPath(); ctx.moveTo(0, 0); ctx.lineTo(0, sd.size * 1.3); ctx.stroke();
        ctx.beginPath(); ctx.arc(0, sd.size * 1.35, sd.size * .1, 0, 6.3); ctx.fill();
        ctx.lineWidth = .55; ctx.globalAlpha = a * .7;
        for (let k = 0; k < 14; k++) {
          const ang = (k / 14) * Math.PI * 2;
          ctx.beginPath(); ctx.moveTo(0, 0); ctx.lineTo(Math.cos(ang) * sd.size, Math.sin(ang) * sd.size * .8 - sd.size * .15); ctx.stroke();
        }
        const g = ctx.createRadialGradient(0, -sd.size * .1, 0, 0, -sd.size * .1, sd.size * 1.1);
        g.addColorStop(0, `rgba(255,255,255,${.35 * a})`); g.addColorStop(1, 'rgba(255,255,255,0)');
        ctx.globalAlpha = 1; ctx.fillStyle = g; ctx.beginPath(); ctx.arc(0, -sd.size * .1, sd.size * 1.1, 0, 6.3); ctx.fill();
      }
      ctx.restore();
    }

    /* ---------- the live screen ---------- */
    function scanlines(x, y, w, h, now) {
      ctx.fillStyle = 'rgba(0,0,0,.14)';
      for (let yy = y; yy < y + h; yy += 3) ctx.fillRect(x, yy, w, 1);
      const band = y + ((now / 18) % (h * 1.4)) - h * .2;
      const g = ctx.createLinearGradient(0, band - h * .12, 0, band + h * .12);
      g.addColorStop(0, 'rgba(255,255,255,0)'); g.addColorStop(.5, 'rgba(255,255,255,.07)'); g.addColorStop(1, 'rgba(255,255,255,0)');
      ctx.fillStyle = g; ctx.fillRect(x, y, w, h);
    }
    function staticNoise(x, y, w, h, a) {
      for (let i = 0; i < 180; i++) {
        const v = Math.random() * 255 | 0; ctx.fillStyle = `rgba(${v},${v},${v},${a})`;
        ctx.fillRect(x + Math.random() * w, y + Math.random() * h, rnd(1, w / 14), rnd(1, 2.5));
      }
    }
    function channel(name, x, y, w, h, k, now, open) {
      if (open <= 0) return;
      const lh = Math.max(1.5, h * open);
      ctx.save(); ctx.beginPath(); ctx.rect(x, y + h / 2 - lh / 2, w, lh); ctx.clip();
      (CH[name] || CH.term)(ctx, x, y, w, h, k, now);
      ctx.restore();
    }
    function drawScreen(now, grade) {
      const [x0, y0, x1, y1] = P.screen, x = x0, y = y0, w = x1 - x0, h = y1 - y0;
      ctx.save(); rr(ctx, x, y, w, h, P.screenRadius); ctx.clip();
      ctx.fillStyle = '#050607'; ctx.fillRect(x, y, w, h);
      let lum = 0;
      const b = now - bootAt;
      if (b < 0) { /* off: dark glass */ }
      else if (b < 260) { const l = Math.max(2, h * ease(b / 260)); ctx.fillStyle = '#fff'; ctx.fillRect(x, y + h / 2 - l / 2, w, l); lum = b / 260; }
      else if (b < 1100) { CH.bars(ctx, x, y, w, h); ctx.fillStyle = `rgba(255,255,255,${Math.max(0, 1 - (b - 260) / 300)})`; ctx.fillRect(x, y, w, h); lum = .9; }
      else {
        const d = now - scr.switchAt;
        if (d < 220 && scr.prev) {
          channel(scr.prev, x, y, w, h, now - scr.prevSince, now, 1 - ease(d / 220));
          ctx.fillStyle = `rgba(255,255,255,${.5 * d / 220})`; ctx.fillRect(x, y + h / 2 - 1, w, 2);
          staticNoise(x, y, w, h, .35);
        } else if (d < 440) {
          channel(scr.cur, x, y, w, h, now - scr.since, now, ease((d - 220) / 220));
          staticNoise(x, y, w, h, .25 * (1 - (d - 220) / 220));
        } else channel(scr.cur, x, y, w, h, now - scr.since, now, 1);
        lum = scr.cur === 'bars' ? .85 : .6;
      }
      if (b >= 0) scanlines(x, y, w, h, now);
      // CRT glass: curved vignette, daylight reflection, soft highlight
      const vg = ctx.createRadialGradient(x + w / 2, y + h / 2, w * .3, x + w / 2, y + h / 2, w * .78);
      vg.addColorStop(0, 'rgba(0,0,0,0)'); vg.addColorStop(1, 'rgba(0,0,0,.5)');
      ctx.fillStyle = vg; ctx.fillRect(x, y, w, h);
      const day = 1 - grade.night;
      const rf = ctx.createLinearGradient(x, y, x + w * .7, y + h);
      rf.addColorStop(0, `rgba(255,248,230,${.16 * day + .04})`); rf.addColorStop(.45, 'rgba(255,248,230,0)');
      ctx.fillStyle = rf; ctx.fillRect(x, y, w, h);
      ctx.restore();
      return lum;
    }

    /* ---------- camera ---------- */
    const baseScale = () => (W / H < 1 ? (W * .62) / P.computerWidth : Math.max(H / P.h, W / P.w));
    function camera(st) {
      const narrow = W / H < 1;            // portrait phones / narrow panes
      const [cx, cy] = P.focus;            // centre of the computer in the photo
      // landscape: photo covers the height; portrait: computer ~62% of the width, photo sits at the bottom
      const s = baseScale() * cam.zoom * (1 + Math.abs(cam.roll) * 1.2);
      const iw = P.w * s, ih = P.h * s;
      // the computer goes exactly where it's asked; if the photo runs out at a side,
      // its feathered edge blends into the soft meadow behind it
      const ox = W * cam.x - cx * s;
      let oy = H * (narrow ? .7 : .62) - cy * s;
      oy = ih >= H ? clamp(oy, H - ih, 0) : H - ih;          // short photo: anchor to the bottom
      return { s, ox, oy, iw, ih, gap: ox > 0 || ox + iw < W || oy > 0 || ih < H };
    }

    function frame(now) {
      const st = getState();
      const dt = Math.min(.05, (now - last) / 1000); last = now;
      // never let the computer outgrow the free space beside the panel
      const zoom = st.maxW ? Math.min(st.zoom, st.maxW / (P.computerWidth * baseScale())) : st.zoom;
      if (cam.x === null) { cam.x = st.x; cam.zoom = zoom; }
      const k = reduce ? 1 : Math.min(1, dt * 3.2);
      const dx = (st.x - cam.x) * k;
      cam.x += dx; cam.zoom += (zoom - cam.zoom) * k;
      cam.roll += (clamp(-dx * 1.4, -.018, .018) - cam.roll) * Math.min(1, dt * 6);
      if (st.screen !== scr.cur) {
        scr.prev = scr.cur; scr.prevSince = scr.since; scr.cur = st.screen; scr.since = now;
        scr.switchAt = scr.prev ? now : -1e9;
      }
      const grade = gradeAt(st.tod);

      ctx.setTransform(DPR, 0, 0, DPR, 0, 0);
      ctx.fillStyle = '#1c2414'; ctx.fillRect(0, 0, W, H);
      if (!img) return;
      const c = camera(st);
      // slow breathing drift so the photo never feels frozen
      const drift = reduce ? 0 : Math.sin(now / 7000) * 6;

      if (c.gap) {                       // photo doesn't fill the frame: soft meadow behind, photo fades in at its edges
        const bs = Math.max(W / soft.width, H / soft.height) * 1.1;
        ctx.drawImage(soft, (W - soft.width * bs) / 2, (H - soft.height * bs) / 2, soft.width * bs, soft.height * bs);
      }
      ctx.save();
      ctx.translate(W / 2, H * .7); ctx.rotate(cam.roll); ctx.translate(-W / 2, -H * .7);
      ctx.translate(c.ox + drift, c.oy);
      ctx.scale(c.s, c.s);
      ctx.drawImage(c.gap ? feather : img, 0, 0, P.w, P.h);
      if (gray && grade.sat < 1) { ctx.globalAlpha = Math.min(1, (1 - grade.sat) * 1.3); ctx.drawImage(gray, 0, 0, P.w, P.h); ctx.globalAlpha = 1; }

      // colour grade (in photo space so it moves with the camera)
      ctx.globalCompositeOperation = 'multiply';
      ctx.fillStyle = rgb(grade.mul.map(v => Math.min(255, v * grade.bri))); ctx.fillRect(-P.w, -P.h * 3, P.w * 3, P.h * 4.2);
      ctx.globalCompositeOperation = 'screen';
      const sun = ctx.createRadialGradient(P.w * .82, -P.h * .15, 0, P.w * .82, -P.h * .15, P.w * .75);
      sun.addColorStop(0, rgb(grade.glow, grade.gs)); sun.addColorStop(.6, rgb(grade.glow, grade.gs * .25)); sun.addColorStop(1, rgb(grade.glow, 0));
      ctx.fillStyle = sun; ctx.fillRect(-P.w, -P.h * 3, P.w * 3, P.h * 4.2);
      ctx.globalCompositeOperation = 'source-over';

      // live screen + its light on the grass (strong at night)
      const lum = drawScreen(now, grade);
      if (lum > 0) {
        const [x0, y0, x1, y1] = P.screen, gx = (x0 + x1) / 2, gy = (y0 + y1) / 2;
        const tint = ['term', 'pipe', 'prog', 'ask'].includes(scr.cur) ? '150,255,190' : scr.cur === 'timer' ? '255,220,150' : '200,215,255';
        const gl = ctx.createRadialGradient(gx, gy, (x1 - x0) * .4, gx, gy, (x1 - x0) * 2.4);
        gl.addColorStop(0, `rgba(${tint},${lum * (.06 + grade.night * .38)})`); gl.addColorStop(1, `rgba(${tint},0)`);
        ctx.globalCompositeOperation = 'screen'; ctx.fillStyle = gl;
        ctx.fillRect(gx - (x1 - x0) * 2.5, gy - (x1 - x0) * 2.5, (x1 - x0) * 5, (x1 - x0) * 5);
        ctx.globalCompositeOperation = 'source-over';
      }
      ctx.restore();

      // fireflies (dusk & night)
      if (grade.night > .2) {
        ctx.globalCompositeOperation = 'screen';
        for (const f of flies) {
          const a = (grade.night - .2) / .8 * (.35 + .65 * Math.max(0, Math.sin(now / 900 * f.sp * 3 + f.ph)));
          const fx = f.x + Math.sin(now / 2400 + f.ph) * 30, fy = f.y + Math.cos(now / 3100 + f.ph) * 18;
          const g = ctx.createRadialGradient(fx, fy, 0, fx, fy, f.r * 6);
          g.addColorStop(0, `rgba(230,255,150,${a})`); g.addColorStop(.25, `rgba(200,255,120,${a * .45})`); g.addColorStop(1, 'rgba(200,255,120,0)');
          ctx.fillStyle = g; ctx.fillRect(fx - f.r * 6, fy - f.r * 6, f.r * 12, f.r * 12);
        }
        ctx.globalCompositeOperation = 'source-over';
      }
      // dandelion seeds, with a gust of wind when you scroll
      const gust = clamp(st.vel, -40, 40) * .12, sa = .55 + .45 * (1 - grade.night * .6);
      for (let i = 0; i < seeds.length; i++) {
        const sd = seeds[i];
        drawSeed(sd, sa);
        if (reduce) continue;
        sd.x += sd.vx + Math.abs(gust) * (sd.near ? 1.6 : .9);
        sd.y += sd.vy - gust * (sd.near ? 1 : .55) + Math.sin(now / 900 + sd.ph) * .12;
        sd.rot = Math.sin(now / 1400 + sd.ph) * .5 + gust * .05;
        if (sd.x > W + 50 || sd.y < -60 || sd.y > H + 60) seeds[i] = newSeed(false);
      }
      // lens vignette, darker at night
      const vg = ctx.createRadialGradient(W / 2, H * .55, Math.min(W, H) * .35, W / 2, H * .55, Math.max(W, H) * .8);
      vg.addColorStop(0, 'rgba(0,0,0,0)'); vg.addColorStop(1, `rgba(4,8,20,${.28 + grade.night * .35})`);
      ctx.fillStyle = vg; ctx.fillRect(0, 0, W, H);
    }

    function resize() {
      const r = canvas.getBoundingClientRect();
      const nW = Math.max(1, Math.round(r.width)), nH = Math.max(1, Math.round(r.height));
      if (nW === W && Math.abs(nH - H) < 120 && seeds.length) return;   // ignore mobile address-bar jiggle
      W = nW; H = nH; DPR = Math.min(2, window.devicePixelRatio || 1);
      canvas.width = W * DPR; canvas.height = H * DPR;
      buildParticles();
    }
    let rt;
    new ResizeObserver(() => { clearTimeout(rt); rt = setTimeout(resize, 120); }).observe(canvas);
    resize();
    if (reduce) bootAt = -1e9;
    (function loop(now) { if (!document.hidden) frame(now); requestAnimationFrame(loop); })(performance.now());
  };
})();
