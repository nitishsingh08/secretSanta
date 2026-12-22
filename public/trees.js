import { getWindFactor } from './wind.js';

/**
 * High-detail wind-swaying canvas Christmas trees (5,200 painted needles each,
 * fluttering edge sprigs, gold ribbon garlands, swaying glass baubles, 110 twinkling
 * lights with tap-to-cycle color palettes, glowing star, wind streaks, and base gifts).
 * Uses pre-baked ornament sprites, color-batched sprig/light strokes, and adaptive DPR
 * so animations run smoothly on mobile devices without altering desktop detail.
 */
export function initRealisticTrees({ onModeChange } = {}) {
  const canvas = document.getElementById('trees-canvas');
  if (!canvas) return;
  const g = canvas.getContext('2d');
  const still = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  const isCoarse = window.matchMedia('(pointer: coarse)').matches;

  const greens = ['#0b3d24', '#11522f', '#17673a', '#22804a', '#3b9960'];
  const baubleColors = ['#d0142c', '#e8b23a', '#c9d3dd', '#a30f3a'];
  const sets = [
    ['#ffd36b', '#fff0b8'],
    ['#ff3b4f', '#35d07f', '#ffc233', '#4aa8ff'],
    ['#9fd8ff', '#e6f6ff', '#c7a8ff'],
  ];

  // Pre-baked radial glow sprites so 220+ twinkling bulbs render at locked 60 FPS
  const glowCache = new Map();
  function getGlowSprite(col) {
    if (glowCache.has(col)) return glowCache.get(col);
    const s = document.createElement('canvas');
    s.width = 64;
    s.height = 64;
    const x = s.getContext('2d');
    const q = x.createRadialGradient(32, 32, 0, 32, 32, 32);
    q.addColorStop(0, col);
    q.addColorStop(0.35, col + '77');
    q.addColorStop(1, col + '00');
    x.fillStyle = q;
    x.beginPath();
    x.arc(32, 32, 32, 0, Math.PI * 2);
    x.fill();
    glowCache.set(col, s);
    return s;
  }

  for (const palette of sets) {
    for (const col of palette) getGlowSprite(col);
  }
  getGlowSprite('#b9d3ea');
  getGlowSprite('#ffcf4d');

  // Pre-baked 3D shaded bauble sprites (avoids 68 createRadialGradient allocations per frame)
  const baubleCache = new Map();
  function getBaubleSprite(col) {
    if (baubleCache.has(col)) return baubleCache.get(col);
    const size = 48;
    const s = document.createElement('canvas');
    s.width = size;
    s.height = size;
    const x = s.getContext('2d');
    const cx = 24;
    const cy = 26;
    const r = 18;
    const q = x.createRadialGradient(cx - r * 0.35, cy - r * 0.35, 1, cx, cy, r);
    q.addColorStop(0, '#fff');
    q.addColorStop(0.35, col);
    q.addColorStop(1, '#4b1a20');
    x.fillStyle = q;
    x.beginPath();
    x.arc(cx, cy, r, 0, Math.PI * 2);
    x.fill();
    x.fillStyle = '#b98d2b';
    x.fillRect(cx - 4, cy - r - 4, 8, 6);
    baubleCache.set(col, s);
    return s;
  }
  for (const col of baubleColors) getBaubleSprite(col);

  // Pre-baked glowing gold star sprite (top crown of each tree)
  const starSprite = (() => {
    const s = document.createElement('canvas');
    s.width = 180;
    s.height = 180;
    const x = s.getContext('2d');
    x.fillStyle = '#f4b92e';
    x.strokeStyle = '#fff3c4';
    x.lineWidth = 3;
    x.beginPath();
    for (let i = 0; i < 10; i++) {
      const a = (i * Math.PI) / 5 - Math.PI / 2;
      const r = i % 2 ? 18 : 44;
      x.lineTo(90 + Math.cos(a) * r, 90 + Math.sin(a) * r);
    }
    x.closePath();
    x.fill();
    x.stroke();
    return s;
  })();

  function circle(x, y, r, f, k = g) {
    k.fillStyle = f;
    k.beginPath();
    k.arc(x, y, r, 0, Math.PI * 2);
    k.fill();
  }

  // Half-width of the tree silhouette at height y (600 x 760 drawing space)
  const half = (y) => 24 + (y - 100) * 0.39 - ((y - 100) % 95) * 0.22;

  function buildTreeInstance(initialSeed) {
    let seed = initialSeed >>> 0;
    const R = (a, b) => a + ((seed = (seed * 16807) % 2147483647) / 2147483647) * (b - a);

    // Pre-paint 5,200 needles once onto an offscreen canvas
    const offscreen = document.createElement('canvas');
    offscreen.width = 1200;
    offscreen.height = 1520;
    const t = offscreen.getContext('2d');
    t.scale(2, 2);
    t.lineCap = 'round';
    t.fillStyle = '#6b4226';
    t.fillRect(275, 620, 50, 75);

    for (let i = 0; i < 5200; i++) {
      const y = R(100, 640);
      const w = half(y);
      const u = R(-1, 1);
      const x = 300 + u * w;
      const len = R(10, 24);
      const a = Math.PI / 2 - u * R(0.7, 1.4) + R(-0.5, 0.5);
      t.strokeStyle = greens[Math.min(4, Math.floor(R(0, 3) + (i > 3800 ? 2 : 0)))];
      t.lineWidth = R(1.5, 3.5);
      t.beginPath();
      t.moveTo(x, y);
      t.lineTo(x + Math.cos(a) * len, y + Math.sin(a) * len * 0.8);
      t.stroke();
      if (i % 23 === 0 && Math.abs(u) > 0.6) {
        circle(x, y, R(1.5, 3), 'rgba(255,255,255,.9)', t);
      }
    }

    const spread = (y, f) => 300 + R(-f, f) * half(y);
    const balls = [];
    for (let i = 0; i < 34; i++) {
      const y = 165 + i * 13.6 + R(-8, 8);
      balls.push({
        x: 300 + (((i * 0.618) % 1) * 2 - 1) * half(y) * 0.82,
        y,
        r: R(9, 16),
        col: baubleColors[i % 4],
      });
    }

    const lights = [];
    for (let i = 0; i < 110; i++) {
      const y = R(130, 630);
      lights.push({ x: spread(y, 0.95), y, p: R(0, 7) });
    }

    // Group sprigs by green color so each tree draws 150 sprigs in 5 GPU stroke calls instead of 150
    const sprigBuckets = greens.map(() => []);
    for (let i = 0; i < 150; i++) {
      const y = R(150, 635);
      const s = i % 2 ? 1 : -1;
      const colIdx = Math.floor(R(0, 5));
      sprigBuckets[colIdx].push({
        x: 300 + s * half(y) * R(0.75, 0.98),
        y,
        a: s > 0 ? R(0.2, 0.9) : Math.PI - R(0.2, 0.9),
        p: R(0, 7),
      });
    }

    return { offscreen, balls, lights, sprigBuckets };
  }

  const leftTree = buildTreeInstance(7);
  const rightTree = buildTreeInstance(313);

  let mode = 0;
  let W = 0;
  let H = 0;
  let dpr = 1;
  let isMobileLayout = false;
  let placements = [];

  function computePlacements() {
    if (W < 720) {
      const k = Math.min((W * 0.44) / 600, (H * 0.44) / 760);
      placements = [
        { tree: leftTree, k, ox: W * 0.01 - 60 * k, oy: H - 728 * k, alpha: 0.82, phase: 0 },
        { tree: rightTree, k: k * 0.95, ox: W - 535 * k, oy: H - 725 * k * 0.95, alpha: 0.82, phase: 1.4 },
      ];
    } else {
      const kLeft = Math.min((W * 0.31) / 600, (H * 0.82) / 760);
      const kRight = kLeft * 0.95;
      placements = [
        { tree: leftTree, k: kLeft, ox: Math.max(-40 * kLeft, W * 0.01), oy: H - 726 * kLeft, alpha: 1, phase: 0 },
        {
          tree: rightTree,
          k: kRight,
          ox: Math.min(W - 560 * kRight, W - 600 * kRight - W * 0.01),
          oy: H - 726 * kRight,
          alpha: 1,
          phase: 1.4,
        },
      ];
    }
  }

  function resize() {
    W = window.innerWidth;
    H = window.innerHeight;
    isMobileLayout = W < 820 || isCoarse;
    dpr = Math.min(window.devicePixelRatio || 1, isMobileLayout ? 1.25 : 2);
    canvas.width = Math.max(1, Math.floor(W * dpr));
    canvas.height = Math.max(1, Math.floor(H * dpr));
    computePlacements();
  }

  const wind = getWindFactor;
  const sway = (y, T) => {
    const h = Math.max(0, (712 - y) / 612);
    return wind(T) * (h ** 1.6 * 26 + Math.sin(T * 5 + y * 0.06) * 2.2 * h);
  };

  function glow(x, y, r, col, a) {
    const sprite = getGlowSprite(col);
    g.globalAlpha = a;
    g.drawImage(sprite, x - r, y - r, r * 2, r * 2);
    g.globalAlpha = 1;
  }

  function gift(x, w, h, col, rib) {
    const y = 712 - h;
    g.fillStyle = col;
    g.fillRect(x, y, w, h);
    g.fillRect(x - 4, y, w + 8, 13);
    g.fillStyle = rib;
    g.fillRect(x + w / 2 - 6, y, 12, h);
    g.strokeStyle = rib;
    g.lineWidth = 5;
    for (const k of [-1, 1]) {
      g.beginPath();
      g.ellipse(x + w / 2 + k * 13, y - 7, 13, 7, k * 0.45, 0, Math.PI * 2);
      g.stroke();
    }
  }

  function drawSingleTree(inst, T, { k, ox, oy, alpha, phase }) {
    const tLocal = T + phase;
    const wNow = wind(tLocal);
    g.save();
    g.globalAlpha = alpha;
    g.translate(ox, oy);
    g.scale(k, k);

    // Snowy ground shadow
    g.save();
    g.translate(300, 712);
    g.scale(1, 0.13);
    glow(0, 0, 290, '#b9d3ea', 0.9);
    g.restore();

    // Strip-by-strip swaying needles (wider strip step on small mobile trees saves GPU blits cleanly)
    const stripStep = isMobileLayout ? 9 : 5;
    const srcStripH = stripStep * 2 + 2;
    const dstStripH = stripStep + 1;
    for (let y = 100; y < 705; y += stripStep) {
      g.drawImage(inst.offscreen, 0, y * 2, 1200, srcStripH, sway(y, tLocal), y, 600, dstStripH);
    }

    // Fluttering outer sprigs batched by green tone
    g.lineCap = 'round';
    g.lineWidth = 2.2;
    const sprigStep = isMobileLayout ? 2 : 1;
    for (let c = 0; c < inst.sprigBuckets.length; c++) {
      const bucket = inst.sprigBuckets[c];
      g.strokeStyle = greens[c];
      g.beginPath();
      for (let i = 0; i < bucket.length; i += sprigStep) {
        const f = bucket[i];
        const x = f.x + sway(f.y, tLocal);
        const a = f.a + Math.sin(tLocal * 7 + f.p) * 0.28 * wNow + wNow * 0.25;
        for (const o of [-0.5, 0, 0.5]) {
          g.moveTo(x, f.y);
          g.lineTo(x + Math.cos(a + o) * 19, f.y + Math.sin(a + o) * 19);
        }
      }
      g.stroke();
    }

    // Gold ribbon garlands
    g.lineCap = 'round';
    for (const y of [235, 345, 455, 560]) {
      const w = half(y) * 0.95;
      g.beginPath();
      g.moveTo(300 - w + sway(y - 28, tLocal), y - 28);
      g.quadraticCurveTo(300 + sway(y, tLocal), y + 55 + wNow * 5, 300 + w + sway(y - 12, tLocal), y - 12);
      g.strokeStyle = '#d6a536';
      g.lineWidth = 7;
      g.stroke();
      g.strokeStyle = '#fff0b0';
      g.lineWidth = 2;
      g.stroke();
    }

    // Swaying pre-baked glass baubles + strings batched
    g.strokeStyle = '#b98d2b';
    g.lineWidth = 1;
    g.beginPath();
    for (let i = 0; i < inst.balls.length; i++) {
      const o = inst.balls[i];
      const hang = o.x + sway(o.y, tLocal);
      const bx = hang + Math.sin(tLocal * 3 + o.y) * 5 * wNow;
      g.moveTo(hang, o.y - o.r - 12);
      g.lineTo(bx, o.y - o.r);
    }
    g.stroke();

    for (let i = 0; i < inst.balls.length; i++) {
      const o = inst.balls[i];
      const hang = o.x + sway(o.y, tLocal);
      const bx = hang + Math.sin(tLocal * 3 + o.y) * 5 * wNow;
      const sprite = getBaubleSprite(o.col);
      const scale = o.r / 18;
      const drawW = 48 * scale;
      g.drawImage(sprite, bx - 24 * scale, o.y - 26 * scale, drawW, drawW);
    }

    // Twinkling lights (sprite halos + single batched white diode core fill)
    const set = sets[mode];
    const lightStep = isMobileLayout ? 2 : 1;
    for (let i = 0; i < inst.lights.length; i += lightStep) {
      const l = inst.lights[i];
      const col = set[i % set.length];
      const a = 0.55 + 0.45 * Math.sin(tLocal * 2.5 + l.p);
      const x = l.x + sway(l.y, tLocal);
      glow(x, l.y, 15, col, a);
    }
    g.fillStyle = '#fff';
    g.beginPath();
    for (let i = 0; i < inst.lights.length; i += lightStep) {
      const l = inst.lights[i];
      const x = l.x + sway(l.y, tLocal);
      g.moveTo(x + 2.6, l.y);
      g.arc(x, l.y, 2.6, 0, Math.PI * 2);
    }
    g.fill();

    // Glowing gold star (pre-baked)
    const starX = 300 + sway(100, tLocal);
    glow(starX, 92, 90, '#ffcf4d', 0.7 + 0.25 * Math.sin(tLocal * 2));
    g.drawImage(starSprite, starX - 90, 2);

    // Soft wind streaks
    g.strokeStyle = 'rgba(150,185,215,.36)';
    g.lineWidth = 1.5;
    g.beginPath();
    for (let i = 0; i < 6; i++) {
      const x = ((tLocal * (190 + i * 25) + i * 173) % 900) - 150;
      const y = 120 + i * 97;
      g.moveTo(x, y);
      g.bezierCurveTo(x + 40, y - 16, x + 80, y + 16, x + 130, y - 4);
    }
    g.stroke();

    // Gifts at tree base
    gift(105, 80, 66, '#c8102e', '#f2c14e');
    gift(172, 54, 42, '#f4efe4', '#c8102e');
    gift(410, 92, 74, '#146b3a', '#f2c14e');
    gift(388, 50, 46, '#c8102e', '#fff');

    g.restore();
  }

  let lastDrawMs = 0;
  function draw(ms = 0) {
    // Cap mobile tree animation slightly (~45 FPS) when on touchscreens so UI touches stay instantaneous
    if (!still && isCoarse && ms - lastDrawMs < 20) {
      window.requestAnimationFrame(draw);
      return;
    }
    lastDrawMs = ms;

    const T = ms / 1000;
    g.setTransform(dpr, 0, 0, dpr, 0, 0);
    g.clearRect(0, 0, W, H);

    for (const p of placements) {
      drawSingleTree(p.tree, T, p);
    }

    if (!still) {
      window.requestAnimationFrame(draw);
    }
  }

  // Tap/click on either tree to cycle its light color palette
  window.addEventListener('pointerdown', (e) => {
    const target = e.target;
    if (target && (target.closest?.('#glass-card') || target.closest?.('#tap-to-play-btn'))) return;
    const hitTree = placements.some(
      (p) =>
        e.clientX >= p.ox + 60 * p.k &&
        e.clientX <= p.ox + 540 * p.k &&
        e.clientY >= p.oy + 60 * p.k &&
        e.clientY <= p.oy + 730 * p.k
    );
    if (hitTree) {
      mode = (mode + 1) % sets.length;
      if (onModeChange) onModeChange(mode);
      if (still) draw();
    }
  });

  window.addEventListener('resize', () => {
    resize();
    if (still) draw();
  });

  resize();
  draw();
}
