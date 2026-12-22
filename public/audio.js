const MUTE_KEY = 'glassSnowSoundMuted';

/**
 * Web Audio API synthesizer for festive holiday sound effects (zero external assets).
 */
export function createSoundEngine() {
  let ctx = null;
  let muted = false;
  try {
    muted = localStorage.getItem(MUTE_KEY) === '1';
  } catch {
    muted = false;
  }

  function ensureContext() {
    if (muted) return null;
    try {
      const AudioCtx = window.AudioContext || window.webkitAudioContext;
      if (!AudioCtx) return null;
      if (!ctx) ctx = new AudioCtx();
      if (ctx.state === 'suspended') {
        ctx.resume().catch(() => {});
      }
      return ctx;
    } catch {
      return null;
    }
  }

  function playTone({ freq, type = 'sine', start = 0, duration = 0.25, gain = 0.14, endFreq }) {
    const audio = ensureContext();
    if (!audio) return;
    const t0 = audio.currentTime + start;
    const osc = audio.createOscillator();
    const amp = audio.createGain();
    osc.type = type;
    osc.frequency.setValueAtTime(freq, t0);
    if (endFreq) {
      osc.frequency.exponentialRampToValueAtTime(endFreq, t0 + duration);
    }

    amp.gain.setValueAtTime(0.0001, t0);
    amp.gain.exponentialRampToValueAtTime(gain, t0 + 0.015);
    amp.gain.exponentialRampToValueAtTime(0.0001, t0 + duration);

    osc.connect(amp);
    amp.connect(audio.destination);
    osc.start(t0);
    osc.stop(t0 + duration + 0.03);
  }

  function playCelestaNote(freq, start, duration = 0.42, gain = 0.12) {
    playTone({ freq, type: 'sine', start, duration, gain });
    playTone({ freq: freq * 2, type: 'triangle', start, duration: duration * 0.65, gain: gain * 0.35 });
  }

  function playPop() {
    if (muted) return;
    playTone({ freq: 784, endFreq: 1046.5, type: 'sine', duration: 0.11, gain: 0.09 });
  }

  function playBell() {
    if (muted) return;
    playCelestaNote(1046.5, 0, 0.35, 0.11);
    playCelestaNote(1318.5, 0.07, 0.4, 0.1);
  }

  function playRustle() {
    const audio = ensureContext();
    if (!audio) return;
    try {
      const length = Math.floor(audio.sampleRate * 0.45);
      const buffer = audio.createBuffer(1, length, audio.sampleRate);
      const data = buffer.getChannelData(0);
      for (let i = 0; i < length; i++) {
        data[i] = (Math.random() * 2 - 1) * Math.sin((i / length) * Math.PI);
      }

      const noise = audio.createBufferSource();
      noise.buffer = buffer;

      const filter = audio.createBiquadFilter();
      filter.type = 'bandpass';
      filter.frequency.setValueAtTime(2200, audio.currentTime);
      filter.Q.setValueAtTime(1.8, audio.currentTime);

      const amp = audio.createGain();
      amp.gain.setValueAtTime(0.08, audio.currentTime);
      amp.gain.exponentialRampToValueAtTime(0.001, audio.currentTime + 0.45);

      noise.connect(filter);
      filter.connect(amp);
      amp.connect(audio.destination);
      noise.start();

      // Tiny sleigh jingle shake
      playCelestaNote(1760, 0.06, 0.15, 0.04);
      playCelestaNote(2093, 0.18, 0.15, 0.04);
      playCelestaNote(1760, 0.3, 0.15, 0.04);
    } catch {
      // Ignore Web Audio errors
    }
  }

  function playDrawFanfare() {
    if (muted) return;
    const notes = [
      [523.25, 0.0],
      [659.25, 0.09],
      [783.99, 0.18],
      [987.77, 0.27],
      [1046.5, 0.37],
    ];
    for (const [f, t] of notes) {
      playCelestaNote(f, t, 0.48, 0.12);
    }
    playCelestaNote(1567.98, 0.46, 0.65, 0.09);
  }

  function playRevealJingle() {
    if (muted) return;
    // Joyful holiday sparkle phrase
    const melody = [
      [659.25, 0.0, 0.18],
      [659.25, 0.14, 0.18],
      [659.25, 0.28, 0.3],
      [659.25, 0.46, 0.18],
      [783.99, 0.6, 0.22],
      [523.25, 0.76, 0.22],
      [587.33, 0.92, 0.2],
      [659.25, 1.08, 0.75],
    ];
    for (const [f, t, d] of melody) {
      playCelestaNote(f, t, d, 0.13);
    }
    playCelestaNote(1046.5, 1.08, 0.85, 0.09);
  }

  function isMuted() {
    return muted;
  }

  function toggleMute() {
    muted = !muted;
    try {
      localStorage.setItem(MUTE_KEY, muted ? '1' : '0');
    } catch {
      // ignore storage errors
    }
    if (!muted) playPop();
    return muted;
  }

  return {
    isMuted,
    toggleMute,
    playPop,
    playBell,
    playRustle,
    playDrawFanfare,
    playRevealJingle,
  };
}
