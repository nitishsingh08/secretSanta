/**
 * Makes the peeking Santa Claus face reactive:
 * - Eyes and head smoothly track the user's cursor.
 * - Looks attentively at inputs while typing, and shuts eyes politely on Secret PIN inputs.
 * - Natural random blinking, cheerful giggles on click/poke, and expressive reactions to
 *   room creation, drawing names, match reveals, and errors.
 */
export function initReactiveSanta({ onPoke } = {}) {
  const santaSvg = document.getElementById('santa-peek');
  const head = document.getElementById('santa-head');
  const pupilL = document.getElementById('santa-pupil-l');
  const pupilR = document.getElementById('santa-pupil-r');
  const eyeL = document.getElementById('santa-eye-l');
  const eyeR = document.getElementById('santa-eye-r');
  const happyL = document.getElementById('santa-eye-happy-l');
  const happyR = document.getElementById('santa-eye-happy-r');
  const shutL = document.getElementById('santa-eye-shut-l');
  const shutR = document.getElementById('santa-eye-shut-r');
  const browL = document.getElementById('santa-brow-l');
  const browR = document.getElementById('santa-brow-r');
  const cheekL = document.getElementById('santa-cheek-l');
  const cheekR = document.getElementById('santa-cheek-r');
  const mouthSmile = document.getElementById('santa-mouth-smile');
  const mouthLaugh = document.getElementById('santa-mouth-laugh');
  const mouthOops = document.getElementById('santa-mouth-oops');
  const mustache = document.getElementById('santa-mustache');
  const nose = document.getElementById('santa-nose');
  const appRoot = document.getElementById('app-root');

  if (!santaSvg || !head || !pupilL || !pupilR) {
    return { react: () => {} };
  }

  const reducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches;

  let targetPupilX = 0;
  let targetPupilY = 0;
  let curPupilX = 0;
  let curPupilY = 0;

  let targetTilt = 0;
  let curTilt = 0;
  let targetShiftX = 0;
  let curShiftX = 0;
  let targetShiftY = 0;
  let curShiftY = 0;

  let targetBrowL = 0;
  let targetBrowR = 0;
  let curBrowL = 0;
  let curBrowR = 0;
  let rafId = 0;

  let mood = 'idle'; // 'idle' | 'celebrate' | 'wink' | 'oops' | 'privacy' | 'typing'
  let moodTimer = 0;
  let isPrivacyField = false;
  let isTypingField = false;
  let isBlinking = false;
  let blinkTimer = 0;

  function applyFacialState() {
    const activeMood = isPrivacyField ? 'privacy' : mood !== 'idle' ? mood : isTypingField ? 'typing' : 'idle';

    // Eyes visibility by mood
    const showHappyL = activeMood === 'celebrate' || activeMood === 'wink';
    const showHappyR = activeMood === 'celebrate';
    const showShut = activeMood === 'privacy';

    eyeL.style.display = showHappyL || showShut ? 'none' : '';
    eyeR.style.display = showHappyR || showShut ? 'none' : '';
    happyL.style.display = showHappyL ? '' : 'none';
    happyR.style.display = showHappyR ? '' : 'none';
    shutL.style.display = showShut ? '' : 'none';
    shutR.style.display = showShut ? '' : 'none';

    // Blink compression
    const scaleY = isBlinking ? '0.08' : '1';
    eyeL.style.transform = `scaleY(${scaleY})`;
    eyeR.style.transform = `scaleY(${scaleY})`;

    // Mouths
    mouthSmile.style.display = activeMood === 'idle' || activeMood === 'typing' || activeMood === 'privacy' || activeMood === 'wink' ? '' : 'none';
    mouthLaugh.style.display = activeMood === 'celebrate' ? '' : 'none';
    mouthOops.style.display = activeMood === 'oops' ? '' : 'none';

    // Blush & mustache perk
    const excited = activeMood === 'celebrate' || activeMood === 'wink';
    cheekL.style.opacity = excited ? '1' : '0.72';
    cheekR.style.opacity = excited ? '1' : '0.72';
    mustache.style.transform = excited ? 'translateY(-1.2px)' : activeMood === 'oops' ? 'translateY(1px)' : 'translateY(0)';
    nose.style.transform = excited ? 'translateY(-0.8px) scale(1.04)' : 'translateY(0) scale(1)';

    // Eyebrows & head targets by mood
    if (activeMood === 'celebrate') {
      targetBrowL = -3;
      targetBrowR = -3;
    } else if (activeMood === 'wink') {
      targetBrowL = 1.2;
      targetBrowR = -2.4;
    } else if (activeMood === 'oops') {
      targetBrowL = -3.2;
      targetBrowR = 0.8;
    } else if (activeMood === 'privacy') {
      targetBrowL = 1.4;
      targetBrowR = 1.4;
      targetTilt = -4.5;
      targetShiftX = -2;
      targetShiftY = 1;
    } else if (activeMood === 'typing') {
      targetBrowL = -1.4;
      targetBrowR = -1.4;
    } else {
      targetBrowL = 0;
      targetBrowR = 0;
    }
    ensureTick();
  }

  function react(nextMood, durationMs = 1350) {
    window.clearTimeout(moodTimer);
    mood = nextMood;
    applyFacialState();
    if (nextMood !== 'idle') {
      moodTimer = window.setTimeout(() => {
        mood = 'idle';
        applyFacialState();
      }, durationMs);
    }
  }

  function scheduleBlink() {
    window.clearTimeout(blinkTimer);
    const delay = 2600 + Math.random() * 2800;
    blinkTimer = window.setTimeout(() => {
      if (!isPrivacyField && mood !== 'celebrate') {
        isBlinking = true;
        applyFacialState();
        window.setTimeout(() => {
          isBlinking = false;
          applyFacialState();
          // Occasional double blink
          if (Math.random() < 0.24) {
            window.setTimeout(() => {
              isBlinking = true;
              applyFacialState();
              window.setTimeout(() => {
                isBlinking = false;
                applyFacialState();
              }, 95);
            }, 140);
          }
        }, 110);
      }
      scheduleBlink();
    }, delay);
  }

  function updateLookTarget(clientX, clientY) {
    if (isPrivacyField) return;
    const rect = santaSvg.getBoundingClientRect();
    if (rect.width <= 0) return;

    const faceX = rect.left + rect.width * 0.5;
    const faceY = rect.top + rect.height * 0.52;
    const dx = clientX - faceX;
    const dy = clientY - faceY;
    const dist = Math.hypot(dx, dy) || 1;
    const norm = Math.min(1, dist / 240);

    targetPupilX = (dx / dist) * 2.5 * norm;
    targetPupilY = (dy / dist) * 2.2 * norm;
    targetTilt = Math.max(-4, Math.min(4, (dx / 360) * 4));
    targetShiftX = Math.max(-2.5, Math.min(2.5, (dx / 320) * 2.5));
    targetShiftY = Math.max(-1.8, Math.min(2.4, (dy / 260) * 2.2));
    ensureTick();
  }

  function ensureTick() {
    if (!rafId) {
      rafId = window.requestAnimationFrame(tick);
    }
  }

  function tick() {
    rafId = 0;
    const ease = reducedMotion ? 1 : 0.18;
    curPupilX += (targetPupilX - curPupilX) * ease;
    curPupilY += (targetPupilY - curPupilY) * ease;
    curTilt += (targetTilt - curTilt) * ease;
    curShiftX += (targetShiftX - curShiftX) * ease;
    curShiftY += (targetShiftY - curShiftY) * ease;
    curBrowL += (targetBrowL - curBrowL) * ease;
    curBrowR += (targetBrowR - curBrowR) * ease;

    const settled =
      Math.abs(targetPupilX - curPupilX) < 0.006 &&
      Math.abs(targetPupilY - curPupilY) < 0.006 &&
      Math.abs(targetTilt - curTilt) < 0.006 &&
      Math.abs(targetShiftX - curShiftX) < 0.006 &&
      Math.abs(targetShiftY - curShiftY) < 0.006 &&
      Math.abs(targetBrowL - curBrowL) < 0.006 &&
      Math.abs(targetBrowR - curBrowR) < 0.006;

    if (settled) {
      curPupilX = targetPupilX;
      curPupilY = targetPupilY;
      curTilt = targetTilt;
      curShiftX = targetShiftX;
      curShiftY = targetShiftY;
      curBrowL = targetBrowL;
      curBrowR = targetBrowR;
    }

    pupilL.setAttribute('transform', `translate(${curPupilX.toFixed(2)}, ${curPupilY.toFixed(2)})`);
    pupilR.setAttribute('transform', `translate(${curPupilX.toFixed(2)}, ${curPupilY.toFixed(2)})`);
    browL.setAttribute('transform', `translate(0, ${curBrowL.toFixed(2)})`);
    browR.setAttribute('transform', `translate(0, ${curBrowR.toFixed(2)})`);
    head.setAttribute(
      'transform',
      `translate(${curShiftX.toFixed(2)}, ${curShiftY.toFixed(2)}) rotate(${curTilt.toFixed(2)} 120 74)`
    );

    if (!settled) {
      rafId = window.requestAnimationFrame(tick);
    }
  }

  window.addEventListener('pointermove', (e) => {
    updateLookTarget(e.clientX, e.clientY);
  }, { passive: true });

  window.addEventListener('pointerdown', (e) => {
    updateLookTarget(e.clientX, e.clientY);
  }, { passive: true });

  document.addEventListener('pointerleave', () => {
    if (!isTypingField && !isPrivacyField) {
      targetPupilX = 0;
      targetPupilY = 0;
      targetTilt = 0;
      targetShiftX = 0;
      targetShiftY = 0;
      ensureTick();
    }
  }, { passive: true });

  santaSvg.addEventListener('pointerdown', (e) => {
    e.stopPropagation();
    react(Math.random() < 0.5 ? 'celebrate' : 'wink', 1200);
    if (onPoke) onPoke();
  });

  if (appRoot) {
    const syncFocusElement = (el) => {
      if (!el || !el.matches?.('input, textarea, select')) return;
      isPrivacyField = el.type === 'password';
      isTypingField = !isPrivacyField;
      if (isTypingField) {
        const r = el.getBoundingClientRect();
        updateLookTarget(r.left + r.width * 0.5, r.top + r.height * 0.5);
      }
      applyFacialState();
    };

    appRoot.addEventListener('focusin', (e) => syncFocusElement(e.target));
    appRoot.addEventListener('input', (e) => {
      syncFocusElement(e.target);
      if (!isPrivacyField) {
        targetShiftY = 1.8 + Math.random() * 0.7;
        ensureTick();
      }
    });
    appRoot.addEventListener('focusout', () => {
      window.setTimeout(() => {
        const active = document.activeElement;
        if (!active || !appRoot.contains(active) || !active.matches?.('input, textarea, select')) {
          isPrivacyField = false;
          isTypingField = false;
          targetTilt = 0;
          targetShiftX = 0;
          targetShiftY = 0;
          applyFacialState();
        }
      }, 30);
    });
  }

  applyFacialState();
  scheduleBlink();
  ensureTick();

  return { react };
}
