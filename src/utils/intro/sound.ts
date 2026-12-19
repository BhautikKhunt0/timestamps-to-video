/* ═══════════════════════════════════════════════════════════════════════════
   INTRO TITLE CARD — sound design
   Layered synthesis rendered offline. Every sound is built from several layers (sub body, punch, noise
   transient, inharmonic metal ring, air), pushed through soft saturation, panned in stereo, sent to a
   generated hall reverb and a gentle high shelf. Hits are tuned to a musical scale so the title "builds".
   The effects are rendered as four separate layers (stems) so each can have its own live volume.
   ═══════════════════════════════════════════════════════════════════════════ */
import { rng, FPS, type IntroScene } from "./engine";

const SR = 44100;
export const STEMS = ["hits", "air", "bed", "exit"] as const;
export type StemName = (typeof STEMS)[number];
export type Stems = Record<StemName, AudioBuffer>;
export interface Mix { master: number; hits: number; air: number; bed: number; exit: number; voice: number }
export const DEFAULT_MIX: Mix = { master: 80, hits: 100, air: 100, bed: 100, exit: 100, voice: 100 };
export const STEM_LABEL: Record<StemName | "voice" | "master", string> = {
  master: "Master SFX", hits: "Hits & impacts", air: "Whooshes & risers", bed: "Atmosphere", exit: "Exit boom", voice: "Voice-over",
};

type Bus = (OfflineAudioContext) & { _dry: GainNode; _rev: GainNode };
type Ev = [number, string, Record<string, any>?];

/* ───────────────────────────── synthesis primitives ───────────────────────────── */
const NBUF = new WeakMap<BaseAudioContext, Record<number, AudioBuffer>>();
function noiseOf(c: BaseAudioContext, seed = 1): AudioBuffer {
  let m = NBUF.get(c); if (!m) NBUF.set(c, (m = {}));
  if (!m[seed]) {
    const n = Math.floor(c.sampleRate * 3), b = c.createBuffer(1, n, c.sampleRate), d = b.getChannelData(0), r = rng(seed * 7919 + 3);
    for (let i = 0; i < n; i++) d[i] = r() * 2 - 1;
    m[seed] = b;
  }
  return m[seed];
}
const G = (c: BaseAudioContext, v = 0) => { const g = c.createGain(); g.gain.value = v; return g; };
/** send a node to the stereo dry bus (panned) and to the reverb */
function out(c: Bus, node: AudioNode, { pan = 0, wet = 0.2, gain = 1 } = {}) {
  const g = G(c, gain), p = c.createStereoPanner(); p.pan.value = pan; node.connect(g); g.connect(p); p.connect(c._dry);
  if (wet > 0) { const w = G(c, wet); g.connect(w); w.connect(c._rev); }
  return g;
}
function env(c: BaseAudioContext, t: number, { a = 0.002, d = 0.3, peak = 1, floor = 0.0001 }) {
  const g = G(c); g.gain.setValueAtTime(floor, t); g.gain.exponentialRampToValueAtTime(Math.max(peak, floor * 2), t + a); g.gain.exponentialRampToValueAtTime(floor, t + a + d);
  return g;
}
function osc(c: BaseAudioContext, type: OscillatorType, f0: number, f1: number, t: number, dur: number, glide: number | null = null) {
  const o = c.createOscillator(); o.type = type; o.frequency.setValueAtTime(f0, t);
  if (f1 !== f0) o.frequency.exponentialRampToValueAtTime(Math.max(1, f1), t + (glide || dur));
  o.start(t); o.stop(t + dur + 0.1); return o;
}
function nsrc(c: BaseAudioContext, t: number, dur: number, seed: number) {
  const s = c.createBufferSource(); s.buffer = noiseOf(c, seed); s.loop = true; s.start(t); s.stop(t + dur + 0.1); return s;
}
function bq(c: BaseAudioContext, type: BiquadFilterType, f: number, q = 0.7) { const b = c.createBiquadFilter(); b.type = type; b.frequency.value = f; b.Q.value = q; return b; }
function sat(c: BaseAudioContext, k = 2) {
  const w = c.createWaveShaper(), n = 1024, cv = new Float32Array(n);
  for (let i = 0; i < n; i++) { const x = (i / (n - 1)) * 2 - 1; cv[i] = Math.tanh(k * x) / Math.tanh(k); }
  w.curve = cv; w.oversample = "2x"; return w;
}
/** generated stereo hall: decaying noise whose high end closes over time (dark, natural tail) */
function mkIR(c: BaseAudioContext, dur = 2.4, decay = 3.4) {
  const n = Math.floor(dur * c.sampleRate), b = c.createBuffer(2, n, c.sampleRate);
  for (let ch = 0; ch < 2; ch++) {
    const d = b.getChannelData(ch), r = rng(7 + ch * 101); let lp = 0;
    for (let i = 0; i < n; i++) { const x = i / n, a = Math.pow(1 - x, decay), k = 0.6 * (1 - x) + 0.04; lp += k * ((r() * 2 - 1) - lp); d[i] = lp * a * (i < 500 ? i / 500 : 1); }
  }
  return b;
}

/* ─────────────────────────────────── voices ─────────────────────────────────── */
const VOICE: Record<string, (c: Bus, t: number, p: any) => void> = {
  /** the signature snap: sub body + punch + noise crack + inharmonic metal ring tuned to a note */
  hit(c, t, p) {
    const v = p.v ?? 1, k = p.p ?? 1, pan = p.pan ?? 0, ring = p.ring ?? true, long = p.long ?? 1;
    { const e = env(c, t, { a: 0.004, d: 0.3 * long, peak: 0.55 * v }), o = osc(c, "sine", 130 * k, 46 * k, t, 0.4 * long, 0.12), s = sat(c, 3.2); o.connect(s); s.connect(e); out(c, e, { wet: 0.1 }); }
    { const e = env(c, t, { a: 0.002, d: 0.18, peak: 0.75 * v }), o = osc(c, "triangle", 300 * k, 110 * k, t, 0.22, 0.05); o.connect(e); out(c, e, { pan, wet: 0.15 }); }
    { const e = env(c, t, { a: 0.0008, d: 0.035, peak: 0.6 * v }), s = nsrc(c, t, 0.06, 11), h = bq(c, "highpass", 2800, 0.8); s.connect(h); h.connect(e); out(c, e, { pan, wet: 0.1 }); }
    { const e = env(c, t, { a: 0.001, d: 0.1, peak: 0.5 * v }), s = nsrc(c, t, 0.1, 12), b = bq(c, "bandpass", 1400 * k, 1.1); s.connect(b); b.connect(e); out(c, e, { pan, wet: 0.2 }); }
    if (ring) {
      const f = p.note ?? 587;
      for (const [m, g, d] of [[1, 0.5, 0.9], [2.76, 0.3, 0.55], [5.4, 0.18, 0.35], [8.93, 0.1, 0.22]]) {
        const e = env(c, t + 0.003, { a: 0.003, d, peak: 0.17 * g * v }), o = osc(c, "sine", f * m, f * m, t, d + 0.1); o.connect(e); out(c, e, { pan: pan * 0.6, wet: 0.45 });
      }
    }
  },
  /** air whoosh that travels across the stereo field */
  air(c, t, p) {
    const du = p.dur ?? 0.4, up = (p.dir ?? 1) > 0, v = p.v ?? 1, s = nsrc(c, t, du, 21), b = bq(c, "bandpass", up ? 350 : 4200, 1.3), hp = bq(c, "highpass", 180);
    b.frequency.setValueAtTime(up ? 350 : 4200, t); b.frequency.exponentialRampToValueAtTime(up ? 4200 : 350, t + du);
    const e = c.createGain(); e.gain.setValueAtTime(0.0001, t); e.gain.exponentialRampToValueAtTime(0.95 * v, t + du * 0.55); e.gain.exponentialRampToValueAtTime(0.0001, t + du);
    s.connect(b); b.connect(hp); hp.connect(e);
    const pn = c.createStereoPanner(); pn.pan.setValueAtTime(p.pan0 ?? -0.7, t); pn.pan.linearRampToValueAtTime(p.pan1 ?? 0.7, t + du); e.connect(pn); pn.connect(c._dry);
    const w = G(c, 0.3); e.connect(w); w.connect(c._rev);
  },
  /** hyperspace opening: detuned saws through a closing resonant filter + wind + sub whoom */
  warp(c, t, p) {
    const du = p.dur ?? 1.1, v = p.v ?? 1, lp = bq(c, "lowpass", 9000, 5);
    lp.frequency.setValueAtTime(9000, t); lp.frequency.exponentialRampToValueAtTime(260, t + du);
    const e = env(c, t, { a: 0.05, d: du, peak: 0.6 * v });
    for (const dtn of [-14, 0, 14]) { const o = osc(c, "sawtooth", 380, 80, t, du, du); o.detune.value = dtn; const og = G(c, 0.33); o.connect(og); og.connect(lp); }
    lp.connect(e); out(c, e, { wet: 0.45 });
    { const s = nsrc(c, t, du, 31), b = bq(c, "bandpass", 7000, 0.8); b.frequency.setValueAtTime(7000, t); b.frequency.exponentialRampToValueAtTime(300, t + du); const e2 = env(c, t, { a: 0.04, d: du * 0.95, peak: 0.75 * v }); s.connect(b); b.connect(e2); out(c, e2, { wet: 0.35 }); }
    { const e3 = env(c, t, { a: 0.08, d: du * 0.9, peak: 0.26 * v }), o = osc(c, "sine", 100, 42, t, du); o.connect(e3); out(c, e3, { wet: 0.1 }); }
  },
  riser(c, t, p) {
    const du = p.dur ?? 0.7, v = p.v ?? 1;
    { const s = nsrc(c, t, du, 41), b = bq(c, "bandpass", 400, 2.2); b.frequency.setValueAtTime(400, t); b.frequency.exponentialRampToValueAtTime(9000, t + du); const e = env(c, t, { a: du * 0.95, d: du * 0.05, peak: 0.9 * v }); s.connect(b); b.connect(e); out(c, e, { wet: 0.3 }); }
    { const lp = bq(c, "lowpass", 500, 1); lp.frequency.setValueAtTime(500, t); lp.frequency.exponentialRampToValueAtTime(7000, t + du); const e = env(c, t, { a: du * 0.95, d: du * 0.05, peak: 0.26 * v }); for (const dtn of [-10, 10]) { const o = osc(c, "sawtooth", 110, 440, t, du, du); o.detune.value = dtn; o.connect(lp); } lp.connect(e); out(c, e, { wet: 0.3 }); }
  },
  /** exit impact: long sub, noise body, crash and a bell cluster, drenched in reverb */
  boom(c, t, p) {
    const v = p.v ?? 1;
    { const e = env(c, t, { a: 0.006, d: 1.5, peak: 0.6 * v }), o = osc(c, "sine", 72, 36, t, 1.6, 0.7), s = sat(c, 2.6); o.connect(s); s.connect(e); out(c, e, { wet: 0.22 }); }
    { const e = env(c, t, { a: 0.002, d: 0.9, peak: 0.85 * v }), s = nsrc(c, t, 1, 51), l = bq(c, "lowpass", 4000, 0.7); l.frequency.setValueAtTime(4000, t); l.frequency.exponentialRampToValueAtTime(180, t + 0.9); s.connect(l); l.connect(e); out(c, e, { wet: 0.35 }); }
    { const e = env(c, t, { a: 0.002, d: 1.3, peak: 0.42 * v }), s = nsrc(c, t, 1.4, 52), h = bq(c, "highpass", 5500, 0.6); s.connect(h); h.connect(e); out(c, e, { wet: 0.55 }); }
    for (const [f, d, g] of [[196, 2.2, 0.16], [293.7, 1.8, 0.11], [415, 1.4, 0.08], [587, 1.1, 0.06]]) { const e = env(c, t + 0.01, { a: 0.01, d, peak: g * v }), o = osc(c, "sine", f, f, t, d + 0.1); o.connect(e); out(c, e, { wet: 0.6 }); }
  },
  /** glass bell (FM): bright attack that mellows, with a soft octave shimmer */
  pluck(c, t, p) {
    const f = p.f ?? 1046, v = p.v ?? 1, pan = p.pan ?? 0, car = c.createOscillator(), mod = c.createOscillator(), mg = c.createGain();
    car.frequency.value = f; mod.frequency.value = f * 3.5; mg.gain.setValueAtTime(f * 1.4, t); mg.gain.exponentialRampToValueAtTime(f * 0.02, t + 0.35); mod.connect(mg); mg.connect(car.frequency);
    car.start(t); mod.start(t); car.stop(t + 1.3); mod.stop(t + 1.3);
    const e = env(c, t, { a: 0.002, d: 0.9, peak: 0.22 * v }); car.connect(e); out(c, e, { pan, wet: 0.5 });
    const o2 = osc(c, "sine", f * 2, f * 2, t, 0.6), e2 = env(c, t, { a: 0.002, d: 0.5, peak: 0.05 * v }); o2.connect(e2); out(c, e2, { pan: -pan, wet: 0.6 });
  },
  /** console confirm: tight FM blip + echo tap + micro click */
  blip(c, t, p) {
    const f = p.f ?? 1760, v = p.v ?? 1, pan = p.pan ?? 0, car = c.createOscillator(), mod = c.createOscillator(), mg = c.createGain();
    car.frequency.value = f; mod.frequency.value = f * 2; mg.gain.setValueAtTime(f * 0.9, t); mg.gain.exponentialRampToValueAtTime(f * 0.01, t + 0.09); mod.connect(mg); mg.connect(car.frequency);
    car.start(t); mod.start(t); car.stop(t + 0.4); mod.stop(t + 0.4);
    const e = env(c, t, { a: 0.001, d: 0.16, peak: 0.28 * v }); car.connect(e); out(c, e, { pan, wet: 0.25 });
    const e2 = env(c, t + 0.12, { a: 0.001, d: 0.12, peak: 0.08 * v }), o = osc(c, "sine", f, f, t + 0.12, 0.2); o.connect(e2); out(c, e2, { pan: pan ? -pan : 0.4, wet: 0.3 });
    const e3 = env(c, t, { a: 0.0005, d: 0.012, peak: 0.25 * v }), s = nsrc(c, t, 0.03, 61), h = bq(c, "highpass", 6000); s.connect(h); h.connect(e3); out(c, e3, { wet: 0.05 });
  },
  pop(c, t, p) {
    const v = p.v ?? 1, k = p.k ?? 1, e = env(c, t, { a: 0.002, d: 0.12, peak: 0.5 * v }), o = osc(c, "sine", 520 * k, 180 * k, t, 0.14, 0.05); o.connect(e); out(c, e, { wet: 0.18 });
    const e2 = env(c, t, { a: 0.0008, d: 0.03, peak: 0.35 * v }), s = nsrc(c, t, 0.05, 71), b = bq(c, "bandpass", 2500, 1.2); s.connect(b); b.connect(e2); out(c, e2, { wet: 0.12 });
  },
  tick(c, t, p) {
    const v = p.v ?? 1, e = env(c, t, { a: 0.0006, d: 0.02, peak: 0.35 * v }), s = nsrc(c, t, 0.04, 81), h = bq(c, "highpass", 7000); s.connect(h); h.connect(e); out(c, e, { pan: p.pan ?? 0, wet: 0.1 });
    const e2 = env(c, t, { a: 0.0006, d: 0.012, peak: 0.12 * v }), o = osc(c, "sine", 3200, 2400, t, 0.02); o.connect(e2); out(c, e2, { wet: 0.05 });
  },
  /** dark bed under the whole title: detuned saws a fifth apart through a slow-opening low-pass */
  drone(c, t, p) {
    const du = p.dur ?? 4, v = p.v ?? 1, lp = bq(c, "lowpass", 220, 0.8); lp.frequency.setValueAtTime(220, t); lp.frequency.linearRampToValueAtTime(900, t + du * 0.8);
    const g = c.createGain(); g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(0.5 * v, t + Math.min(1, du * 0.3)); g.gain.setValueAtTime(0.5 * v, t + Math.max(0.2, du - 0.25)); g.gain.exponentialRampToValueAtTime(0.0001, t + du);
    for (const [f, dtn, lv] of [[55, -7, 1], [55, 7, 1], [82.4, 0, 0.7], [110, 0, 0.5]]) { const o = osc(c, "sawtooth", f, f, t, du); o.detune.value = dtn; const og = G(c, 0.3 * lv); o.connect(og); og.connect(lp); }
    lp.connect(g); out(c, g, { wet: 0.3 });
  },
  /** trailer "braam": stacked detuned saws, heavy saturation, closing filter */
  braam(c, t, p) {
    const v = p.v ?? 1, lp = bq(c, "lowpass", 2200, 0.9); lp.frequency.setValueAtTime(3800, t); lp.frequency.exponentialRampToValueAtTime(380, t + 1.6);
    const e = env(c, t, { a: 0.03, d: 2.2, peak: 0.4 * v }), s = sat(c, 2.4);
    for (const [f, dtn] of [[55, -12], [55, 12], [82.4, -8], [110, 6], [164.8, 10]]) { const o = osc(c, "sawtooth", f, f * 0.97, t, 2.3, 2.3); o.detune.value = dtn; const og = G(c, 0.22); o.connect(og); og.connect(lp); }
    lp.connect(s); s.connect(e); out(c, e, { wet: 0.4 });
  },
};
const GROUP: Record<string, StemName> = { hit: "hits", pluck: "hits", blip: "hits", pop: "hits", tick: "hits", air: "air", warp: "air", riser: "air", drone: "bed", boom: "exit", braam: "exit" };

/* ───────────────────────────────── sound sets ───────────────────────────────── */
const NOTES = [587.3, 698.5, 784, 880, 1046.5, 1174.7, 1318.5, 1568];
const RISE = [1, 1.122, 1.26, 1.5, 1.68, 2, 2.25, 2.5];
const I = (i: number) => Math.min(i, 7);
type SnapLine = { t: number; chars: { ch: string }[] };
type SceneLite = { anim: string; flashAt: number };
const lead = (S: SceneLite, L: SnapLine, v = 0.55): Ev => S.anim === "arrive" ? [L.t - 0.36, "air", { dur: 0.36, v: v + 0.15 }] : [L.t - 0.2, "air", { dur: 0.2, v, pan0: -0.5, pan1: 0.5 }];
const jumpTicks = (S: SceneLite, L: SnapLine): Ev[] => S.anim === "jump" ? L.chars.filter((c) => c.ch !== " ").map((_, k): Ev => [L.t + k * 0.03, "tick", { v: 0.3 + (k % 3) * 0.05 }]) : [];

export interface SoundSet {
  name: string;
  desc: string;
  bed: (S: SceneLite) => Ev[];
  open: (S: SceneLite) => Ev[];
  snap: (S: SceneLite, L: SnapLine, i: number) => Ev[];
  exit: (S: SceneLite) => Ev[];
}
export const SOUND_SETS: SoundSet[] = [
  { name: "Cinematic Impact", desc: "A deep sub hit with a metallic ring on every line, climbing in pitch so the title builds. Dark bed underneath, big riser and boom to exit.",
    bed: (S) => [[0, "drone", { dur: S.flashAt, v: 0.6 }]], open: () => [[0, "warp", { dur: 1.1 }]],
    snap: (S, L, i) => [lead(S, L), [L.t, "hit", { p: RISE[I(i)], note: NOTES[I(i)], pan: i % 2 ? 0.2 : -0.2 }], ...jumpTicks(S, L)],
    exit: (S) => [[S.flashAt - 0.75, "riser", { dur: 0.75 }], [S.flashAt, "boom"]] },
  { name: "Crystal Glass", desc: "Glassy bell arpeggios on every line over a soft sub, with a gentle opening sweep. Ethereal, very \"space\".",
    bed: (S) => [[0, "drone", { dur: S.flashAt, v: 0.28 }]], open: () => [[0, "warp", { dur: 0.9, v: 0.55 }]],
    snap: (S, L, i) => [lead(S, L, 0.35), [L.t, "hit", { v: 0.35, ring: false, p: RISE[I(i)] * 1.1, long: 0.7 }], [L.t, "pluck", { f: NOTES[I(i) % 8], pan: -0.3 }], [L.t + 0.07, "pluck", { f: NOTES[(I(i) + 2) % 8], pan: 0, v: 0.8 }], [L.t + 0.14, "pluck", { f: NOTES[(I(i) + 4) % 8], pan: 0.3, v: 0.7 }], ...jumpTicks(S, L)],
    exit: (S) => [[S.flashAt - 0.6, "riser", { dur: 0.6, v: 0.7 }], [S.flashAt, "boom", { v: 0.65 }], [S.flashAt, "pluck", { f: NOTES[0], v: 1.1 }], [S.flashAt, "pluck", { f: NOTES[2], v: 0.9, pan: 0.3 }], [S.flashAt, "pluck", { f: NOTES[4], v: 0.8, pan: -0.3 }]] },
  { name: "Sci-Fi Console", desc: "Crisp ship-computer confirmations: tight FM blips with an echo, rising with each line. Clean and precise.",
    bed: () => [], open: () => [[0, "warp", { dur: 0.8, v: 0.7 }]],
    snap: (S, L, i) => [lead(S, L, 0.3), [L.t, "blip", { f: 1320 * RISE[I(i)], pan: i % 2 ? 0.3 : -0.3 }], [L.t + 0.05, "blip", { f: 1760 * RISE[I(i)], v: 0.7, pan: i % 2 ? -0.3 : 0.3 }], [L.t, "hit", { v: 0.22, ring: false, p: 1.6, long: 0.5 }], ...jumpTicks(S, L)],
    exit: (S) => [[S.flashAt - 0.5, "riser", { dur: 0.5, v: 0.8 }], [S.flashAt, "boom", { v: 0.8 }]] },
  { name: "Dark Pulse", desc: "Heavy, slow and \"chilling\": a deep drone, long sub pulses with a cold exhale on every line, and a huge delayed boom.",
    bed: (S) => [[0, "drone", { dur: S.flashAt, v: 0.9 }]], open: () => [[0, "warp", { dur: 1.3, v: 0.9 }]],
    snap: (S, L, i) => [[L.t, "hit", { p: 0.6 + i * 0.05, v: 1.1, note: NOTES[0] / 2, long: 1.5, pan: 0 }], [L.t + 0.02, "air", { dur: 0.5, dir: -1, v: 0.5 }], ...jumpTicks(S, L)],
    exit: (S) => [[S.flashAt - 1.1, "riser", { dur: 1.1 }], [S.flashAt, "boom", { v: 1.2 }]] },
  { name: "Minimal Pop", desc: "Understated and professional: a soft pop and a tiny tick per line, light air whooshes. The \"YouTube editor\" sound.",
    bed: () => [], open: () => [[0, "air", { dur: 0.6, v: 0.5 }]],
    snap: (S, L, i) => [[L.t, "pop", { k: 1 + i * 0.08 }], [L.t, "tick", { v: 0.4 }], ...jumpTicks(S, L)],
    exit: (S) => [[S.flashAt - 0.3, "air", { dur: 0.3, v: 0.6 }], [S.flashAt, "pop", { k: 0.6, v: 1 }], [S.flashAt + 0.02, "boom", { v: 0.35 }]] },
  { name: "Trailer Braam", desc: "Big movie-trailer energy: heavy hits on every line and a huge brass-like braam on the exit.",
    bed: (S) => [[0, "drone", { dur: S.flashAt, v: 0.5 }]], open: () => [[0, "warp", { dur: 1.1 }]],
    snap: (S, L, i) => [lead(S, L, 0.65), [L.t, "hit", { p: RISE[I(i)] * 0.85, v: 1.15, note: NOTES[I(i)], long: 1.2, pan: i % 2 ? 0.25 : -0.25 }], ...jumpTicks(S, L)],
    exit: (S) => [[S.flashAt - 1, "riser", { dur: 1 }], [S.flashAt, "braam"], [S.flashAt, "boom"]] },
];
const setAt = (i: number) => SOUND_SETS[Math.max(0, Math.min(SOUND_SETS.length - 1, i | 0))];
export const buildEvents = (set: SoundSet, S: IntroScene): Ev[] =>
  [...set.bed(S), ...set.open(S), ...S.lines.flatMap((L, i) => set.snap(S, L, i)), ...set.exit(S)];

/* ───────────────────────────────── offline rendering ───────────────────────────────── */
async function renderGroup(events: Ev[], dur: number): Promise<AudioBuffer> {
  const oc = new OfflineAudioContext(2, Math.ceil(dur * SR), SR) as Bus, master = G(oc, 0.9);
  const dry = G(oc, 1), revIn = G(oc, 1), conv = oc.createConvolver(), wet = G(oc, 0.9);
  conv.buffer = mkIR(oc); revIn.connect(conv); conv.connect(wet); wet.connect(master); dry.connect(master);
  const hp = bq(oc, "highpass", 38, 0.7), shelf = bq(oc, "highshelf", 6500); shelf.gain.value = 3;
  master.connect(hp); hp.connect(shelf); shelf.connect(oc.destination);
  oc._dry = dry; oc._rev = revIn;
  for (const [t, type, p] of events) if (t >= 0 && VOICE[type]) VOICE[type](oc, t, p || {});
  return oc.startRendering();
}
/** Render the four layers separately, then normalise their SUM (at 100% sliders) to -1 dBFS so the balance between layers is preserved. */
export async function renderStems(events: Ev[], dur: number): Promise<Stems> {
  const parts = await Promise.all(STEMS.map((g) => renderGroup(events.filter((e) => GROUP[e[1]] === g), dur)));
  const stems = {} as Stems; STEMS.forEach((g, i) => { stems[g] = parts[i]; });
  let pk = 0; const len = parts[0].length;
  for (let ch = 0; ch < 2; ch++) {
    const ds = parts.map((b) => b.getChannelData(ch));
    for (let i = 0; i < len; i++) { let s = 0; for (const d of ds) s += d[i]; const a = Math.abs(s); if (a > pk) pk = a; }
  }
  if (pk > 0) { const k = 0.89 / pk; parts.forEach((b) => { for (let ch = 0; ch < 2; ch++) { const d = b.getChannelData(ch); for (let i = 0; i < d.length; i++) d[i] *= k; } }); }
  return stems;
}
const stemCache = new Map<string, Stems>();
/** Stems for the whole title (cached — mixer changes never re-render, only style/timing changes do). */
export async function stemsForScene(S: IntroScene, soundIdx: number): Promise<Stems> {
  const key = `${soundIdx}|${S.anim}|${S.flashAt.toFixed(3)}|${S.lines.map((l) => l.t.toFixed(3)).join(",")}`;
  const hit = stemCache.get(key); if (hit) return hit;
  const stems = await renderStems(buildEvents(setAt(soundIdx), S), S.total + 0.9);
  if (stemCache.size > 6) stemCache.delete(stemCache.keys().next().value as string);
  stemCache.set(key, stems); return stems;
}

/* ───────────────────────────────── live playback ───────────────────────────────── */
export interface Playing { nodes: AudioNode[]; gains: Partial<Record<StemName | "master" | "voice", GainNode>>; stop: () => void; setMix: (m: Mix) => void }
/** Each layer has its own gain -> master gain -> compressor -> limiter. Voice-over bypasses the SFX bus. */
export function playStems(ac: BaseAudioContext, dest: AudioNode, stems: Stems, voice: AudioBuffer | null, t0: number, mix: Mix): Playing {
  const nodes: AudioNode[] = [], gains: Playing["gains"] = {}, sources: AudioScheduledSourceNode[] = [];
  const master = G(ac, mix.master / 100), comp = ac.createDynamicsCompressor(), lim = ac.createDynamicsCompressor();
  comp.threshold.value = -18; comp.knee.value = 10; comp.ratio.value = 4; comp.attack.value = 0.003; comp.release.value = 0.2;
  lim.threshold.value = -2; lim.knee.value = 0; lim.ratio.value = 20; lim.attack.value = 0.001; lim.release.value = 0.08;
  master.connect(comp); comp.connect(lim); lim.connect(dest); gains.master = master; nodes.push(master, comp, lim);
  for (const g of STEMS) { const s = ac.createBufferSource(), gn = G(ac, mix[g] / 100); s.buffer = stems[g]; s.connect(gn); gn.connect(master); s.start(t0); gains[g] = gn; nodes.push(s, gn); sources.push(s); }
  if (voice) { const s = ac.createBufferSource(), gv = G(ac, mix.voice / 100); s.buffer = voice; s.connect(gv); gv.connect(dest); s.start(t0); gains.voice = gv; nodes.push(s, gv); sources.push(s); }
  return {
    nodes, gains,
    stop() { for (const s of sources) { try { s.stop(); } catch { /* already ended */ } } for (const n of nodes) { try { n.disconnect(); } catch { /* ok */ } } },
    setMix(m) { gains.master!.gain.value = m.master / 100; for (const g of STEMS) gains[g]!.gain.value = m[g] / 100; if (gains.voice) gains.voice.gain.value = m.voice / 100; },
  };
}
/** Short audition of one part of a sound set (opening / one line snap / exit). */
export async function auditionPart(ac: AudioContext, anim: string, soundIdx: number, part: "open" | "snap" | "exit", mix: Mix): Promise<Playing> {
  const set = setAt(soundIdx);
  let ev: Ev[], dur = 3.2;
  if (part === "open") ev = set.open({ anim, flashAt: 2 });
  else if (part === "snap") { const L = { t: 0.5, chars: [..."SNAP"].map((ch) => ({ ch })) }; ev = set.snap({ anim, flashAt: 2 }, L, 2); }
  else { ev = set.exit({ anim, flashAt: 1.2 }); dur = 4; }
  const stems = await renderStems(ev, dur); await ac.resume();
  return playStems(ac, ac.destination, stems, null, ac.currentTime + 0.03, mix);
}

/* ───────────────────────────────── export: one WAV ───────────────────────────────── */
function wav16(buf: AudioBuffer): Blob {
  const n = buf.length, ch = buf.numberOfChannels, ab = new ArrayBuffer(44 + n * ch * 2), v = new DataView(ab);
  const ws = (o: number, s: string) => { for (let i = 0; i < s.length; i++) v.setUint8(o + i, s.charCodeAt(i)); };
  ws(0, "RIFF"); v.setUint32(4, 36 + n * ch * 2, true); ws(8, "WAVEfmt "); v.setUint32(16, 16, true); v.setUint16(20, 1, true); v.setUint16(22, ch, true);
  v.setUint32(24, buf.sampleRate, true); v.setUint32(28, buf.sampleRate * ch * 2, true); v.setUint16(32, ch * 2, true); v.setUint16(34, 16, true); ws(36, "data"); v.setUint32(40, n * ch * 2, true);
  let o = 44; const d = [...Array(ch)].map((_, i) => buf.getChannelData(i));
  for (let i = 0; i < n; i++) for (let k = 0; k < ch; k++) { const s = Math.max(-1, Math.min(1, d[k][i])); v.setInt16(o, s < 0 ? s * 0x8000 : s * 0x7fff, true); o += 2; }
  return new Blob([ab], { type: "audio/wav" });
}
/** The finished intro soundtrack: effects (with the user's mixer) + the optional title voice-over, as a 48 kHz WAV
 *  exactly as long as the intro video — rendered through the same compressor/limiter chain as the preview. */
export async function mixToWav(S: IntroScene, soundIdx: number, voice: AudioBuffer | null, mix: Mix): Promise<Blob> {
  const stems = await stemsForScene(S, soundIdx);
  const frames = Math.ceil(S.total * FPS), dur = frames / FPS, rate = 48000;
  const oc = new OfflineAudioContext(2, Math.ceil(dur * rate), rate);
  playStems(oc, oc.destination, stems, voice, 0, mix);
  return wav16(await oc.startRendering());
}

/* ───────────────────────── voice-over: auto-sync the line reveals ───────────────────────── */
export function speechSegments(buf: AudioBuffer): { s: number; e: number }[] {
  const x = buf.getChannelData(0), sr = buf.sampleRate, hop = Math.floor(sr * 0.01), env: number[] = [];
  for (let i = 0; i + hop <= x.length; i += hop) { let s = 0; for (let j = 0; j < hop; j++) s += x[i + j] * x[i + j]; env.push(Math.sqrt(s / hop)); }
  const peak = Math.max(...env, 1e-6), th = Math.max(0.012, peak * 0.1), segs: { s: number; e: number }[] = [];
  let cur: { s: number; e: number } | null = null, gapN = 0;
  env.forEach((v, i) => {
    if (v > th) { if (!cur) cur = { s: i / 100, e: i / 100 }; cur.e = i / 100; gapN = 0; }
    else if (cur && ++gapN > 8) { segs.push(cur); cur = null; }
  });
  if (cur) segs.push(cur);
  return segs;
}
/** reveal time of every line, snapped to the spoken words (falls back to an even spread over the speech) */
export function autoSyncTimes(lineTexts: string[], segs: { s: number; e: number }[]): number[] | null {
  if (!segs.length || !lineTexts.length) return null;
  const start = segs[0].s, end = segs[segs.length - 1].e, tot = lineTexts.reduce((a, l) => a + l.length, 0) || 1;
  let cum = 0;
  const times = lineTexts.map((txt) => {
    const target = start + ((end - start) * cum) / tot; cum += txt.length;
    let best = segs[0]; for (const sg of segs) if (Math.abs(sg.s - target) < Math.abs(best.s - target)) best = sg;
    return Math.abs(best.s - target) < 0.3 ? Math.max(0, best.s - 0.02) : Math.max(0, target - 0.02);
  });
  for (let i = 1; i < times.length; i++) if (times[i] < times[i - 1] + 0.12) times[i] = times[i - 1] + 0.12;
  return times;
}
