/**
 * Hyper-realistic steamed winter window, real LED drip condensation & liquid physics:
 * - Multi-layered condensation frost across the display (`#vapor-canvas`).
 * - Velocity-aware finger/cloth wiping reveals razor-sharp LED lights, twisted wires,
 *   snowflakes, and beveled glass beneath.
 * - Wiping over the LED lights & wires beads colored-glint droplets on the LED tips that
 *   swell briefly and fall slowly down onto the glass UI sections below (`#droplets-canvas`).
 */
export function initVaporWindow() {
  const vaporCanvas = document.getElementById('vapor-canvas');
  const vaporCtx = vaporCanvas.getContext('2d', { willReadFrequently: true });
  const dropCanvas = document.getElementById('droplets-canvas');
  const dropCtx = dropCanvas.getContext('2d');
  const glassCard = document.getElementById('glass-card');
  const glassScroll = glassCard?.querySelector('.glass-scroll');
  const appRoot = document.getElementById('app-root');
  const lightsSvg = document.getElementById('string-lights');

  let w = 0;
  let h = 0;
  let dpr = 1;
  let frostTile = null;
  let frostPattern = null;
  let drops = [];
  let microBeads = [];
  let obstacles = [];
  let ledTips = [];
  let lightsBottom = 110;
  let frame = 0;
  let keystrokeCount = 0;

  let lastX = null;
  let lastY = null;
  let wipeDistAccum = 0;

  const BASE_WIPE_RADIUS = 46;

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
        ledTips.push({
          x: sx,
          y: sy,
          glowY: oy + (vy - 12) * scale, // center of LED diode inside lens
          tint: bulb.dataset.tint || '255,220,120',
          phase: Math.random() * Math.PI * 2,
          cooldown: 0,
        });
      }
    });
  }

  function refreshObstacles() {
    obstacles = [];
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

    for (let i = 0; i < 72; i++) {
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

    for (let i = 0; i < 700; i++) {
      const x = Math.random() * size;
      const y = Math.random() * size;
      const r = 0.45 + Math.random() * 1.5;
      ctx.fillStyle = i % 3 === 0 ? 'rgba(255, 255, 255, 0.8)' : 'rgba(154, 186, 218, 0.42)';
      ctx.beginPath();
      ctx.arc(x, y, r, 0, Math.PI * 2);
      ctx.fill();
      if (r > 1.3) {
        ctx.fillStyle = 'rgba(255, 255, 255, 0.92)';
        ctx.beginPath();
        ctx.arc(x - r * 0.25, y - r * 0.25, r * 0.34, 0, Math.PI * 2);
        ctx.fill();
      }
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
  }

  function getVaporAlphaAt(x, y) {
    try {
      const px = Math.max(0, Math.min(vaporCanvas.width - 1, Math.floor(x * dpr)));
      const py = Math.max(0, Math.min(vaporCanvas.height - 1, Math.floor(y * dpr)));
      return vaporCtx.getImageData(px, py, 1, 1).data[3];
    } catch {
      return 255;
    }
  }

  function seedInitialClingingDrops() {
    drops = [];
    microBeads = [];
    const count = Math.min(145, Math.max(65, Math.floor((w * h) / 10500)));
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
    dpr = window.devicePixelRatio || 1;
    w = window.innerWidth;
    h = window.innerHeight;

    for (const [canvas, ctx] of [
      [vaporCanvas, vaporCtx],
      [dropCanvas, dropCtx],
    ]) {
      canvas.width = w * dpr;
      canvas.height = h * dpr;
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    }

    buildFrostTile();
    fillFullVapor();
    seedInitialClingingDrops();
    refreshObstacles();
    refreshLedTips();
  }

  function eraseVaporCircle(x, y, radius, strength = 1) {
    vaporCtx.save();
    vaporCtx.globalCompositeOperation = 'destination-out';
    const g = vaporCtx.createRadialGradient(x, y, radius * 0.3, x, y, radius);
    g.addColorStop(0, `rgba(0, 0, 0, ${strength})`);
    g.addColorStop(0.64, `rgba(0, 0, 0, ${strength * 0.9})`);
    g.addColorStop(0.88, `rgba(0, 0, 0, ${strength * 0.32})`);
    g.addColorStop(1, 'rgba(0, 0, 0, 0)');
    vaporCtx.fillStyle = g;
    vaporCtx.beginPath();
    vaporCtx.arc(x, y, radius, 0, Math.PI * 2);
    vaporCtx.fill();
    vaporCtx.restore();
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
    if (drops.length >= 260) {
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
    for (const d of drops) {
      if (d.dead || d.graceTicks > 0) continue;
      if (Math.hypot(d.x - x, d.y - y) < radius) {
        sweptVolume += d.r;
        d.dead = true;
      }
    }
    for (const b of microBeads) {
      if (b.dead) continue;
      if (Math.hypot(b.x - x, b.y - y) < radius) {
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

  // Trigger condensation droplets to bead & slowly fall from wiped LED tips
  function beadLedTipsNear(x, y, radius) {
    if (y > lightsBottom + radius + 16) return;
    for (const tip of ledTips) {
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
        spawnEdgeCascade(x, y, BASE_WIPE_RADIUS, swept, 3);
      }
      lastX = x;
      lastY = y;
      return;
    }

    const dx = x - lastX;
    const dy = y - lastY;
    const dist = Math.hypot(dx, dy);
    if (dist < 1) return;

    const radius = Math.max(38, Math.min(52, BASE_WIPE_RADIUS - Math.min(10, dist * 0.12)));
    const nx = -dy / dist;
    const ny = dx / dist;

    let sweptTotal = 0;
    const hadVapor = getVaporAlphaAt(x, y) > 40;
    const steps = Math.max(1, Math.ceil(dist / 9));
    for (let i = 1; i <= steps; i++) {
      const t = i / steps;
      const px = lastX + dx * t;
      const py = lastY + dy * t;
      eraseFingerStroke(px, py, radius, nx, ny);
      sweptTotal += clearDropsInPath(px, py, radius * 0.88);
      beadLedTipsNear(px, py, radius);
    }

    wipeDistAccum += dist;
    while (wipeDistAccum >= 18) {
      wipeDistAccum -= 18;
      if (hadVapor || sweptTotal > 0) {
        spawnEdgeCascade(x, y, radius, sweptTotal, 2);
      }
    }

    lastX = x;
    lastY = y;
  }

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

    if (d.trail.length > 1) {
      dropCtx.save();
      dropCtx.lineCap = 'round';
      for (let i = 1; i < d.trail.length; i++) {
        const p0 = d.trail[i - 1];
        const p1 = d.trail[i];
        const lifeFrac = Math.max(0, p1.life / p1.maxLife);
        if (lifeFrac <= 0) continue;

        const wTrail = Math.max(0.7, p1.w * lifeFrac);
        dropCtx.beginPath();
        dropCtx.moveTo(p0.x - wTrail * 0.45, p0.y);
        dropCtx.lineTo(p1.x - wTrail * 0.45, p1.y);
        dropCtx.strokeStyle = `rgba(128, 168, 206, ${0.26 * lifeFrac})`;
        dropCtx.lineWidth = 0.85;
        dropCtx.stroke();

        dropCtx.beginPath();
        dropCtx.moveTo(p0.x + wTrail * 0.45, p0.y);
        dropCtx.lineTo(p1.x + wTrail * 0.45, p1.y);
        dropCtx.strokeStyle = `rgba(255, 255, 255, ${0.58 * lifeFrac})`;
        dropCtx.lineWidth = 0.9;
        dropCtx.stroke();
      }
      dropCtx.restore();
    }

    dropCtx.save();
    dropCtx.translate(d.x, d.y);

    const shadowGrad = dropCtx.createRadialGradient(0.4, ry * 0.42, rx * 0.1, 0.4, ry * 0.42, rx * 1.38);
    if (tintStrength > 0.08) {
      shadowGrad.addColorStop(0, `rgba(${d.ledTint}, ${0.52 * tintStrength})`);
    } else {
      shadowGrad.addColorStop(0, 'rgba(255, 255, 255, 0.72)');
    }
    shadowGrad.addColorStop(0.45, 'rgba(28, 56, 92, 0.28)');
    shadowGrad.addColorStop(1, 'rgba(28, 56, 92, 0)');
    dropCtx.fillStyle = shadowGrad;
    dropCtx.beginPath();
    dropCtx.ellipse(0.4, ry * 0.42, rx * 1.38, ry * 0.95, 0, 0, Math.PI * 2);
    dropCtx.fill();

    traceDropPath(dropCtx, rx, ry, d.skew, moving || hanging);

    const refract = dropCtx.createLinearGradient(0, -ry, 0, ry);
    if (tintStrength > 0.08) {
      refract.addColorStop(0, `rgba(${d.ledTint}, ${0.55 * tintStrength})`);
    } else {
      refract.addColorStop(0, 'rgba(68, 106, 148, 0.5)');
    }
    refract.addColorStop(0.28, 'rgba(136, 174, 212, 0.26)');
    refract.addColorStop(0.55, 'rgba(228, 242, 255, 0.08)');
    refract.addColorStop(0.84, 'rgba(255, 255, 255, 0.82)');
    refract.addColorStop(1, 'rgba(255, 255, 255, 0.97)');

    dropCtx.fillStyle = refract;
    dropCtx.fill();

    dropCtx.strokeStyle = 'rgba(56, 96, 140, 0.58)';
    dropCtx.lineWidth = Math.max(0.65, d.r * 0.16);
    dropCtx.stroke();

    dropCtx.strokeStyle = 'rgba(255, 255, 255, 0.96)';
    dropCtx.lineWidth = Math.max(0.8, rx * 0.28);
    dropCtx.lineCap = 'round';
    dropCtx.beginPath();
    dropCtx.arc(0, ry - rx * 0.95, rx * 0.68, Math.PI * 0.16, Math.PI * 0.84);
    dropCtx.stroke();

    dropCtx.fillStyle = 'rgba(255, 255, 255, 0.98)';
    dropCtx.beginPath();
    dropCtx.ellipse(
      -rx * 0.36,
      -ry * 0.28,
      Math.max(0.7, rx * 0.26),
      Math.max(0.85, ry * 0.24),
      -0.38,
      0,
      Math.PI * 2
    );
    dropCtx.fill();

    if (d.r > 2.5) {
      dropCtx.fillStyle = 'rgba(255, 255, 255, 0.88)';
      dropCtx.beginPath();
      dropCtx.arc(rx * 0.38, ry * 0.52, Math.max(0.45, rx * 0.11), 0, Math.PI * 2);
      dropCtx.fill();
    }

    dropCtx.restore();
  }

  function drawMicroBead(b) {
    const alpha = Math.max(0, b.life / b.maxLife);
    dropCtx.save();
    dropCtx.globalAlpha = alpha;
    dropCtx.fillStyle = 'rgba(84, 124, 166, 0.45)';
    dropCtx.beginPath();
    dropCtx.arc(b.x, b.y + 0.35, b.r * 1.15, 0, Math.PI * 2);
    dropCtx.fill();

    dropCtx.fillStyle = 'rgba(255, 255, 255, 0.92)';
    dropCtx.beginPath();
    dropCtx.arc(b.x - b.r * 0.2, b.y - b.r * 0.2, b.r * 0.72, 0, Math.PI * 2);
    dropCtx.fill();
    dropCtx.restore();
  }

  function drawAmbientLedGlow() {
    if (ledTips.length === 0) return;
    dropCtx.save();
    for (let i = 0; i < ledTips.length; i++) {
      const tip = ledTips[i];
      const pulse = 0.86 + 0.14 * Math.sin(frame * 0.04 + tip.phase);
      const clearedBoost = tip.cleared ? 1.15 : 0.55;
      const strength = pulse * clearedBoost;
      const radius = tip.cleared ? 160 : 125;
      const cy = tip.glowY ?? tip.y - 12;

      const g = dropCtx.createRadialGradient(tip.x, cy, 2, tip.x, cy + radius * 0.25, radius);
      g.addColorStop(0, `rgba(255, 255, 255, ${0.1 * strength})`);
      g.addColorStop(0.18, `rgba(${tip.tint}, ${0.065 * strength})`);
      g.addColorStop(0.48, `rgba(${tip.tint}, ${0.025 * strength})`);
      g.addColorStop(0.78, `rgba(${tip.tint}, ${0.006 * strength})`);
      g.addColorStop(1, `rgba(${tip.tint}, 0)`);

      dropCtx.fillStyle = g;
      dropCtx.beginPath();
      dropCtx.arc(tip.x, cy + radius * 0.25, radius, 0, Math.PI * 2);
      dropCtx.fill();
    }
    dropCtx.restore();
  }

  function tick() {
    frame++;

    if (frame % 20 === 0) {
      refreshObstacles();
    }

    for (const tip of ledTips) {
      if (tip.cooldown > 0) tip.cooldown--;
      if (frame % 12 === 0) {
        tip.cleared = getVaporAlphaAt(tip.x, tip.y) < 135;
      }
    }

    // Periodically condense a slow-falling droplet onto a wiped-clear LED bulb tip
    if (frame % 36 === 0 && ledTips.length > 0 && drops.length < 210) {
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

    if (frame % 7 === 0 && frostPattern) {
      vaporCtx.save();
      vaporCtx.globalCompositeOperation = 'source-over';
      vaporCtx.globalAlpha = 0.0038;
      vaporCtx.fillStyle = frostPattern;
      vaporCtx.fillRect(0, 0, w, h);
      vaporCtx.restore();
    }

    if (frame % 18 === 0 && drops.length < 195) {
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
    microBeads = microBeads.filter((b) => !b.dead);

    for (let i = 0; i < drops.length; i++) {
      const d = drops[i];
      if (d.dead) continue;
      if (d.graceTicks > 0) d.graceTicks--;

      if (d.clinging) {
        if (Math.random() < 0.006) d.r += 0.16;
        if (d.r >= 3.55 && Math.random() < 0.08) {
          d.clinging = false;
          d.vy = 0.45;
        }
        continue;
      }

      // Swelling slowly right on the bottom tip of an LED bulb before detaching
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

      if (d.vy > 1.0 && Math.random() < 0.14 && microBeads.length < 110) {
        microBeads.push({
          x: d.x + (Math.random() - 0.5) * d.r * 0.6,
          y: d.y - d.r * 1.3,
          r: 0.6 + Math.random() * 0.7,
          life: 130,
          maxLife: 130,
        });
      }

      if (d.vy > 0.22 || d.ledge) {
        eraseVaporCircle(d.x, d.y, Math.max(4.2, d.r * 1.4), 0.86);
      }

      d.trail.push({ x: d.x, y: d.y, w: d.r * 0.85, life: 105, maxLife: 105 });
      for (const p of d.trail) p.life--;
      while (d.trail.length > 0 && (d.trail.length > 28 || d.trail[0].life <= 0)) {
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

        const dist = Math.hypot(a.x - b.x, a.y - b.y);
        if (dist < (a.r + b.r) * 0.94) {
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
    for (const d of drops) {
      drawDroplet(d);
    }

    window.requestAnimationFrame(tick);
  }

  function onTypingInteraction(e) {
    const active = e.target;
    if (!active || !glassCard?.contains(active)) return;
    keystrokeCount++;
    refreshObstacles();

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

  window.addEventListener('pointermove', onMove);
  window.addEventListener('pointerdown', onDown);
  window.addEventListener('pointerup', onEnd);
  window.addEventListener('pointercancel', onEnd);
  document.addEventListener('pointerleave', onEnd);
  window.addEventListener('resize', resize);

  if (glassScroll) {
    glassScroll.addEventListener('scroll', refreshObstacles, { passive: true });
  }
  if (appRoot) {
    appRoot.addEventListener('input', onTypingInteraction);
    const observer = new MutationObserver(() => {
      window.requestAnimationFrame(refreshObstacles);
    });
    observer.observe(appRoot, { childList: true, subtree: true });
  }

  resize();
  tick();
}
