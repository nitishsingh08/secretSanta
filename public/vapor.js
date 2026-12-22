/**
 * Hyper-realistic steamed winter window, real LED drip condensation & liquid physics:
 * - Multi-layered condensation frost across the display (`#vapor-canvas`) with 100% GPU
 *   acceleration (uses an in-memory coarse coverage grid instead of `getImageData`).
 * - Pre-baked refracting droplet & LED ambient glow sprites for butter-smooth 60 FPS on mobile.
 */
export function initVaporWindow() {
  const vaporCanvas = document.getElementById('vapor-canvas');
  const vaporCtx = vaporCanvas.getContext('2d');
  const dropCanvas = document.getElementById('droplets-canvas');
  const dropCtx = dropCanvas.getContext('2d');
  const glassCard = document.getElementById('glass-card');
  const glassScroll = glassCard?.querySelector('.glass-scroll');
  const appRoot = document.getElementById('app-root');
  const lightsSvg = document.getElementById('string-lights');
  const isCoarse = window.matchMedia('(pointer: coarse)').matches;

  let w = 0;
  let h = 0;
  let dpr = 1;
  let isMobileLayout = false;
  let frostTile = null;
  let frostPattern = null;
  let drops = [];
  let microBeads = [];
  let obstacles = [];
  let obstaclesDirty = true;
  let ledTips = [];
  let lightsBottom = 110;
  let frame = 0;
  let keystrokeCount = 0;

  let lastX = null;
  let lastY = null;
  let wipeDistAccum = 0;

  const BASE_WIPE_RADIUS = 46;

  // 2KB coarse vapor coverage grid replaces GPU-stalling getImageData readbacks
  const GRID_COLS = 64;
  const GRID_ROWS = 48;
  const vaporGrid = new Uint8Array(GRID_COLS * GRID_ROWS);

  function traceDropPath(ctx, rx, ry, skew = 0, moving = false) {
    const topPinch = moving ? 0.54 : 0.72;
    const bellyWidth = moving ? 1.12 : 1.08;
    const neckX = skew * rx;

    ctx.beginPath();
    ctx.moveTo(neckX, -ry);
    ctx.bezierCurveTo(
      rx * topPinch + neckX * 0.5,
      -ry * 0.78,
      rx * bellyWidth,
      -ry * 0.05,
      rx * bellyWidth,
      ry * 0.25
    );
    ctx.bezierCurveTo(rx * bellyWidth, ry * 0.76, rx * 0.52, ry, 0, ry);
    ctx.bezierCurveTo(-rx * 0.52, ry, -rx * bellyWidth, ry * 0.76, -rx * bellyWidth, ry * 0.25);
    ctx.bezierCurveTo(
      -rx * bellyWidth,
      -ry * 0.05,
      -rx * topPinch + neckX * 0.5,
      -ry * 0.78,
      neckX,
      -ry
    );
    ctx.closePath();
  }

  // Pre-bake refracting clear water droplet sprite once (eliminates 500+ gradient calls/frame)
  const dropSprite = (() => {
    const s = document.createElement('canvas');
    s.width = 96;
    s.height = 128;
    const ctx = s.getContext('2d');
    const rx = 20;
    const ry = 26;
    ctx.translate(48, 64);

    const shadowGrad = ctx.createRadialGradient(0.8, ry * 0.42, rx * 0.1, 0.8, ry * 0.42, rx * 1.45);
    shadowGrad.addColorStop(0, 'rgba(255, 255, 255, 0.72)');
    shadowGrad.addColorStop(0.45, 'rgba(28, 56, 92, 0.28)');
    shadowGrad.addColorStop(1, 'rgba(28, 56, 92, 0)');
    ctx.fillStyle = shadowGrad;
    ctx.beginPath();
    ctx.ellipse(0.8, ry * 0.42, rx * 1.45, ry * 0.98, 0, 0, Math.PI * 2);
    ctx.fill();

    traceDropPath(ctx, rx, ry, 0, true);
    const refract = ctx.createLinearGradient(0, -ry, 0, ry);
    refract.addColorStop(0, 'rgba(68, 106, 148, 0.5)');
    refract.addColorStop(0.28, 'rgba(136, 174, 212, 0.26)');
    refract.addColorStop(0.55, 'rgba(228, 242, 255, 0.08)');
    refract.addColorStop(0.84, 'rgba(255, 255, 255, 0.82)');
    refract.addColorStop(1, 'rgba(255, 255, 255, 0.97)');
    ctx.fillStyle = refract;
    ctx.fill();

    ctx.strokeStyle = 'rgba(56, 96, 140, 0.58)';
    ctx.lineWidth = 2.8;
    ctx.stroke();

    ctx.strokeStyle = 'rgba(255, 255, 255, 0.96)';
    ctx.lineWidth = rx * 0.28;
    ctx.lineCap = 'round';
    ctx.beginPath();
    ctx.arc(0, ry - rx * 0.95, rx * 0.68, Math.PI * 0.16, Math.PI * 0.84);
    ctx.stroke();

    ctx.fillStyle = 'rgba(255, 255, 255, 0.98)';
    ctx.beginPath();
    ctx.ellipse(-rx * 0.36, -ry * 0.28, rx * 0.26, ry * 0.24, -0.38, 0, Math.PI * 2);
    ctx.fill();

    ctx.fillStyle = 'rgba(255, 255, 255, 0.88)';
    ctx.beginPath();
    ctx.arc(rx * 0.38, ry * 0.52, rx * 0.11, 0, Math.PI * 2);
    ctx.fill();

    return s;
  })();

  // Pre-bake ambient LED glow sprites keyed by tint string
  const ledGlowCache = new Map();
  function getLedGlowSprite(tint) {
    if (ledGlowCache.has(tint)) return ledGlowCache.get(tint);
    const s = document.createElement('canvas');
    s.width = 128;
    s.height = 128;
    const ctx = s.getContext('2d');
    const g = ctx.createRadialGradient(64, 52, 2, 64, 64, 62);
    g.addColorStop(0, 'rgba(255, 255, 255, 0.1)');
    g.addColorStop(0.18, `rgba(${tint}, 0.065)`);
    g.addColorStop(0.48, `rgba(${tint}, 0.025)`);
    g.addColorStop(0.78, `rgba(${tint}, 0.006)`);
    g.addColorStop(1, `rgba(${tint}, 0)`);
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, 128, 128);
    ledGlowCache.set(tint, s);
    return s;
  }

  // Pre-bake radial eraser brush once so wiping & droplet trails create zero gradients
  const eraseBrushSprite = (() => {
    const s = document.createElement('canvas');
    s.width = 96;
    s.height = 96;
    const ctx = s.getContext('2d');
    const g = ctx.createRadialGradient(48, 48, 14, 48, 48, 48);
    g.addColorStop(0, 'rgba(0, 0, 0, 1)');
    g.addColorStop(0.64, 'rgba(0, 0, 0, 0.9)');
    g.addColorStop(0.88, 'rgba(0, 0, 0, 0.32)');
    g.addColorStop(1, 'rgba(0, 0, 0, 0)');
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, 96, 96);
    return s;
  })();

  function refreshLedTips() {
    ledTips = [];
    if (!lightsSvg) return;
    const rect = lightsSvg.getBoundingClientRect();
    if (rect.width <= 0 || rect.height <= 0) return;

    lightsBottom = rect.bottom;
    const vbW = 1200;
    const vbH = 104;
    const scale = Math.max(rect.width / vbW, rect.height / vbH);
    const ox = rect.left + (rect.width - vbW * scale) * 0.5;
    const oy = rect.top;

    lightsSvg.querySelectorAll('.fairy-bulb').forEach((bulb) => {
      const vx = Number(bulb.dataset.vx);
      const vy = Number(bulb.dataset.vy);
      const sx = ox + vx * scale;
      const sy = oy + vy * scale;
      if (sx >= -10 && sx <= w + 10) {
        const tint = bulb.dataset.tint || '255,220,120';
        getLedGlowSprite(tint);
        ledTips.push({
          x: sx,
          y: sy,
          glowY: oy + (vy - 12) * scale,
          tint,
          phase: Math.random() * Math.PI * 2,
          cooldown: 0,
          cleared: false,
        });
      }
    });
  }

  function refreshObstacles() {
    obstacles = [];
    obstaclesDirty = false;
    if (!glassCard || !glassScroll) return;

    const cardRect = glassCard.getBoundingClientRect();
    const scrollRect = glassScroll.getBoundingClientRect();

    if (cardRect.width > 0 && cardRect.height > 0) {
      obstacles.push({
        id: 'card-top',
        left: cardRect.left + 26,
        right: cardRect.right - 26,
        top: cardRect.top + 1,
        bottom: cardRect.top + 14,
        isCardTop: true,
      });
    }

    const targets = glassScroll.querySelectorAll('.tabs, .input, .btn, .soft-box, .player-pill, .match-card, .sealed-panel');
    targets.forEach((el, idx) => {
      const r = el.getBoundingClientRect();
      if (r.width < 24 || r.height < 12) return;
      if (r.bottom < scrollRect.top + 4 || r.top > scrollRect.bottom - 4) return;
      obstacles.push({
        id: `el-${idx}`,
        el,
        left: Math.max(scrollRect.left + 4, r.left + 5),
        right: Math.min(scrollRect.right - 4, r.right - 5),
        top: r.top,
        bottom: r.bottom,
        isCardTop: false,
      });
    });
  }

  function buildFrostTile() {
    const size = 384;
    const tile = document.createElement('canvas');
    tile.width = size;
    tile.height = size;
    const ctx = tile.getContext('2d');

    ctx.fillStyle = '#e7f2fc';
    ctx.fillRect(0, 0, size, size);

    for (let i = 0; i < 64; i++) {
      const cx = Math.random() * size;
      const cy = Math.random() * size;
      const r = 18 + Math.random() * 72;
      const g = ctx.createRadialGradient(cx, cy, 0, cx, cy, r);
      const tone =
        i % 3 === 0
          ? 'rgba(255, 255, 255, 0.5)'
          : i % 3 === 1
          ? 'rgba(208, 226, 246, 0.44)'
          : 'rgba(232, 242, 252, 0.36)';
      g.addColorStop(0, tone);
      g.addColorStop(1, 'rgba(231, 242, 252, 0)');
      ctx.fillStyle = g;
      ctx.beginPath();
      ctx.arc(cx, cy, r, 0, Math.PI * 2);
      ctx.fill();
    }

    for (let i = 0; i < 560; i++) {
      const x = Math.random() * size;
      const y = Math.random() * size;
      const r = 0.45 + Math.random() * 1.5;
      ctx.fillStyle = i % 3 === 0 ? 'rgba(255, 255, 255, 0.8)' : 'rgba(154, 186, 218, 0.42)';
      ctx.beginPath();
      ctx.arc(x, y, r, 0, Math.PI * 2);
      ctx.fill();
    }

    frostTile = tile;
    frostPattern = vaporCtx.createPattern(frostTile, 'repeat');
  }

  function fillFullVapor() {
    if (!frostPattern) buildFrostTile();
    vaporCtx.save();
    vaporCtx.globalCompositeOperation = 'source-over';
    vaporCtx.globalAlpha = 1;
    vaporCtx.fillStyle = frostPattern;
    vaporCtx.fillRect(0, 0, w, h);

    const vig = vaporCtx.createRadialGradient(
      w * 0.5,
      h * 0.46,
      Math.min(w, h) * 0.24,
      w * 0.5,
      h * 0.5,
      Math.max(w, h) * 0.78
    );
    vig.addColorStop(0, 'rgba(255, 255, 255, 0)');
    vig.addColorStop(1, 'rgba(218, 234, 250, 0.48)');
    vaporCtx.fillStyle = vig;
    vaporCtx.fillRect(0, 0, w, h);
    vaporCtx.restore();

    vaporGrid.fill(255);
  }

  function getVaporAlphaAt(x, y) {
    if (w <= 0 || h <= 0) return 255;
    const gx = Math.max(0, Math.min(GRID_COLS - 1, Math.floor((x / w) * GRID_COLS)));
    const gy = Math.max(0, Math.min(GRID_ROWS - 1, Math.floor((y / h) * GRID_ROWS)));
    return vaporGrid[gy * GRID_COLS + gx];
  }

  function clearGridInCircle(x, y, radius, strength) {
    if (w <= 0 || h <= 0) return;
    const cellW = w / GRID_COLS;
    const cellH = h / GRID_ROWS;
    const gx0 = Math.max(0, Math.floor((x - radius) / cellW));
    const gx1 = Math.min(GRID_COLS - 1, Math.floor((x + radius) / cellW));
    const gy0 = Math.max(0, Math.floor((y - radius) / cellH));
    const gy1 = Math.min(GRID_ROWS - 1, Math.floor((y + radius) / cellH));
    const rSq = radius * radius;
    const eraseAmt = Math.round(255 * strength);

    for (let gy = gy0; gy <= gy1; gy++) {
      const cy = (gy + 0.5) * cellH;
      const dy = cy - y;
      for (let gx = gx0; gx <= gx1; gx++) {
        const cx = (gx + 0.5) * cellW;
        const dx = cx - x;
        if (dx * dx + dy * dy <= rSq) {
          const idx = gy * GRID_COLS + gx;
          vaporGrid[idx] = Math.max(0, vaporGrid[idx] - eraseAmt);
        }
      }
    }
  }

  function seedInitialClingingDrops() {
    drops = [];
    microBeads = [];
    const maxSeed = isMobileLayout ? 65 : 145;
    const count = Math.min(maxSeed, Math.max(40, Math.floor((w * h) / 11500)));
    for (let i = 0; i < count; i++) {
      drops.push({
        x: Math.random() * w,
        y: Math.random() * h * 0.92,
        r: 1.7 + Math.random() * 2.5,
        vy: 0,
        vx: 0,
        clinging: true,
        graceTicks: 0,
        poolTicks: 0,
        hangTicks: 0,
        slowFall: false,
        ledTint: null,
        anchorX: 0,
        anchorY: undefined,
        ledge: null,
        slideDir: 1,
        skew: (Math.random() - 0.5) * 0.14,
        driftTarget: (Math.random() - 0.5) * 0.42,
        pauseTicks: 0,
        trail: [],
      });
    }
  }

  function resize() {
    w = window.innerWidth;
    h = window.innerHeight;
    isMobileLayout = w < 820 || isCoarse;
    dpr = Math.min(window.devicePixelRatio || 1, isMobileLayout ? 1.25 : 2);

    for (const [canvas, ctx] of [
      [vaporCanvas, vaporCtx],
      [dropCanvas, dropCtx],
    ]) {
      canvas.width = Math.max(1, Math.floor(w * dpr));
      canvas.height = Math.max(1, Math.floor(h * dpr));
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    }

    buildFrostTile();
    fillFullVapor();
    seedInitialClingingDrops();
    obstaclesDirty = true;
    refreshObstacles();
    refreshLedTips();
  }

  function eraseVaporCircle(x, y, radius, strength = 1) {
    vaporCtx.save();
    vaporCtx.globalCompositeOperation = 'destination-out';
    vaporCtx.globalAlpha = strength;
    vaporCtx.drawImage(eraseBrushSprite, x - radius, y - radius, radius * 2, radius * 2);
    vaporCtx.restore();

    clearGridInCircle(x, y, radius * 0.85, strength);
  }

  function eraseFingerStroke(x, y, radius, nx = 0, ny = 1) {
    eraseVaporCircle(x, y, radius, 1);
    eraseVaporCircle(x + nx * radius * 0.22, y + ny * radius * 0.22, radius * 0.78, 0.45);
    eraseVaporCircle(x - nx * radius * 0.22, y - ny * radius * 0.22, radius * 0.78, 0.45);
  }

  function spawnDroplet(
    x,
    y,
    {
      r = 2.8 + Math.random() * 2.8,
      clinging = false,
      initialVy = 0.6,
      graceTicks = 0,
      poolTicks = 0,
      hangTicks = 0,
      slowFall = false,
      ledTint = null,
    } = {}
  ) {
    const cap = isMobileLayout ? 130 : 250;
    if (drops.length >= cap) {
      const clingIdx = drops.findIndex((d) => d.clinging);
      if (clingIdx !== -1) drops.splice(clingIdx, 1);
      else drops.shift();
    }
    drops.push({
      x,
      y,
      r,
      vy: clinging || hangTicks > 0 ? 0 : initialVy,
      vx: 0,
      clinging,
      graceTicks,
      poolTicks,
      hangTicks,
      slowFall,
      ledTint,
      anchorX: x,
      anchorY: ledTint ? y : undefined,
      ledge: null,
      slideDir: Math.random() < 0.5 ? -1 : 1,
      skew: (Math.random() - 0.5) * 0.14,
      driftTarget: (Math.random() - 0.5) * 0.46,
      pauseTicks: 0,
      trail: [],
    });
  }

  function clearDropsInPath(x, y, radius) {
    let sweptVolume = 0;
    const rSq = radius * radius;
    for (let i = 0; i < drops.length; i++) {
      const d = drops[i];
      if (d.dead || d.graceTicks > 0) continue;
      const dx = d.x - x;
      const dy = d.y - y;
      if (dx * dx + dy * dy < rSq) {
        sweptVolume += d.r;
        d.dead = true;
      }
    }
    for (let i = 0; i < microBeads.length; i++) {
      const b = microBeads[i];
      if (b.dead) continue;
      const dx = b.x - x;
      const dy = b.y - y;
      if (dx * dx + dy * dy < rSq) {
        b.dead = true;
      }
    }
    return sweptVolume;
  }

  function spawnEdgeCascade(cx, cy, radius, sweptTotal, count) {
    for (let i = 0; i < count; i++) {
      const spreadX = (Math.random() - 0.5) * radius * 1.48;
      const arcOffset = Math.sqrt(Math.max(0, radius * radius - spreadX * spreadX * 0.52));
      const rimY = cy + arcOffset + 4 + Math.random() * 8;
      spawnDroplet(cx + spreadX, rimY, {
        r: Math.min(6.6, 2.6 + sweptTotal * 0.11 + Math.random() * 2.6),
        clinging: false,
        initialVy: 0.45 + Math.random() * 0.9,
        graceTicks: 15,
        poolTicks: Math.floor(Math.random() * 14),
      });
    }
  }

  function beadLedTipsNear(x, y, radius) {
    if (y > lightsBottom + radius + 16) return;
    for (let i = 0; i < ledTips.length; i++) {
      const tip = ledTips[i];
      if (Math.hypot(tip.x - x, tip.y - y) <= radius + 28) {
        tip.cleared = true;
        if (tip.cooldown > 0) continue;
        tip.cooldown = 42;
        spawnDroplet(tip.x, tip.y, {
          r: 2.3 + Math.random() * 1.4,
          clinging: false,
          initialVy: 0.18,
          graceTicks: 30,
          hangTicks: 26 + Math.floor(Math.random() * 34),
          slowFall: true,
          ledTint: tip.tint,
        });
      }
    }
  }

  function wipeAt(x, y) {
    if (lastX === null || lastY === null) {
      const hadVapor = getVaporAlphaAt(x, y) > 40;
      eraseFingerStroke(x, y, BASE_WIPE_RADIUS);
      const swept = clearDropsInPath(x, y, BASE_WIPE_RADIUS * 0.92);
      beadLedTipsNear(x, y, BASE_WIPE_RADIUS);
      if (hadVapor || swept > 0) {
        spawnEdgeCascade(x, y, BASE_WIPE_RADIUS, swept, isMobileLayout ? 2 : 3);
      }
      lastX = x;
      lastY = y;
      return;
    }

    const dx = x - lastX;
    const dy = y - lastY;
    const dist = Math.hypot(dx, dy);
    if (dist < 2) return;

    const radius = Math.max(38, Math.min(52, BASE_WIPE_RADIUS - Math.min(10, dist * 0.12)));
    const nx = -dy / dist;
    const ny = dx / dist;

    let sweptTotal = 0;
    const hadVapor = getVaporAlphaAt(x, y) > 40;
    const steps = Math.max(1, Math.min(10, Math.ceil(dist / 12)));
    for (let i = 1; i <= steps; i++) {
      const t = i / steps;
      const px = lastX + dx * t;
      const py = lastY + dy * t;
      eraseFingerStroke(px, py, radius, nx, ny);
      sweptTotal += clearDropsInPath(px, py, radius * 0.88);
      beadLedTipsNear(px, py, radius);
    }

    wipeDistAccum += dist;
    while (wipeDistAccum >= 20) {
      wipeDistAccum -= 20;
      if (hadVapor || sweptTotal > 0) {
        spawnEdgeCascade(x, y, radius, sweptTotal, isMobileLayout ? 1 : 2);
      }
    }

    lastX = x;
    lastY = y;
  }

  function drawDroplet(d) {
    const moving = !d.clinging && d.vy > 0.3;
    const perched = Boolean(d.ledge);
    const hanging = d.hangTicks > 0;
    const stretch = d.clinging
      ? 1.08
      : perched
      ? 0.92
      : hanging
      ? 1.32
      : Math.min(1.68, 1.08 + d.vy * 0.12);
    const rx = d.r / Math.sqrt(stretch);
    const ry = d.r * stretch;

    const tintStrength =
      d.ledTint && d.anchorY !== undefined ? Math.max(0, 1 - Math.max(0, d.y - d.anchorY) / 170) : 0;

    // Batch water trail into 2 strokes instead of 28 per droplet
    if (d.trail.length > 2) {
      const pFirst = d.trail[0];
      const pLast = d.trail[d.trail.length - 1];
      const lifeFrac = Math.max(0.15, pLast.life / pLast.maxLife);
      const wTrail = Math.max(0.8, d.r * 0.48 * lifeFrac);

      dropCtx.lineCap = 'round';
      dropCtx.lineWidth = 0.85;

      dropCtx.strokeStyle = `rgba(128, 168, 206, ${0.24 * lifeFrac})`;
      dropCtx.beginPath();
      dropCtx.moveTo(pFirst.x - wTrail, pFirst.y);
      for (let i = 1; i < d.trail.length; i++) {
        dropCtx.lineTo(d.trail[i].x - wTrail, d.trail[i].y);
      }
      dropCtx.stroke();

      dropCtx.strokeStyle = `rgba(255, 255, 255, ${0.52 * lifeFrac})`;
      dropCtx.beginPath();
      dropCtx.moveTo(pFirst.x + wTrail, pFirst.y);
      for (let i = 1; i < d.trail.length; i++) {
        dropCtx.lineTo(d.trail[i].x + wTrail, d.trail[i].y);
      }
      dropCtx.stroke();
    }

    if (tintStrength > 0.1) {
      dropCtx.fillStyle = `rgba(${d.ledTint}, ${0.28 * tintStrength})`;
      dropCtx.beginPath();
      dropCtx.arc(d.x, d.y, rx * 1.45, 0, Math.PI * 2);
      dropCtx.fill();
    }

    // Blit pre-baked 48:20 / 64:26 scaled refracting water drop sprite
    const drawW = rx * 4.8;
    const drawH = ry * 4.92;
    dropCtx.drawImage(dropSprite, d.x - drawW * 0.5, d.y - drawH * 0.5, drawW, drawH);
  }

  function drawMicroBead(b) {
    const alpha = Math.max(0, b.life / b.maxLife);
    dropCtx.globalAlpha = alpha;
    dropCtx.fillStyle = 'rgba(255, 255, 255, 0.92)';
    dropCtx.beginPath();
    dropCtx.arc(b.x, b.y, b.r, 0, Math.PI * 2);
    dropCtx.fill();
  }

  function drawAmbientLedGlow() {
    if (ledTips.length === 0) return;
    const step = isMobileLayout ? 2 : 1;
    for (let i = 0; i < ledTips.length; i += step) {
      const tip = ledTips[i];
      const pulse = 0.86 + 0.14 * Math.sin(frame * 0.04 + tip.phase);
      const clearedBoost = tip.cleared ? 1.15 : 0.55;
      const strength = pulse * clearedBoost;
      const radius = tip.cleared ? 160 : 125;
      const cy = tip.glowY ?? tip.y - 12;

      dropCtx.globalAlpha = Math.min(1, strength);
      dropCtx.drawImage(getLedGlowSprite(tip.tint), tip.x - radius, cy - radius * 0.75, radius * 2, radius * 2);
    }
    dropCtx.globalAlpha = 1;
  }

  function tick() {
    frame++;

    if (obstaclesDirty) {
      refreshObstacles();
    }

    if (frame % 16 === 0) {
      for (let i = 0; i < ledTips.length; i++) {
        const tip = ledTips[i];
        if (tip.cooldown > 0) tip.cooldown = Math.max(0, tip.cooldown - 16);
        tip.cleared = getVaporAlphaAt(tip.x, tip.y) < 135;
      }
    }

    if (frame % 44 === 0 && ledTips.length > 0 && drops.length < (isMobileLayout ? 115 : 210)) {
      const tip = ledTips[Math.floor(Math.random() * ledTips.length)];
      if (tip.cooldown <= 0 && getVaporAlphaAt(tip.x, tip.y) < 130) {
        tip.cooldown = 75;
        spawnDroplet(tip.x, tip.y, {
          r: 2.2 + Math.random() * 1.3,
          clinging: false,
          initialVy: 0.18,
          graceTicks: 24,
          hangTicks: 34 + Math.floor(Math.random() * 36),
          slowFall: true,
          ledTint: tip.tint,
        });
      }
    }

    // Re-steam gradually at ~2.5Hz instead of 10Hz to save massive mobile fill-rate
    if (frame % 24 === 0 && frostPattern) {
      vaporCtx.save();
      vaporCtx.globalCompositeOperation = 'source-over';
      vaporCtx.globalAlpha = 0.013;
      vaporCtx.fillStyle = frostPattern;
      vaporCtx.fillRect(0, 0, w, h);
      vaporCtx.restore();

      for (let i = 0; i < vaporGrid.length; i++) {
        if (vaporGrid[i] < 255) vaporGrid[i] = Math.min(255, vaporGrid[i] + 3);
      }
    }

    if (frame % 24 === 0 && drops.length < (isMobileLayout ? 105 : 195)) {
      const rx = w * (0.03 + Math.random() * 0.94);
      const ry = 14 + Math.random() * (h * 0.74);
      if (getVaporAlphaAt(rx, ry) > 160) {
        const shouldFall = Math.random() < 0.38;
        spawnDroplet(rx, ry, {
          r: shouldFall ? 2.8 + Math.random() * 2.4 : 1.7 + Math.random() * 2.2,
          clinging: !shouldFall,
          initialVy: 0.4,
        });
      }
    }

    dropCtx.clearRect(0, 0, w, h);
    drawAmbientLedGlow();

    for (let i = 0; i < microBeads.length; i++) {
      const b = microBeads[i];
      b.life--;
      if (b.life <= 0) b.dead = true;
      else drawMicroBead(b);
    }
    dropCtx.globalAlpha = 1;
    microBeads = microBeads.filter((b) => !b.dead);

    const maxTrailLen = isMobileLayout ? 10 : 16;

    for (let i = 0; i < drops.length; i++) {
      const d = drops[i];
      if (d.dead) continue;
      if (d.graceTicks > 0) d.graceTicks--;

      if (d.clinging) {
        if (Math.random() < 0.005) d.r += 0.16;
        if (d.r >= 3.55 && Math.random() < 0.08) {
          d.clinging = false;
          d.vy = 0.45;
        }
        continue;
      }

      if (d.hangTicks > 0) {
        d.hangTicks--;
        d.r = Math.min(4.8, d.r + 0.028);
        d.x = d.anchorX;
        d.y = (d.anchorY || 0) + d.r * 0.52;
        d.vy = 0;
        if (d.hangTicks === 0) {
          d.vy = 0.28;
        }
        continue;
      }

      const prevY = d.y;

      if (d.ledge) {
        const ob = d.ledge;
        d.vy = 0;
        d.y = ob.top - d.r * 0.76;
        d.vx = Math.max(-2.8, Math.min(2.8, d.vx * 0.94 + d.slideDir * (0.085 + d.r * 0.02)));
        d.x += d.vx;

        if (d.x < ob.left - d.r * 0.2 || d.x > ob.right + d.r * 0.2 || d.r > 6.8) {
          d.ledge = null;
          d.y = ob.top + 3;
          d.vy = d.slowFall ? 0.35 : 0.75;
          d.vx *= 0.42;
        }
      } else {
        if (d.poolTicks > 0) {
          d.poolTicks--;
          d.r += 0.025;
          d.vy = 0.08;
        } else if (d.pauseTicks > 0) {
          d.pauseTicks--;
          d.vy *= 0.82;
        } else {
          if (d.vy > 0.75 && Math.random() < 0.03) {
            d.pauseTicks = 3 + Math.floor(Math.random() * 10);
            d.driftTarget = (Math.random() - 0.5) * 0.6;
          }
          const massFactor = Math.max(0.45, d.r - 1.6);
          const gravity = d.slowFall ? 0.018 + massFactor * 0.01 : 0.038 + massFactor * 0.024;
          const maxVy = d.slowFall ? 2.75 : 5.8;
          d.vy = Math.min(maxVy, d.vy + gravity);
          d.vx += (d.driftTarget - d.vx) * 0.08;
        }

        d.x += d.vx;
        d.y += d.vy;

        if (d.vy > 0.12) {
          for (let k = 0; k < obstacles.length; k++) {
            const ob = obstacles[k];
            if (d.x >= ob.left + 2 && d.x <= ob.right - 2) {
              if (prevY + d.r * 0.82 <= ob.top + 5 && d.y + d.r * 0.82 >= ob.top) {
                d.ledge = ob;
                d.y = ob.top - d.r * 0.76;
                d.vy = 0;
                const mid = (ob.left + ob.right) * 0.5;
                d.slideDir = Math.abs(d.x - mid) < 14 ? (Math.random() < 0.5 ? -1 : 1) : d.x < mid ? -1 : 1;
                d.vx = d.slideDir * 0.35;
                break;
              }
            }
          }
        }
      }

      if (d.vy > 1.0 && Math.random() < 0.12 && microBeads.length < (isMobileLayout ? 48 : 100)) {
        microBeads.push({
          x: d.x + (Math.random() - 0.5) * d.r * 0.6,
          y: d.y - d.r * 1.3,
          r: 0.6 + Math.random() * 0.7,
          life: 100,
          maxLife: 100,
        });
      }

      if ((d.vy > 0.28 || d.ledge) && frame % 2 === 0) {
        eraseVaporCircle(d.x, d.y, Math.max(4.2, d.r * 1.4), 0.86);
      }

      d.trail.push({ x: d.x, y: d.y, life: 85, maxLife: 85 });
      for (let t = 0; t < d.trail.length; t++) d.trail[t].life--;
      while (d.trail.length > 0 && (d.trail.length > maxTrailLen || d.trail[0].life <= 0)) {
        d.trail.shift();
      }
    }

    for (let i = 0; i < drops.length; i++) {
      const a = drops[i];
      if (!a || a.dead) continue;
      for (let j = i + 1; j < drops.length; j++) {
        const b = drops[j];
        if (!b || b.dead) continue;
        if (Math.abs(a.x - b.x) > 19 || Math.abs(a.y - b.y) > 19) continue;

        const distSq = (a.x - b.x) ** 2 + (a.y - b.y) ** 2;
        const mergeR = (a.r + b.r) * 0.94;
        if (distSq < mergeR * mergeR) {
          const absorber = !a.clinging || a.r >= b.r ? a : b;
          const victim = absorber === a ? b : a;
          absorber.r = Math.min(9.4, Math.hypot(absorber.r, victim.r));
          absorber.clinging = false;
          absorber.poolTicks = 0;
          absorber.pauseTicks = 0;
          if (!absorber.ledge && !victim.ledge && absorber.hangTicks <= 0) {
            absorber.vy = Math.max(absorber.vy, victim.vy) + 0.34;
          }
          victim.dead = true;
        }
      }
    }

    drops = drops.filter((d) => !d.dead && d.y - d.r * 2 < h + 26);
    for (let i = 0; i < drops.length; i++) {
      drawDroplet(drops[i]);
    }

    window.requestAnimationFrame(tick);
  }

  function onTypingInteraction(e) {
    const active = e.target;
    if (!active || !glassCard?.contains(active)) return;
    keystrokeCount++;
    obstaclesDirty = true;

    const rect = active.getBoundingClientRect();
    for (const d of drops) {
      if (d.dead) continue;
      if (d.ledge && Math.abs(d.ledge.top - rect.top) < 16) {
        d.vx += (Math.random() - 0.5) * 0.95;
        if (d.r > 4.2 && Math.random() < 0.35) {
          d.ledge = null;
          d.vy = 0.85;
        }
      }
    }

    if (keystrokeCount % 2 === 0 && glassCard) {
      const cardRect = glassCard.getBoundingClientRect();
      const spawnX = Math.max(
        cardRect.left + 32,
        Math.min(cardRect.right - 32, rect.left + Math.random() * rect.width)
      );
      spawnDroplet(spawnX, cardRect.top + 3, {
        r: 2.8 + Math.random() * 2.2,
        clinging: false,
        initialVy: 0.6 + Math.random() * 0.6,
        graceTicks: 8,
      });
    }
  }

  const onMove = (e) => {
    wipeAt(e.clientX, e.clientY);
  };
  const onDown = (e) => {
    lastX = null;
    lastY = null;
    wipeAt(e.clientX, e.clientY);
  };
  const onEnd = () => {
    lastX = null;
    lastY = null;
  };

  window.addEventListener('pointermove', onMove, { passive: true });
  window.addEventListener('pointerdown', onDown, { passive: true });
  window.addEventListener('pointerup', onEnd, { passive: true });
  window.addEventListener('pointercancel', onEnd, { passive: true });
  document.addEventListener('pointerleave', onEnd, { passive: true });
  window.addEventListener('resize', resize);

  if (glassScroll) {
    glassScroll.addEventListener('scroll', () => {
      obstaclesDirty = true;
    }, { passive: true });
  }
  if (appRoot) {
    appRoot.addEventListener('input', onTypingInteraction);
    const observer = new MutationObserver(() => {
      obstaclesDirty = true;
    });
    observer.observe(appRoot, { childList: true, subtree: true });
  }

  resize();
  tick();
}
