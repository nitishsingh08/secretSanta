import { getWindFactor, getWindVelocityAt } from './wind.js';

/**
 * Natural multi-depth snowfall carried by organic winter wind gusts and eddies
 * (crisp crystals, soft off-white pellets, blurry bokeh foreground snow, and wispy wind streaks),
 * plus festive confetti celebration bursts.
 */
export function initSnowAndConfetti() {
  const snowCanvas = document.getElementById('snow-canvas');
  const snowCtx = snowCanvas.getContext('2d');
  const confettiCanvas = document.getElementById('confetti-canvas');
  const confettiCtx = confettiCanvas.getContext('2d');
  const reducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches;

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
    { fill: '#f3efe9', rim: 'rgba(176, 174, 172, 0.48)' }, // warm off-white
    { fill: '#dfe9f4', rim: 'rgba(138, 172, 206, 0.58)' },
    { fill: '#f7f4ef', rim: 'rgba(168, 184, 202, 0.5)' },
  ];

  function createFlake(randomY = false) {
    const roll = Math.random();
    const palette = snowColors[Math.floor(Math.random() * snowColors.length)];

    // 3 natural depth layers responding proportionally to wind gusts
    if (roll < 0.2) {
      // Blurry foreground bokeh snow puffs caught strongly by breeze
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
        fill: palette.fill,
        rim: palette.rim,
        pushScale: 1.35,
      };
    }

    if (roll < 0.62) {
      // Crisp, well-defined snow crystals & soft off-white pellets swirling in wind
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
        fill: palette.fill,
        rim: palette.rim,
        pushScale: 1.0,
      };
    }

    // Soft far misty snow drifting steadily across the sky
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
      fill: palette.fill,
      rim: palette.rim,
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
    const dpr = window.devicePixelRatio || 1;
    w = window.innerWidth;
    h = window.innerHeight;

    for (const [canvas, ctx] of [
      [snowCanvas, snowCtx],
      [confettiCanvas, confettiCtx],
    ]) {
      canvas.width = w * dpr;
      canvas.height = h * dpr;
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    }

    const targetCount = Math.min(220, Math.floor((w * h) / 4800));
    flakes = Array.from({ length: targetCount }, () => createFlake(true));

    const wispCount = w < 720 ? 5 : 9;
    windWisps = Array.from({ length: wispCount }, () => createWindWisp(true));
  }

  function drawFlake(f) {
    snowCtx.save();
    snowCtx.globalAlpha = f.alpha;

    // Subtle wind-streak motion tail during strong gusts
    const speed = Math.hypot(f.lastStepX, f.lastStepY);
    if (!reducedMotion && f.kind !== 'mist' && speed > 2.15) {
      const tailScale = Math.min(3.6, (speed - 1.8) * 1.15);
      const tx = f.x - f.lastStepX * tailScale;
      const ty = f.y - f.lastStepY * tailScale;
      const trailGrad = snowCtx.createLinearGradient(f.x, f.y, tx, ty);
      trailGrad.addColorStop(0, 'rgba(255, 255, 255, 0.42)');
      trailGrad.addColorStop(1, 'rgba(220, 236, 250, 0)');
      snowCtx.strokeStyle = trailGrad;
      snowCtx.lineWidth = Math.max(0.8, f.r * (f.kind === 'blur' ? 0.35 : 0.45));
      snowCtx.lineCap = 'round';
      snowCtx.beginPath();
      snowCtx.moveTo(f.x, f.y);
      snowCtx.lineTo(tx, ty);
      snowCtx.stroke();
    }

    if (f.kind === 'blur' || f.kind === 'mist') {
      const grad = snowCtx.createRadialGradient(f.x, f.y, 0, f.x, f.y, f.r);
      grad.addColorStop(0, f.fill);
      grad.addColorStop(0.45, f.rim);
      grad.addColorStop(1, 'rgba(220, 234, 248, 0)');
      snowCtx.fillStyle = grad;
      snowCtx.beginPath();
      snowCtx.arc(f.x, f.y, f.r, 0, Math.PI * 2);
      snowCtx.fill();
    } else if (f.kind === 'pellet') {
      snowCtx.fillStyle = f.fill;
      snowCtx.strokeStyle = f.rim;
      snowCtx.lineWidth = 0.9;
      snowCtx.beginPath();
      snowCtx.arc(f.x, f.y, f.r * 0.72, 0, Math.PI * 2);
      snowCtx.fill();
      snowCtx.stroke();
    } else {
      // Crisp delicate ice crystal rotating smoothly in the breeze
      snowCtx.translate(f.x, f.y);
      snowCtx.rotate(f.a);
      snowCtx.strokeStyle = f.rim;
      snowCtx.lineWidth = Math.max(1, f.r / 5.2);
      snowCtx.lineCap = 'round';
      snowCtx.beginPath();
      for (let i = 0; i < 6; i++) {
        snowCtx.rotate(Math.PI / 3);
        snowCtx.moveTo(0, 0);
        snowCtx.lineTo(0, -f.r);
        snowCtx.moveTo(-f.r * 0.28, -f.r * 0.72);
        snowCtx.lineTo(0, -f.r * 0.48);
        snowCtx.lineTo(f.r * 0.28, -f.r * 0.72);
      }
      snowCtx.stroke();
    }

    snowCtx.restore();
  }

  function drawWindWisps(tSec, gustFactor) {
    if (reducedMotion || gustFactor <= 0.15) return;
    const visibility = Math.min(1, Math.max(0, (gustFactor - 0.1) * 1.15));

    snowCtx.save();
    snowCtx.lineCap = 'round';
    for (const s of windWisps) {
      s.x += (s.speed + gustFactor * 3.8);
      s.y += 0.35 + Math.sin(tSec * 1.8 + s.phase) * 0.35;
      if (s.x > w + 60) {
        s.x = -s.len - 40 - Math.random() * 120;
        s.y = 50 + Math.random() * Math.max(200, h - 130);
      }

      const g = snowCtx.createLinearGradient(s.x, s.y, s.x + s.len, s.y);
      const a = s.alpha * visibility;
      g.addColorStop(0, 'rgba(165, 200, 232, 0)');
      g.addColorStop(0.5, `rgba(165, 200, 232, ${a})`);
      g.addColorStop(1, 'rgba(255, 255, 255, 0)');

      snowCtx.strokeStyle = g;
      snowCtx.lineWidth = 1.4;
      snowCtx.beginPath();
      snowCtx.moveTo(s.x, s.y);
      snowCtx.bezierCurveTo(
        s.x + s.len * 0.33,
        s.y - s.amp,
        s.x + s.len * 0.66,
        s.y + s.amp * 0.75,
        s.x + s.len,
        s.y - s.amp * 0.25
      );
      snowCtx.stroke();
    }
    snowCtx.restore();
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

    for (let i = 0; i < flakes.length; i++) {
      const f = flakes[i];
      const dx = f.x - pointer.x;
      const dy = f.y - pointer.y;
      const d = Math.hypot(dx, dy);
      if (d < 135 && d > 0) {
        const push = ((135 - d) / 135) * f.pushScale;
        f.vx += (dx / d) * push * 1.05 + pointer.wakeX * push * 0.14;
        f.vy += (dy / d) * push * 1.05 + pointer.wakeY * push * 0.14;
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
    for (let i = 0; i < count; i++) {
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

  window.addEventListener('pointermove', onMove);
  window.addEventListener('pointerdown', onMove);
  window.addEventListener('pointerup', (e) => {
    if (e.pointerType !== 'mouse') onOff();
  });
  window.addEventListener('pointercancel', onOff);
  document.addEventListener('pointerleave', onOff);
  window.addEventListener('resize', resize);

  resize();
  tick();

  return { burstConfetti };
}
