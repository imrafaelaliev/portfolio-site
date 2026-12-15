const cueDurations = { gather: 0.67, wave: 0.98, medal: 1.28 };
const tau = 2 * Math.PI;

function smoothstep(from, to, value) {
  const position = Math.max(0, Math.min(1, (value - from) / (to - from)));
  return position * position * (3 - 2 * position);
}

function bell(time, frequency, decay) {
  if (time <= 0) return 0;
  return smoothstep(0, 0.023, time) * (
    Math.sin(tau * frequency * time) * Math.exp(-time * decay) +
    0.20 * Math.sin(tau * frequency * 2.01 * time) * Math.exp(-time * decay * 1.7) +
    0.075 * Math.sin(tau * frequency * 3.95 * time) * Math.exp(-time * decay * 2.7)
  );
}

export function renderRewardCue(cue, sampleRate) {
  const duration = cueDurations[cue];
  const length = Math.round(sampleRate * duration);
  const left = new Float32Array(length);
  const right = new Float32Array(length);
  const bodyRate = 1 - Math.exp(-tau * 1100 / sampleRate);
  const lowRate = 1 - Math.exp(-tau * 190 / sampleRate);
  const airRate = 1 - Math.exp(-tau * 3800 / sampleRate);
  let seed = 481;
  let body = 0;
  let low = 0;
  let air = 0;

  for (let i = 0; i < length; i++) {
    const time = i / sampleRate;
    const position = time / duration;
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
    const noise = seed / 0x80000000 - 1;
    body += (noise - body) * bodyRate;
    low += (noise - low) * lowRate;
    air += (noise - air) * airRate;
    const breath = body - low;
    const sheen = air - body;

    if (cue === "gather") {
      const envelope = position ** 1.9 * (1 - smoothstep(0.86, 1, position));
      const rise = Math.sin(tau * (105 * time + 125 * time ** 2));
      const intake = envelope * (0.48 * breath + 0.12 * sheen + 0.13 * rise);
      left[i] = intake * (1.12 - 0.12 * position);
      right[i] = intake * (0.88 + 0.12 * position);
    }

    if (cue === "wave") {
      const envelope = smoothstep(0, 0.062, time) *
        Math.exp(-3.9 * time) * (1 - smoothstep(0.74, 1, position));
      const fall = Math.sin(tau * (72 * time + 27 * (1 - Math.exp(-5 * time))));
      const water = envelope * (0.43 * breath + 0.24 * sheen + 0.17 * fall);
      left[i] = water * (1 - 0.15 * position);
      right[i] = water * (0.85 + 0.27 * position);
    }

    if (cue === "medal") {
      const tail = 1 - smoothstep(0.69, 1, position);
      const root = 0.21 * bell(time, 587.33, 3.5);
      const fifth = 0.13 * bell(time - 0.067, 880, 4.4);
      const octave = 0.11 * bell(time - 0.135, 1174.66, 4.5);
      const echo = 0.033 * bell(time - 0.21, 1174.66, 3.2);
      left[i] = tail * (root + fifth * 1.15 + octave * 0.82 + echo);
      right[i] = tail * (root + fifth * 0.82 + octave * 1.15 + echo * 0.84);
    }
  }

  return [left, right];
}

export function createRewardSound() {
  let context;
  const buffers = new Map();
  const playing = new Set();

  return {
    async enable() {
      try {
        const AudioContext = window.AudioContext ?? window.webkitAudioContext;
        if (!AudioContext) return false;
        context ??= new AudioContext();
        await context.resume();
        return context.state === "running";
      } catch {
        return false;
      }
    },

    play(cue, delay = 0) {
      if (context?.state !== "running") return;
      if (!buffers.has(cue)) {
        const channels = renderRewardCue(cue, context.sampleRate);
        const buffer = context.createBuffer(channels.length, channels[0].length, context.sampleRate);
        channels.forEach((channel, index) => buffer.copyToChannel(channel, index));
        buffers.set(cue, buffer);
      }

      const source = context.createBufferSource();
      source.buffer = buffers.get(cue);
      source.connect(context.destination);
      source.addEventListener("ended", () => {
        source.disconnect();
        playing.delete(source);
      }, { once: true });
      playing.add(source);
      source.start(context.currentTime + delay);
    },

    stop() {
      for (const source of playing) source.stop();
      playing.clear();
    },
  };
}
