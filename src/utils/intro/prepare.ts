import { buildScene, ensureFont, stackLines, type IntroScene } from "./engine";
import { autoSyncTimes, speechSegments } from "./sound";
import { styleFromConfig, type IntroConfig } from "./config";

/** Shown in the preview until the user types their own title. */
export const EXAMPLE_TITLE = "12 Chilling Physics Theories About Why You Were Born Exactly Now";

let ac: AudioContext | null = null;
/** one shared AudioContext (browsers cap how many can exist) */
export const getAC = (): AudioContext => ac || (ac = new (window.AudioContext || (window as any).webkitAudioContext)());

export interface PreparedIntro { scene: IntroScene; voice: AudioBuffer | null; fontOk: boolean }

/**
 * Build the scene for the current settings. Used by the live preview AND the real render, so what you see is
 * exactly what gets rendered. With a voice-over, every line is timed to the spoken words automatically.
 */
export async function prepareIntro(cfg: IntroConfig, voiceFile: File | null, fallbackTitle = ""): Promise<PreparedIntro> {
  const title = cfg.title.trim() || fallbackTitle;
  const fontOk = await ensureFont(cfg.font);
  let voice: AudioBuffer | null = null;
  let voiceInfo: { duration: number; lineTimes: number[] | null } | null = null;
  if (voiceFile) {
    voice = await getAC().decodeAudioData(await voiceFile.arrayBuffer());
    const times = autoSyncTimes(stackLines(title).map((l) => l.text), speechSegments(voice));
    voiceInfo = { duration: voice.duration, lineTimes: times };
  }
  const scene = buildScene({ ...styleFromConfig(cfg, voiceInfo), title });
  return { scene, voice, fontOk };
}
