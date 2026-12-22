import { getWindFactor, getWindVelocityAt } from './wind.js';

/**
 * Natural multi-depth snowfall carried by organic winter wind gusts and eddies,
 * using pre-baked snow sprites (zero per-frame gradient allocations) and adaptive DPR
 * so wind-blown snowfall stays ultra-smooth on mobile devices.
 */
export function initSnowAndConfetti() {
  const snowCanvas = document.getElementById('snow-canvas');
  const snowCtx = snowCanvas.getContext('2d');
  const confettiCanvas = document.getElementById('confetti-canvas');
  const confettiCtx = confettiCanvas.getContext('2d');
  const reducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  const isCoarse = window.matchMedia('(pointer: coarse)').matches;

  let w = 0;
  let h = 0;
  let flakes = [];
  let windWisps = [];
  let confetti = [];
  const pointer = { x: -999, y: -999, lastX: -999, lastY: -999, wakeX: 0, wakeY: 0 };

  // Natural snowy off-white & cool ice tones visible against a white snowy sky
  const snowColors = [
    { fill: '#ffffff', rim: 'rgba(164, 194, 224, 0.58)' },
    { fill: '#edf4fb', rim: 'rgba(150, 182, 216, 0.54)' },
    { fill: '#f3efe9', rim: 'rgba(176, 174, 172, 0.48)' },
    { fill: '#dfe9f4', rim: 'rgba(138, 172, 206, 0.58)' },
    { fill: '#f7f4ef', rim: 'rgba(168, 184, 202, 0.5)' },
  ];

  // Pre-baked sprites per palette color (eliminates 150+ createRadialGradient calls per frame)
  const spriteSets = snowColors.map((pal) => {
    const blur = document.createElement('canvas');
    blur.width = 48;
    blur.height = 48;
    const bx = blur.getContext('2d');
    const bGrad = bx.createRadialGradient(24, 24, 0, 24, 24, 24);
    bGrad.addColorStop(0, pal.fill);
    bGrad.addColorStop(0.45, pal.rim);
    bGrad.addColorStop(1, 'rgba(220, 234, 248, 0)');
    bx.fillStyle = bGrad;
    bx.fillRect(0, 0, 48, 48);

    const pellet = document.createElement('canvas');
    pellet.width = 24;
    pellet.height = 24;
    const px = pellet.getContext('2d');
    px.fillStyle = pal.fill;
    px.strokeStyle = pal.rim;
    px.lineWidth = 1.6;
    px.beginPath();
    px.arc(12, 12, 8.6, 0, Math.PI * 2);
    px.fill();
    px.stroke();

    const crystal = document.createElement('canvas');
    crystal.width = 32;
    crystal.height = 32;
    const cx = crystal.getContext('2d');
    cx.translate(16, 16);
    cx.strokeStyle = pal.rim;
    cx.lineWidth = 2.1;
    cx.lineCap = 'round';
    cx.beginPath();
    for (let i = 0; i < 6; i++) {
      cx.rotate(Math.PI / 3);
      cx.moveTo(0, 0);
      cx.lineTo(0, -12);
      cx.moveTo(-3.4, -8.6);
      cx.lineTo(0, -5.8);
      cx.lineTo(3.4, -8.6);
    }
    cx.stroke();

    return { blur, pellet, crystal };
  });

  function createFlake(randomY = false) {
    const roll = Math.random();
    const palIdx = Math.floor(Math.random() * spriteSets.length);

    if (roll < 0.2) {
      const r = 10 + Math.random() * 14;
      return {
        kind: 'blur',
        x: Math.random() * w,
        y: randomY ? Math.random() * h : -r - 10,
        r,
        v: 0.95 + Math.random() * 1.15,
        a: Math.random() * Math.PI * 2,
        sway: 0.5 + Math.random() * 0.55,
        windScale: 1.2 + Math.random() * 0.35,
        vx: 0,
        vy: 0,
        lastStepX: 0,
        lastStepY: 0,
        alpha: 0.36 + Math.random() * 0.26,
        palIdx,
        pushScale: 1.35,
      };
    }

    if (roll < 0.62) {
      const r = 3.2 + Math.random() * 3.8;
      return {
        kind: Math.random() < 0.46 ? 'crystal' : 'pellet',
        x: Math.random() * w,
        y: randomY ? Math.random() * h : -r - 8,
        r,
        v: 0.72 + Math.random() * 0.9,
        a: Math.random() * Math.PI * 2,
        sway: 0.38 + Math.random() * 0.42,
        windScale: 0.85 + Math.random() * 0.38,
        vx: 0,
        vy: 0,
        lastStepX: 0,
        lastStepY: 0,
        alpha: 0.8 + Math.random() * 0.2,
        palIdx,
        pushScale: 1.0,
      };
    }

    const r = 1.8 + Math.random() * 2.4;
    return {
      kind: 'mist',
      x: Math.random() * w,
      y: randomY ? Math.random() * h : -r - 6,
      r,
      v: 0.4 + Math.random() * 0.5,
      a: Math.random() * Math.PI * 2,
      sway: 0.22 + Math.random() * 0.28,
      windScale: 0.46 + Math.random() * 0.26,
      vx: 0,
      vy: 0,
      lastStepX: 0,
      lastStepY: 0,
      alpha: 0.58 + Math.random() * 0.3,
      palIdx,
      pushScale: 0.55,
    };
  }

  function createWindWisp(randomX = false) {
    return {
      x: randomX ? Math.random() * w : -180 - Math.random() * 140,
      y: 60 + Math.random() * Math.max(200, h - 140),
      len: 75 + Math.random() * 120,
      amp: 6 + Math.random() * 10,
      speed: 3.4 + Math.random() * 2.8,
      phase: Math.random() * Math.PI * 2,
      alpha: 0.08 + Math.random() * 0.12,
    };
  }

  function resize() {
    w = window.innerWidth;
    h = window.innerHeight;
    const isMobile = w < 820 || isCoarse;
    const dpr = Math.min(window.devicePixelRatio || 1, isMobile ? 1.25 : 2);

    for (const [canvas, ctx] of [
      [snowCanvas, snowCtx],
      [confettiCanvas, confettiCtx],
    ]) {
      canvas.width = Math.max(1, Math.floor(w * dpr));
      canvas.height = Math.max(1, Math.floor(h * dpr));
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    }

    const maxFlakes = isMobile ? 110 : 220;
    const divisor = isMobile ? 6400 : 4800;
    const targetCount = Math.min(maxFlakes, Math.max(45, Math.floor((w * h) / divisor)));
    flakes = Array.from({ length: targetCount }, () => createFlake(true));

    const wispCount = isMobile ? 4 : 9;
    windWisps = Array.from({ length: wispCount }, () => createWindWisp(true));
  }

  function drawFlake(f) {
    const sprites = spriteSets[f.palIdx];
    snowCtx.globalAlpha = f.alpha;

    // Lightweight wind-motion trail on fast blown flakes (no per-flake gradient objects)
    const speedSq = f.lastStepX * f.lastStepX + f.lastStepY * f.lastStepY;
    if (!reducedMotion && f.kind !== 'mist' && speedSq > 4.8) {
      const speed = Math.sqrt(speedSq);
      const tailScale = Math.min(3.4, (speed - 1.8) * 1.1);
      snowCtx.strokeStyle = 'rgba(255, 255, 255, 0.34)';
      snowCtx.lineWidth = Math.max(0.8, f.r * (f.kind === 'blur' ? 0.32 : 0.42));
      snowCtx.lineCap = 'round';
      snowCtx.beginPath();
      snowCtx.moveTo(f.x, f.y);
      snowCtx.lineTo(f.x - f.lastStepX * tailScale, f.y - f.lastStepY * tailScale);
      snowCtx.stroke();
    }

    if (f.kind === 'blur' || f.kind === 'mist') {
      const d = f.r * 2;
      snowCtx.drawImage(sprites.blur, f.x - f.r, f.y - f.r, d, d);
    } else if (f.kind === 'pellet') {
      const d = f.r * 2.15;
      snowCtx.drawImage(sprites.pellet, f.x - d * 0.5, f.y - d * 0.5, d, d);
    } else {
      const d = f.r * 2.6;
      snowCtx.save();
      snowCtx.translate(f.x, f.y);
      snowCtx.rotate(f.a);
      snowCtx.drawImage(sprites.crystal, -d * 0.5, -d * 0.5, d, d);
      snowCtx.restore();
    }
  }

  function drawWindWisps(tSec, gustFactor) {
    if (reducedMotion || gustFactor <= 0.15) return;
    const visibility = Math.min(1, Math.max(0, (gustFactor - 0.1) * 1.15));

    snowCtx.lineCap = 'round';
    snowCtx.lineWidth = 1.4;
    snowCtx.strokeStyle = `rgba(165, 200, 232, ${(0.12 * visibility).toFixed(3)})`;
    snowCtx.beginPath();
    for (let i = 0; i < windWisps.length; i++) {
      const s = windWisps[i];
      s.x += s.speed + gustFactor * 3.8;
      s.y += 0.35 + Math.sin(tSec * 1.8 + s.phase) * 0.35;
      if (s.x > w + 60) {
        s.x = -s.len - 40 - Math.random() * 120;
        s.y = 50 + Math.random() * Math.max(200, h - 130);
      }

      snowCtx.moveTo(s.x, s.y);
      snowCtx.bezierCurveTo(
        s.x + s.len * 0.33,
        s.y - s.amp,
        s.x + s.len * 0.66,
        s.y + s.amp * 0.75,
        s.x + s.len,
        s.y - s.amp * 0.25
      );
    }
    snowCtx.stroke();
  }

  function drawConfettiPiece(p) {
    confettiCtx.save();
    confettiCtx.translate(p.x, p.y);
    confettiCtx.rotate(p.rot);
    confettiCtx.globalAlpha = Math.max(0, Math.min(1, p.life));
    confettiCtx.fillStyle = p.color;

    if (p.shape === 'star') {
      confettiCtx.beginPath();
      for (let i = 0; i < 5; i++) {
        const outerAngle = (i * 2 * Math.PI) / 5 - Math.PI / 2;
        const innerAngle = outerAngle + Math.PI / 5;
        confettiCtx.lineTo(Math.cos(outerAngle) * p.size, Math.sin(outerAngle) * p.size);
        confettiCtx.lineTo(Math.cos(innerAngle) * p.size * 0.45, Math.sin(innerAngle) * p.size * 0.45);
      }
      confettiCtx.closePath();
      confettiCtx.fill();
    } else {
      confettiCtx.scale(1, Math.cos(p.flip));
      confettiCtx.fillRect(-p.size / 2, -p.size * 0.3, p.size, p.size * 0.6);
    }
    confettiCtx.restore();
  }

  function tick(ms = 0) {
    const tSec = ms / 1000;
    const gustFactor = getWindFactor(tSec);

    snowCtx.clearRect(0, 0, w, h);
    drawWindWisps(tSec, gustFactor);

    pointer.wakeX *= 0.85;
    pointer.wakeY *= 0.85;

    const hasPointer = pointer.x > -500;
    for (let i = 0; i < flakes.length; i++) {
      const f = flakes[i];
      if (hasPointer) {
        const dx = f.x - pointer.x;
        const dy = f.y - pointer.y;
        const dSq = dx * dx + dy * dy;
        if (dSq < 18225 && dSq > 0.01) {
          const d = Math.sqrt(dSq);
          const push = ((135 - d) / 135) * f.pushScale;
          f.vx += (dx / d) * push * 1.05 + pointer.wakeX * push * 0.14;
          f.vy += (dy / d) * push * 1.05 + pointer.wakeY * push * 0.14;
        }
      }

      const windVel = reducedMotion ? { wx: 0.4, wy: 0 } : getWindVelocityAt(f.x, f.y, tSec);

      f.vx *= 0.92;
      f.vy *= 0.92;

      const stepX = f.vx + windVel.wx * f.windScale + Math.sin(f.a) * f.sway;
      const stepY = f.vy + f.v + windVel.wy * f.windScale;

      f.lastStepX = stepX;
      f.lastStepY = stepY;

      f.x += stepX;
      f.y += stepY;
      f.a += 0.012 + Math.max(0, windVel.wx) * 0.008 + Math.hypot(f.vx, f.vy) * 0.018;

      if (f.y > h + f.r + 14) {
        f.y = -f.r - 10;
        f.x = Math.random() * (w + 60) - 30;
      }
      if (f.x < -f.r - 24) f.x = w + f.r + 16;
      if (f.x > w + f.r + 24) f.x = -f.r - 16;
      drawFlake(f);
    }
    snowCtx.globalAlpha = 1;

    if (confetti.length > 0) {
      confettiCtx.clearRect(0, 0, w, h);
      const next = [];
      for (const p of confetti) {
        const windVel = getWindVelocityAt(p.x, p.y, tSec);
        p.vy += p.gravity;
        p.vx = p.vx * 0.985 + windVel.wx * 0.028;
        p.x += p.vx;
        p.y += p.vy;
        p.rot += p.vRot;
        p.flip += p.vFlip;
        p.life -= p.decay;
        if (p.life > 0 && p.y < h + 40) {
          drawConfettiPiece(p);
          next.push(p);
        }
      }
      confetti = next;
    } else {
      confettiCtx.clearRect(0, 0, w, h);
    }

    window.requestAnimationFrame(tick);
  }

  const palette = ['#e3263f', '#f5b82e', '#1fa855', '#3498db', '#ff7084'];

  function burstConfetti({ count = 90, originX = w / 2, originY = h * 0.46 } = {}) {
    const scaledCount = w < 820 || isCoarse ? Math.round(count * 0.65) : count;
    for (let i = 0; i < scaledCount; i++) {
      const angle = Math.random() * Math.PI * 2;
      const speed = 3 + Math.random() * 10;
      confetti.push({
        x: originX,
        y: originY,
        vx: Math.cos(angle) * speed,
        vy: Math.sin(angle) * speed - 4.5,
        gravity: 0.19 + Math.random() * 0.08,
        size: 6 + Math.random() * 7,
        rot: Math.random() * Math.PI * 2,
        vRot: (Math.random() - 0.5) * 0.24,
        flip: Math.random() * Math.PI * 2,
        vFlip: 0.08 + Math.random() * 0.15,
        color: palette[i % palette.length],
        shape: i % 4 === 0 ? 'star' : 'ribbon',
        life: 1.35,
        decay: 0.008 + Math.random() * 0.007,
      });
    }
  }

  const onMove = (e) => {
    if (pointer.lastX !== -999) {
      pointer.wakeX = Math.max(-14, Math.min(14, e.clientX - pointer.lastX));
      pointer.wakeY = Math.max(-14, Math.min(14, e.clientY - pointer.lastY));
    }
    pointer.lastX = e.clientX;
    pointer.lastY = e.clientY;
    pointer.x = e.clientX;
    pointer.y = e.clientY;
  };
  const onOff = () => {
    pointer.x = -999;
    pointer.y = -999;
    pointer.lastX = -999;
    pointer.lastY = -999;
  };

  window.addEventListener('pointermove', onMove, { passive: true });
  window.addEventListener('pointerdown', onMove, { passive: true });
  window.addEventListener('pointerup', (e) => {
    if (e.pointerType !== 'mouse') onOff();
  }, { passive: true });
  window.addEventListener('pointercancel', onOff, { passive: true });
  document.addEventListener('pointerleave', onOff, { passive: true });
  window.addEventListener('resize', resize);

  resize();
  tick();

  return { burstConfetti };
}
