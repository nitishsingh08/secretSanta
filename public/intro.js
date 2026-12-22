/**
 * Clean, premium first-page Secret Santa lights-in-glass splash screen,
 * aligned with the snowy backdrop, overhead LEDs, and vapor wipe layer.
 * Text shadows, strokes, Santa hat, and bulb sprites are pre-baked offscreen
 * for silky 60 FPS mobile and desktop rendering.
 */
export function initIntroPage({ onPlay } = {}) {
  const introScreen = document.getElementById('intro-screen');
  const canvas = document.getElementById('intro-canvas');
  const tapBtn = document.getElementById('tap-to-play-btn');
  if (!introScreen || !canvas || !tapBtn) return { show: () => {}, hide: () => {} };

  const g = canvas.getContext('2d');
  const COL = ['#e3172f', '#0f9d58', '#f5a800', '#e3172f', '#1e7fd6'];
  const still = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  const isCoarse = window.matchMedia('(pointer: coarse)').matches;
  const R = (a, b) => a + Math.random() * (b - a);

  let W = 0;
  let H = 0;
  let S = 1;
  let dots = [];
  let size = 120;
  let cy = 240;
  let mx = -999;
  let my = -999;
  let active = false;
  let rafId = 0;
  let ready = false;
  let lastFrameMs = 0;

  // Offscreen static layers baked once per resize
  const baseTextCanvas = document.createElement('canvas');
  const baseTextCtx = baseTextCanvas.getContext('2d');
  const topOverlayCanvas = document.createElement('canvas');
  const topOverlayCtx = topOverlayCanvas.getContext('2d');

  // Pre-baked complete bulb sprites (halo + colored epoxy bulb + white glint) -> 1 drawImage per dot
  const bulbSprites = {};
  function makeBulbSprite(col) {
    const s = document.createElement('canvas');
    s.width = 64;
    s.height = 64;
    const x = s.getContext('2d');
    const r = x.createRadialGradient(32, 32, 0, 32, 32, 32);
    r.addColorStop(0, col + 'cc');
    r.addColorStop(0.3, col + '55');
    r.addColorStop(1, col + '00');
    x.fillStyle = r;
    x.fillRect(0, 0, 64, 64);

    // Bulb core at radius 4 inside 64x64 sprite (1/8th width)
    x.fillStyle = col;
    x.beginPath();
    x.arc(32, 32, 4, 0, Math.PI * 2);
    x.fill();

    x.fillStyle = '#ffffff';
    x.beginPath();
    x.arc(30.8, 30.8, 1.3, 0, Math.PI * 2);
    x.fill();
    return s;
  }
  COL.forEach((k) => {
    bulbSprites[k] = makeBulbSprite(k);
  });

  function bulb(x, y, r, col, a) {
    const sprite = bulbSprites[col];
    const span = r * 8;
    g.globalAlpha = Math.min(1, 0.32 + a * 0.68);
    g.drawImage(sprite, x - r * 4, y - r * 4, span, span);
    g.globalAlpha = 1;
  }

  function positionPlayButton() {
    const btnTop = Math.min(H - 86, Math.round(cy + size * 1.18));
    tapBtn.style.top = `${btnTop}px`;
  }

  function hat(ctx, x, y, s) {
    ctx.save();
    ctx.translate(x, y);
    ctx.scale(s, s);
    ctx.rotate(-0.25);
    ctx.fillStyle = '#c8102e';
    ctx.beginPath();
    ctx.moveTo(-45, 20);
    ctx.quadraticCurveTo(-15, -65, 35, -35);
    ctx.quadraticCurveTo(65, -18, 62, 25);
    ctx.quadraticCurveTo(40, -15, 35, 20);
    ctx.fill();

    ctx.shadowColor = '#9fb0c0';
    ctx.shadowBlur = 8;
    ctx.fillStyle = '#fff';
    ctx.beginPath();
    if (typeof ctx.roundRect === 'function') {
      ctx.roundRect(-55, 12, 100, 22, 11);
    } else {
      ctx.rect(-55, 12, 100, 22);
    }
    ctx.fill();
    ctx.beginPath();
    ctx.arc(63, 30, 13, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
  }

  function bakeStaticWordLayers(words) {
    for (const [layerCanvas, ctx] of [
      [baseTextCanvas, baseTextCtx],
      [topOverlayCanvas, topOverlayCtx],
    ]) {
      layerCanvas.width = Math.max(1, Math.floor(W * S));
      layerCanvas.height = Math.max(1, Math.floor(H * S));
      ctx.setTransform(S, 0, 0, S, 0, 0);
      ctx.clearRect(0, 0, W, H);
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.lineJoin = 'round';
      ctx.font = `700 ${size}px 'Mountains of Christmas', Georgia, cursive`;
    }

    // Back frosted red glass fill + drop shadow baked once
    for (const [word, y] of words) {
      const f = baseTextCtx.createLinearGradient(0, y - size * 0.5, 0, y + size * 0.5);
      f.addColorStop(0, 'rgba(255,190,200,.55)');
      f.addColorStop(0.48, 'rgba(255,255,255,.35)');
      f.addColorStop(0.52, 'rgba(225,60,80,.22)');
      f.addColorStop(1, 'rgba(175,15,45,.5)');
      baseTextCtx.save();
      baseTextCtx.shadowColor = 'rgba(120,20,45,.24)';
      baseTextCtx.shadowBlur = 22;
      baseTextCtx.shadowOffsetY = 10;
      baseTextCtx.fillStyle = f;
      baseTextCtx.fillText(word, W / 2, y);
      baseTextCtx.restore();
    }

    // Front bevel highlight strokes + Santa hat baked once
    for (const [word, y] of words) {
      topOverlayCtx.lineWidth = Math.max(2, size * 0.022);
      topOverlayCtx.strokeStyle = 'rgba(165,25,55,.55)';
      topOverlayCtx.strokeText(word, W / 2, y);
      topOverlayCtx.lineWidth = Math.max(1, size * 0.01);
      topOverlayCtx.strokeStyle = '#fff';
      topOverlayCtx.strokeText(word, W / 2 - 1.5, y - 2);
    }
    hat(topOverlayCtx, W / 2 - size * 1.12, cy - size * 0.96, size / 190);
  }

  function setup() {
    W = window.innerWidth;
    H = introScreen.clientHeight || window.innerHeight;
    const isMobile = W < 820 || isCoarse;
    S = Math.min(window.devicePixelRatio || 1, isMobile ? 1.35 : 2);
    canvas.width = Math.max(1, Math.floor(W * S));
    canvas.height = Math.max(1, Math.floor(H * S));
    g.setTransform(S, 0, 0, S, 0, 0);

    const usableH = Math.max(300, H - 140);
    size = Math.min(W * 0.27, usableH * 0.29, 210);
    cy = Math.max(96 + size * 0.9, H * 0.42);
    positionPlayButton();

    const words = [
      ['Secret', cy - size * 0.48],
      ['Santa', cy + size * 0.52],
    ];
    bakeStaticWordLayers(words);

    const o = document.createElement('canvas');
    o.width = Math.max(1, Math.floor(W));
    o.height = Math.max(1, Math.floor(H));
    const x = o.getContext('2d', { willReadFrequently: true });
    x.font = `700 ${size}px 'Mountains of Christmas', Georgia, cursive`;
    x.textAlign = 'center';
    x.textBaseline = 'middle';
    x.fillText('Secret', W / 2, cy - size * 0.48);
    x.fillText('Santa', W / 2, cy + size * 0.52);

    const d = x.getImageData(0, 0, o.width, o.height).data;
    const step = isMobile ? Math.max(6, Math.round(size / 16)) : Math.max(4, Math.round(size / 24));
    dots = [];
    for (let y = 0; y < o.height; y += step) {
      for (let i = 0; i < o.width; i += step) {
        if (d[(y * o.width + i) * 4 + 3] > 140) {
          dots.push({
            x: i,
            y,
            r: step * (isMobile ? 0.44 : 0.4),
            k: COL[Math.floor((i + y) / (step * 5)) % 5],
            p: R(0, 7),
          });
        }
      }
    }
  }

  function draw(t = 0) {
    if (!active) return;

    // Gentle frame pacing on mobile touchscreens keeps UI responsive while saving battery
    if (!still && isCoarse && t - lastFrameMs < 22) {
      rafId = window.requestAnimationFrame(draw);
      return;
    }
    lastFrameMs = t;

    const T = t / 1000;
    g.clearRect(0, 0, W, H);

    g.drawImage(baseTextCanvas, 0, 0, W, H);

    const sweep = ((T * W * 0.45) % (W * 1.8)) - W * 0.3;
    const hasPointer = mx > -500;
    for (let i = 0; i < dots.length; i++) {
      const d = dots[i];
      const hit = Math.max(0, 1 - Math.abs(d.x + d.y * 0.4 - sweep) / 60);
      if (d.cx === undefined) {
        d.cx = still ? d.x : R(0, W);
        d.cy = still ? d.y : R(-H * 0.15, H);
      }
      let tx = d.x;
      let ty = d.y;
      if (hasPointer) {
        const dx = d.x - mx;
        const dy = d.y - my;
        const distSq = dx * dx + dy * dy;
        if (distSq < 8100 && distSq > 0.01) {
          const q = Math.sqrt(distSq);
          tx += (dx / q) * (90 - q);
          ty += (dy / q) * (90 - q);
        }
      }
      d.cx += (tx - d.cx) * 0.08;
      d.cy += (ty - d.cy) * 0.08;
      bulb(
        d.cx,
        d.cy,
        d.r * (1 + hit * 0.7),
        hit > 0.5 ? '#f5a800' : d.k,
        Math.min(0.85, 0.4 + 0.25 * Math.sin(T * 2.5 + d.p) + hit)
      );
    }

    g.drawImage(topOverlayCanvas, 0, 0, W, H);

    if (!still) {
      rafId = window.requestAnimationFrame(draw);
    }
  }

  canvas.addEventListener('pointermove', (e) => {
    mx = e.offsetX;
    my = e.offsetY;
  });
  ['pointerup', 'pointerleave', 'pointercancel'].forEach((evt) => {
    canvas.addEventListener(evt, () => {
      mx = my = -999;
    });
  });

  tapBtn.addEventListener('click', () => {
    hide();
    if (onPlay) onPlay();
  });

  window.addEventListener('resize', () => {
    if (active) {
      setup();
      if (still) draw();
    }
  });

  async function ensureFonts() {
    if (ready) return;
    ready = true;
    if (document.fonts && typeof document.fonts.load === 'function') {
      await Promise.race([
        Promise.all([document.fonts.load("700 80px 'Mountains of Christmas'")]),
        new Promise((r) => setTimeout(r, 1500)),
      ]).catch(() => {});
    }
  }

  async function show() {
    introScreen.classList.remove('hidden', 'intro-exit');
    active = true;
    await ensureFonts();
    if (!active) return;
    setup();
    window.cancelAnimationFrame(rafId);
    lastFrameMs = 0;
    draw();
  }

  function hide() {
    active = false;
    window.cancelAnimationFrame(rafId);
    introScreen.classList.add('intro-exit');
    setTimeout(() => {
      if (!active) introScreen.classList.add('hidden');
    }, 380);
  }

  return { show, hide };
}
