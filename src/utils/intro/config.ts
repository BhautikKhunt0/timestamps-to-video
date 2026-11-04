import {
  BUILTIN_PALETTES, OUTLINE_DEFAULT, ensureFont,
  type IntroAnim, type IntroLetter, type IntroStyle, type Palette,
} from "./engine";
import { DEFAULT_MIX, SOUND_SETS, type Mix } from "./sound";

/** Everything the user decides about their intro. Persisted in localStorage so the next film starts with the same look. */
export interface IntroConfig {
  enabled: boolean;
  title: string;
  paletteId: string;
  custom: Palette[];     // the user's own saved palettes
  draft: Palette;        // the palette currently being edited
  anim: IntroAnim;
  letter: IntroLetter;
  font: string;
  astronaut: boolean;
  accents: boolean;
  textSize: number;
  gap: number;
  sound: number;
  mix: Mix;
}

const KEY = "fluxcut.intro.v1";
const clone = <T,>(o: T): T => JSON.parse(JSON.stringify(o));

export const newDraft = (base: Palette = BUILTIN_PALETTES[0]): Palette =>
  ({ ...clone(base), id: "draft", name: "My palette", desc: undefined });

export const defaultIntroConfig = (): IntroConfig => ({
  enabled: false,
  title: "",
  paletteId: BUILTIN_PALETTES[0].id,
  custom: [],
  draft: newDraft(),
  anim: "snap",
  letter: "sticker",
  font: "Unbounded",
  astronaut: true,
  accents: false,
  textSize: 100,
  gap: 0.42,
  sound: 0,
  mix: { ...DEFAULT_MIX },
});

const isHex = (v: unknown): v is string => typeof v === "string" && /^#[0-9a-f]{6}$/i.test(v);
const sanePalette = (p: any, fallback: Palette): Palette => {
  if (!p || typeof p !== "object") return fallback;
  const colors = Array.isArray(p.colors) ? p.colors.filter(isHex).slice(0, 8) : [];
  return {
    id: typeof p.id === "string" ? p.id : fallback.id,
    name: typeof p.name === "string" && p.name.trim() ? p.name.slice(0, 40) : fallback.name,
    mode: ["role", "cycle-key", "cycle-all", "gradient"].includes(p.mode) ? p.mode : fallback.mode,
    num: isHex(p.num) ? p.num : fallback.num, key: isHex(p.key) ? p.key : fallback.key, small: isHex(p.small) ? p.small : fallback.small,
    colors: colors.length >= 2 ? colors : fallback.colors, out: isHex(p.out) ? p.out : OUTLINE_DEFAULT,
  };
};

export function loadIntroConfig(): IntroConfig {
  const d = defaultIntroConfig();
  try {
    const raw = JSON.parse(localStorage.getItem(KEY) || "null");
    if (!raw || typeof raw !== "object") return d;
    const num = (v: unknown, lo: number, hi: number, fb: number) => (typeof v === "number" && isFinite(v) ? Math.min(hi, Math.max(lo, v)) : fb);
    const mix: Mix = { ...DEFAULT_MIX };
    for (const k of Object.keys(mix) as (keyof Mix)[]) mix[k] = num(raw.mix?.[k], 0, 150, mix[k]);
    return {
      enabled: !!raw.enabled,
      title: typeof raw.title === "string" ? raw.title.slice(0, 200) : "",
      paletteId: typeof raw.paletteId === "string" ? raw.paletteId : d.paletteId,
      custom: Array.isArray(raw.custom) ? raw.custom.slice(0, 40).map((p: any) => sanePalette(p, d.draft)) : [],
      draft: sanePalette(raw.draft, d.draft),
      anim: ["snap", "jump", "arrive"].includes(raw.anim) ? raw.anim : d.anim,
      letter: ["sticker", "clean", "block", "chrome"].includes(raw.letter) ? raw.letter : d.letter,
      font: typeof raw.font === "string" ? raw.font : d.font,
      astronaut: raw.astronaut !== false,
      accents: !!raw.accents,
      textSize: num(raw.textSize, 70, 125, 100),
      gap: num(raw.gap, 0.25, 1.2, 0.42),
      sound: Math.round(num(raw.sound, 0, SOUND_SETS.length - 1, 0)),
      mix,
    };
  } catch { return d; }
}
export function saveIntroConfig(cfg: IntroConfig) {
  try { localStorage.setItem(KEY, JSON.stringify(cfg)); } catch { /* storage blocked — settings just won't persist */ }
}

export const allPalettes = (cfg: IntroConfig): Palette[] => [...BUILTIN_PALETTES, ...cfg.custom, cfg.draft];
export const resolvePalette = (cfg: IntroConfig): Palette =>
  allPalettes(cfg).find((p) => p.id === cfg.paletteId) || BUILTIN_PALETTES[0];

export const styleFromConfig = (cfg: IntroConfig, voice?: IntroStyle["voice"]): IntroStyle => ({
  title: cfg.title, palette: resolvePalette(cfg), anim: cfg.anim, letter: cfg.letter, font: cfg.font,
  astronaut: cfg.astronaut, accents: cfg.accents, textSize: cfg.textSize, gap: cfg.gap, voice: voice || null,
});

export { ensureFont };
