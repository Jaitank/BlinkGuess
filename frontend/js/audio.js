/**
 * Blink Guess — Web Audio API Synthesizer (zero external MP3 assets)
 * Rich arcade SFX for correct, wrong, timeout, blur, tick, and theme toggle.
 */
window.BlinkAudio = (() => {
  const MUTE_KEY = "blink_guess_muted";
  let ctx = null;
  let muted = false;

  try {
    muted = localStorage.getItem(MUTE_KEY) === "1";
  } catch {
    muted = false;
  }

  function ensureContext() {
    if (!ctx) {
      const AudioCtx = window.AudioContext || window.webkitAudioContext;
      if (AudioCtx) {
        ctx = new AudioCtx();
      }
    }
    if (ctx && ctx.state === "suspended") {
      ctx.resume().catch(() => {});
    }
    return ctx;
  }

  function tone({
    freq,
    endFreq = null,
    duration = 0.1,
    type = "sine",
    gain = 0.14,
    delay = 0,
  }) {
    if (muted) return;
    const ac = ensureContext();
    if (!ac) return;

    const now = ac.currentTime + delay;
    const osc = ac.createOscillator();
    const vol = ac.createGain();

    osc.type = type;
    osc.frequency.setValueAtTime(freq, now);
    if (endFreq !== null) {
      osc.frequency.exponentialRampToValueAtTime(Math.max(40, endFreq), now + duration);
    }

    vol.gain.setValueAtTime(0.0001, now);
    vol.gain.exponentialRampToValueAtTime(gain, now + 0.012);
    vol.gain.exponentialRampToValueAtTime(0.0001, now + duration);

    osc.connect(vol);
    vol.connect(ac.destination);
    osc.start(now);
    osc.stop(now + duration + 0.03);
  }

  return {
    unlock() {
      if (!muted) ensureContext();
    },
    isMuted() {
      return muted;
    },
    toggleMute() {
      muted = !muted;
      try {
        localStorage.setItem(MUTE_KEY, muted ? "1" : "0");
      } catch {
        // ignore storage errors
      }
      if (!muted) {
        this.playTap();
      }
      return muted;
    },
    playTap() {
      tone({ freq: 540, endFreq: 740, duration: 0.055, type: "triangle", gain: 0.09 });
    },
    playThemeToggle(isLight) {
      if (isLight) {
        tone({ freq: 520, endFreq: 860, duration: 0.09, type: "sine", gain: 0.08 });
      } else {
        tone({ freq: 720, endFreq: 390, duration: 0.09, type: "sine", gain: 0.08 });
      }
    },
    playBlur() {
      tone({ freq: 440, endFreq: 165, duration: 0.19, type: "sine", gain: 0.09 });
    },
    playTick(urgent = false) {
      tone({
        freq: urgent ? 920 : 680,
        duration: 0.045,
        type: "triangle",
        gain: urgent ? 0.095 : 0.055,
      });
    },
    playCorrect(streak = 1) {
      const semitoneBoost = Math.min(Math.max(streak - 1, 0), 6);
      const ratio = Math.pow(2, semitoneBoost / 12);
      // Bright crystalline ascending arpeggio + sparkle overtone
      tone({ freq: 523.25 * ratio, duration: 0.12, type: "triangle", gain: 0.15, delay: 0 });
      tone({ freq: 659.25 * ratio, duration: 0.13, type: "triangle", gain: 0.15, delay: 0.055 });
      tone({ freq: 783.99 * ratio, duration: 0.16, type: "triangle", gain: 0.15, delay: 0.11 });
      tone({ freq: 1046.5 * ratio, duration: 0.28, type: "sine", gain: 0.17, delay: 0.165 });
      // Subtle high sparkle shimmer
      tone({ freq: 1567.98 * ratio, duration: 0.24, type: "sine", gain: 0.06, delay: 0.19 });
      if (streak >= 3) {
        // Extra celebratory chord stab on hot streaks
        tone({ freq: 1318.5 * ratio, duration: 0.28, type: "sine", gain: 0.08, delay: 0.22 });
      }
    },
    playWrong() {
      // Punchy dual-step game buzzer + low heart-loss thud
      tone({ freq: 210, endFreq: 160, duration: 0.15, type: "sawtooth", gain: 0.09, delay: 0 });
      tone({ freq: 158, endFreq: 96, duration: 0.28, type: "sawtooth", gain: 0.1, delay: 0.1 });
      tone({ freq: 115, endFreq: 52, duration: 0.22, type: "sine", gain: 0.18, delay: 0.08 });
    },
    playTimeout() {
      // Distinct descending alarm-bloop + thud when time runs out
      tone({ freq: 620, endFreq: 420, duration: 0.11, type: "square", gain: 0.055, delay: 0 });
      tone({ freq: 440, endFreq: 260, duration: 0.13, type: "square", gain: 0.055, delay: 0.1 });
      tone({ freq: 185, endFreq: 85, duration: 0.26, type: "sawtooth", gain: 0.09, delay: 0.19 });
    },
    playFinish(highScore = false) {
      if (highScore) {
        [523.25, 659.25, 783.99, 1046.5].forEach((f, i) => {
          tone({ freq: f, duration: 0.24, type: "triangle", gain: 0.13, delay: i * 0.08 });
        });
        tone({ freq: 1318.5, duration: 0.36, type: "sine", gain: 0.09, delay: 0.34 });
      } else {
        [392, 440, 493.88].forEach((f, i) => {
          tone({ freq: f, duration: 0.2, type: "sine", gain: 0.11, delay: i * 0.09 });
        });
      }
    },
  };
})();
