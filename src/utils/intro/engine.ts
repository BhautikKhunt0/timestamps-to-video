/* ═══════════════════════════════════════════════════════════════════════════
   INTRO TITLE CARD — renderer
   A pure function of time: drawIntroFrame(canvas, scene, t). The live preview, and the frame-by-frame
   export that becomes the film's first seconds, run exactly the same code (WYSIWYG).
   Look: "Warp Snap" — 2D space scenery, stacked title lines that snap to full colour one by one.
   Clarity rules: solid saturated fills, a dark outline UNDER the letters (or the Clean shadow style),
   no blur over letter faces, and an idle state that is already fully readable.
   ═══════════════════════════════════════════════════════════════════════════ */

/** Bump whenever drawing, lettering, scenery or timing changes: it is part of the intro cache fingerprint, so
 *  a cached intro rendered by older code is never reused. */
export const INTRO_RENDER_VERSION = 1;

export const W = 1920;
export const H = 1080;
export const FPS = 30;

export type IntroAnim = "snap" | "jump" | "arrive";
export type IntroLetter = "sticker" | "clean" | "block" | "chrome";
export type PaletteMode = "role" | "cycle-key" | "cycle-all" | "gradient";

export interface Palette {
  id: string;
  name: string;
  mode: PaletteMode;
  num: string;     // line that starts with a number
  key: string;     // key-word lines
  small: string;   // small connector-word lines
  colors: string[]; // cycled / gradient colours
  out: string;     // outline colour under the letters
  desc?: string;
}

export interface IntroStyle {
  title: string;
  palette: Palette;
  anim: IntroAnim;
  letter: IntroLetter;
  font: string;
  astronaut: boolean;
  accents: boolean;      // optional speed bars + ring on every snap (off by default)
  textSize: number;      // percent, 70..125
  gap: number;           // seconds between line reveals
  voice?: { duration: number; lineTimes: number[] | null } | null;
}

export interface IntroLine {
  text: string;
  role: "a" | "w";
  num: boolean;
  i: number;
  ki: number;
  w100: number;
  size: number;
  w: number;
  cy: number;
  t: number;
  chars: { ch: string; x: number }[];
}

export interface IntroScene {
  lines: IntroLine[];
  fontStack: string;
  fw: number;
  flashAt: number;
  total: number;
  anim: IntroAnim;
  letter: IntroLetter;
  astro: boolean;
  fx: boolean;
  palette: Palette;
  outline: string;
  gk: number;
}

/* ─────────────────────────── math / colour helpers ─────────────────────────── */
export const clamp = (x: number, a = 0, b = 1) => Math.min(b, Math.max(a, x));
const lerp = (a: number, b: number, k: number) => a + (b - a) * k;
const easeOutExpo = (x: number) => (x >= 1 ? 1 : 1 - Math.pow(2, -10 * x));
const easeOutCubic = (x: number) => 1 - Math.pow(1 - x, 3);
const easeInCubic = (x: number) => x * x * x;
/** deterministic PRNG so every frame of every render is identical */
export const rng = (seed: number) => {
  let s = (seed >>> 0) || 1;
  return () => (s = (Math.imul(s, 1664525) + 1013904223) >>> 0) / 4294967296;
};
const hex2rgb = (h: string): [number, number, number] => {
  h = h.replace("#", "");
  return [0, 2, 4].map((i) => parseInt(h.slice(i, i + 2), 16)) as [number, number, number];
};
const relLum = ([r, g, b]: number[]) => {
  const f = (v: number) => { v /= 255; return v <= 0.03928 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4); };
  return 0.2126 * f(r) + 0.7152 * f(g) + 0.0722 * f(b);
};
export const contrast = (a: string, b: string) => {
  const la = relLum(hex2rgb(a)), lb = relLum(hex2rgb(b));
  return (Math.max(la, lb) + 0.05) / (Math.min(la, lb) + 0.05);
};
export const mixHex = (a: string, b: string, k: number) => {
  const x = hex2rgb(a), y = hex2rgb(b);
  return "#" + x.map((v, i) => Math.round(lerp(v, y[i], k)).toString(16).padStart(2, "0")).join("");
};
const rgba = (h: string, a: number) => { const [r, g, b] = hex2rgb(h); return `rgba(${r},${g},${b},${a})`; };
const shadeOf = (h: string, k: number) => mixHex(h, "#000000", k);
const tintOf = (h: string, k: number) => mixHex(h, "#ffffff", k);
const lerpStops = (stops: string[], u: number) => {
  const x = clamp(u) * (stops.length - 1), i = Math.min(stops.length - 2, Math.floor(x));
  return mixHex(stops[i], stops[i + 1], x - i);
};

/* ─────────────────────────────── palettes ─────────────────────────────── */
export const OUTLINE_DEFAULT = "#050824";
const P = (id: string, name: string, mode: PaletteMode, num: string, key: string, small: string, colors: string[], out: string, desc: string): Palette =>
  ({ id, name, mode, num, key, small, colors, out, desc });

export const BUILTIN_PALETTES: Palette[] = [
  P("cosmic", "Cosmic Gold & Cyan", "role", "#ffd166", "#5ee7ff", "#ffffff", ["#5ee7ff", "#ffd166"], OUTLINE_DEFAULT, "Gold number, cyan key words, white small words. The clean default."),
  P("rainbow", "Rainbow Nebula", "cycle-key", "#ffd166", "#5ee7ff", "#ffffff", ["#ffd166", "#ff9f43", "#ff6b9d", "#c77dff", "#5ee7ff", "#7dffb0"], OUTLINE_DEFAULT, "Every key line gets its own nebula colour, top to bottom."),
  P("pop", "Pop Yellow & White", "cycle-all", "#ffe14d", "#ffe14d", "#ffffff", ["#ffe14d", "#ffffff"], "#000000", "Alternating yellow and white with a hard black outline. The classic thumbnail look."),
  P("sunset", "Sunset Gradient", "gradient", "#ffe27a", "#ff6fa0", "#ffffff", ["#ffe27a", "#ffb35a", "#ff6fa0", "#c077ff", "#7aa2ff"], OUTLINE_DEFAULT, "One smooth gradient flowing down the whole title block."),
  P("icefire", "Ice & Fire", "cycle-key", "#ffd166", "#5ee7ff", "#ffffff", ["#5ee7ff", "#ff8a3d"], OUTLINE_DEFAULT, "Key lines alternate cold cyan and hot orange."),
  P("lime", "Lime Terminal", "role", "#ffe14d", "#b6ff4d", "#eaffd0", ["#b6ff4d", "#ffe14d"], OUTLINE_DEFAULT, "Acid lime on deep space. Sci-fi lab readout."),
  P("pinkcyan", "Hot Pink & Cyan", "cycle-key", "#ffe14d", "#ff5fc8", "#ffffff", ["#ff5fc8", "#5ee7ff"], OUTLINE_DEFAULT, "Neon pink and electric cyan trade places line by line."),
  P("violet", "Violet Dream", "role", "#ffd166", "#d9b4ff", "#ffffff", ["#d9b4ff", "#ffd166"], "#12053a", "Soft lavender on a deep violet outline. Calmer and more mysterious."),
  P("redgold", "Reference Red & Gold", "role", "#ffd166", "#ff6a5e", "#ffffff", ["#ff6a5e", "#ffd166"], OUTLINE_DEFAULT, "A bright red that reads well in the dark, with a gold number."),
  P("solar", "Solar Flare", "role", "#ff8a3d", "#ffc233", "#fff7e0", ["#ffc233", "#ff8a3d"], "#1a0a02", "Warm gold and orange, like looking at the sun."),
  P("aurora", "Aurora", "cycle-key", "#ffe14d", "#7dffb0", "#ffffff", ["#7dffb0", "#5ee7ff", "#c77dff"], OUTLINE_DEFAULT, "Northern-lights green, teal and violet cycling down the title."),
  P("monoice", "Mono Ice", "role", "#ffffff", "#aee8ff", "#ffffff", ["#aee8ff", "#ffffff"], OUTLINE_DEFAULT, "Almost-white pale blue. Quiet, cold, very clean."),
];

export const PALETTE_MODE_LABEL: Record<PaletteMode, string> = {
  role: "By role: number / key words / small words",
  "cycle-key": "Cycle the palette colours through the key lines",
  "cycle-all": "Cycle the palette colours through every line",
  gradient: "Gradient flowing down the whole title",
};

export const paletteColors = (p: Palette): string[] =>
  p.mode === "role" ? [p.num, p.key, p.small]
    : p.mode === "gradient" ? [...p.colors, p.small]
      : p.mode === "cycle-all" ? p.colors.slice()
        : [...p.colors, p.num, p.small];
export const paletteSwatches = (p: Palette): string[] =>
  p.mode === "role" ? [p.num, p.key, p.small]
    : p.mode === "gradient" ? p.colors.slice(0, 5)
      : [...p.colors.slice(0, 5), p.small];
/** worst-case letter contrast against the outline and against deep space */
export const paletteClarity = (p: Palette) => {
  const cols = paletteColors(p);
  return {
    outline: Math.min(...cols.map((c) => contrast(c, p.out || OUTLINE_DEFAULT))),
    space: Math.min(...cols.map((c) => contrast(c, "#12093a"))),
  };
};

/* ──────────────────────────────── fonts ──────────────────────────────── */
export const INTRO_FONTS: { id: string; label: string }[] = [
  { id: "Unbounded", label: "Unbounded Black — wide (reference look)" },
  { id: "Bowlby One", label: "Bowlby One — chunky, very clear" },
  { id: "Lilita One", label: "Lilita One — friendly 2D-explainer" },
  { id: "Archivo Black", label: "Archivo Black — solid" },
  { id: "Syne", label: "Syne ExtraBold — wide, sharper" },
  { id: "Anton", label: "Anton — tall & condensed" },
  { id: "Arial Black", label: "Arial Black — system" },
];
// single-weight display fonts must NOT be asked for 900 (the browser would fake-bold and smear them)
const fontWeight = (name: string) => (name === "Unbounded" ? 900 : name === "Syne" ? 800 : 400);
export const ensureFont = async (name: string): Promise<boolean> => {
  try {
    await Promise.race([
      document.fonts.load(`${fontWeight(name)} 80px "${name}"`),
      new Promise((_, rej) => setTimeout(() => rej(new Error("timeout")), 3500)),
    ]);
    return document.fonts.check(`${fontWeight(name)} 80px "${name}"`);
  } catch { return false; }
};

/* ─────────────────────── title stacking + layout + timing ─────────────────────── */
const CONNECT = new Set(["the", "most", "in", "of", "a", "an", "and", "to", "for", "with", "on", "at", "by", "from", "vs", "is", "was", "are", "that", "this", "as", "or", "but", "about", "why", "you", "were", "how", "what", "when", "who", "your", "their", "into", "than", "then", "if", "it", "its", "we", "our", "can", "could", "would", "will", "did", "does", "do", "be", "been", "being", "has", "have", "had", "keep", "make", "makes", "let", "get", "might", "may", "must", "should", "cannot", "after", "before", "during"]);

/** One line = one reveal. A plain sentence is stacked for you: small connector words on their own (smaller)
 *  lines, key words grouped, a leading number getting its own colour. Press Enter to stack it yourself. */
export function stackLines(raw: string): { text: string; role: "a" | "w"; num: boolean }[] {
  const manual = raw.split(/\n+/).map((s) => s.trim()).filter(Boolean);
  const roleOf = (t: string): "a" | "w" => (t.toLowerCase().split(/\s+/).every((w) => CONNECT.has(w)) ? "w" : "a");
  const mark = (g: { text: string; role: "a" | "w" }) => ({ text: g.text.toUpperCase(), role: g.role, num: /^\d/.test(g.text) });
  if (manual.length > 1) return manual.map((t) => mark({ text: t, role: roleOf(t) }));
  const words = (manual[0] || "").split(/\s+/).filter(Boolean);
  const groups: { text: string; role: "a" | "w" }[] = [];
  for (const w of words) {
    const role: "a" | "w" = CONNECT.has(w.toLowerCase()) ? "w" : "a";
    const max = role === "w" ? 18 : 14;
    const last = groups[groups.length - 1];
    if (last && last.role === role && (last.text + " " + w).length <= max) last.text += " " + w;
    else groups.push({ text: w, role });
  }
  return groups.map(mark);
}

let measureCtx: CanvasRenderingContext2D | null = null;
const getMeasure = () => measureCtx || (measureCtx = document.createElement("canvas").getContext("2d")!);

export function buildScene(style: IntroStyle): IntroScene {
  const mc = getMeasure();
  const fw = fontWeight(style.font);
  const fontStack = `"${style.font}", "Arial Black", Impact, sans-serif`;
  const stacked = stackLines(style.title || "Your title here");
  const roleScale = { w: 0.82, a: 1 } as const;
  mc.font = `${fw} 100px ${fontStack}`;
  if ("letterSpacing" in mc) (mc as any).letterSpacing = "0px";
  const lines: IntroLine[] = stacked.map((l, i) => ({
    ...l, i, ki: 0, size: 0, w: 0, cy: 0, t: 0, chars: [],
    w100: mc.measureText(l.text).width * roleScale[l.role],
  }));
  const maxW = Math.max(...lines.map((l) => l.w100), 1);
  const blockH100 = lines.reduce((a, l) => a + 100 * roleScale[l.role] * 1.12, 0);
  const k = Math.min((0.84 * W) / maxW, (0.8 * H) / Math.max(blockH100, 1)) * (style.textSize / 100);
  const heights = lines.map((l) => 100 * k * roleScale[l.role] * 1.12);
  let y = (H - heights.reduce((a, b) => a + b, 0)) / 2;
  lines.forEach((l, i) => {
    l.size = 100 * k * roleScale[l.role]; l.w = l.w100 * k; l.cy = y + heights[i] / 2; y += heights[i];
    mc.font = `${fw} ${l.size}px ${fontStack}`;
    const tot = mc.measureText(l.text).width;
    l.chars = [...l.text].map((ch, j) => ({ ch, x: mc.measureText(l.text.slice(0, j)).width + mc.measureText(ch).width / 2 - tot / 2 }));
  });
  const t0 = 0.4, hold = 1.5;
  const lt = style.voice?.lineTimes;
  lines.forEach((l, i) => { l.t = lt && lt[i] != null ? lt[i] : t0 + i * style.gap; });
  const lastT = Math.max(...lines.map((l) => l.t));
  const flashAt = Math.max(lastT + hold, style.voice ? style.voice.duration + 0.15 : 0);
  let ki = 0;
  for (const l of lines) l.ki = l.role === "a" && !l.num ? ki++ : 0;
  return {
    lines, fontStack, fw, flashAt, total: flashAt + 0.62,
    anim: style.anim, letter: style.letter, astro: style.astronaut, fx: style.accents,
    palette: style.palette, outline: style.palette.out || OUTLINE_DEFAULT, gk: 1,
  };
}

export const introFrameCount = (s: IntroScene) => Math.ceil(s.total * FPS);

/* ─────────────────────────── 2D space scenery ─────────────────────────── */
type Star = { x: number; y: number; r: number; v: number; l: number; p: number; f: number; c: string; sp: boolean };
const SPACE = (() => {
  const r = rng(20260);
  const mk = (n: number, rMin: number, rMax: number, v: number, l: number): Star[] => [...Array(n)].map(() => ({
    x: r() * W, y: r() * H, r: rMin + r() * (rMax - rMin), v, l, p: r() * 6.28, f: 1 + r() * 2.5,
    c: ["#ffffff", "#ffffff", "#bfe9ff", "#ffe9a8", "#ffc2f0"][Math.floor(r() * 5)], sp: r() < 0.12,
  }));
  return {
    stars: [...mk(120, 0.8, 1.6, 5, 0.15), ...mk(70, 1.4, 2.4, 12, 0.5), ...mk(26, 2.2, 3.6, 24, 1)],
    neb: [
      { x: 330, y: 260, r: 640, c: "rgba(110,50,190,.34)", p: 1 },
      { x: 1560, y: 760, r: 720, c: "rgba(30,80,190,.30)", p: 2 },
      { x: 980, y: 1010, r: 580, c: "rgba(190,50,130,.20)", p: 3 },
    ],
  };
})();

function sparkle(ctx: CanvasRenderingContext2D, x: number, y: number, s: number) {
  ctx.beginPath(); ctx.moveTo(x, y - s);
  ctx.quadraticCurveTo(x, y, x + s, y); ctx.quadraticCurveTo(x, y, x, y + s);
  ctx.quadraticCurveTo(x, y, x - s, y); ctx.quadraticCurveTo(x, y, x, y - s); ctx.fill();
}
function disc(ctx: CanvasRenderingContext2D, x: number, y: number, r: number, c1: string, c2: string) {
  const g = ctx.createLinearGradient(x - r, y - r, x + r, y + r); g.addColorStop(0, c1); g.addColorStop(1, c2);
  ctx.fillStyle = g; ctx.beginPath(); ctx.arc(x, y, r, 0, 7); ctx.fill();
}
/** flat terminator: everything outside a lit circle (offset toward the light) is darkened */
function shade(ctx: CanvasRenderingContext2D, x: number, y: number, r: number, k = 0.45) {
  ctx.save(); ctx.beginPath(); ctx.arc(x, y, r, 0, 7); ctx.clip(); ctx.fillStyle = `rgba(6,6,34,${k})`;
  ctx.beginPath(); ctx.rect(x - r * 2, y - r * 2, r * 4, r * 4); ctx.arc(x - r * 0.34, y - r * 0.34, r, 0, 7); ctx.fill("evenodd"); ctx.restore();
}
function planets(ctx: CanvasRenderingContext2D, t: number, sh = 0) {
  sh = Math.min(sh, 150); // cap the drift so planets never creep into the title block
  const bob = (p: number, a = 7) => Math.sin(t * 0.5 + p) * a;
  { // ocean world, bottom-left
    const x = 190 - sh * 0.2, y = 915 + bob(1), r = 215; disc(ctx, x, y, r, "#37cdbd", "#1b64a8");
    ctx.save(); ctx.beginPath(); ctx.arc(x, y, r, 0, 7); ctx.clip(); ctx.fillStyle = "#7fdc6e";
    ([[-0.35, -0.25, 0.32, 0.2], [0.28, 0.12, 0.26, 0.34], [-0.1, 0.5, 0.3, 0.16], [0.45, -0.42, 0.2, 0.15]] as number[][]).forEach(([a, b, w, h], i) => {
      ctx.beginPath(); ctx.ellipse(x + a * r, y + b * r, w * r, h * r, a * 3 + i, 0, 7); ctx.fill();
    });
    ctx.fillStyle = "rgba(255,255,255,.55)";
    ([[-0.1, -0.62, 0.3, 0.05], [0.3, 0.55, 0.26, 0.045]] as number[][]).forEach(([a, b, w, h]) => { ctx.beginPath(); ctx.ellipse(x + a * r, y + b * r, w * r, h * r, 0.2, 0, 7); ctx.fill(); });
    ctx.restore(); shade(ctx, x, y, r);
  }
  { // ringed gas giant, top-right
    const x = 1700 - sh * 0.3, y = 175 + bob(2, 6), r = 98;
    ctx.save(); ctx.translate(x, y); ctx.rotate(-0.32);
    ctx.strokeStyle = "rgba(255,214,150,.55)"; ctx.lineWidth = 16; ctx.beginPath(); ctx.ellipse(0, 0, r * 1.95, r * 0.52, 0, Math.PI, Math.PI * 2); ctx.stroke();
    ctx.strokeStyle = "rgba(255,170,110,.4)"; ctx.lineWidth = 7; ctx.beginPath(); ctx.ellipse(0, 0, r * 2.25, r * 0.6, 0, Math.PI, Math.PI * 2); ctx.stroke(); ctx.restore();
    disc(ctx, x, y, r, "#ffb15e", "#d2542f");
    ctx.save(); ctx.beginPath(); ctx.arc(x, y, r, 0, 7); ctx.clip(); ctx.fillStyle = "rgba(255,230,190,.3)";
    [-0.5, -0.12, 0.3].forEach((k, i) => ctx.fillRect(x - r, y + k * r, r * 2, r * (0.14 + i * 0.03))); ctx.restore(); shade(ctx, x, y, r);
    ctx.save(); ctx.translate(x, y); ctx.rotate(-0.32);
    ctx.strokeStyle = "rgba(255,214,150,.9)"; ctx.lineWidth = 16; ctx.beginPath(); ctx.ellipse(0, 0, r * 1.95, r * 0.52, 0, 0, Math.PI); ctx.stroke();
    ctx.strokeStyle = "rgba(255,170,110,.6)"; ctx.lineWidth = 7; ctx.beginPath(); ctx.ellipse(0, 0, r * 2.25, r * 0.6, 0, 0, Math.PI); ctx.stroke(); ctx.restore();
  }
  { // cratered moon, top-left
    const x = 255 - sh * 0.15, y = 165 + bob(3, 5), r = 54; disc(ctx, x, y, r, "#cfc8ee", "#8e86bd");
    ctx.fillStyle = "rgba(80,70,130,.4)";
    ([[-0.3, -0.2, 0.2], [0.25, 0.3, 0.15], [0.2, -0.35, 0.11]] as number[][]).forEach(([a, b, k]) => { ctx.beginPath(); ctx.arc(x + a * r, y + b * r, k * r, 0, 7); ctx.fill(); });
    shade(ctx, x, y, r);
  }
  { // small red world, bottom
    const x = 1440 - sh * 0.35, y = 990 + bob(4, 5), r = 42; disc(ctx, x, y, r, "#ff7a6a", "#b3263c"); shade(ctx, x, y, r);
  }
}
function space(ctx: CanvasRenderingContext2D, t: number, o: { warp?: number; planets?: boolean; shift?: number } = {}) {
  const warp = o.warp || 0, cx = W / 2, cy = H / 2;
  const g = ctx.createLinearGradient(0, 0, 0, H); g.addColorStop(0, "#060922"); g.addColorStop(0.55, "#12093a"); g.addColorStop(1, "#1d0c42");
  ctx.fillStyle = g; ctx.fillRect(0, 0, W, H);
  for (const n of SPACE.neb) {
    const x = n.x + Math.sin(t * 0.12 + n.p) * 30, y = n.y + Math.cos(t * 0.1 + n.p) * 20, rg = ctx.createRadialGradient(x, y, 0, x, y, n.r);
    rg.addColorStop(0, n.c); rg.addColorStop(1, "rgba(0,0,0,0)"); ctx.fillStyle = rg; ctx.fillRect(x - n.r, y - n.r, n.r * 2, n.r * 2);
  }
  for (const s of SPACE.stars) {
    const x = (((s.x - t * s.v * (1 - warp * 0.9) - (o.shift || 0) * (0.4 + s.l)) % W) + W) % W, y = s.y, tw = 0.55 + 0.45 * Math.sin(t * s.f + s.p);
    ctx.globalAlpha = Math.min(1, tw + warp * 0.4); ctx.fillStyle = s.c; ctx.strokeStyle = s.c;
    if (warp > 0.03) {
      const dx = x - cx, dy = y - cy, d = Math.hypot(dx, dy) || 1, ux = dx / d, uy = dy / d;
      const px = cx + dx * (1 + warp * 0.5), py = cy + dy * (1 + warp * 0.5), len = warp * (30 + s.l * 260 + d * 0.25);
      ctx.lineWidth = s.r; ctx.beginPath(); ctx.moveTo(px - ux * len, py - uy * len); ctx.lineTo(px, py); ctx.stroke();
    } else if (s.sp) sparkle(ctx, x, y, s.r * 4.4);
    else if (s.r < 1.8) ctx.fillRect(x, y, s.r * 1.6, s.r * 1.6);
    else { ctx.beginPath(); ctx.arc(x, y, s.r, 0, 7); ctx.fill(); }
  }
  ctx.globalAlpha = 1;
  if (o.planets !== false) planets(ctx, t, o.shift || 0);
  { // shooting star every ~2.6 s
    const k = Math.floor(t / 2.6), p = (t - k * 2.6) / 0.55;
    if (t >= 0 && p < 1) {
      const r = rng(k * 77 + 5), sx = W * (0.25 + r() * 0.65), sy = H * (0.04 + r() * 0.3), ang = Math.PI * (0.78 + r() * 0.08), Ln = 380, e = easeOutCubic(p);
      const hx = sx + Math.cos(ang) * 700 * e, hy = sy + Math.sin(ang) * 700 * e;
      const gr = ctx.createLinearGradient(hx, hy, hx - Math.cos(ang) * Ln, hy - Math.sin(ang) * Ln); gr.addColorStop(0, "rgba(255,255,255,.95)"); gr.addColorStop(1, "rgba(255,255,255,0)");
      ctx.save(); ctx.globalAlpha = 1 - p * p; ctx.strokeStyle = gr; ctx.lineWidth = 4; ctx.lineCap = "round"; ctx.beginPath(); ctx.moveTo(hx, hy); ctx.lineTo(hx - Math.cos(ang) * Ln, hy - Math.sin(ang) * Ln); ctx.stroke(); ctx.restore();
    }
  }
}
/** soft dark pool behind the title so nothing in the scenery fights the text */
function scrim(ctx: CanvasRenderingContext2D, a = 0.6) {
  ctx.save(); ctx.translate(W / 2, H / 2); ctx.scale(1.75, 1);
  const g = ctx.createRadialGradient(0, 0, 40, 0, 0, 560); g.addColorStop(0, `rgba(3,4,20,${a})`); g.addColorStop(1, "rgba(3,4,20,0)");
  ctx.fillStyle = g; ctx.fillRect(-W, -H, W * 2, H * 2); ctx.restore();
}
/** little cartoon mascot — waves on every reveal */
function astronaut(ctx: CanvasRenderingContext2D, x: number, y: number, s: number, t: number, wave: number) {
  ctx.save(); ctx.translate(x, y + Math.sin(t * 1.3) * 10 * s); ctx.rotate(Math.sin(t * 0.8) * 0.1); ctx.scale(s, s);
  ctx.strokeStyle = "#0b1030"; ctx.lineWidth = 6; ctx.lineJoin = "round";
  const rr = (a: number, b: number, w: number, h: number, r: number, fill: string) => { ctx.beginPath(); ctx.roundRect(a, b, w, h, r); ctx.fillStyle = fill; ctx.fill(); ctx.stroke(); };
  rr(-64, -30, 128, 120, 30, "#8f9bd6"); rr(-48, -20, 96, 112, 28, "#f4f6ff"); rr(-24, 12, 48, 34, 8, "#ff9a3c");
  rr(-42, 84, 34, 60, 14, "#f4f6ff"); rr(8, 84, 34, 60, 14, "#f4f6ff"); rr(-46, 132, 42, 22, 10, "#6d7bd6"); rr(6, 132, 42, 22, 10, "#6d7bd6");
  ctx.save(); ctx.translate(-48, 0); ctx.rotate(-0.5 - wave * 1.7 + Math.sin(t * 9) * 0.12 * wave); rr(-14, -8, 28, 70, 14, "#f4f6ff"); ctx.restore();
  ctx.save(); ctx.translate(48, 0); ctx.rotate(0.45 + Math.sin(t * 1.1) * 0.1); rr(-14, -8, 28, 70, 14, "#f4f6ff"); ctx.restore();
  ctx.beginPath(); ctx.arc(0, -62, 56, 0, 7); ctx.fillStyle = "#f4f6ff"; ctx.fill(); ctx.stroke();
  ctx.beginPath(); ctx.roundRect(-38, -88, 76, 50, 24);
  const vg = ctx.createLinearGradient(0, -88, 0, -38); vg.addColorStop(0, "#2c3f9a"); vg.addColorStop(1, "#0e1544"); ctx.fillStyle = vg; ctx.fill(); ctx.stroke();
  ctx.beginPath(); ctx.ellipse(-16, -74, 10, 5, -0.5, 0, 7); ctx.fillStyle = "rgba(190,235,255,.9)"; ctx.fill();
  ctx.beginPath(); ctx.moveTo(30, -108); ctx.lineTo(42, -136); ctx.stroke(); ctx.beginPath(); ctx.arc(43, -141, 7, 0, 7); ctx.fillStyle = "#ff5a5a"; ctx.fill(); ctx.stroke();
  ctx.restore();
}
function astro(ctx: CanvasRenderingContext2D, S: IntroScene, t: number) {
  if (!S.astro) return;
  let wave = 0;
  for (const L of S.lines) { const dt = t - L.t; if (dt >= 0 && dt < 1.2) wave = Math.max(wave, Math.exp(-dt * 2.2)); }
  astronaut(ctx, W - 175, H - 135, 0.72, t, wave);
}
const exitW = (S: IntroScene, t: number) => clamp((t - S.flashAt) / 0.5);

/* ───────────────────────── palette → per-line colour ───────────────────────── */
interface Pattern { out: string; grad: boolean; stops: string[]; c: (L: IntroLine) => string | null }
function toPattern(p: Palette): Pattern {
  return {
    out: p.out || OUTLINE_DEFAULT, grad: p.mode === "gradient", stops: p.colors.length > 1 ? p.colors : [p.colors[0] || "#ffffff", p.colors[0] || "#ffffff"],
    c: (L) => {
      if (p.mode === "cycle-all") return p.colors[L.i % p.colors.length];
      if (L.role === "w" && !L.num) return p.small;
      if (p.mode === "role") return L.num ? p.num : p.key;
      if (p.mode === "cycle-key") return L.num ? p.num : p.colors[L.ki % p.colors.length];
      return null; // gradient
    },
  };
}
interface Spec { c: string; stops?: [string, string] }
function lineSpec(pat: Pattern, S: IntroScene, L: IntroLine): Spec {
  const base = pat.c(L);
  if (pat.grad && !base) {
    const top = S.lines[0].cy, bot = S.lines[S.lines.length - 1].cy, u = (L.cy - top) / Math.max(1, bot - top);
    return { c: lerpStops(pat.stops, u), stops: [lerpStops(pat.stops, u - 0.09), lerpStops(pat.stops, u + 0.09)] };
  }
  return { c: base || "#ffffff" };
}

/* ─────────────────────────────── lettering ─────────────────────────────── */
interface LetterOpts { text?: string; x?: number; dx?: number; dy?: number; scale?: number; alpha?: number; dim?: number; flash?: number; glow?: number }
/** dim: 0..1 toward deep navy (idle state); flash: 0..1 toward white (the snap) */
function letters(ctx: CanvasRenderingContext2D, S: IntroScene, L: IntroLine, spec: Spec, o: LetterOpts = {}) {
  const { text = L.text, x = 0, dx = 0, dy = 0, scale = 1, alpha = 1, dim = 0, flash = 0, glow = 0 } = o;
  const size = L.size, out = S.outline, tint = (c: string) => mixHex(mixHex(c, "#0b1236", dim), "#ffffff", flash);
  const col = tint(spec.c), top = spec.stops ? tint(spec.stops[0]) : col, bot = spec.stops ? tint(spec.stops[1]) : col;
  ctx.save(); ctx.translate(W / 2 + dx + x * scale, L.cy + dy); ctx.scale(scale, scale); ctx.globalAlpha = alpha;
  ctx.font = `${S.fw} ${size}px ${S.fontStack}`; ctx.textAlign = "center"; ctx.textBaseline = "middle"; ctx.lineJoin = "round"; ctx.miterLimit = 2;
  if ("letterSpacing" in ctx) (ctx as any).letterSpacing = "0px";
  const lw = size * 0.17, clean = S.letter === "clean";
  if (!clean) {
    if (glow > 0) { ctx.save(); ctx.shadowColor = rgba(spec.c, 0.8); ctx.shadowBlur = glow * S.gk; ctx.strokeStyle = out; ctx.lineWidth = lw; ctx.strokeText(text, 0, 0); ctx.restore(); } // glow sits BEHIND the outline
    if (S.letter === "block") {
      const depth = size * 0.17, ex = 0.45, ey = 0.9; ctx.strokeStyle = out; ctx.lineWidth = lw;
      for (let k = depth; k >= 0; k -= depth / 4) ctx.strokeText(text, k * ex, k * ey);
      ctx.fillStyle = shadeOf(col, 0.55); for (let k = depth; k > 0; k -= 1.5) ctx.fillText(text, k * ex, k * ey);
      ctx.lineWidth = size * 0.05; ctx.strokeStyle = shadeOf(col, 0.65); ctx.strokeText(text, 0, 0);
    } else { ctx.strokeStyle = out; ctx.lineWidth = lw; ctx.strokeText(text, 0, 0); }
  }
  let fill: string | CanvasGradient = col;
  if (S.letter === "chrome" || spec.stops) {
    const g = ctx.createLinearGradient(0, -size / 2, 0, size / 2);
    if (S.letter === "chrome") { g.addColorStop(0, tintOf(top, 0.55)); g.addColorStop(0.48, top); g.addColorStop(0.52, shadeOf(bot, 0.12)); g.addColorStop(1, shadeOf(bot, 0.32)); }
    else { g.addColorStop(0, top); g.addColorStop(1, bot); }
    fill = g;
  }
  if (clean) { ctx.shadowColor = "rgba(2,3,16,.85)"; ctx.shadowBlur = size * 0.12 * S.gk; ctx.shadowOffsetY = size * 0.045 * S.gk; } // soft drop shadow only: no outline at all
  ctx.fillStyle = fill; ctx.fillText(text, 0, 0);
  ctx.restore();
}
/** optional accents (OFF by default): speed bars from both ends + a thin shockwave ring */
function snapFx(ctx: CanvasRenderingContext2D, S: IntroScene, L: IntroLine, spec: Spec, dt: number) {
  if (!S.fx || dt < 0 || dt > 0.6) return;
  const q = clamp(dt / 0.5), e = easeOutCubic(q);
  ctx.save(); ctx.globalAlpha = (1 - q) * 0.9; ctx.fillStyle = spec.c; ctx.shadowColor = spec.c; ctx.shadowBlur = 14 * S.gk;
  const half = L.w / 2 + L.size * 0.1, len = 80 + 260 * e, thick = Math.max(4, L.size * 0.05);
  for (const sg of [-1, 1]) for (const [oy, f] of [[-0.18, 1], [0.18, 0.7]]) { const x0 = W / 2 + sg * (half + 40 + 60 * e), y = L.cy + oy * L.size; ctx.fillRect(sg > 0 ? x0 : x0 - len * f, y - thick / 2, len * f, thick); }
  ctx.restore();
  ctx.save(); ctx.globalAlpha = 0.5 * (1 - q); ctx.strokeStyle = spec.c; ctx.lineWidth = 3; ctx.beginPath(); ctx.ellipse(W / 2, L.cy, L.w * 0.5 + 40 + 220 * e, L.size * 0.6 + 40 * e, 0, 0, 7); ctx.stroke(); ctx.restore();
}

/* ───────────────────────────── the three animations ───────────────────────────── */
function drawLine(ctx: CanvasRenderingContext2D, S: IntroScene, t: number, pat: Pattern, L: IntroLine) {
  const spec = lineSpec(pat, S, L), dt = t - L.t;
  if (S.anim === "jump") { // letters flash and hop one after another across the line
    for (let k = 0; k < L.chars.length; k++) {
      const c = L.chars[k]; if (c.ch === " ") continue;
      const dk = t - (L.t + k * 0.03);
      if (dk < 0) { letters(ctx, S, L, spec, { text: c.ch, x: c.x, dim: 0.5 }); continue; }
      const p = clamp(dk / 0.22);
      letters(ctx, S, L, spec, { text: c.ch, x: c.x, dy: -L.size * 0.14 * Math.sin(p * Math.PI), scale: 1 + 0.09 * Math.pow(1 - p, 2), flash: 1 - clamp(dk / 0.08), glow: 6 * Math.exp(-dk * 6) });
    }
    snapFx(ctx, S, L, spec, dt); return;
  }
  if (S.anim === "arrive") { // the line flies out of the vanishing point with speed streaks, then snaps
    const T = 0.36, p = clamp((t - (L.t - T)) / T); if (t < L.t - T) return;
    const e = easeOutCubic(p), cy = H / 2;
    if (p < 1) {
      ctx.save(); ctx.globalCompositeOperation = "lighter"; ctx.strokeStyle = rgba(spec.c, 0.8); ctx.lineWidth = 3; ctx.globalAlpha = 1 - p; ctx.beginPath(); const r = rng(L.i * 41 + 7);
      for (let k = 0; k < 16; k++) { const a = r() * Math.PI * 2, d0 = 40 + r() * 200, d1 = d0 + (1 - p) * 700 * (0.4 + r()); ctx.moveTo(W / 2 + Math.cos(a) * d0 * 1.6, cy + Math.sin(a) * d0 * 0.6); ctx.lineTo(W / 2 + Math.cos(a) * d1 * 1.6, cy + Math.sin(a) * d1 * 0.6); }
      ctx.stroke(); ctx.restore();
    }
    letters(ctx, S, L, spec, { dy: (cy - L.cy) * (1 - e), scale: 0.12 + 0.88 * e, alpha: clamp(p * 3), flash: p >= 1 ? 1 - clamp(dt / 0.09) : 0.3 * (1 - p), glow: 10 * (1 - e) });
    snapFx(ctx, S, L, spec, dt); return;
  }
  // classic Warp Snap: readable idle state -> snap to full colour
  if (dt < 0) { letters(ctx, S, L, spec, { dim: 0.5 }); return; }
  const p = clamp(dt / 0.18);
  letters(ctx, S, L, spec, { scale: 1 + 0.075 * Math.pow(1 - p, 2), flash: 1 - clamp(dt / 0.09), glow: 4 + 10 * Math.exp(-dt * 6) });
  snapFx(ctx, S, L, spec, dt);
}

function warp(ctx: CanvasRenderingContext2D, S: IntroScene, t: number) {
  const pat = toPattern(S.palette);
  let pulse = 0, sx = 0, sy = 0, shift = 0;
  for (const L of S.lines) {
    const dt = t - L.t;
    if (dt >= 0) {
      shift += easeOutCubic(clamp(dt / 0.5)) * 70;
      if (dt < 0.4) pulse = Math.max(pulse, 0.22 * Math.exp(-dt * 9));
      if (dt < 0.25) { const a = 7 * Math.exp(-dt * 22), r = rng(Math.floor(dt * 60) + L.i * 31); sx += (r() - 0.5) * 2 * a; sy += (r() - 0.5) * 2 * a; }
    }
  }
  space(ctx, t, { warp: Math.max(1 - easeOutCubic(clamp(t / 1.1)), pulse, exitW(S, t)), shift });
  scrim(ctx, 0.72); astro(ctx, S, t);
  ctx.save(); ctx.translate(sx, sy); for (const L of S.lines) drawLine(ctx, S, t, pat, L); ctx.restore();
}

/* ─────────────────────── frame renderer (incl. the exit bloom) ─────────────────────── */
const OFF = new WeakMap<HTMLCanvasElement, HTMLCanvasElement>();
/** Draw the intro at time t (seconds) onto any canvas size (16:9). Deterministic. */
export function drawIntroFrame(cv: HTMLCanvasElement, S: IntroScene, t: number) {
  const ctx = cv.getContext("2d")!;
  const gk = cv.width / W; S.gk = gk;
  const p = (t - S.flashAt) / 0.62;
  const draw = (c: CanvasRenderingContext2D, tt: number) => {
    c.setTransform(gk, 0, 0, gk, 0, 0); c.globalAlpha = 1; c.globalCompositeOperation = "source-over"; c.filter = "none"; c.shadowBlur = 0; c.shadowOffsetY = 0;
    warp(c, S, tt);
  };
  if (p <= 0) { ctx.setTransform(1, 0, 0, 1, 0, 0); draw(ctx, Math.max(0, t)); return; }
  let off = OFF.get(cv); if (!off) { off = document.createElement("canvas"); OFF.set(cv, off); }
  off.width = cv.width; off.height = cv.height;
  draw(off.getContext("2d")!, t);
  ctx.setTransform(1, 0, 0, 1, 0, 0); ctx.globalAlpha = 1; ctx.globalCompositeOperation = "source-over"; ctx.shadowBlur = 0;
  ctx.fillStyle = "#000"; ctx.fillRect(0, 0, cv.width, cv.height);
  const q = clamp(p), fade = 1 - easeInCubic(q);
  ctx.filter = `blur(${(q * 30 * gk).toFixed(1)}px) brightness(${(1 + 1.2 * Math.sin(q * Math.PI)).toFixed(2)})`;
  ctx.globalAlpha = fade; ctx.drawImage(off, 0, 0); ctx.filter = "none";
  // bloom: a soft centred glow (background stays dark) — not a full-screen wash
  const bl = Math.max(0, Math.sin(Math.min(1, q * 1.7) * Math.PI) * (1 - q));
  if (bl > 0) {
    const rg = ctx.createRadialGradient(cv.width / 2, cv.height / 2, 0, cv.width / 2, cv.height / 2, cv.width * 0.5);
    rg.addColorStop(0, `rgba(255,236,226,${(0.34 * bl).toFixed(3)})`); rg.addColorStop(1, "rgba(255,236,226,0)");
    ctx.fillStyle = rg; ctx.fillRect(0, 0, cv.width, cv.height);
  }
  ctx.globalAlpha = 1;
}
