const FADE_SECONDS = 2;
const LOOP_SECONDS = 12;
const kinds = new Set(["white", "pink", "brown", "rain", "cafe", "forest"]);
const buffers = new Map();
let context;
let voice;
let request = 0;

function audioContext() {
  const Context = globalThis.AudioContext ?? globalThis.webkitAudioContext;
  if (!Context) return null;
  return context ??= new Context();
}

function createLoop(ctx, kind) {
  const length = ctx.sampleRate * LOOP_SECONDS;
  const overlap = ctx.sampleRate;
  const buffer = ctx.createBuffer(1, length, ctx.sampleRate);
  const samples = buffer.getChannelData(0);
  const tail = new Float32Array(overlap);
  const dropDecay = Math.exp(-1 / (.023 * ctx.sampleRate));
  const chatterDecay = Math.exp(-1 / (.26 * ctx.sampleRate));
  const birdDecay = Math.exp(-1 / (.055 * ctx.sampleRate));
  let brown = 0;
  let smooth = 0;
  let mist = 0;
  let b0 = 0;
  let b1 = 0;
  let b2 = 0;
  let b3 = 0;
  let b4 = 0;
  let b5 = 0;
  let b6 = 0;
  let drops = 0;
  let chatter = 0;
  let bird = 0;
  let birdPhase = 0;

  for (let i = 0; i < length + overlap; i++) {
    const t = i / ctx.sampleRate;
    const white = 2 * Math.random() - 1;
    brown = .997 * brown + .003 * white;
    smooth += .025 * (white - smooth);
    mist += .002 * (smooth - mist);
    b0 = .99886 * b0 + white * .0555179;
    b1 = .99332 * b1 + white * .0750759;
    b2 = .969 * b2 + white * .153852;
    b3 = .8665 * b3 + white * .3104856;
    b4 = .55 * b4 + white * .5329522;
    b5 = -.7616 * b5 - white * .016898;
    const pink = (b0 + b1 + b2 + b3 + b4 + b5 + b6 + white * .5362) * .105;
    b6 = white * .115926;
    let value;

    switch (kind) {
      case "white":
        value = white * .24;
        break;
      case "pink":
        value = pink * .64;
        break;
      case "brown":
        value = brown * 4;
        break;
      case "rain":
        if (Math.random() < 38 / ctx.sampleRate) drops = .7;
        drops *= dropDecay;
        value = pink * .31 + smooth * (.25 + drops) + white * .032;
        break;
      case "cafe": {
        if (Math.random() < 4 / ctx.sampleRate) chatter = .8;
        chatter *= chatterDecay;
        const murmur = Math.sin(t * 2 * Math.PI * (93 + 2 * Math.sin(t * 5)));
        value = brown * 2 + smooth * .21 + chatter * (mist * 3 + murmur * .026);
        break;
      }
      case "forest": {
        if (bird < .01 && Math.random() < 1.5 / ctx.sampleRate) bird = 1;
        bird *= birdDecay;
        birdPhase += 2 * Math.PI * (1420 + 650 * bird) / ctx.sampleRate;
        const wind = .5 + .25 * Math.sin(t * 1.7);
        value = smooth * wind + brown * 1.6 + Math.sin(birdPhase) * bird * .027;
        break;
      }
    }

    const sample = Math.max(-.74, Math.min(.74, value));
    if (i < length) samples[i] = sample;
    else tail[i - length] = sample;
  }

  // Crossfade the material after the end into the beginning of the loop.
  for (let i = 0; i < overlap; i++) {
    const blend = i / (overlap - 1);
    samples[i] = tail[i] * (1 - blend) + samples[i] * blend;
  }
  return buffer;
}

function ramp(parameter, value, start, duration) {
  if (typeof parameter.cancelAndHoldAtTime === "function") {
    parameter.cancelAndHoldAtTime(start);
  } else {
    const current = parameter.value;
    parameter.cancelScheduledValues(start);
    parameter.setValueAtTime(current, start);
  }
  parameter.linearRampToValueAtTime(value, start + duration);
}

function fadeOut() {
  if (!voice) return;
  const { gain, source } = voice;
  voice = null;
  const now = context.currentTime;
  ramp(gain.gain, 0, now, FADE_SECONDS);
  source.stop(now + FADE_SECONDS + .02);
}

/** Change ambient playback. Volume uses the UI scale of 0–100. */
export async function setAmbient(kind, volume, enabled) {
  const next = ++request;
  if (!enabled || !kinds.has(kind)) {
    fadeOut();
    return;
  }
  try {
    const ctx = audioContext();
    if (!ctx) return;
    if (ctx.state === "suspended") await ctx.resume();
    if (next !== request) return;

    const numericVolume = Number(volume);
    const level = Number.isFinite(numericVolume) ? Math.min(100, Math.max(0, numericVolume)) : 20;
    const target = level / 100;
    if (voice?.kind === kind) {
      ramp(voice.gain.gain, target, ctx.currentTime, .18);
      return;
    }

    if (!buffers.has(kind)) buffers.set(kind, createLoop(ctx, kind));
    fadeOut();
    const source = ctx.createBufferSource();
    const gain = ctx.createGain();
    source.buffer = buffers.get(kind);
    source.loop = true;
    source.connect(gain);
    gain.connect(ctx.destination);
    source.onended = () => {
      source.disconnect();
      gain.disconnect();
    };
    const now = ctx.currentTime;
    gain.gain.setValueAtTime(0, now);
    gain.gain.linearRampToValueAtTime(target, now + FADE_SECONDS);
    source.start(now);
    voice = { kind, source, gain };
  } catch {
    // An audio failure does not change the study session.
  }
}

/** Play a quiet, short signal at a phase boundary. */
export async function playChime(kind = "focus") {
  try {
    const ctx = audioContext();
    if (!ctx) return;
    if (ctx.state === "suspended") await ctx.resume();
    const returning = kind === "return";
    const notes = returning ? [523.25, 659.25] : [587.33];
    const duration = returning ? .46 : .15;
    const start = ctx.currentTime;
    notes.forEach((frequency, index) => {
      const oscillator = ctx.createOscillator();
      const gain = ctx.createGain();
      const now = start + index * .27;
      oscillator.type = "sine";
      oscillator.frequency.setValueAtTime(frequency, now);
      gain.gain.setValueAtTime(0, now);
      gain.gain.linearRampToValueAtTime(.047, now + .023);
      gain.gain.exponentialRampToValueAtTime(.0001, now + duration);
      oscillator.connect(gain);
      gain.connect(ctx.destination);
      oscillator.onended = () => {
        oscillator.disconnect();
        gain.disconnect();
      };
      oscillator.start(now);
      oscillator.stop(now + duration + .01);
    });
  } catch {
    // If playback is blocked, the visual completion state still works.
  }
}
