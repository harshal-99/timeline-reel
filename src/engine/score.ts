// The soundtrack: a warm pad (Bm7 G D A, resolving on D) with soft wind swells on the opening
// dive, each new trip and the finale. Synthesised on the device, so there is nothing to license.
import { FPS } from './math';
import type { Track } from './track';

const SR = 48000;
const CHORDS = [[35, 54, 59, 62, 69], [31, 55, 59, 62, 69], [38, 57, 62, 66, 69], [33, 57, 61, 64, 69]];
const LAST = [38, 50, 57, 62, 66, 69, 74];
const hz = (m: number) => 440 * 2 ** ((m - 69) / 12);

export async function renderScore(t: Track): Promise<AudioBuffer> {
  const dur = t.duration / FPS, end = t.end / FPS + 0.8;
  const c = new OfflineAudioContext(2, Math.ceil(dur * SR), SR);
  let seed = 26;
  const rnd = () => { seed = (seed * 16807) % 2147483647; return seed / 2147483647; };

  const pad = c.createBiquadFilter(); // takes the edge off the pad
  pad.type = 'lowpass'; pad.frequency.value = 1900; pad.Q.value = 0.7;
  const hall = c.createConvolver(), wet = c.createGain(), ir = c.createBuffer(2, SR * 2, SR);
  for (const ch of [0, 1]) { const d = ir.getChannelData(ch); for (let i = 0; i < d.length; i++) d[i] = (rnd() * 2 - 1) * Math.exp((-4.5 * i) / d.length); }
  hall.buffer = ir; wet.gain.value = 0.35;
  pad.connect(c.destination); pad.connect(hall).connect(wet).connect(c.destination);

  const wave = (roll: number) => c.createPeriodicWave(new Float32Array(6), Float32Array.from([0, 1, 2, 3, 4, 5].map((k) => (k ? k ** -roll : 0))), { disableNormalization: true });
  const low = wave(2.1), high = wave(2.5);
  const chord = (at: number, len: number, notes: number[]) => {
    const env = c.createGain(), t0 = Math.max(0, at - 0.9), t1 = Math.min(dur, at + len + 1.3);
    env.gain.setValueAtTime(0, 0); env.gain.setValueAtTime(0, t0);
    env.gain.linearRampToValueAtTime(1, at + 0.7); env.gain.setValueAtTime(1, Math.max(at + 0.7, at + len - 0.3)); env.gain.linearRampToValueAtTime(0, at + len + 1.3);
    env.connect(pad);
    for (const m of notes) for (const [cents, pan] of [[-3.2, -0.56], [0.6, 0], [3.5, 0.56]]) {
      const o = c.createOscillator(), g = c.createGain(), p = c.createStereoPanner();
      o.setPeriodicWave(m < 45 ? low : high); o.frequency.value = hz(m); o.detune.value = cents;
      g.gain.value = m < 45 ? 0.34 : 0.15; p.pan.value = pan;
      const lfo = c.createOscillator(), depth = c.createGain(); // slow breathing
      lfo.frequency.value = 0.09 + rnd() * 0.13; depth.gain.value = g.gain.value * 0.16; lfo.connect(depth).connect(g.gain);
      o.connect(g).connect(p).connect(env);
      for (const x of [o, lfo]) { x.start(t0); x.stop(t1); }
    }
  };
  let steps = Math.max(4, Math.round(end / 4.4));
  steps += (4 - (steps % 4)) % 4; // finish the cycle, so the finale lands on the resolving D
  for (let i = 0; i < steps; i++) chord((i * end) / steps, end / steps, CHORDS[i % 4]);
  chord(end, dur - end, LAST);

  const noise = c.createBuffer(2, SR * 4, SR);
  for (const ch of [0, 1]) { const d = noise.getChannelData(ch); for (let i = 0; i < d.length; i++) d[i] = rnd() * 2 - 1; }
  const swell = (at: number, len: number, amp: number) => {
    const s = c.createBufferSource(); s.buffer = noise; s.loop = true;
    for (const [f, q, gain, pow] of [[350, 0.6, 2.6, 2], [1350, 0.7, 1.4, 4]]) {
      const b = c.createBiquadFilter(), g = c.createGain();
      b.type = 'bandpass'; b.frequency.value = f; b.Q.value = q;
      g.gain.setValueCurveAtTime(Float32Array.from({ length: 64 }, (_, i) => Math.sin(Math.PI * (i / 63) ** 0.72) ** pow * gain * amp), at, len);
      s.connect(b).connect(g).connect(c.destination);
    }
    s.start(at, rnd() * 2); s.stop(at + len);
  };
  swell(0.5, 3.2, 0.34);
  t.segs.forEach((s, i) => { if (i && s.leg.trip !== t.segs[i - 1].leg.trip) swell(s.a / FPS - 0.55, 1.7, 0.2); });
  swell(t.end / FPS - 0.35, 2.3, 0.3);

  const out = await c.startRendering();
  // level, soft limit, fade both ends
  const chans = [0, 1].map((k) => out.getChannelData(k)), n = out.length;
  let sum = 0;
  for (const d of chans) for (let i = 0; i < n; i++) sum += d[i] * d[i];
  const k = 0.2 / Math.sqrt(sum / (2 * n) || 1);
  for (const d of chans) for (let i = 0; i < n; i++) {
    const s = i / SR, fade = Math.min(1, s / 0.5, Math.max(0, (dur - 0.02 - s) / 1.4));
    d[i] = Math.tanh(d[i] * k * fade * 1.1) / 1.1;
  }
  return out;
}
