import { drawIntroFrame, introFrameCount, FPS, W, H, INTRO_RENDER_VERSION, type IntroScene } from "./engine";
import { mixToWav, type Mix } from "./sound";

export interface IntroUploadResult { frames: number; duration: number; cached?: boolean }

const post = async (url: string, body: Blob, type: string) => {
  const res = await fetch(url, { method: "POST", headers: { "Content-Type": type }, body });
  if (!res.ok) {
    let msg = `HTTP ${res.status}`;
    try { msg = (await res.json()).error || msg; } catch { /* not json */ }
    throw new Error(msg);
  }
};
const withRetry = async (fn: () => Promise<void>, tries = 3) => {
  let last: any;
  for (let a = 1; a <= tries; a++) {
    try { return await fn(); } catch (e) { last = e; if (a < tries) await new Promise((r) => setTimeout(r, a * 500)); }
  }
  throw last;
};
/** Yield to the browser (so the progress bar can repaint) via a message channel — unlike setTimeout/rAF,
 *  message tasks are not throttled when the tab is unfocused or in the background. */
const yieldUI = () => new Promise<void>((resolve) => {
  const ch = new MessageChannel();
  ch.port1.onmessage = () => { ch.port1.close(); resolve(); };
  ch.port2.postMessage(0);
});

/** Fingerprint of everything that decides what the finished intro looks and sounds like. Identical fingerprint =
 *  identical frames + audio, so the server can hand back the saved copy. Returns null where crypto.subtle is
 *  unavailable (non-secure origin); the intro is then simply rendered every time. */
async function introKey(scene: IntroScene, soundIdx: number, mix: Mix, voiceSig: string, fontOk: boolean): Promise<string | null> {
  try {
    const p = scene.palette;
    const payload = JSON.stringify({
      v: INTRO_RENDER_VERSION, fontOk, soundIdx, mix, voiceSig,
      scene: {
        fontStack: scene.fontStack, fw: scene.fw, flashAt: scene.flashAt, total: scene.total, anim: scene.anim, letter: scene.letter,
        astro: scene.astro, fx: scene.fx, outline: scene.outline,
        palette: [p.mode, p.num, p.key, p.small, p.colors, p.out],
        lines: scene.lines.map((l) => [l.text, l.role, l.num, l.i, l.ki, Math.round(l.size * 100), Math.round(l.cy * 100), Math.round(l.w * 100), Math.round(l.t * 1000)]),
      },
    });
    const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(payload));
    return [...new Uint8Array(digest)].slice(0, 16).map((b) => b.toString(16).padStart(2, "0")).join("");
  } catch { return null; }
}
const jsonPost = (url: string, body: unknown) => fetch(url, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });

const MAX_INFLIGHT = 6;   // uploads in flight while the next frame is being drawn
const JPEG_QUALITY = 0.92;

/**
 * Render the title card frame by frame (exactly the code the live preview runs) and upload it to the job:
 * JPEG frames + one WAV soundtrack (effects through the user's mixer + the optional title voice-over).
 * The server encodes them and splices the clip in front of the film.
 *
 * Speed note: frames are encoded with the SYNCHRONOUS canvas.toDataURL(). The asynchronous canvas.toBlob()
 * completes through a callback that browsers delay to ~1 s ticks whenever the tab is unfocused or hidden — that
 * alone turned a ~15 s render into ~50 s (3 s per frame). The synchronous path never waits on that callback.
 */
export async function renderAndUploadIntro(
  jobId: string,
  scene: IntroScene,
  soundIdx: number,
  mix: Mix,
  voice: AudioBuffer | null,
  onProgress: (label: string, pct: number) => void,
  isCancelled: () => boolean = () => false,
  extra: { voiceSig?: string; fontOk?: boolean } = {},
): Promise<IntroUploadResult> {
  const frames = introFrameCount(scene);

  // Identical to an intro rendered before? The server copies the saved frames + audio into this job: no render, no upload.
  const key = await introKey(scene, soundIdx, mix, extra.voiceSig || "", extra.fontOk !== false);
  if (key) {
    try {
      onProgress("Checking for a saved intro", 1);
      const r = await jsonPost("/api/intro/cache/use", { jobId, hash: key });
      const j = await r.json();
      if (r.ok && j.hit && j.frames === frames) { onProgress("Using your saved intro", 100); return { frames, duration: frames / FPS, cached: true }; }
    } catch { /* cache is an optimisation only: fall through and render */ }
  }
  const cv = document.createElement("canvas"); cv.width = W; cv.height = H;
  const inflight = new Set<Promise<void>>();
  let sent = 0;
  let failure: unknown = null;

  for (let k = 0; k < frames; k++) {
    if (isCancelled()) throw new Error("Cancelled");
    if (failure) throw failure;
    drawIntroFrame(cv, scene, k / FPS);
    const dataUrl = cv.toDataURL("image/jpeg", JPEG_QUALITY);   // synchronous: the frame is final when this returns
    const idx = k;
    const p: Promise<void> = (async () => {
      const blob = await (await fetch(dataUrl)).blob();           // data: URL -> Blob without a JS byte loop
      await withRetry(() => post(`/api/intro/frame?jobId=${encodeURIComponent(jobId)}&i=${idx}`, blob, "image/jpeg"));
      sent++;
      onProgress("Rendering intro title card", Math.round((sent / frames) * 88));
    })().catch((e) => { failure = failure || e; }).finally(() => { inflight.delete(p); });
    inflight.add(p);
    if (inflight.size >= MAX_INFLIGHT) await Promise.race(inflight);
    await yieldUI();
  }
  await Promise.all(inflight);
  if (failure) throw failure;

  onProgress("Mixing intro sound", 90);
  const wav = await mixToWav(scene, soundIdx, voice, mix);
  await withRetry(() => post(`/api/intro/audio?jobId=${encodeURIComponent(jobId)}`, wav, "audio/wav"));
  onProgress("Intro ready", 100);
  if (key) jsonPost("/api/intro/cache/save", { jobId, hash: key, frames }).catch(() => { /* optional */ });
  return { frames, duration: frames / FPS };
}
