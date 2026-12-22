/**
 * Clean, premium first-page Secret Santa lights-in-glass splash screen,
 * aligned with the snowy backdrop, overhead LEDs, and vapor wipe layer.
 */
export function initIntroPage({ onPlay } = {}) {
  const introScreen = document.getElementById('intro-screen');
  const canvas = document.getElementById('intro-canvas');
  const tapBtn = document.getElementById('tap-to-play-btn');
  if (!introScreen || !canvas || !tapBtn) return { show: () => {}, hide: () => {} };

  const g = canvas.getContext('2d');
  const COL = ['#e3172f', '#0f9d58', '#f5a800', '#e3172f', '#1e7fd6'];
  const still = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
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

  const halo = {};
  function makeHalo(col) {
    const s = document.createElement('canvas');
    s.width = s.height = 64;
    const x = s.getContext('2d');
    const r = x.createRadialGradient(32, 32, 0, 32, 32, 32);
    r.addColorStop(0, col + 'cc');
    r.addColorStop(0.3, col + '55');
    r.addColorStop(1, col + '00');
    x.fillStyle = r;
    x.fillRect(0, 0, 64, 64);
    return s;
  }
  COL.forEach((k) => {
    halo[k] = makeHalo(k);
  });

  function bulb(x, y, r, col, a) {
    g.globalAlpha = a;
    g.drawImage(halo[col], x - r * 4, y - r * 4, r * 8, r * 8);
    g.globalAlpha = 0.55 + a * 0.45;
    g.fillStyle = col;
    g.beginPath();
    g.arc(x, y, r, 0, Math.PI * 2);
    g.fill();
    g.fillStyle = '#fff';
    g.beginPath();
    g.arc(x - r * 0.3, y - r * 0.3, r * 0.32, 0, Math.PI * 2);
    g.fill();
    g.globalAlpha = 1;
  }

  function positionPlayButton() {
    const btnTop = Math.min(H - 86, Math.round(cy + size * 1.18));
    tapBtn.style.top = `${btnTop}px`;
  }

  function setup() {
    S = window.devicePixelRatio || 1;
    W = window.innerWidth;
    H = introScreen.clientHeight || window.innerHeight;
    canvas.width = W * S;
    canvas.height = H * S;
    g.setTransform(S, 0, 0, S, 0, 0);

    const usableH = Math.max(300, H - 140);
    size = Math.min(W * 0.27, usableH * 0.29, 210);
    cy = Math.max(96 + size * 0.9, H * 0.42);
    positionPlayButton();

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
    const step = Math.max(4, Math.round(size / 24));
    dots = [];
    for (let y = 0; y < o.height; y += step) {
      for (let i = 0; i < o.width; i += step) {
        if (d[(y * o.width + i) * 4 + 3] > 140) {
          dots.push({
            x: i,
            y,
            r: step * 0.4,
            k: COL[Math.floor((i + y) / (step * 5)) % 5],
            p: R(0, 7),
          });
        }
      }
    }
  }

  function hat(x, y, s) {
    g.save();
    g.translate(x, y);
    g.scale(s, s);
    g.rotate(-0.25);
    g.fillStyle = '#c8102e';
    g.beginPath();
    g.moveTo(-45, 20);
    g.quadraticCurveTo(-15, -65, 35, -35);
    g.quadraticCurveTo(65, -18, 62, 25);
    g.quadraticCurveTo(40, -15, 35, 20);
    g.fill();

    g.shadowColor = '#9fb0c0';
    g.shadowBlur = 8;
    g.fillStyle = '#fff';
    g.beginPath();
    if (typeof g.roundRect === 'function') {
      g.roundRect(-55, 12, 100, 22, 11);
    } else {
      g.rect(-55, 12, 100, 22);
    }
    g.fill();
    g.beginPath();
    g.arc(63, 30, 13, 0, Math.PI * 2);
    g.fill();
    g.restore();
  }

  function draw(t = 0) {
    if (!active) return;
    const T = t / 1000;
    g.clearRect(0, 0, W, H);

    const words = [
      ['Secret', cy - size * 0.48],
      ['Santa', cy + size * 0.52],
    ];
    g.textAlign = 'center';
    g.textBaseline = 'middle';
    g.lineJoin = 'round';
    g.font = `700 ${size}px 'Mountains of Christmas', Georgia, cursive`;

    for (const [word, y] of words) {
      const f = g.createLinearGradient(0, y - size * 0.5, 0, y + size * 0.5);
      f.addColorStop(0, 'rgba(255,190,200,.55)');
      f.addColorStop(0.48, 'rgba(255,255,255,.35)');
      f.addColorStop(0.52, 'rgba(225,60,80,.22)');
      f.addColorStop(1, 'rgba(175,15,45,.5)');
      g.shadowColor = 'rgba(120,20,45,.24)';
      g.shadowBlur = 22;
      g.shadowOffsetY = 10;
      g.fillStyle = f;
      g.fillText(word, W / 2, y);
      g.shadowColor = 'transparent';
      g.shadowBlur = 0;
      g.shadowOffsetY = 0;
    }

    const sweep = ((T * W * 0.45) % (W * 1.8)) - W * 0.3;
    for (const d of dots) {
      const hit = Math.max(0, 1 - Math.abs(d.x + d.y * 0.4 - sweep) / 60);
      if (d.cx === undefined) {
        d.cx = still ? d.x : R(0, W);
        d.cy = still ? d.y : R(-H * 0.15, H);
      }
      let tx = d.x;
      let ty = d.y;
      const dx = d.x - mx;
      const dy = d.y - my;
      const q = Math.hypot(dx, dy) || 1;
      if (q < 90) {
        tx += (dx / q) * (90 - q);
        ty += (dy / q) * (90 - q);
      }
      d.cx += (tx - d.cx) * 0.06;
      d.cy += (ty - d.cy) * 0.06;
      bulb(
        d.cx,
        d.cy,
        d.r * (1 + hit * 0.7),
        hit > 0.5 ? '#f5a800' : d.k,
        Math.min(0.85, 0.4 + 0.25 * Math.sin(T * 2.5 + d.p) + hit)
      );
    }

    for (const [word, y] of words) {
      g.lineWidth = Math.max(2, size * 0.022);
      g.strokeStyle = 'rgba(165,25,55,.55)';
      g.strokeText(word, W / 2, y);
      g.lineWidth = Math.max(1, size * 0.01);
      g.strokeStyle = '#fff';
      g.strokeText(word, W / 2 - 1.5, y - 2);
    }

    hat(W / 2 - size * 1.12, cy - size * 0.96, size / 190);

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
        Promise.all([
          document.fonts.load("700 80px 'Mountains of Christmas'"),
        ]),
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
