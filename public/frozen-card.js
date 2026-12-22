import { getWindVelocityAt } from './wind.js';

/**
 * Frozen middle card crust (`#card-frost-canvas`) + break-and-fall real snow & ice debris
 * (`#card-debris-canvas`). Moving the cursor or tapping across `#glass-card` fractures
 * jagged snow-and-ice chunks cleanly off the card and sends them crumbling downward
 * with gravity and winter wind.
 */
export function initFrozenCard() {
  const mainStage = document.getElementById('main-stage');
  const glassCard = document.getElementById('glass-card');
  const frostCanvas = document.getElementById('card-frost-canvas');
  const debrisCanvas = document.getElementById('card-debris-canvas');

  if (!glassCard || !frostCanvas || !debrisCanvas) {
    return { syncSize: () => {} };
  }

  const frostCtx = frostCanvas.getContext('2d');
  const debrisCtx = debrisCanvas.getContext('2d');
  const reducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  const isCoarse = window.matchMedia('(pointer: coarse)').matches;

  // Offscreen frost texture with jagged holes punched out as cells break
  const crustCanvas = document.createElement('canvas');
  const crustCtx = crustCanvas.getContext('2d');

  // Pre-baked sprites eliminate per-frame radial gradients & shadowBlur on mobile
  const snowPelletSprite = (() => {
    const s = document.createElement('canvas');
    s.width = 24;
    s.height = 24;
    const ctx = s.getContext('2d');
    const g = ctx.createRadialGradient(9.5, 9.5, 0, 12, 12, 11);
    g.addColorStop(0, '#ffffff');
    g.addColorStop(0.65, '#edf4fc');
    g.addColorStop(1, 'rgba(170, 204, 236, 0.45)');
    ctx.fillStyle = g;
    ctx.beginPath();
    ctx.arc(12, 12, 11, 0, Math.PI * 2);
    ctx.fill();
    return s;
  })();

  const puffSprite = (() => {
    const s = document.createElement('canvas');
    s.width = 48;
    s.height = 48;
    const ctx = s.getContext('2d');
    const g = ctx.createRadialGradient(24, 24, 0, 24, 24, 24);
    g.addColorStop(0, 'rgba(255, 255, 255, 0.72)');
    g.addColorStop(0.55, 'rgba(232, 244, 255, 0.3)');
    g.addColorStop(1, 'rgba(232, 244, 255, 0)');
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, 48, 48);
    return s;
  })();

  let viewW = 0;
  let viewH = 0;
  let viewDpr = 1;

  let cardW = 0;
  let cardH = 0;
  let cardRadius = 36;
  let cardDpr = 1;

  let cells = [];
  let cols = 0;
  let rows = 0;
  let frostGlints = [];
  let debris = [];

  let rafId = 0;
  let needsFrostRedraw = false;
  let initializedCard = false;

  let lastClientX = null;
  let lastClientY = null;
  let pointerVelX = 0;
  let pointerVelY = 0;

  function resizeViewportCanvas() {
    viewW = window.innerWidth;
    viewH = window.innerHeight;
    const isMobile = viewW < 820 || isCoarse;
    viewDpr = Math.min(window.devicePixelRatio || 1, isMobile ? 1.25 : 2);
    debrisCanvas.width = Math.max(1, Math.floor(viewW * viewDpr));
    debrisCanvas.height = Math.max(1, Math.floor(viewH * viewDpr));
    debrisCtx.setTransform(viewDpr, 0, 0, viewDpr, 0, 0);
  }

  function traceRoundedRect(ctx, x, y, w, h, r) {
    const rr = Math.min(r, w * 0.5, h * 0.5);
    ctx.beginPath();
    if (typeof ctx.roundRect === 'function') {
      ctx.roundRect(x, y, w, h, rr);
    } else {
      ctx.moveTo(x + rr, y);
      ctx.lineTo(x + w - rr, y);
      ctx.quadraticCurveTo(x + w, y, x + w, y + rr);
      ctx.lineTo(x + w, y + h - rr);
      ctx.quadraticCurveTo(x + w, y + h, x + w - rr, y + h);
      ctx.lineTo(x + rr, y + h);
      ctx.quadraticCurveTo(x, y + h, x, y + h - rr);
      ctx.lineTo(x, y + rr);
      ctx.quadraticCurveTo(x, y, x + rr, y);
      ctx.closePath();
    }
  }

  function tracePolygon(ctx, pts) {
    if (!pts || pts.length < 3) return;
    ctx.beginPath();
    ctx.moveTo(pts[0].x, pts[0].y);
    for (let i = 1; i < pts.length; i++) {
      ctx.lineTo(pts[i].x, pts[i].y);
    }
    ctx.closePath();
  }

  function distToCardEdge(x, y, w, h) {
    return Math.min(x, w - x, y, h - y);
  }

  function drawFrostFern(ctx, x, y, angle, len, depth, alpha) {
    if (depth <= 0 || len < 4) return;
    const ex = x + Math.cos(angle) * len;
    const ey = y + Math.sin(angle) * len;

    ctx.strokeStyle = `rgba(255, 255, 255, ${alpha})`;
    ctx.lineWidth = Math.max(0.6, depth * 0.55);
    ctx.lineCap = 'round';
    ctx.beginPath();
    ctx.moveTo(x, y);
    ctx.lineTo(ex, ey);
    ctx.stroke();

    // Subtle cool blue underside crystal shadow
    ctx.strokeStyle = `rgba(155, 198, 236, ${alpha * 0.45})`;
    ctx.lineWidth = Math.max(0.5, depth * 0.42);
    ctx.beginPath();
    ctx.moveTo(x + 0.6, y + 0.8);
    ctx.lineTo(ex + 0.6, ey + 0.8);
    ctx.stroke();

    if (depth >= 2) {
      const branches = depth === 3 ? [0.35, 0.64, 0.86] : [0.42, 0.74];
      for (const frac of branches) {
        const bx = x + Math.cos(angle) * len * frac;
        const by = y + Math.sin(angle) * len * frac;
        const subLen = len * (0.48 - frac * 0.14);
        drawFrostFern(ctx, bx, by, angle - 0.92, subLen, depth - 1, alpha * 0.85);
        drawFrostFern(ctx, bx, by, angle + 0.92, subLen, depth - 1, alpha * 0.85);
      }
    }
  }

  function bakeFrostTexture(w, h, r) {
    crustCanvas.width = Math.max(1, Math.floor(w * cardDpr));
    crustCanvas.height = Math.max(1, Math.floor(h * cardDpr));
    crustCtx.setTransform(cardDpr, 0, 0, cardDpr, 0, 0);
    crustCtx.clearRect(0, 0, w, h);

    crustCtx.save();
    traceRoundedRect(crustCtx, 0, 0, w, h, r);
    crustCtx.clip();

    // 1. Translucent icy frosted glass base (heavier frost freezing inward from edges)
    const cx = w * 0.5;
    const cy = h * 0.5;
    const paneGrad = crustCtx.createRadialGradient(
      cx,
      cy,
      Math.min(w, h) * 0.14,
      cx,
      cy,
      Math.hypot(w, h) * 0.54
    );
    paneGrad.addColorStop(0, 'rgba(232, 244, 255, 0.54)');
    paneGrad.addColorStop(0.55, 'rgba(236, 246, 255, 0.72)');
    paneGrad.addColorStop(0.84, 'rgba(245, 250, 255, 0.88)');
    paneGrad.addColorStop(1, 'rgba(255, 255, 255, 0.95)');
    crustCtx.fillStyle = paneGrad;
    crustCtx.fillRect(0, 0, w, h);

    // 2. Cold snowdrift frosting clinging along the top ridge & corners
    const topSnow = crustCtx.createLinearGradient(0, 0, 0, 48);
    topSnow.addColorStop(0, 'rgba(255, 255, 255, 0.95)');
    topSnow.addColorStop(0.45, 'rgba(228, 242, 255, 0.62)');
    topSnow.addColorStop(1, 'rgba(228, 242, 255, 0)');
    crustCtx.fillStyle = topSnow;
    crustCtx.fillRect(0, 0, w, 48);

    // Soft packed-snow clouds across the surface for crusty uneven snow thickness
    const patchCount = Math.max(45, Math.floor((w * h) / 4200));
    for (let i = 0; i < patchCount; i++) {
      const px = Math.random() * w;
      const py = Math.random() * h;
      const edgeDist = distToCardEdge(px, py, w, h);
      const nearEdge = Math.max(0, 1 - edgeDist / 90);
      const pr = 22 + Math.random() * (46 + nearEdge * 32);
      const g = crustCtx.createRadialGradient(px, py, 0, px, py, pr);
      const strength = 0.24 + nearEdge * 0.28 + Math.random() * 0.16;
      if (i % 3 === 0) {
        g.addColorStop(0, `rgba(176, 208, 238, ${strength * 0.72})`);
      } else {
        g.addColorStop(0, `rgba(255, 255, 255, ${strength})`);
      }
      g.addColorStop(1, 'rgba(240, 248, 255, 0)');
      crustCtx.fillStyle = g;
      crustCtx.beginPath();
      crustCtx.arc(px, py, pr, 0, Math.PI * 2);
      crustCtx.fill();
    }

    // 3. Feathery hoarfrost ice crystal ferns growing inward around the edges
    const fernStepsX = Math.max(6, Math.floor(w / 56));
    for (let i = 0; i <= fernStepsX; i++) {
      const x = (i / fernStepsX) * w + (Math.random() - 0.5) * 18;
      // Top edge fronds
      drawFrostFern(
        crustCtx,
        x,
        2,
        Math.PI * 0.5 + (Math.random() - 0.5) * 0.65,
        28 + Math.random() * 34,
        3,
        0.58 + Math.random() * 0.25
      );
      // Bottom edge fronds
      drawFrostFern(
        crustCtx,
        x,
        h - 2,
        -Math.PI * 0.5 + (Math.random() - 0.5) * 0.65,
        28 + Math.random() * 32,
        3,
        0.55 + Math.random() * 0.25
      );
    }

    const fernStepsY = Math.max(5, Math.floor(h / 58));
    for (let i = 0; i <= fernStepsY; i++) {
      const y = (i / fernStepsY) * h + (Math.random() - 0.5) * 18;
      drawFrostFern(
        crustCtx,
        2,
        y,
        (Math.random() - 0.5) * 0.65,
        28 + Math.random() * 34,
        3,
        0.6 + Math.random() * 0.25
      );
      drawFrostFern(
        crustCtx,
        w - 2,
        y,
        Math.PI + (Math.random() - 0.5) * 0.65,
        28 + Math.random() * 34,
        3,
        0.6 + Math.random() * 0.25
      );
    }

    // Scattered delicate interior frost stars
    const stars = Math.max(10, Math.floor((w * h) / 14000));
    for (let i = 0; i < stars; i++) {
      const sx = 36 + Math.random() * Math.max(20, w - 72);
      const sy = 36 + Math.random() * Math.max(20, h - 72);
      const arms = 6;
      const baseRot = Math.random() * Math.PI;
      const armLen = 12 + Math.random() * 14;
      for (let a = 0; a < arms; a++) {
        drawFrostFern(
          crustCtx,
          sx,
          sy,
          baseRot + (a * Math.PI * 2) / arms,
          armLen,
          2,
          0.32 + Math.random() * 0.22
        );
      }
    }

    // 4. Granular real snow stipple + cool shadow pockets + bright frost pinpoints
    const grainCount = Math.min(2800, Math.max(900, Math.floor((w * h) / 110)));
    for (let i = 0; i < grainCount; i++) {
      const gx = Math.random() * w;
      const gy = Math.random() * h;
      const edgeBias = Math.max(0, 1 - distToCardEdge(gx, gy, w, h) / 80);
      const gr = 0.5 + Math.random() * (1.7 + edgeBias * 1.1);
      if (i % 4 === 0) {
        crustCtx.fillStyle = `rgba(146, 184, 222, ${0.26 + edgeBias * 0.22})`;
      } else {
        crustCtx.fillStyle = `rgba(255, 255, 255, ${0.46 + edgeBias * 0.42})`;
      }
      crustCtx.beginPath();
      crustCtx.arc(gx, gy, gr, 0, Math.PI * 2);
      crustCtx.fill();
    }

    // 5. Thick icy perimeter rim frame
    crustCtx.strokeStyle = 'rgba(255, 255, 255, 0.94)';
    crustCtx.lineWidth = 4;
    traceRoundedRect(crustCtx, 1.5, 1.5, w - 3, h - 3, Math.max(4, r - 1.5));
    crustCtx.stroke();

    crustCtx.strokeStyle = 'rgba(136, 180, 222, 0.52)';
    crustCtx.lineWidth = 1.6;
    traceRoundedRect(crustCtx, 4, 4, w - 8, h - 8, Math.max(4, r - 4));
    crustCtx.stroke();

    crustCtx.restore();
  }

  function buildShardMesh(w, h, previousCells, prevW, prevH) {
    const targetSize = w < 440 ? 26 : 30;
    cols = Math.max(6, Math.round(w / targetSize));
    rows = Math.max(5, Math.round(h / targetSize));
    const cw = w / cols;
    const ch = h / rows;

    // Corner vertex lattice with organic jitter so shards have angular ice shapes
    const verts = Array.from({ length: rows + 1 }, (_, r) =>
      Array.from({ length: cols + 1 }, (_, c) => ({
        x: c === 0 ? 0 : c === cols ? w : c * cw + (Math.random() - 0.5) * cw * 0.46,
        y: r === 0 ? 0 : r === rows ? h : r * ch + (Math.random() - 0.5) * ch * 0.46,
      }))
    );

    // Shared jittered edge midpoints give 8-sided polygonal shard seams that match neighbors
    const hMids = Array.from({ length: rows + 1 }, (_, r) =>
      Array.from({ length: cols }, (_, c) => {
        const a = verts[r][c];
        const b = verts[r][c + 1];
        const jitterY = r === 0 || r === rows ? 0 : (Math.random() - 0.5) * ch * 0.24;
        return {
          x: (a.x + b.x) * 0.5 + (Math.random() - 0.5) * cw * 0.14,
          y: (a.y + b.y) * 0.5 + jitterY,
        };
      })
    );

    const vMids = Array.from({ length: rows }, (_, r) =>
      Array.from({ length: cols + 1 }, (_, c) => {
        const a = verts[r][c];
        const b = verts[r + 1][c];
        const jitterX = c === 0 || c === cols ? 0 : (Math.random() - 0.5) * cw * 0.24;
        return {
          x: (a.x + b.x) * 0.5 + jitterX,
          y: (a.y + b.y) * 0.5 + (Math.random() - 0.5) * ch * 0.14,
        };
      })
    );

    const nextCells = [];
    for (let r = 0; r < rows; r++) {
      for (let c = 0; c < cols; c++) {
        const poly = [
          verts[r][c],
          hMids[r][c],
          verts[r][c + 1],
          vMids[r][c + 1],
          verts[r + 1][c + 1],
          hMids[r + 1][c],
          verts[r + 1][c],
          vMids[r][c],
        ];
        const cx = poly.reduce((acc, p) => acc + p.x, 0) / poly.length;
        const cy = poly.reduce((acc, p) => acc + p.y, 0) / poly.length;

        let broken = false;
        let cracked = 0;

        // Preserve already-broken areas smoothly if the card grows/shrinks
        if (previousCells && previousCells.length > 0 && prevW > 0 && prevH > 0) {
          const sx = (cx / w) * prevW;
          const sy = (cy / h) * prevH;
          const maxMatchDist = Math.max(prevW / Math.max(1, cols), prevH / Math.max(1, rows)) * 1.9;
          let best = null;
          let bestDist = Infinity;
          for (let i = 0; i < previousCells.length; i++) {
            const pc = previousCells[i];
            const d = Math.hypot(pc.cx - sx, pc.cy - sy);
            if (d < bestDist) {
              bestDist = d;
              best = pc;
            }
          }
          if (best && bestDist <= maxMatchDist) {
            broken = best.broken;
            cracked = best.cracked;
          }
        }

        nextCells.push({
          idx: nextCells.length,
          r,
          c,
          poly,
          cx,
          cy,
          nx: cx / w,
          ny: cy / h,
          edgeDist: distToCardEdge(cx, cy, w, h),
          broken,
          cracked,
        });
      }
    }

    cells = nextCells;

    frostGlints = Array.from({ length: 18 }, () => ({
      x: Math.random() * w,
      y: Math.random() * h,
      phase: Math.random() * Math.PI * 2,
      speed: 1.6 + Math.random() * 2.2,
      r: 1.2 + Math.random() * 1.4,
    }));
  }

  function punchBrokenCellFromCrust(cell) {
    crustCtx.save();
    crustCtx.globalCompositeOperation = 'destination-out';
    // Slightly expand stroke so zero hairline artifact remains inside broken hole
    tracePolygon(crustCtx, cell.poly);
    crustCtx.fillStyle = '#000';
    crustCtx.fill();
    crustCtx.lineWidth = 1.4;
    crustCtx.lineJoin = 'round';
    crustCtx.strokeStyle = '#000';
    crustCtx.stroke();
    crustCtx.restore();
  }

  function redrawFrostOverlay() {
    if (cardW <= 0 || cardH <= 0) return;

    frostCtx.setTransform(cardDpr, 0, 0, cardDpr, 0, 0);
    frostCtx.clearRect(0, 0, cardW, cardH);

    frostCtx.save();
    traceRoundedRect(frostCtx, 0, 0, cardW, cardH, cardRadius);
    frostCtx.clip();

    // Draw baked hoarfrost & snow layer with broken cells carved out
    frostCtx.drawImage(crustCanvas, 0, 0, cardW, cardH);

    // Draw 3D broken crust edge highlights + propagating hairline frost cracks
    for (let i = 0; i < cells.length; i++) {
      const cell = cells[i];
      if (cell.broken) continue;

      const hasBrokenNeighbor =
        (cell.c > 0 && cells[i - 1].broken) ||
        (cell.c < cols - 1 && cells[i + 1].broken) ||
        (cell.r > 0 && cells[i - cols].broken) ||
        (cell.r < rows - 1 && cells[i + cols].broken);

      if (hasBrokenNeighbor) {
        tracePolygon(frostCtx, cell.poly);
        frostCtx.lineJoin = 'round';
        frostCtx.strokeStyle = 'rgba(122, 168, 214, 0.55)';
        frostCtx.lineWidth = 2.2;
        frostCtx.stroke();

        frostCtx.strokeStyle = 'rgba(255, 255, 255, 0.94)';
        frostCtx.lineWidth = 1.25;
        frostCtx.stroke();
      }

      if (cell.cracked > 0.12) {
        tracePolygon(frostCtx, cell.poly);
        frostCtx.lineJoin = 'round';
        frostCtx.strokeStyle = `rgba(255, 255, 255, ${Math.min(0.85, cell.cracked * 0.78)})`;
        frostCtx.lineWidth = 1.05;
        frostCtx.stroke();

        // Hairline interior ice fracture vein across the stressed crystal chunk
        const pA = cell.poly[0];
        const pB = cell.poly[4];
        const mx = (pA.x + pB.x) * 0.5 + (cell.r % 2 ? 3 : -3);
        const my = (pA.y + pB.y) * 0.5 + (cell.c % 2 ? -2.5 : 2.5);
        frostCtx.beginPath();
        frostCtx.moveTo(pA.x, pA.y);
        frostCtx.lineTo(mx, my);
        frostCtx.lineTo(pB.x, pB.y);
        frostCtx.strokeStyle = `rgba(255, 255, 255, ${Math.min(0.75, cell.cracked * 0.65)})`;
        frostCtx.lineWidth = 0.85;
        frostCtx.stroke();
      }
    }

    frostCtx.restore();
    needsFrostRedraw = false;
  }

  function syncSize() {
    if (!glassCard || !mainStage || mainStage.classList.contains('hidden')) return;

    const w = Math.round(glassCard.clientWidth);
    const h = Math.round(glassCard.clientHeight);
    if (w <= 0 || h <= 0) return;

    const computedRadius = parseFloat(window.getComputedStyle(glassCard).borderTopLeftRadius) || 36;
    const dpr = Math.min(window.devicePixelRatio || 1, viewW < 820 || isCoarse ? 1.5 : 2);

    if (initializedCard && w === cardW && h === cardH && computedRadius === cardRadius && dpr === cardDpr) {
      return;
    }

    const prevCells = cells;
    const prevW = cardW;
    const prevH = cardH;

    cardW = w;
    cardH = h;
    cardRadius = computedRadius;
    cardDpr = dpr;

    frostCanvas.width = Math.max(1, Math.floor(w * dpr));
    frostCanvas.height = Math.max(1, Math.floor(h * dpr));

    bakeFrostTexture(w, h, computedRadius);
    buildShardMesh(w, h, initializedCard ? prevCells : null, prevW, prevH);

    for (const cell of cells) {
      if (cell.broken) {
        punchBrokenCellFromCrust(cell);
      }
    }

    initializedCard = true;
    redrawFrostOverlay();
    ensureAnimating();
  }

  function spawnBrokenSnowFromCell(cell, rect, scaleX, scaleY, burstPush = 1) {
    if (reducedMotion) return;

    const sx = rect.left + cell.cx / scaleX;
    const sy = rect.top + cell.cy / scaleY;
    const nearEdge = Math.max(0, 1 - cell.edgeDist / 85);

    const localPoly = cell.poly.map((p) => ({
      x: (p.x - cell.cx) / scaleX,
      y: (p.y - cell.cy) / scaleY,
    }));

    // Trim oldest soft dust/flakes if debris pool grows very large
    const debrisCap = viewW < 820 || isCoarse ? 160 : 360;
    if (debris.length > debrisCap) {
      debris.splice(0, debris.length - debrisCap);
    }

    const pushVx = Math.max(-2.6, Math.min(2.6, pointerVelX * 0.12));
    const pushVy = Math.max(-1.4, Math.min(2.0, pointerVelY * 0.08));

    // 1. Main packed-snow / frosted-ice chunk detached from the card
    const chunkPoly = localPoly.map((p, idx) => {
      const shrink = 0.72 + (idx % 2 ? 0.14 : -0.06);
      return { x: p.x * shrink, y: p.y * shrink };
    });

    debris.push({
      kind: 'chunk',
      x: sx,
      y: sy,
      vx: pushVx * burstPush + (Math.random() - 0.5) * 1.4,
      vy: pushVy - 0.45 + Math.random() * 0.85,
      gravity: 0.072 + nearEdge * 0.024 + Math.random() * 0.03,
      windScale: 0.75 + Math.random() * 0.4,
      rot: (Math.random() - 0.5) * 0.4,
      vRot: (Math.random() - 0.5) * 0.09,
      poly: chunkPoly,
      alpha: 0.86 + nearEdge * 0.14,
      life: 1,
      decay: 0.0045 + Math.random() * 0.003,
      landed: false,
      crumbTimer: 0,
      specs: Array.from({ length: 4 }, () => ({
        x: (Math.random() - 0.5) * 14,
        y: (Math.random() - 0.5) * 12,
        r: 0.8 + Math.random() * 1.3,
      })),
    });

    // 2. Jagged sparkling ice sliver popping off along the break edge
    if (Math.random() < 0.75) {
      const len = 5 + Math.random() * 7;
      const wid = 2.4 + Math.random() * 3.2;
      debris.push({
        kind: 'ice',
        x: sx + (Math.random() - 0.5) * 10,
        y: sy + (Math.random() - 0.5) * 8,
        vx: pushVx * 0.9 + (Math.random() - 0.5) * 2.2,
        vy: pushVy - 0.7 + Math.random() * 0.9,
        gravity: 0.095 + Math.random() * 0.04,
        windScale: 0.58 + Math.random() * 0.35,
        rot: Math.random() * Math.PI * 2,
        vRot: (Math.random() - 0.5) * 0.22,
        poly: [
          { x: -len, y: 0 },
          { x: -len * 0.15, y: -wid },
          { x: len, y: wid * 0.2 },
          { x: len * 0.2, y: wid * 0.9 },
        ],
        alpha: 0.88,
        life: 1,
        decay: 0.006,
        landed: false,
      });
    }

    // 3. Crumbly real snow pellets & snowflakes falling from the fracture
    const snowCount = (viewW < 820 || isCoarse ? 3 : 5) + Math.floor(nearEdge * 2);
    for (let i = 0; i < snowCount; i++) {
      const isCrystal = i === 0 && Math.random() < 0.55;
      debris.push({
        kind: isCrystal ? 'crystal' : 'snow',
        x: sx + (Math.random() - 0.5) * 20,
        y: sy + (Math.random() - 0.5) * 18,
        vx: pushVx * 0.65 + (Math.random() - 0.5) * 1.9,
        vy: pushVy - 0.3 + Math.random() * 1.1,
        gravity: 0.028 + Math.random() * 0.036,
        maxVy: 1.9 + Math.random() * 1.4,
        windScale: 0.92 + Math.random() * 0.5,
        r: isCrystal ? 2.6 + Math.random() * 2.6 : 1.7 + Math.random() * 2.9,
        rot: Math.random() * Math.PI * 2,
        vRot: (Math.random() - 0.5) * 0.08,
        swayPhase: Math.random() * Math.PI * 2,
        alpha: 0.78 + Math.random() * 0.22,
        life: 1,
        decay: 0.0035 + Math.random() * 0.0035,
        landed: false,
      });
    }

    // 4. Cold powdery frost dust puff
    debris.push({
      kind: 'puff',
      x: sx,
      y: sy,
      vx: pushVx * 0.35 + (Math.random() - 0.5) * 0.7,
      vy: 0.15 + Math.random() * 0.4,
      windScale: 1.15,
      r: 8 + Math.random() * 6,
      grow: 0.85,
      alpha: 0.42,
      life: 1,
      decay: 0.048,
    });
  }

  function breakAtPoint(clientX, clientY, radius = 38, burstPush = 1) {
    if (!mainStage || mainStage.classList.contains('hidden')) return;
    if (!initializedCard) syncSize();
    if (!initializedCard || cells.length === 0) return;

    const rect = glassCard.getBoundingClientRect();
    if (rect.width <= 0 || rect.height <= 0) return;

    // Quick bounds check with generous margin for edge breaking
    const margin = radius + 24;
    if (
      clientX < rect.left - margin ||
      clientX > rect.right + margin ||
      clientY < rect.top - margin ||
      clientY > rect.bottom + margin
    ) {
      return;
    }

    const scaleX = cardW / rect.width;
    const scaleY = cardH / rect.height;
    const lx = (clientX - rect.left) * scaleX;
    const ly = (clientY - rect.top) * scaleY;

    const breakR = radius * Math.max(scaleX, scaleY);
    const crackR = breakR * 1.62;

    let brokenNow = 0;

    for (let i = 0; i < cells.length; i++) {
      const cell = cells[i];
      if (cell.broken) continue;

      const d = Math.hypot(cell.cx - lx, cell.cy - ly);
      const jitterThreshold = breakR * (0.86 + ((i * 73) % 10) * 0.03);

      if (d <= jitterThreshold) {
        cell.broken = true;
        cell.cracked = 1;
        punchBrokenCellFromCrust(cell);
        spawnBrokenSnowFromCell(cell, rect, scaleX, scaleY, burstPush);
        brokenNow++;
        needsFrostRedraw = true;
      } else if (d <= crackR) {
        const nextCrack = Math.min(1, cell.cracked + 0.45 * (1 - (d - breakR) / (crackR - breakR)));
        if (nextCrack > cell.cracked + 0.05) {
          cell.cracked = nextCrack;
          needsFrostRedraw = true;
        }
      }
    }

    if (brokenNow > 0 || needsFrostRedraw) {
      ensureAnimating();
    }
  }

  function breakAlongPointer(clientX, clientY, isTap = false) {
    if (lastClientX === null || lastClientY === null || isTap) {
      pointerVelX = 0;
      pointerVelY = 0;
      breakAtPoint(clientX, clientY, isTap ? 48 : 37, isTap ? 1.3 : 1);
      lastClientX = clientX;
      lastClientY = clientY;
      return;
    }

    const dx = clientX - lastClientX;
    const dy = clientY - lastClientY;
    const dist = Math.hypot(dx, dy);
    if (dist < 1.5) return;

    pointerVelX = Math.max(-24, Math.min(24, dx));
    pointerVelY = Math.max(-24, Math.min(24, dy));

    const steps = Math.max(1, Math.min(14, Math.ceil(dist / 16)));
    for (let s = 1; s <= steps; s++) {
      const t = s / steps;
      breakAtPoint(lastClientX + dx * t, lastClientY + dy * t, 36, 1);
    }

    lastClientX = clientX;
    lastClientY = clientY;
  }

  function drawDebrisParticle(p) {
    const a = Math.max(0, Math.min(1, p.alpha * p.life));
    if (a <= 0.01) return;

    debrisCtx.save();
    debrisCtx.globalAlpha = a;

    if (p.kind === 'chunk') {
      debrisCtx.translate(p.x, p.y);
      debrisCtx.rotate(p.rot);

      tracePolygon(debrisCtx, p.poly);
      debrisCtx.fillStyle = '#eff6fd';
      debrisCtx.fill();

      // Crumbly snow rim lobes & highlights
      debrisCtx.fillStyle = 'rgba(255, 255, 255, 0.94)';
      for (let i = 0; i < p.poly.length; i += 2) {
        const pt = p.poly[i];
        debrisCtx.beginPath();
        debrisCtx.arc(pt.x * 0.72, pt.y * 0.72, 2.2, 0, Math.PI * 2);
        debrisCtx.fill();
      }

      debrisCtx.strokeStyle = 'rgba(146, 186, 224, 0.48)';
      debrisCtx.lineWidth = 0.85;
      tracePolygon(debrisCtx, p.poly);
      debrisCtx.stroke();

      // Tiny snowy surface grain inside chunk
      debrisCtx.fillStyle = 'rgba(255, 255, 255, 0.95)';
      for (const sp of p.specs) {
        debrisCtx.beginPath();
        debrisCtx.arc(sp.x, sp.y, sp.r, 0, Math.PI * 2);
        debrisCtx.fill();
      }
    } else if (p.kind === 'ice') {
      debrisCtx.translate(p.x, p.y);
      debrisCtx.rotate(p.rot);
      tracePolygon(debrisCtx, p.poly);
      debrisCtx.fillStyle = 'rgba(220, 242, 255, 0.84)';
      debrisCtx.fill();
      debrisCtx.strokeStyle = '#ffffff';
      debrisCtx.lineWidth = 0.95;
      debrisCtx.stroke();
    } else if (p.kind === 'snow') {
      const d = p.r * 2;
      debrisCtx.drawImage(snowPelletSprite, p.x - p.r, p.y - p.r, d, d);
    } else if (p.kind === 'crystal') {
      debrisCtx.translate(p.x, p.y);
      debrisCtx.rotate(p.rot);
      debrisCtx.strokeStyle = 'rgba(164, 198, 230, 0.88)';
      debrisCtx.lineWidth = Math.max(0.9, p.r / 4.4);
      debrisCtx.lineCap = 'round';
      debrisCtx.beginPath();
      for (let k = 0; k < 6; k++) {
        debrisCtx.rotate(Math.PI / 3);
        debrisCtx.moveTo(0, 0);
        debrisCtx.lineTo(0, -p.r);
      }
      debrisCtx.stroke();
    } else if (p.kind === 'puff') {
      const d = p.r * 2;
      debrisCtx.drawImage(puffSprite, p.x - p.r, p.y - p.r, d, d);
    }

    debrisCtx.restore();
  }

  function hasUnbrokenFrost() {
    for (let i = 0; i < cells.length; i++) {
      if (!cells[i].broken) return true;
    }
    return false;
  }

  function tick(ms = 0) {
    rafId = 0;
    const tSec = ms / 1000;

    if (needsFrostRedraw) {
      redrawFrostOverlay();
    }

    debrisCtx.clearRect(0, 0, viewW, viewH);

    const stageVisible = mainStage && !mainStage.classList.contains('hidden');

    // Subtle glints twinkling across intact frost on the middle card
    if (stageVisible && initializedCard && !reducedMotion && frostGlints.length > 0 && hasUnbrokenFrost()) {
      const rect = glassCard.getBoundingClientRect();
      if (rect.width > 0 && rect.height > 0) {
        const scaleX = cardW / rect.width;
        const scaleY = cardH / rect.height;
        for (const g of frostGlints) {
          const cell = findNearestCell(g.x, g.y);
          if (!cell || cell.broken) continue;
          const pulse = Math.max(0, Math.sin(tSec * g.speed + g.phase));
          const sparkle = pulse ** 6;
          if (sparkle < 0.08) continue;

          const gx = rect.left + g.x / scaleX;
          const gy = rect.top + g.y / scaleY;
          debrisCtx.save();
          debrisCtx.globalAlpha = sparkle * 0.72;
          debrisCtx.strokeStyle = '#ffffff';
          debrisCtx.lineWidth = 1.2;
          debrisCtx.beginPath();
          const arm = g.r * (1.8 + sparkle * 2.2);
          debrisCtx.moveTo(gx - arm, gy);
          debrisCtx.lineTo(gx + arm, gy);
          debrisCtx.moveTo(gx, gy - arm);
          debrisCtx.lineTo(gx, gy + arm);
          debrisCtx.stroke();
          debrisCtx.restore();
        }
      }
    }

    const groundY = viewH - 22;
    const nextDebris = [];

    for (let i = 0; i < debris.length; i++) {
      const p = debris[i];

      if (p.kind === 'puff') {
        const wind = getWindVelocityAt(p.x, p.y, tSec);
        p.x += p.vx + wind.wx * p.windScale * 0.55;
        p.y += p.vy;
        p.vx *= 0.94;
        p.r += p.grow;
        p.life -= p.decay;
      } else {
        const wind = getWindVelocityAt(p.x, p.y, tSec);

        if (!p.landed) {
          p.vy += p.gravity;
          if (p.maxVy && p.vy > p.maxVy) {
            p.vy += (p.maxVy - p.vy) * 0.14;
          }
          p.vx *= 0.96;

          const sway = p.swayPhase !== undefined ? Math.sin(tSec * 3.4 + p.swayPhase) * 0.36 : 0;
          p.x += p.vx + wind.wx * p.windScale * 0.78 + sway;
          p.y += p.vy + wind.wy * p.windScale * 0.55;
          p.rot += p.vRot;

          // Chunks naturally shed tiny real snow crumbs while tumbling through the wind
          if (p.kind === 'chunk' && p.vy > 0.7 && Math.random() < 0.08 && debris.length + nextDebris.length < 390) {
            nextDebris.push({
              kind: 'snow',
              x: p.x + (Math.random() - 0.5) * 10,
              y: p.y + (Math.random() - 0.5) * 6,
              vx: (Math.random() - 0.5) * 0.7,
              vy: p.vy * 0.35,
              gravity: 0.025 + Math.random() * 0.02,
              maxVy: 1.6,
              windScale: 1.05,
              r: 1.2 + Math.random() * 1.8,
              rot: 0,
              vRot: 0,
              swayPhase: Math.random() * Math.PI * 2,
              alpha: 0.72,
              life: 0.85,
              decay: 0.012,
              landed: false,
            });
          }

          if (p.y >= groundY - (Math.random() * 14)) {
            p.landed = true;
            p.vy = 0;
            p.vx = 0;
            p.vRot = 0;
          }
        } else {
          p.life -= p.decay * 3.8;
        }

        if (p.y > viewH * 0.82) {
          p.life -= p.decay * 1.6;
        } else {
          p.life -= p.decay * 0.35;
        }
      }

      if (p.life > 0.02 && p.x > -80 && p.x < viewW + 80 && p.y < viewH + 40) {
        drawDebrisParticle(p);
        nextDebris.push(p);
      }
    }

    debris = nextDebris;

    if (debris.length > 0 || (stageVisible && !reducedMotion && hasUnbrokenFrost())) {
      rafId = window.requestAnimationFrame(tick);
    }
  }

  function findNearestCell(lx, ly) {
    if (cols <= 0 || rows <= 0 || cardW <= 0 || cardH <= 0) return null;
    const c = Math.max(0, Math.min(cols - 1, Math.floor((lx / cardW) * cols)));
    const r = Math.max(0, Math.min(rows - 1, Math.floor((ly / cardH) * rows)));
    return cells[r * cols + c] || null;
  }

  function ensureAnimating() {
    if (!rafId) {
      rafId = window.requestAnimationFrame(tick);
    }
  }

  window.addEventListener('pointermove', (e) => {
    breakAlongPointer(e.clientX, e.clientY, false);
  }, { passive: true });

  window.addEventListener('pointerdown', (e) => {
    lastClientX = e.clientX;
    lastClientY = e.clientY;
    breakAlongPointer(e.clientX, e.clientY, true);
  }, { passive: true });

  const resetPointer = () => {
    lastClientX = null;
    lastClientY = null;
    pointerVelX = 0;
    pointerVelY = 0;
  };

  window.addEventListener('pointerup', resetPointer);
  window.addEventListener('pointercancel', resetPointer);
  document.addEventListener('pointerleave', resetPointer);

  window.addEventListener('resize', () => {
    resizeViewportCanvas();
    syncSize();
  });

  if (typeof window.ResizeObserver === 'function') {
    const ro = new window.ResizeObserver(() => {
      syncSize();
    });
    ro.observe(glassCard);
  }

  resizeViewportCanvas();
  syncSize();

  return { syncSize };
}
